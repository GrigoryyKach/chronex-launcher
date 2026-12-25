//! Self-update on the phone. `android.json` of the newest release names the APK; the Kotlin `Updater`
//! streams it straight into a system install session (no APK file is ever left), checks SHA-256 and
//! commits; Android checks the signature. The interface is the one of `update.rs`, as far as the shell
//! calls it.

use crate::release::{offer, Offer};
use crate::shell::{self, App};
use crate::{data, phone};
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

pub const RELEASE_PAGE: &str = "https://github.com/GrigoryyKach/chronex-launcher/releases/latest";
/// Empty while there is no public repository: updates are off (as `pubkey` is on the PC). Then:
/// "https://github.com/GrigoryyKach/chronex-launcher/releases/latest/download/android.json"
const FEED: &str = "";
const FIRST_CHECK: Duration = Duration::from_secs(3);
const RECHECK: Duration = Duration::from_secs(6 * 3600);

/// A debug build made with `CHRONEX_ANDROID_FEED` set asks that server instead, for tests.
fn feed() -> &'static str {
    match option_env!("CHRONEX_ANDROID_FEED") {
        Some(url) if cfg!(debug_assertions) => url,
        _ => FEED,
    }
}

#[derive(Default)]
pub struct Updates(Mutex<State>);

#[derive(Default)]
struct State {
    found: Option<Offer>,
    /// `downloading` or `installing`; `None`: ready to be asked for.
    busy: Option<&'static str>,
    received: u64,
    error: Option<&'static str>,
    /// The person was told that Android will ask for "install unknown apps".
    explained: bool,
    later: Option<String>,
    checked: Option<Instant>,
    updated_from: Option<String>,
}

#[derive(Serialize)]
pub struct UpdateView {
    version: String,
    mode: &'static str,
    phase: &'static str,
    received: u64,
    total: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'static str>,
    hidden: bool,
    /// The phone only: the download has a "Cancel", and the permission is being explained.
    cancel: bool,
    permission: bool,
}

fn with<R>(handle: &AppHandle, f: impl FnOnce(&mut State) -> R) -> R {
    f(&mut handle.state::<App>().update.0.lock().unwrap())
}

pub fn view(handle: &AppHandle) -> Option<UpdateView> {
    with(handle, |s| {
        let o = s.found.as_ref()?;
        Some(UpdateView {
            version: o.version.clone(),
            mode: "install",
            phase: s.busy.unwrap_or("ready"),
            received: s.received,
            total: o.size,
            error: s.error,
            hidden: s.busy.is_none() && s.later.as_ref() == Some(&o.version),
            cancel: true,
            permission: s.explained && s.busy.is_none() && s.error.is_none(),
        })
    })
}

async fn ask() -> Option<Result<Option<Offer>, ()>> {
    let http = crate::sync::builder().timeout(Duration::from_secs(30)).user_agent("ChronexLauncher").build().ok()?;
    let text = http.get(feed()).send().await.ok()?.error_for_status().ok()?.text().await.ok()?;
    Some(offer(&text, env!("CARGO_PKG_VERSION"), cfg!(debug_assertions)))
}

/// Looks for a newer version; true if there is one. `asked`: by the button, which also ends "Later".
pub async fn check(handle: &AppHandle, asked: bool) -> Result<bool, &'static str> {
    if feed().is_empty() {
        return Err("update_off");
    }
    with(handle, |s| s.checked = Some(Instant::now()));
    let found = ask().await.ok_or("update_network")?.map_err(|_| "update_failed")?;
    let newer = found.is_some();
    with(handle, |s| {
        if s.busy.is_none() {
            if s.found != found {
                (s.error, s.received) = (None, 0);
            }
            s.found = found;
        }
        if asked {
            s.later = None;
        }
    });
    shell::refresh(handle);
    Ok(newer)
}

fn marker() -> std::path::PathBuf {
    data::data_dir().join("update.json")
}

/// At start. Never true: there is no window to open on a phone.
pub fn start(handle: &AppHandle) -> bool {
    let from = data::read_json::<Value>(&marker()).ok().flatten().and_then(|m| m["from"].as_str().map(str::to_string));
    let _ = std::fs::remove_file(marker());
    with(handle, |s| {
        s.checked = Some(Instant::now());
        s.updated_from = from.filter(|v| v != env!("CARGO_PKG_VERSION"));
    });
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        // Whatever an earlier run left unfinished takes room on the phone.
        let _ = tauri::async_runtime::spawn_blocking(|| phone::call("cancelUpdate", json!({}))).await;
        tokio::time::sleep(FIRST_CHECK).await;
        let _ = check(&handle, false).await;
    });
    false
}

/// On every return to the app.
pub fn check_if_stale(handle: &AppHandle) {
    if with(handle, |s| s.checked.is_some_and(|at| at.elapsed() >= RECHECK)) {
        let handle = handle.clone();
        tauri::async_runtime::spawn(async move {
            let _ = check(&handle, false).await;
        });
    }
}

/// The version before the update, told once.
pub fn updated_from(handle: &AppHandle) -> Option<String> {
    with(handle, |s| s.updated_from.take())
}

/// "Later", and "Cancel" while something is going on.
pub fn later(handle: &AppHandle) {
    let busy = with(handle, |s| {
        if s.busy.is_none() {
            s.later = s.found.as_ref().map(|o| o.version.clone());
            s.explained = false;
        }
        s.busy.is_some()
    });
    if busy {
        std::thread::spawn(|| phone::call("cancelUpdate", json!({})));
    }
    shell::refresh(handle);
}

pub fn install(handle: &AppHandle) -> Result<(), &'static str> {
    if handle.state::<App>().engine.lock().unwrap().watcher.timer.is_some() {
        return Err("playing");
    }
    let Some(offer) = with(handle, |s| {
        let offer = s.found.clone().filter(|_| s.busy.is_none())?;
        (s.busy, s.error, s.later, s.received) = (Some("downloading"), None, None, 0);
        Some(offer)
    }) else {
        return Ok(());
    };
    shell::refresh(handle);
    let handle = handle.clone();
    tauri::async_runtime::spawn_blocking(move || run(&handle, offer));
    Ok(())
}

fn code(error: &str) -> Option<&'static str> {
    Some(match error {
        "" => return None,
        "network" => "update_network",
        "signature" => "update_signature",
        "space" => "update_space",
        "refused" => "update_refused",
        "playing" => "playing",
        _ => "update_failed",
    })
}

fn done(handle: &AppHandle, error: Option<&'static str>) {
    let _ = std::fs::remove_file(marker());
    with(handle, |s| (s.busy, s.error, s.explained) = (None, error, false));
    shell::refresh(handle);
}

/// Blocking: the plugin is asked how far it got until the system takes the app down to replace it.
fn run(handle: &AppHandle, offer: Offer) {
    let allowed = phone::call("canInstall", json!({})).is_ok_and(|a| a["ok"] == true);
    // Said once in the app's own words before Android's screen opens.
    if !allowed && !with(handle, |s| std::mem::replace(&mut s.explained, true)) {
        with(handle, |s| s.busy = None);
        return shell::refresh(handle);
    }
    let _ = data::write_json(&marker(), &json!({ "from": env!("CARGO_PKG_VERSION") }));
    let (done_title, channel) = match handle.state::<App>().engine.lock().unwrap().settings.language.as_str() {
        "ru" => (format!("Обновлено до {}", offer.version), "Обновления"),
        "uk" => (format!("Оновлено до {}", offer.version), "Оновлення"),
        _ => (format!("Updated to {}", offer.version), "Updates"),
    };
    let args = json!({ "url": offer.url, "size": offer.size, "sha256": offer.sha256, "title": done_title, "channel": channel });
    // With the permission missing this returns when the person is back from Android's screen.
    if let Err(e) = phone::call("installUpdate", args) {
        return done(handle, code(&e));
    }
    loop {
        std::thread::sleep(Duration::from_millis(250));
        let Ok(p) = phone::call("updateProgress", json!({})) else { return done(handle, Some("update_failed")) };
        let phase = match p["phase"].as_str() {
            Some("downloading") => "downloading",
            Some("installing") => "installing",
            _ => return done(handle, code(p["error"].as_str().unwrap_or_default())),
        };
        with(handle, |s| (s.busy, s.received) = (Some(phase), p["received"].as_u64().unwrap_or(0)));
        shell::refresh(handle);
    }
}
