//! The phone does not replace itself: it looks for a newer release on GitHub and opens its page.
//! The interface is the one of `update.rs` as far as the shell calls it.

use crate::shell::{self, App};
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

pub const RELEASE_PAGE: &str = "https://github.com/GrigoryyKach/chronex-launcher/releases/latest";
const LATEST: &str = "https://api.github.com/repos/GrigoryyKach/chronex-launcher/releases/latest";
const FIRST_CHECK: Duration = Duration::from_secs(5);
const RECHECK: Duration = Duration::from_secs(12 * 3600);

#[derive(Default)]
pub struct Updates(Mutex<State>);

#[derive(Default)]
struct State {
    found: Option<String>,
    later: Option<String>,
    checked: Option<Instant>,
}

#[derive(Serialize)]
pub struct UpdateView {
    version: String,
    mode: &'static str,
    phase: &'static str,
    received: u64,
    total: u64,
    hidden: bool,
}

fn with<R>(handle: &AppHandle, f: impl FnOnce(&mut State) -> R) -> R {
    f(&mut handle.state::<App>().update.0.lock().unwrap())
}

pub fn view(handle: &AppHandle) -> Option<UpdateView> {
    with(handle, |s| {
        let version = s.found.clone()?;
        Some(UpdateView { mode: "page", phase: "ready", received: 0, total: 0, hidden: s.later.as_ref() == Some(&version), version })
    })
}

async fn ask() -> Option<String> {
    let http = crate::sync::builder().timeout(Duration::from_secs(30)).user_agent("ChronexLauncher").build().ok()?;
    let release: serde_json::Value = http.get(LATEST).send().await.ok()?.error_for_status().ok()?.json().await.ok()?;
    release["tag_name"].as_str().map(str::to_string)
}

/// Looks for a newer version; true if there is one. `asked`: by the button, which also ends "Later".
pub async fn check(handle: &AppHandle, asked: bool) -> Result<bool, &'static str> {
    with(handle, |s| s.checked = Some(Instant::now()));
    let tag = ask().await.ok_or("update_network")?;
    let found = crate::release::newer(&tag, env!("CARGO_PKG_VERSION")).then(|| tag.trim_start_matches('v').to_string());
    let newer = found.is_some();
    with(handle, |s| {
        s.found = found;
        if asked {
            s.later = None;
        }
    });
    shell::refresh(handle);
    Ok(newer)
}

/// At start. Nothing was installed by the app itself, so never true.
pub fn start(handle: &AppHandle) -> bool {
    with(handle, |s| s.checked = Some(Instant::now()));
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK).await;
        let _ = check(&handle, false).await;
    });
    false
}

pub fn check_if_stale(handle: &AppHandle) {
    if with(handle, |s| s.checked.is_some_and(|at| at.elapsed() >= RECHECK)) {
        let handle = handle.clone();
        tauri::async_runtime::spawn(async move {
            let _ = check(&handle, false).await;
        });
    }
}

pub fn updated_from(_: &AppHandle) -> Option<String> {
    None
}

pub fn later(handle: &AppHandle) {
    with(handle, |s| s.later = s.found.clone());
    shell::refresh(handle);
}

pub fn install(_: &AppHandle) -> Result<(), &'static str> {
    crate::launch::open(RELEASE_PAGE)
}
