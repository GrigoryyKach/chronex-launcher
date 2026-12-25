//! The bridge to Android: the Kotlin plugin `ChronexPlugin` (Google sign-in, documents, sharing, the
//! timer's notification) and the call that comes the other way, from the notification's "Stop" button.
//!
//! Plugin calls wait for Android's main thread: never make one on it or with the engine locked.

use crate::data;
use crate::engine::Engine;
use crate::phone_auth::Gis;
use crate::shell::{self, App};
use crate::watch;
use jni::objects::{JClass, JString};
use jni::JNIEnv;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{AppHandle, Manager, RunEvent, WindowEvent, Wry};

const PACKAGE: &str = "com.grigoryykach.chronex_launcher";

static PLUGIN: OnceLock<PluginHandle<Wry>> = OnceLock::new();
/// The app that is running, once its engine is there. Also the lock of the data folder until then.
pub static RUNNING: Mutex<Option<AppHandle>> = Mutex::new(None);

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("chronex")
        .setup(|_, api| {
            let _ = PLUGIN.set(api.register_android_plugin(PACKAGE, "ChronexPlugin")?);
            Ok(())
        })
        .build()
}

/// The answer of the plugin, or the code it rejected with.
pub(crate) fn call(command: &str, payload: Value) -> Result<Value, String> {
    use tauri::plugin::mobile::PluginInvokeError::InvokeRejected;
    PLUGIN.get().ok_or("failed")?.run_mobile_plugin::<Value>(command, payload).map_err(|e| match e {
        InvokeRejected(r) => r.code.unwrap_or_else(|| "failed".into()),
        _ => "failed".into(),
    })
}

fn text(answer: &Value, key: &str) -> String {
    answer[key].as_str().unwrap_or_default().into()
}

pub struct PlayServices;

impl Gis for PlayServices {
    fn authorize(&self, interactive: bool, email: Option<&str>) -> Result<(String, Vec<String>), String> {
        let answer = call("authorize", json!({ "interactive": interactive, "email": email }))?;
        let scopes = answer["scopes"].as_array().into_iter().flatten().filter_map(|s| s.as_str().map(String::from)).collect();
        Ok((text(&answer, "token"), scopes))
    }
    fn clear_token(&self, token: &str) {
        let _ = call("clearToken", json!({ "token": token }));
    }
    fn revoke(&self, email: &str) {
        let _ = call("revoke", json!({ "email": email }));
    }
}

pub fn open_url(url: &str) -> Result<(), &'static str> {
    call("openUrl", json!({ "url": url })).map(|_| ()).map_err(|_| "failed")
}

/// The system's document picker: the chosen file, copied into the cache. None: nothing was chosen.
pub fn open_backup() -> Option<PathBuf> {
    let answer = call("openDocument", json!({})).ok()?;
    answer["path"].as_str().map(PathBuf::from)
}

pub enum Hand {
    /// "Save as" of the system.
    Document,
    /// Into Pictures.
    Picture,
    /// The share sheet.
    Share,
}

/// Gives a file of the cache to Android. The name it got, or empty when the person turned back.
pub async fn hand_over(path: PathBuf, how: Hand) -> Result<String, &'static str> {
    let command = match how {
        Hand::Document => "saveDocument",
        Hand::Picture => "savePicture",
        Hand::Share => "share",
    };
    let answer = tauri::async_runtime::spawn_blocking(move || call(command, json!({ "path": path }))).await;
    Ok(text(&answer.map_err(|_| "failed")?.map_err(|_| "failed")?, "name"))
}

/// The window around the page (status and navigation bars) in the theme's colour.
pub fn set_background(rgb: [u8; 3]) {
    let [r, g, b] = rgb.map(i32::from);
    // Not waited for: this is also called while the app starts, on the thread the answer would need.
    std::thread::spawn(move || call("setBackground", json!({ "color": 0xff00_0000_u32 as i32 | r << 16 | g << 8 | b })));
}

/// Puts up or takes down the notification of the running timer, when it is not what it was.
pub fn show_timer(handle: &AppHandle) {
    static SHOWN: Mutex<Option<String>> = Mutex::new(None);
    let app = handle.state::<App>();
    let args = {
        let engine = app.engine.lock().unwrap();
        let (running, stop, channel) = match engine.settings.language.as_str() {
            "ru" => ("Таймер идёт", "Остановить", "Таймер"),
            "uk" => ("Таймер триває", "Зупинити", "Таймер"),
            _ => ("The timer is running", "Stop", "Timer"),
        };
        match &engine.watcher.timer {
            Some(t) => json!({ "startedAt": t.started_at, "title": crate::library::str_of(&t.game, "title"), "text": running, "stop": stop, "channel": channel, "dir": data::data_dir() }),
            None => json!({ "startedAt": 0 }),
        }
    };
    let signature = args.to_string();
    let mut shown = SHOWN.lock().unwrap();
    if shown.as_ref() != Some(&signature) && call("timer", args).is_ok() {
        *shown = Some(signature);
    }
}

pub fn run_event(handle: &AppHandle, event: &RunEvent) {
    let RunEvent::WindowEvent { event, .. } = event else { return };
    match event {
        WindowEvent::Resumed => {
            shell::sync_on(handle, true);
            crate::update::check_if_stale(handle);
        }
        WindowEvent::Suspended => shell::sync_on(handle, false),
        _ => {}
    }
}

/// "Stop" in the notification (`StopReceiver`), with the app running or not: writes the session.
#[no_mangle]
pub extern "system" fn Java_com_grigoryykach_chronex_1launcher_StopReceiver_stopTimer(mut env: JNIEnv, _: JClass, dir: JString) {
    let Ok(dir) = env.get_string(&dir).map(String::from) else { return };
    // Held throughout: an app that starts now reads the files only after they are written.
    let running = RUNNING.lock().unwrap();
    match running.as_ref() {
        Some(handle) => {
            let result = handle.state::<App>().engine.lock().unwrap().stop_timer();
            let handle = handle.clone();
            // On a thread of its own: telling the page calls plugins, which need this (the main) thread.
            std::thread::spawn(move || {
                if let Ok(Some(notice)) = result {
                    shell::notify(&handle, notice);
                }
                shell::changed(&handle);
            });
        }
        None => {
            let dir = PathBuf::from(dir);
            data::set_data_dir(dir.clone());
            // Sent to Drive at the next start: without a window there is nobody to sign in for.
            if let Ok(mut engine) = Engine::open(dir, Box::new(watch::System)) {
                let _ = engine.stop_timer();
            }
        }
    }
}
