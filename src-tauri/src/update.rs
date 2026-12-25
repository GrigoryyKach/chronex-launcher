//! Self-update through the official Tauri updater: `latest.json` of the newest GitHub release, a minisign
//! signature that is always checked, then the quiet installer (Windows), the replaced AppImage or
//! `pkexec dpkg -i` (Linux). A build without a public key in `tauri.conf.json` has updates switched off.
//! A copy installed by NIMVORO only looks here: the update itself is handed to NIMVORO, see `nimvoro`.

use crate::data;
use crate::nimvoro;
use crate::shell::{self, App};
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

pub const RELEASE_PAGE: &str = "https://github.com/GrigoryyKach/chronex-launcher/releases/latest";
/// Instead of the endpoint of the build, for tests. The signature is checked all the same.
const URL_ENV: &str = "CHRONEX_LAUNCHER_UPDATE_URL";
const FIRST_CHECK: Duration = Duration::from_secs(5);
const RECHECK: Duration = Duration::from_secs(12 * 3600);
const EMIT_EVERY: Duration = Duration::from_millis(250);

#[derive(Default)]
pub struct Updates(Mutex<State>);

#[derive(Default)]
struct State {
    found: Option<Update>,
    /// `downloading` or `installing`; `None`: ready to be asked for.
    busy: Option<&'static str>,
    received: u64,
    total: u64,
    error: Option<&'static str>,
    /// The version put off with "Later", until the next start or a newer one.
    later: Option<String>,
    /// Downloaded while a game ran: installed when asked again.
    file: Option<Vec<u8>>,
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
}

pub fn view(handle: &AppHandle) -> Option<UpdateView> {
    let app = handle.state::<App>();
    let state = app.update.0.lock().unwrap();
    let version = state.found.as_ref()?.version.clone();
    Some(UpdateView {
        mode: if nimvoro::managed().map_or_else(|| installable(handle), |_| nimvoro::installed_launcher().is_some()) { "install" } else { "page" },
        phase: state.busy.unwrap_or("ready"),
        received: state.received,
        total: state.total,
        error: state.error,
        hidden: state.later.as_ref() == Some(&version),
        version,
    })
}

fn with<R>(handle: &AppHandle, f: impl FnOnce(&mut State) -> R) -> R {
    f(&mut handle.state::<App>().update.0.lock().unwrap())
}

fn enabled(handle: &AppHandle) -> bool {
    let key = handle.config().plugins.0.get("updater").and_then(|u| u.get("pubkey")).and_then(|k| k.as_str());
    key.is_some_and(|k| !k.is_empty())
}

/// A copy made by our setup: the folder it names as installed is the one this exe runs from.
#[cfg(windows)]
fn installable(handle: &AppHandle) -> bool {
    use windows::core::{w, HSTRING};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};

    let Some(product) = handle.config().product_name.as_deref() else { return false };
    let key = HSTRING::from(format!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{product}"));
    let mut buf = [0u16; 1024];
    let mut size = std::mem::size_of_val(&buf) as u32;
    // SAFETY: the buffer is as long as `size` says.
    let result = unsafe { RegGetValueW(HKEY_CURRENT_USER, &key, w!("InstallLocation"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut size)) };
    if result != ERROR_SUCCESS {
        return false;
    }
    let text = String::from_utf16_lossy(&buf[..(size as usize / 2).min(buf.len())]);
    let installed = std::path::Path::new(text.trim_end_matches('\0').trim_matches('"'));
    let Some(dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(std::path::Path::to_path_buf)) else { return false };
    dir.join("uninstall.exe").is_file() && std::fs::canonicalize(installed).ok() == std::fs::canonicalize(&dir).ok()
}

/// An AppImage in a folder that can be written to, or a deb with `pkexec` to ask for the rights.
#[cfg(not(windows))]
fn installable(handle: &AppHandle) -> bool {
    use tauri::utils::{config::BundleType, platform::bundle_type};
    match handle.env().appimage {
        Some(image) => {
            let probe = std::path::Path::new(&image).with_extension("update-probe");
            let writable = std::fs::File::create(&probe).is_ok();
            let _ = std::fs::remove_file(probe);
            writable
        }
        None => matches!(bundle_type(), Some(BundleType::Deb)) && std::path::Path::new("/usr/bin/pkexec").exists(),
    }
}

fn code(error: &Error) -> &'static str {
    match error {
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::MissingSignedVersion | Error::SignedVersionMismatch { .. } => "update_signature",
        // The server answered without a `latest.json`: a 404 until the first release is published.
        Error::ReleaseNotFound => "update_none",
        Error::Reqwest(_) | Error::Network(_) => "update_network",
        _ => "update_failed",
    }
}

async fn ask(handle: &AppHandle) -> Result<Option<Update>, Error> {
    let mut builder = handle
        .updater_builder()
        .timeout(Duration::from_secs(30))
        // A server that goes silent in the middle of the download must not leave it "downloading" for ever.
        .configure_client(|client| client.read_timeout(Duration::from_secs(60)));
    if let Some(url) = std::env::var(URL_ENV).ok().and_then(|u| u.parse().ok()) {
        builder = builder.endpoints(vec![url])?;
    }
    builder.build()?.check().await
}

/// Looks for a newer version; true if there is one. `asked`: by the button, which also ends "Later".
pub async fn check(handle: &AppHandle, asked: bool) -> Result<bool, &'static str> {
    if !enabled(handle) {
        return Err("update_off"); // it never looked: not the same as "nothing newer"
    }
    with(handle, |s| s.checked = Some(Instant::now()));
    let found = ask(handle).await.map_err(|e| code(&e))?;
    let newer = found.is_some();
    with(handle, |s| {
        if s.busy.is_none() {
            if s.found.as_ref().map(|u| &u.version) != found.as_ref().map(|u| &u.version) {
                (s.file, s.error, s.received, s.total) = (None, None, 0, 0);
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

/// At start. True: this is the first run after "Update" was pressed, so it opens with its window.
pub fn start(handle: &AppHandle) -> bool {
    let marker = data::data_dir().join("update.json");
    let from = data::read_json::<serde_json::Value>(&marker).ok().flatten().and_then(|m| m["from"].as_str().map(str::to_string));
    let _ = std::fs::remove_file(marker);
    let after_update = from.is_some();
    with(handle, |s| {
        s.checked = Some(Instant::now());
        s.updated_from = from.filter(|v| v != env!("CARGO_PKG_VERSION"));
    });
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK).await;
        let _ = check(&handle, false).await;
    });
    after_update
}

/// When a window opens: the launcher lives in the tray for weeks.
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

pub fn later(handle: &AppHandle) {
    with(handle, |s| s.later = s.found.as_ref().map(|u| u.version.clone()));
    shell::refresh(handle);
}

/// Starts the download and the installation; the page follows them through the state.
pub fn install(handle: &AppHandle) -> Result<(), &'static str> {
    if shell::playing(handle) {
        return Err("playing");
    }
    if nimvoro::managed().is_some() {
        return hand_over(handle);
    }
    if !installable(handle) {
        return Err("update_failed");
    }
    let Some((update, file)) = with(handle, |s| {
        let update = s.found.clone().filter(|_| s.busy.is_none())?;
        (s.busy, s.error, s.later, s.received) = (Some("downloading"), None, None, 0);
        Some((update, s.file.take()))
    }) else {
        return Ok(());
    };
    shell::refresh(handle);
    tauri::async_runtime::spawn(run(handle.clone(), update, file));
    Ok(())
}

/// NIMVORO downloads the new version, replaces the files and starts it again; this copy only has to leave.
fn hand_over(handle: &AppHandle) -> Result<(), &'static str> {
    let launcher = nimvoro::installed_launcher().ok_or("update_failed")?;
    nimvoro::update_command(&launcher).spawn().map_err(|_| "update_failed")?;
    let _ = data::write_json(&data::data_dir().join("update.json"), &serde_json::json!({ "from": env!("CARGO_PKG_VERSION") }));
    shell::quit(handle);
    Ok(())
}

async fn run(handle: AppHandle, update: Update, file: Option<Vec<u8>>) {
    let bytes = match file {
        Some(bytes) => Ok(bytes),
        None => {
            let (mut received, mut said) = (0u64, Instant::now());
            let progress = |chunk: usize, total: Option<u64>| {
                received += chunk as u64;
                with(&handle, |s| (s.received, s.total) = (received, total.unwrap_or(0)));
                if said.elapsed() >= EMIT_EVERY {
                    said = Instant::now();
                    shell::refresh(&handle);
                }
            };
            update.download(progress, || {}).await
        }
    };
    let bytes = match bytes {
        Ok(bytes) => bytes,
        Err(e) => return failed(&handle, code(&e), None),
    };
    if !shell::playing(&handle) {
        with(&handle, |s| s.busy = Some("installing"));
        shell::refresh(&handle);
        tokio::time::sleep(Duration::from_millis(700)).await; // long enough to be read
    }
    // A game that started meanwhile: keep the file and wait to be asked again.
    if shell::playing(&handle) {
        with(&handle, |s| (s.busy, s.file) = (None, Some(bytes)));
        return shell::refresh(&handle);
    }
    shell::before_exit(&handle);
    let marker = data::data_dir().join("update.json");
    let _ = data::write_json(&marker, &serde_json::json!({ "from": env!("CARGO_PKG_VERSION") }));
    // On Windows this does not come back: the setup takes over and starts the new version.
    let installed = tauri::async_runtime::spawn_blocking(move || (update.install(&bytes), bytes)).await;
    match installed {
        Ok((Ok(()), _)) => handle.request_restart(),
        Ok((Err(e), bytes)) => {
            let _ = std::fs::remove_file(marker);
            failed(&handle, code(&e), Some(bytes));
        }
        Err(_) => failed(&handle, "update_failed", None),
    }
}

fn failed(handle: &AppHandle, error: &'static str, file: Option<Vec<u8>>) {
    with(handle, |s| (s.busy, s.error, s.file) = (None, Some(error), file));
    shell::restore_tray(handle); // the updater may already have taken it down to leave
    shell::refresh(handle);
}
