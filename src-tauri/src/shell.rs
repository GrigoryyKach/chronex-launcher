//! The Tauri side: commands of the page, the window, the tray, notifications and the once-a-second loop.
//! The phone has no tray, one window and nothing to launch; what it has instead is in `phone`.
//! Rule: the engine is never locked while a window or menu function is called (they go to the main thread,
//! which may itself be waiting for the engine).

#[cfg(desktop)]
use crate::auth::Auth;
use crate::auth::{Account, Endpoints, TokenError};
#[cfg(desktop)]
use crate::autostart;
#[cfg(desktop)]
use crate::discord::{self, Discord, Link};
#[cfg(mobile)]
use crate::phone;
#[cfg(mobile)]
use crate::phone_auth::PhoneAuth as Auth;
use crate::data::{self, now_ms};
use crate::achievements::{Achievement, Summary};
use crate::level::LevelView;
use crate::profile::Profile;
use crate::engine::{write_new, AskNote, Engine, GameDetail, GameView, Missing, Notice, Patch, SessionView, Settings, TimerView};
#[cfg(desktop)]
use crate::engine::{Picked, Scan};
use crate::recap::{self, GameStats, Recap, RecapYear};
use crate::stats::{Dashboard, GameHours, StreakDay};
use crate::folder::Env;
use crate::sync::{self, Drive, SyncError};
#[cfg(desktop)]
use crate::igdb::{Igdb, IgdbAccount, Times};
#[cfg(desktop)]
use crate::steam::{Blocked, Imported, Steam, SteamAccount, SteamChoice, SteamReview};
use crate::update::{self, UpdateView};
use crate::upcoming::{Releases, Upcoming};
use crate::{launch, watch};
#[cfg(desktop)]
use serde::Deserialize;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(desktop)]
use std::sync::Arc;
use std::sync::Mutex;
use std::time::Duration;
#[cfg(desktop)]
use tauri::window::Color;
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
#[cfg(desktop)]
use tauri::{WebviewWindow, WindowEvent};
#[cfg(desktop)]
use tauri_plugin_notification::NotificationExt;

const SITE_URL: &str = "https://mychronex.vercel.app";
const SUPPORT_URL: &str = "https://donatello.to/MicsGame";
/// Where the site sends for the Steam ID and the Web API key.
#[cfg(desktop)]
const STEAM_ID_URL: &str = "https://steamid.xyz/";
#[cfg(desktop)]
const STEAM_KEY_URL: &str = "https://steamcommunity.com/dev/apikey";
#[cfg(desktop)]
const IGDB_KEYS_URL: &str = "https://dev.twitch.tv/console/apps";
const IGDB_SEARCH_URL: &str = "https://www.igdb.com/search";
const SYNC_AFTER_CHANGE_MS: i64 = 5_000;
#[cfg(desktop)]
const SYNC_ON_FOCUS_MS: i64 = 5 * 60_000;
const SYNC_EVERY_MS: i64 = 15 * 60_000;
/// The phone comes back to the front often; the site may have written meanwhile.
#[cfg(mobile)]
const SYNC_ON_RETURN_MS: i64 = 30_000;
/// The network may come up a while after sign-in.
const OFFLINE_RETRY_MS: i64 = 30_000;
const OFFLINE_RETRIES: u32 = 10;

#[derive(Default)]
struct SyncStatus {
    syncing: bool,
    /// Quick retries made since the network was last there.
    retries: u32,
    /// `idle`, `offline` or `error` of the last attempt.
    last: Option<&'static str>,
    error: Option<&'static str>,
    last_attempt: i64,
    next_at: Option<i64>,
}

pub(crate) struct App {
    /// A newer version, if one was found.
    pub(crate) update: update::Updates,
    pub(crate) engine: Mutex<Engine>,
    auth: Auth,
    drive: Drive,
    upcoming: Upcoming,
    #[cfg(desktop)]
    steam: Steam,
    #[cfg(desktop)]
    igdb: Igdb,
    #[cfg(desktop)]
    beat: Mutex<Search>,
    #[cfg(desktop)]
    /// The stop flag of the search of the folders that is running.
    scan: Mutex<Option<Arc<AtomicBool>>>,
    #[cfg(desktop)]
    /// Held while Steam is asked: one question at a time.
    steam_lock: tokio::sync::Mutex<()>,
    /// The last backup file saved, for "show in folder".
    #[cfg(desktop)]
    saved_backup: Mutex<Option<std::path::PathBuf>>,
    sync_lock: tokio::sync::Mutex<()>,
    auth_loaded: AtomicBool,
    status: Mutex<SyncStatus>,
    #[cfg(desktop)]
    /// The window was put away for a game: bring it back when the game closes.
    put_away: AtomicBool,
    #[cfg(desktop)]
    /// The window was closed with "close to tray" off while a game was watched: exit after it.
    quit_after_game: AtomicBool,
    /// Notices that happened while there was no page to show them.
    queued: Mutex<Vec<Notice>>,
    #[cfg(desktop)]
    /// Menu of the tray as it is built now, and its "running game" line.
    tray: Mutex<(String, Option<MenuItem<tauri::Wry>>)>,
    /// None: this build has no application id.
    #[cfg(desktop)]
    discord: Option<Discord>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncView {
    configured: bool,
    account: Option<Account>,
    phase: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_sync_at: Option<i64>,
    pending: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'static str>,
    missing: Vec<Missing>,
}

#[cfg(desktop)]
/// The search of times to beat in the background.
#[derive(Default)]
struct Search {
    busy: bool,
    done: usize,
    total: usize,
    found: usize,
    error: Option<&'static str>,
    /// The user stopped it: it does not start by itself until asked to.
    stopped: bool,
    /// After an error: not before this.
    retry_at: i64,
}

#[derive(Serialize)]
struct BeatView {
    ready: bool,
    busy: bool,
    done: usize,
    total: usize,
    found: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'static str>,
}

#[derive(Serialize)]
struct StreakView {
    current: u32,
    longest: u32,
    freezes: u32,
    today: bool,
}

#[derive(Serialize)]
struct StateView {
    version: &'static str,
    platform: &'static str,
    games: Vec<GameView>,
    level: LevelView,
    achievements: Summary,
    streak: StreakView,
    currency: &'static str,
    #[serde(rename = "timeFormat")]
    time_format: &'static str,
    profile: ProfileView,
    timer: Option<TimerView>,
    sync: SyncView,
    settings: Settings,
    beat: BeatView,
    /// `off`, `waiting`, `on` or `refused`; absent: no such feature (the phone, a build without the id).
    #[serde(skip_serializing_if = "Option::is_none")]
    discord: Option<&'static str>,
    #[serde(rename = "askNote", skip_serializing_if = "Option::is_none")]
    ask_note: Option<AskNote>,
    update: Option<UpdateView>,
    /// Only in the first answer after an update.
    #[serde(rename = "updatedFrom", skip_serializing_if = "Option::is_none")]
    updated_from: Option<String>,
}

/// The pictures are not in the state, which is sent often: the page asks for them when `rev` changes.
#[derive(Serialize)]
struct ProfileView {
    name: String,
    rev: i64,
    /// The window asking for a nickname is due.
    ask: bool,
}

#[cfg(desktop)]
/// Tells Discord's task what should be on the card now; it sends only what changed.
fn presence(app: &App, engine: &Engine, merged: &serde_json::Value, streak: u32, window: bool) {
    use crate::library as lib;
    let Some(discord) = &app.discord else { return };
    let playing = engine.watcher.timer.as_ref().map(|timer| {
        // The game as the library has it now; the timer's own copy if it is gone from there.
        let game = lib::list(merged, "games").iter().find(|g| lib::str_of(g, "id") == timer.game_id).unwrap_or(&timer.game);
        discord::Playing {
            title: lib::str_of(game, "title"),
            cover: lib::str_of(game, "coverUrl"),
            hours: lib::num_of(game, "totalPlaytimeDecimal").unwrap_or(0.0),
            started_at_ms: timer.started_at,
        }
    });
    discord.set(discord::want(&discord::Now {
        enabled: engine.settings.discord,
        window,
        language: &engine.settings.language,
        hm: lib::setting(merged, "timeFormat") == "hm",
        streak,
        playing,
    }));
}

#[cfg(desktop)]
fn discord_state(app: &App, engine: &Engine) -> Option<&'static str> {
    app.discord.as_ref().map(|d| match d.link() {
        _ if !engine.settings.discord => "off",
        Link::On => "on",
        Link::Refused => "refused",
        _ => "waiting",
    })
}

fn state_view(handle: &AppHandle) -> StateView {
    let app = handle.state::<App>();
    let update = update::view(handle); // before the engine is locked
    let (account, expired) = app.auth.account();
    let mut engine = app.engine.lock().unwrap();
    let merged = engine.merged();
    let streak = engine.streak(&merged);
    let status = app.status.lock().unwrap();
    let phase = match &account {
        None => "off",
        Some(_) if expired => "expired",
        Some(_) if status.syncing => "syncing",
        Some(_) => status.last.unwrap_or("idle"),
    };
    #[cfg(desktop)]
    presence(&app, &engine, &merged, streak.current, true);
    StateView {
        #[cfg(desktop)]
        discord: discord_state(&app, &engine),
        #[cfg(mobile)]
        discord: None,
        update,
        updated_from: None,
        version: env!("CARGO_PKG_VERSION"),
        platform: if cfg!(windows) { "windows" } else if cfg!(target_os = "android") { "android" } else { "linux" },
        games: engine.games(&merged, &Env::system()),
        level: engine.level(&merged),
        achievements: engine.achievement_summary(&merged),
        streak: StreakView { current: streak.current, longest: streak.longest, freezes: streak.freezes, today: streak.today },
        // Until the stored sign-in has been read, "signed out" says nothing.
        profile: ProfileView {
            name: engine.profile.name.clone(),
            rev: engine.profile.updated_at,
            ask: app.auth_loaded.load(Ordering::SeqCst) && engine.asks_name(account.is_some() && !expired),
        },
        currency: crate::library::setting(&merged, "currency"),
        time_format: crate::library::setting(&merged, "timeFormat"),
        timer: engine.timer(),
        sync: SyncView {
            configured: app.auth.configured(),
            account,
            phase,
            last_sync_at: engine.cursor.last_sync_at,
            pending: engine.pending_count(),
            error: status.error.filter(|_| phase == "error" || phase == "offline"),
            missing: engine.missing(),
        },
        #[cfg(desktop)]
        settings: Settings { autostart: autostart::enabled(), ..engine.settings.clone() },
        #[cfg(mobile)]
        settings: engine.settings.clone(),
        ask_note: engine.ask_note.clone(),
        // No keys on the phone: the times in the file are shown, none are looked for.
        #[cfg(mobile)]
        beat: BeatView { ready: false, busy: false, done: 0, total: 0, found: 0, error: None },
        #[cfg(desktop)]
        beat: {
            let search = app.beat.lock().unwrap();
            BeatView { ready: app.igdb.ready(), busy: search.busy, done: search.done, total: search.total, found: search.found, error: search.error }
        },
    }
}

/// Tells the page and the tray that something changed, and looks for new games without times to beat.
pub(crate) fn changed(handle: &AppHandle) {
    refresh(handle);
    #[cfg(desktop)]
    search_times(handle, false);
}

pub(crate) fn refresh(handle: &AppHandle) {
    let app = handle.state::<App>();
    if handle.get_webview_window("main").is_some() {
        let _ = handle.emit("state", &state_view(handle));
    } else {
        // Earned with no window: dated now, and announced when there is one.
        let mut engine = app.engine.lock().unwrap();
        let merged = engine.merged();
        engine.achievements(&merged);
        #[cfg(desktop)]
        if app.discord.is_some() {
            presence(&app, &engine, &merged, engine.streak(&merged).current, false);
        }
    }
    #[cfg(desktop)]
    update_tray(handle);
    #[cfg(mobile)]
    phone::show_timer(handle);
}

// ───────────────────────── texts of the tray and of system notifications ─────────────────────────

#[cfg(desktop)]
struct Texts {
    stop: &'static str,
    open: &'static str,
    support: &'static str,
    exit: &'static str,
    saved: &'static str,
    not_detected: &'static str,
    resumed: &'static str,
    kept: &'static str,
    hour: &'static str,
    minute: &'static str,
    point: &'static str,
}

#[cfg(desktop)]
fn texts(language: &str) -> Texts {
    match language {
        "ru" => Texts {
            stop: "Остановить таймер",
            open: "Открыть",
            support: "Поддержать автора ♥",
            exit: "Выход",
            saved: "Сессия сохранена",
            not_detected: "Игра не найдена, таймер идёт",
            resumed: "Игра снова запущена, новый таймер",
            kept: "Игра не удалена, на сайте в ней есть новые сессии",
            hour: "ч",
            point: ",",
            minute: "мин",
        },
        "uk" => Texts {
            stop: "Зупинити таймер",
            open: "Відкрити",
            support: "Підтримати автора ♥",
            exit: "Вихід",
            saved: "Сесію збережено",
            not_detected: "Гру не знайдено, таймер триває",
            resumed: "Гру знову запущено, новий таймер",
            kept: "Гру не видалено, на сайті в ній є нові сесії",
            hour: "год",
            point: ",",
            minute: "хв",
        },
        _ => Texts {
            stop: "Stop timer",
            open: "Open",
            support: "Support the author ♥",
            exit: "Exit",
            saved: "Session saved",
            not_detected: "Game not detected, the timer keeps running",
            resumed: "Game is running again, new timer",
            kept: "Game not deleted, the site has new sessions of it",
            hour: "h",
            point: ".",
            minute: "min",
        },
    }
}

#[cfg(desktop)]
fn duration_text(minutes: i64, hm: bool, t: &Texts) -> String {
    match (minutes / 60, minutes % 60) {
        (0, _) => format!("{minutes} {}", t.minute),
        (h, 0) if hm => format!("{h} {}", t.hour),
        (h, m) if hm => format!("{h} {} {m} {}", t.hour, t.minute),
        _ => {
            let tenths = (minutes as f64 / 6.0).round() / 10.0;
            format!("{} {}", tenths.to_string().replace('.', t.point), t.hour)
        }
    }
}

#[cfg(desktop)]
fn system_notice(handle: &AppHandle, notice: &Notice) {
    let app = handle.state::<App>();
    let visible = handle.get_webview_window("main").is_some_and(|w| !w.is_minimized().unwrap_or(false));
    if !visible {
        let (t, hm) = {
            let engine = app.engine.lock().unwrap();
            (texts(&engine.settings.language), crate::library::setting(&engine.merged(), "timeFormat") == "hm")
        };
        let title = notice.params.get("title").and_then(|v| v.as_str()).unwrap_or_default();
        let body = match notice.code {
            "session_saved" => {
                let minutes = (notice.params["hours"].as_f64().unwrap_or(0.0) * 60.0).round() as i64;
                let xp = notice.params["xp"].as_u64().unwrap_or(0);
                Some(format!("{}: {title}, {} · +{xp} XP", t.saved, duration_text(minutes, hm, &t)))
            }
            "not_detected" => Some(format!("{}: {title}", t.not_detected)),
            "resumed" => Some(format!("{}: {title}", t.resumed)),
            "delete_kept" => Some(format!("{}: {title}", t.kept)),
            _ => None,
        };
        if let Some(body) = body {
            let _ = handle.notification().builder().title("Chronex Launcher").body(body).show();
        }
    }
}

/// Shows a notice in the page; without a window as a system notification, and in the page when it is back.
pub(crate) fn notify(handle: &AppHandle, notice: Notice) {
    // On the phone the timer has a notification of its own; the rest is told in the page.
    #[cfg(desktop)]
    system_notice(handle, &notice);
    if handle.get_webview_window("main").is_some() {
        let _ = handle.emit("notice", notice);
    } else {
        handle.state::<App>().queued.lock().unwrap().push(notice);
    }
}

// ───────────────────────── window ─────────────────────────

#[cfg(desktop)]
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Bounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

#[cfg(desktop)]
fn bounds_file() -> std::path::PathBuf {
    data::data_dir().join("window.json")
}

#[cfg(desktop)]
fn save_bounds(window: &WebviewWindow) {
    if window.is_minimized().unwrap_or(true) {
        return;
    }
    let mut bounds: Bounds = data::read_json(&bounds_file()).ok().flatten().unwrap_or_default();
    bounds.maximized = window.is_maximized().unwrap_or(false);
    if !bounds.maximized {
        let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else { return };
        (bounds.x, bounds.y, bounds.width, bounds.height) = (position.x, position.y, size.width, size.height);
    }
    let _ = data::write_json(&bounds_file(), &bounds);
}

/// The game whose timer runs.
fn timed_game(handle: &AppHandle) -> Option<String> {
    handle.state::<App>().engine.lock().unwrap().watcher.timer.as_ref().map(|t| t.game_id.clone())
}

/// The address of a game's page. Ids come from the backup file, so they are escaped.
fn game_page(id: &str) -> String {
    let id: String = id.bytes().map(|b| if b.is_ascii_alphanumeric() || b == b'-' || b == b'_' { char::from(b).to_string() } else { format!("%{b:02X}") }).collect();
    format!("index.html#game?game={id}")
}

#[cfg(desktop)]
fn placed<'a>(handle: &AppHandle, builder: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>, focus: bool) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let mut builder = builder.focused(focus);
    if std::env::var_os("CHRONEX_LAUNCHER_DATA_DIR").is_some() {
        builder = builder.data_directory(data::data_dir().join("webview"));
        builder = builder.focused(false); // a test run never takes the keyboard from the person at the screen
    }
    if let Some(b) = data::read_json::<Bounds>(&bounds_file()).ok().flatten() {
        // Only where the title bar is still on a connected display.
        let on_screen = handle.available_monitors().unwrap_or_default().into_iter().find(|m| {
            let (p, s) = (m.position(), m.size());
            b.x < p.x + s.width as i32 - 40 && b.x + b.width as i32 > p.x + 40 && b.y >= p.y - 10 && b.y < p.y + s.height as i32 - 40
        });
        if let Some(monitor) = on_screen.filter(|_| b.width > 0 && b.height > 0) {
            let scale = monitor.scale_factor();
            builder = builder
                .position(f64::from(b.x) / scale, f64::from(b.y) / scale)
                .inner_size(f64::from(b.width) / scale, f64::from(b.height) / scale);
        }
        builder = builder.maximized(b.maximized);
    }
    builder
}

/// Creates the window (it is destroyed, not hidden, so that nothing of the web view stays in memory),
/// on the page of `game` if one is given.
/// Not to be called on the main thread: creating a window there deadlocks on Windows.
fn create_window(handle: &AppHandle, focus: bool, game: Option<&str>) {
    update::check_if_stale(handle);
    let Some(mut config) = handle.config().app.windows.first().cloned() else { return };
    if let Some(game) = game {
        config.url = WebviewUrl::App(game_page(game).into());
    }
    let Ok(mut builder) = WebviewWindowBuilder::from_config(handle, &config) else { return };
    #[cfg(desktop)]
    {
        builder = placed(handle, builder, focus);
    }
    #[cfg(mobile)]
    let _ = focus;
    let settings = handle.state::<App>().engine.lock().unwrap().settings.clone();
    let (theme, [r, g, b]) = (settings.theme.clone(), settings.background());
    // The colours of the theme from the first paint on; `theme` is one of the known names.
    #[cfg(desktop)]
    {
        builder = builder.background_color(Color(r, g, b, 255));
    }
    #[cfg(mobile)]
    phone::set_background([r, g, b]);
    builder = builder.initialization_script(format!(
        "(()=>{{const set=()=>document.documentElement&&(document.documentElement.dataset.theme='{theme}',true);\
         if(!set())new MutationObserver((_,o)=>set()&&o.disconnect()).observe(document,{{childList:true}})}})()"
    ));
    let _ = builder.build(); // an error: the window is already there
}

#[cfg(desktop)]
fn open_window(handle: &AppHandle) {
    let handle = handle.clone();
    std::thread::spawn(move || match handle.get_webview_window("main") {
        Some(window) => {
            update::check_if_stale(&handle);
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
        None => create_window(&handle, true, timed_game(&handle).as_deref()),
    });
}

#[cfg(desktop)]
/// Back after the game, without taking the focus from whatever is in front now.
fn bring_back(handle: &AppHandle, game: Option<&str>) {
    match handle.get_webview_window("main") {
        Some(window) if window.is_minimized().unwrap_or(false) => {
            #[cfg(windows)]
            if let Ok(hwnd) = window.hwnd() {
                use windows::Win32::UI::WindowsAndMessaging::{ShowWindowAsync, SW_SHOWNOACTIVATE};
                let _ = unsafe { ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE) };
            }
            #[cfg(not(windows))]
            let _ = window.unminimize();
        }
        Some(_) => {}
        None => create_window(handle, false, game),
    }
}

#[cfg(desktop)]
fn put_away(handle: &AppHandle) {
    let app = handle.state::<App>();
    app.put_away.store(false, Ordering::SeqCst); // only what is put away now is brought back
    let mode = {
        let engine = app.engine.lock().unwrap();
        if !engine.settings.hide_on_play {
            return;
        }
        // A timer stopped by hand needs the window: nothing would bring a destroyed one back.
        match engine.settings.when_playing.as_str() {
            "tray" if !engine.watcher.watching() => "minimize".to_string(),
            mode => mode.to_string(),
        }
    };
    let Some(window) = handle.get_webview_window("main") else { return };
    match mode.as_str() {
        "tray" => {
            save_bounds(&window);
            let _ = window.destroy();
        }
        "minimize" => {
            let _ = window.minimize();
        }
        _ => return,
    }
    app.put_away.store(true, Ordering::SeqCst);
}

#[cfg(desktop)]
/// What must be on disk before the program ends.
pub(crate) fn before_exit(handle: &AppHandle) {
    if let Some(window) = handle.get_webview_window("main") {
        save_bounds(&window);
    }
    // A running timer is in watch.json and goes on at the next start.
    handle.state::<App>().engine.lock().unwrap().watcher.save();
    if let Some(discord) = &handle.state::<App>().discord {
        discord.close(Duration::from_millis(500));
    }
}

#[cfg(desktop)]
pub(crate) fn quit(handle: &AppHandle) {
    before_exit(handle);
    handle.exit(0);
}

#[cfg(desktop)]
/// A game or a timer is on: not the time to close the launcher for an update.
pub(crate) fn playing(handle: &AppHandle) -> bool {
    let app = handle.state::<App>();
    let engine = app.engine.lock().unwrap();
    engine.watcher.timer.is_some() || engine.watcher.lingering()
}

#[cfg(desktop)]
pub(crate) fn restore_tray(handle: &AppHandle) {
    if handle.tray_by_id("main").is_none() {
        handle.state::<App>().tray.lock().unwrap().0.clear(); // the menu is built anew
        let _ = build_tray(handle);
    }
}

// ───────────────────────── tray ─────────────────────────

#[cfg(desktop)]
fn update_tray(handle: &AppHandle) {
    let app = handle.state::<App>();
    let (language, timer) = {
        let engine = app.engine.lock().unwrap();
        let timer = engine.watcher.timer.as_ref().map(|t| {
            let title = crate::library::str_of(&t.game, "title").to_string();
            (title, (now_ms() - t.started_at).max(0) / 1000)
        });
        (engine.settings.language.clone(), timer)
    };
    let Some(tray) = handle.tray_by_id("main") else { return };
    let t = texts(&language);
    let line = timer.as_ref().map(|(title, s)| format!("{title}  {}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60));
    let signature = format!("{language}|{}", timer.as_ref().map_or("", |(title, _)| title.as_str()));
    let mut built = app.tray.lock().unwrap();
    if built.0 == signature {
        if let (Some(item), Some(line)) = (&built.1, &line) {
            let _ = item.set_text(line.replace('&', "&&"));
        }
    } else {
        let item = |id: &str, text: &str| MenuItem::with_id(handle, id, text, true, None::<&str>);
        let running = line.as_ref().and_then(|l| MenuItem::with_id(handle, "running", l.replace('&', "&&"), false, None::<&str>).ok());
        let menu = (|| {
            let menu = Menu::new(handle)?;
            if let Some(running) = &running {
                menu.append(running)?;
                menu.append(&item("stop", t.stop)?)?;
                menu.append(&PredefinedMenuItem::separator(handle)?)?;
            }
            menu.append(&item("open", t.open)?)?;
            menu.append(&item("support", t.support)?)?;
            menu.append(&item("exit", t.exit)?)?;
            tauri::Result::Ok(menu)
        })();
        if let Ok(menu) = menu {
            let _ = tray.set_menu(Some(menu));
            *built = (signature, running);
        }
    }
    let _ = tray.set_tooltip(Some(line.as_deref().unwrap_or("Chronex Launcher")));
}

#[cfg(desktop)]
/// The picture drawn for the size the tray shows: a large one scaled down is blurred.
fn tray_icon() -> tauri::image::Image<'static> {
    #[cfg(windows)]
    let size = {
        use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSMICON};
        unsafe { GetSystemMetrics(SM_CXSMICON) }
    };
    #[cfg(not(windows))]
    let size = 32;
    match size {
        ..=16 => tauri::include_image!("icons/tray-16.png"),
        17..=20 => tauri::include_image!("icons/tray-20.png"),
        21..=24 => tauri::include_image!("icons/tray-24.png"),
        _ => tauri::include_image!("icons/tray-32.png"),
    }
}

#[cfg(desktop)]
fn build_tray(handle: &AppHandle) -> tauri::Result<()> {
    let mut tray = TrayIconBuilder::with_id("main")
        .show_menu_on_left_click(false)
        .on_menu_event(|handle, event| match event.id().as_ref() {
            "stop" => {
                let handle = handle.clone();
                std::thread::spawn(move || {
                    let result = handle.state::<App>().engine.lock().unwrap().stop_timer();
                    if let Ok(Some(notice)) = result {
                        notify(&handle, notice);
                    }
                    changed(&handle);
                });
            }
            "open" => open_window(handle),
            "support" => {
                let _ = launch::open(SUPPORT_URL);
            }
            "exit" => quit(handle),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                open_window(tray.app_handle());
            }
        });
    tray = tray.icon(tray_icon());
    tray.build(handle)?;
    update_tray(handle);
    Ok(())
}

// ───────────────────────── sync ─────────────────────────

/// One sync with Drive. `wait` waits for a running one; the others leave it to it.
/// `manual`: the user asked, so a file that vanished from Drive is created again.
async fn run_sync(handle: &AppHandle, wait: bool, manual: bool) -> Result<(), &'static str> {
    let app = handle.state::<App>();
    let _guard = if wait {
        app.sync_lock.lock().await
    } else {
        match app.sync_lock.try_lock() {
            Ok(guard) => guard,
            Err(_) => {
                app.status.lock().unwrap().next_at = Some(now_ms() + SYNC_AFTER_CHANGE_MS);
                return Ok(());
            }
        }
    };
    {
        let mut status = app.status.lock().unwrap();
        status.last_attempt = now_ms();
        status.next_at = None;
    }
    let (Some(account), false) = app.auth.account() else { return Ok(()) };
    if !app.auth.configured() {
        return Ok(());
    }
    app.status.lock().unwrap().syncing = true;
    changed(handle);
    let result = sync_once(&app, &account, manual).await;
    let news = std::mem::take(&mut app.engine.lock().unwrap().notices);
    for notice in news {
        notify(handle, notice);
    }
    let (last, error, outcome) = match &result {
        Ok(_) => ("idle", None, Ok(())),
        Err(SyncError::Offline) => ("offline", Some("network"), Err("failed")),
        Err(SyncError::Newer) => ("error", Some("newer"), Err("failed")),
        Err(SyncError::Invalid) => ("error", Some("invalid"), Err("failed")),
        Err(SyncError::Gone) => ("error", Some("gone"), Err("failed")),
        Err(_) => ("error", Some("http"), Err("failed")),
    };
    let first_failure = {
        let mut status = app.status.lock().unwrap();
        let first = last == "error" && status.error != error;
        (status.syncing, status.last, status.error) = (false, Some(last), error);
        if last != "offline" {
            status.retries = 0;
        } else if status.retries < OFFLINE_RETRIES {
            status.retries += 1;
            status.next_at = Some(now_ms() + OFFLINE_RETRY_MS);
        }
        first
    };
    if first_failure && !app.auth.account().1 {
        notify(handle, Notice::new("sync_failed", serde_json::json!({})));
    }
    if result.is_ok_and(|r| r.replaced) {
        notify(handle, Notice::new("library_replaced", serde_json::json!({})));
    }
    changed(handle);
    outcome
}

async fn sync_once(app: &App, account: &Account, manual: bool) -> Result<sync::Report, SyncError> {
    let token = |e| match e {
        TokenError::Offline => SyncError::Offline,
        _ => SyncError::Failed("sign-in".into()),
    };
    let access = app.auth.access_token(false).await.map_err(token)?;
    app.engine.lock().unwrap().use_account(&account.email).map_err(|e| SyncError::Failed(e.to_string()))?;
    match sync::sync(&app.engine, &app.drive, &access, manual).await {
        Err(SyncError::Unauthorized) => {
            let access = app.auth.access_token(true).await.map_err(token)?;
            sync::sync(&app.engine, &app.drive, &access, manual).await
        }
        result => result,
    }
}

fn spawn_sync(handle: &AppHandle) {
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        let _ = run_sync(&handle, false, false).await;
    });
}

// ───────────────────────── time to beat ─────────────────────────

#[cfg(desktop)]
/// How many games are asked about before the progress is shown and kept.
const BEAT_BATCH: usize = 50;
#[cfg(desktop)]
const BEAT_RETRY_MS: i64 = 10 * 60_000;

#[cfg(desktop)]
/// Searches in the background, unless one does already. `asked`: the user wants every game without data.
fn search_times(handle: &AppHandle, asked: bool) {
    let app = handle.state::<App>();
    if !app.igdb.ready() {
        return;
    }
    {
        let mut search = app.beat.lock().unwrap();
        search.stopped &= !asked;
        if search.busy || (!asked && (search.stopped || now_ms() < search.retry_at)) {
            return;
        }
        (search.busy, search.stopped, search.error) = (true, false, None);
        (search.done, search.total, search.found) = (0, 0, 0);
    }
    let handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        let app = handle.state::<App>();
        let mut all = asked;
        let mut shown = false;
        let error = loop {
            let (due, generation) = {
                let engine = app.engine.lock().unwrap();
                // Not while a game is played.
                let due = if engine.busy() { Vec::new() } else { engine.beat_due(all) };
                (due, engine.generation)
            };
            all = false;
            if due.is_empty() {
                break None;
            }
            app.beat.lock().unwrap().total += due.len();
            shown = true;
            let mut failed = None;
            for batch in due.chunks(BEAT_BATCH) {
                refresh(&handle);
                // One lock at a time: `state_view` takes the engine first.
                let stopped = app.beat.lock().unwrap().stopped;
                if stopped || app.engine.lock().unwrap().busy() {
                    break;
                }
                match app.igdb.lookup(batch).await {
                    Err(code) => failed = Some(code),
                    Ok(found) => {
                        let hits = found.iter().filter(|(_, t)| t.is_some()).count();
                        let mut engine = app.engine.lock().unwrap();
                        if engine.generation != generation {
                            break; // another library meanwhile
                        }
                        failed = engine.beat_store(found, false).err();
                        let mut search = app.beat.lock().unwrap();
                        search.done += batch.len();
                        search.found += hits;
                    }
                }
                if failed.is_some() {
                    break;
                }
            }
            let search = app.beat.lock().unwrap();
            if failed.is_some() || search.stopped || search.done < search.total {
                break failed;
            }
        };
        let found = {
            let mut search = app.beat.lock().unwrap();
            (search.busy, search.error) = (false, error);
            if error.is_some() {
                search.retry_at = now_ms() + BEAT_RETRY_MS;
            }
            search.found
        };
        if found > 0 {
            app.engine.lock().unwrap().beat_finish();
        }
        if shown {
            refresh(&handle);
        }
    });
}

#[cfg(desktop)]
#[tauri::command]
async fn igdb_account(app: State<'_, App>) -> CmdResult<IgdbAccount> {
    Ok(app.igdb.account().await)
}

#[cfg(desktop)]
#[tauri::command]
async fn igdb_save(handle: AppHandle, app: State<'_, App>, client_id: String, secret: Option<String>) -> CmdResult {
    app.igdb.save(&client_id, secret.as_deref()).await?;
    {
        let mut search = app.beat.lock().unwrap();
        (search.stopped, search.retry_at, search.error) = (false, 0, None);
    }
    changed(&handle);
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn igdb_forget(handle: AppHandle, app: State<'_, App>) -> CmdResult {
    app.igdb.forget().await;
    app.beat.lock().unwrap().stopped = true;
    refresh(&handle);
    Ok(())
}

#[cfg(desktop)]
/// One game, asked again by the user.
#[tauri::command]
async fn beat_find(handle: AppHandle, app: State<'_, App>, game_id: String) -> CmdResult {
    let wanted = app.engine.lock().unwrap().beat_wanted(&game_id).ok_or("failed")?;
    let found = app.igdb.lookup(&[wanted]).await?;
    with(&handle, |e| {
        e.beat_store(found, false)?;
        e.beat_finish();
        Ok(())
    })
}

#[cfg(desktop)]
#[tauri::command]
async fn beat_find_all(handle: AppHandle) -> CmdResult {
    search_times(&handle, true);
    refresh(&handle);
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn beat_stop(handle: AppHandle, app: State<'_, App>) -> CmdResult {
    app.beat.lock().unwrap().stopped = true;
    refresh(&handle);
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn beat_search(app: State<'_, App>, query: String) -> CmdResult<Vec<Times>> {
    app.igdb.search(&query).await
}

#[cfg(desktop)]
#[tauri::command]
async fn beat_choose(handle: AppHandle, app: State<'_, App>, game_id: String, igdb_id: Option<u64>) -> CmdResult {
    let times = match igdb_id {
        Some(id) => app.igdb.by_id(id).await?,
        None => None,
    };
    with(&handle, |e| {
        e.beat_wanted(&game_id).ok_or("failed")?;
        e.beat_store(vec![(game_id.clone(), times)], true)?;
        e.beat_finish();
        Ok(())
    })
}

#[cfg(desktop)]
#[tauri::command]
async fn open_igdb_help() -> CmdResult {
    launch::open(IGDB_KEYS_URL)
}

/// The source of a game's times: IGDB's own search for the name it gave.
#[tauri::command]
async fn open_igdb(app: State<'_, App>, game_id: String) -> CmdResult {
    let beat = app.engine.lock().unwrap().beat_of(&game_id).ok_or("failed")?;
    let url = reqwest::Url::parse_with_params(IGDB_SEARCH_URL, [("type", "1"), ("q", &beat.times.name)]).map_err(|_| "failed")?;
    launch::open(url.as_str())
}

// ───────────────────────── once a second ─────────────────────────

fn heartbeat(handle: AppHandle) {
    let mut today = crate::library::midnight(now_ms());
    loop {
        std::thread::sleep(Duration::from_millis(watch::POLL_MS as u64));
        let app = handle.state::<App>();
        let (notices, before, after, watching, lingering, game) = {
            let mut engine = app.engine.lock().unwrap();
            let key = |t: Option<TimerView>| t.map(|t| (t.started_at, t.watching, t.phase));
            let before = key(engine.timer());
            let game = engine.watcher.timer.as_ref().map(|t| t.game_id.clone());
            let notices = engine.tick();
            let after = key(engine.timer());
            (notices, before, after, engine.watcher.watching(), engine.watcher.lingering(), game)
        };
        #[cfg(desktop)]
        let closed = before.is_some() && after.is_none();
        #[cfg(desktop)]
        let lost = notices.iter().any(|n| n.code == "not_detected");
        let had_news = !notices.is_empty();
        // Before a window is made again: a page that is still loading would miss the notice.
        for notice in notices {
            notify(&handle, notice);
        }
        #[cfg(desktop)]
        if closed && app.put_away.swap(false, Ordering::SeqCst) && !app.quit_after_game.load(Ordering::SeqCst) {
            bring_back(&handle, game.as_deref());
        }
        // Not found: the timer goes on, so the user has to see it.
        #[cfg(desktop)]
        if lost && (app.put_away.swap(false, Ordering::SeqCst) || app.quit_after_game.swap(false, Ordering::SeqCst)) {
            bring_back(&handle, game.as_deref());
        }
        // A new day changes the streak and the month.
        let new_day = std::mem::replace(&mut today, crate::library::midnight(now_ms())) != today;
        if had_news || new_day || before != after {
            changed(&handle);
        } else if after.is_some() {
            #[cfg(desktop)]
            update_tray(&handle);
        }
        #[cfg(mobile)]
        let _ = (watching, lingering, game);
        #[cfg(desktop)]
        if app.quit_after_game.load(Ordering::SeqCst) && !watching && !lingering {
            app.quit_after_game.store(false, Ordering::SeqCst);
            if handle.get_webview_window("main").is_none() {
                let handle = handle.clone();
                tauri::async_runtime::spawn(async move {
                    // The session is in ops.json either way; try to send it before leaving.
                    let _ = tokio::time::timeout(Duration::from_secs(30), run_sync(&handle, true, false)).await;
                    quit(&handle);
                });
            }
        }
        let due = {
            let dirty = std::mem::take(&mut app.engine.lock().unwrap().dirty);
            let mut status = app.status.lock().unwrap();
            let now = now_ms();
            if dirty {
                status.next_at = Some(now + SYNC_AFTER_CHANGE_MS);
            }
            status.next_at.is_some_and(|at| at <= now) || now - status.last_attempt >= SYNC_EVERY_MS
        };
        if due {
            {
                let mut status = app.status.lock().unwrap();
                (status.next_at, status.last_attempt) = (None, now_ms());
            }
            spawn_sync(&handle);
        }
    }
}

// ───────────────────────── commands ─────────────────────────

type CmdResult<T = ()> = Result<T, &'static str>;

/// Runs a change of the engine and tells the page about it (also after a refusal: something may have changed).
fn with<T>(handle: &AppHandle, f: impl FnOnce(&mut Engine) -> T) -> T {
    let out = f(&mut handle.state::<App>().engine.lock().unwrap());
    changed(handle);
    out
}

#[tauri::command]
async fn get_state(handle: AppHandle, app: State<'_, App>) -> CmdResult<StateView> {
    let mut view = state_view(&handle);
    view.updated_from = update::updated_from(&handle);
    let queued = std::mem::take(&mut *app.queued.lock().unwrap());
    if !queued.is_empty() {
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(500)).await; // the page is listening by then
            for notice in queued {
                let _ = handle.emit("notice", notice);
            }
        });
    }
    Ok(view)
}

#[tauri::command]
async fn game_sessions(app: State<'_, App>, game_id: String) -> CmdResult<Vec<SessionView>> {
    Ok(app.engine.lock().unwrap().game_sessions(&game_id))
}

#[tauri::command]
async fn all_sessions(app: State<'_, App>) -> CmdResult<Vec<SessionView>> {
    Ok(app.engine.lock().unwrap().all_sessions())
}

/// The phone's own document picker; what was chosen arrives as a copy in the cache.
#[cfg(mobile)]
async fn choose(_: &AppHandle, _: &'static str, _: &'static [&'static str]) -> Option<std::path::PathBuf> {
    tauri::async_runtime::spawn_blocking(phone::open_backup).await.ok().flatten()
}

/// The system dialog, away from the async workers.
#[cfg(desktop)]
async fn choose(handle: &AppHandle, name: &'static str, extensions: &'static [&'static str]) -> Option<std::path::PathBuf> {
    #[cfg(windows)]
    {
        let owner = handle.get_webview_window("main").and_then(|w| w.hwnd().ok()).map_or(0, |h| h.0 as isize);
        let pattern = extensions.iter().map(|e| format!("*.{e}")).collect::<Vec<_>>().join(";");
        tauri::async_runtime::spawn_blocking(move || launch::pick_file(owner, name, &pattern)).await.ok().flatten()
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_dialog::DialogExt;
        let handle = handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let mut dialog = handle.dialog().file();
            if let Some(window) = handle.get_webview_window("main") {
                dialog = dialog.set_parent(&window);
            }
            // Linux binaries often have no extension: a launch file is not filtered.
            if !extensions.is_empty() {
                dialog = dialog.add_filter(name, extensions);
            }
            dialog.blocking_pick_file().and_then(|f| f.into_path().ok())
        })
        .await
        .ok()
        .flatten()
    }
}

#[cfg(desktop)]
#[tauri::command]
async fn pick_file(handle: AppHandle, app: State<'_, App>) -> CmdResult<Option<Picked>> {
    let extensions: &[&str] = if cfg!(windows) { &crate::folder::WIN_EXTENSIONS } else { &[] };
    let Some(path) = choose(&handle, "Games and shortcuts", extensions).await else { return Ok(None) };
    app.engine.lock().unwrap().pick(path, &Env::system()).map(Some)
}

#[cfg(desktop)]
/// The folder the user names in the system dialog. A test run may name it in `scan-pick.txt` of its data folder.
async fn choose_folder(handle: &AppHandle) -> Option<std::path::PathBuf> {
    if std::env::var_os("CHRONEX_LAUNCHER_DATA_DIR").is_some() {
        if let Ok(path) = std::fs::read_to_string(data::data_dir().join("scan-pick.txt")) {
            return Some(path.trim()).filter(|p| !p.is_empty()).map(Into::into);
        }
    }
    #[cfg(windows)]
    {
        let owner = handle.get_webview_window("main").and_then(|w| w.hwnd().ok()).map_or(0, |h| h.0 as isize);
        tauri::async_runtime::spawn_blocking(move || launch::pick_folder(owner)).await.ok().flatten()
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_dialog::DialogExt;
        let handle = handle.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let mut dialog = handle.dialog().file();
            if let Some(window) = handle.get_webview_window("main") {
                dialog = dialog.set_parent(&window);
            }
            dialog.blocking_pick_folder().and_then(|f| f.into_path().ok())
        })
        .await
        .ok()
        .flatten()
    }
}

#[cfg(desktop)]
#[tauri::command]
async fn add_scan_folder(handle: AppHandle) -> CmdResult<bool> {
    let Some(path) = choose_folder(&handle).await else { return Ok(false) };
    with(&handle, |e| e.add_scan_folder(path))?;
    Ok(true)
}

#[cfg(desktop)]
#[tauri::command]
async fn remove_scan_folder(handle: AppHandle, path: String) -> CmdResult {
    with(&handle, |e| e.remove_scan_folder(&path))
}

#[cfg(desktop)]
/// Looks through the folders on a thread of its own, without holding the engine; quitting does not wait for it.
#[tauri::command]
async fn scan(handle: AppHandle, app: State<'_, App>) -> CmdResult<Scan> {
    let roots: Vec<std::path::PathBuf> = app.engine.lock().unwrap().settings.scan_folders.iter().map(Into::into).collect();
    if roots.is_empty() {
        return Err("no_folders");
    }
    let stop = Arc::new(AtomicBool::new(false));
    {
        let mut running = app.scan.lock().unwrap();
        if running.is_some() {
            return Err("busy");
        }
        *running = Some(stop.clone());
    }
    let (send, done) = tokio::sync::oneshot::channel();
    let worker = handle.clone();
    std::thread::spawn(move || {
        let bindings = || worker.state::<App>().engine.lock().unwrap().bound_files();
        let own = std::env::current_exe().ok();
        let _ = send.send(crate::scan::run(&roots, bindings, own.as_deref(), &Env::system(), &stop));
    });
    let outcome = done.await;
    *app.scan.lock().unwrap() = None;
    let outcome = outcome.map_err(|_| "failed")?.ok_or("stopped")?;
    Ok(app.engine.lock().unwrap().keep_scan(outcome, &Env::system()))
}

#[cfg(desktop)]
#[tauri::command]
async fn stop_scan(app: State<'_, App>) -> CmdResult {
    if let Some(stop) = app.scan.lock().unwrap().as_ref() {
        stop.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn bind_file(handle: AppHandle, game_id: String, token: String, via_steam: bool) -> CmdResult {
    with(&handle, |e| e.bind_file(&game_id, &token, via_steam))
}

#[cfg(desktop)]
#[tauri::command]
async fn set_via_steam(handle: AppHandle, game_id: String, via_steam: bool) -> CmdResult {
    with(&handle, |e| e.set_via_steam(&game_id, via_steam))
}

#[cfg(desktop)]
#[tauri::command]
async fn unbind_file(handle: AppHandle, game_id: String) -> CmdResult {
    with(&handle, |e| e.unbind_file(&game_id))
}

#[tauri::command]
async fn add_game(handle: AppHandle, title: String, token: Option<String>, via_steam: bool, steam_app_id: Option<String>, cover_url: Option<String>) -> CmdResult<String> {
    with(&handle, |e| e.add_game(&title, token.as_deref(), via_steam, steam_app_id.as_deref(), cover_url.as_deref()))
}

#[tauri::command]
async fn dashboard(app: State<'_, App>) -> CmdResult<Dashboard> {
    Ok(app.engine.lock().unwrap().dashboard())
}

#[tauri::command]
async fn profile_stats(app: State<'_, App>) -> CmdResult<crate::profile::Stats> {
    Ok(app.engine.lock().unwrap().profile_stats())
}

#[tauri::command]
async fn profile_get(app: State<'_, App>) -> CmdResult<Profile> {
    Ok(app.engine.lock().unwrap().profile.clone())
}

#[tauri::command]
async fn profile_save(handle: AppHandle, name: String, avatar: String, banner: String) -> CmdResult {
    with(&handle, |e| e.save_profile(&name, avatar, banner))
}

#[tauri::command]
async fn profile_answer(handle: AppHandle, name: Option<String>) -> CmdResult {
    with(&handle, |e| e.answer_name(name.as_deref()))
}

#[tauri::command]
async fn day_games(app: State<'_, App>, day: i64) -> CmdResult<Vec<GameHours>> {
    Ok(app.engine.lock().unwrap().day_games(day))
}

#[tauri::command]
async fn edit_game(handle: AppHandle, game_id: String, patch: Patch) -> CmdResult {
    with(&handle, |e| e.edit_game(&game_id, patch))
}

#[tauri::command]
async fn game_detail(app: State<'_, App>, game_id: String) -> CmdResult<GameDetail> {
    app.engine.lock().unwrap().game_detail(&game_id)
}

#[tauri::command]
async fn set_note(handle: AppHandle, session_id: String, text: String) -> CmdResult {
    with(&handle, |e| e.set_note(&session_id, &text))
}

#[tauri::command]
async fn note_asked(handle: AppHandle) -> CmdResult {
    with(&handle, |e| {
        e.ask_note = None;
        Ok(())
    })
}

#[tauri::command]
async fn game_stats(app: State<'_, App>, game_id: String) -> CmdResult<GameStats> {
    Ok(app.engine.lock().unwrap().game_stats(&game_id))
}

#[tauri::command]
async fn recap_years(app: State<'_, App>) -> CmdResult<Vec<RecapYear>> {
    Ok(app.engine.lock().unwrap().recap_years())
}

#[tauri::command]
async fn recap(app: State<'_, App>, year: i32) -> CmdResult<Recap> {
    Ok(app.engine.lock().unwrap().recap(year))
}

#[tauri::command]
async fn cover_image(app: State<'_, App>, game_id: String) -> CmdResult<Option<String>> {
    let url = recap::cover_of(&app.engine.lock().unwrap().merged(), &game_id);
    Ok(match url {
        Some(url) => recap::cover_data(&url).await,
        None => None,
    })
}

#[tauri::command]
async fn set_status(handle: AppHandle, game_id: String, status: String) -> CmdResult {
    with(&handle, |e| e.set_status(&game_id, &status))
}

#[tauri::command]
async fn delete_session(handle: AppHandle, session_id: String) -> CmdResult {
    with(&handle, |e| e.delete_session(&session_id))
}

#[tauri::command]
async fn delete_game(handle: AppHandle, game_id: String) -> CmdResult {
    with(&handle, |e| e.delete_game(&game_id))
}

#[tauri::command]
async fn achievements(app: State<'_, App>) -> CmdResult<Vec<Achievement>> {
    let mut engine = app.engine.lock().unwrap();
    let merged = engine.merged();
    Ok(engine.achievements(&merged))
}

#[tauri::command]
async fn achievements_seen(handle: AppHandle, ids: Vec<String>) -> CmdResult {
    with(&handle, |e| e.achievements_seen(&ids));
    Ok(())
}

#[tauri::command]
async fn level_seen(handle: AppHandle) -> CmdResult {
    with(&handle, Engine::level_seen);
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn play(handle: AppHandle, game_id: String) -> CmdResult {
    let plan = with(&handle, |e| e.prepare_play(&game_id, &Env::system()))?;
    let launched = tauri::async_runtime::spawn_blocking(move || launch::run(&plan)).await.unwrap_or(Err("failed"));
    with(&handle, |e| e.finish_play(&game_id, launched))?;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(300)).await; // let the page get its answer
        put_away(&handle);
    });
    Ok(())
}

#[tauri::command]
async fn start_timer(handle: AppHandle, game_id: String) -> CmdResult {
    with(&handle, |e| e.start_timer(&game_id))?;
    // A manual timer only minimizes the window, whatever the setting (`put_away` sees nothing is watched).
    #[cfg(desktop)]
    put_away(&handle);
    Ok(())
}

#[tauri::command]
async fn stop_timer(handle: AppHandle) -> CmdResult {
    if let Some(notice) = with(&handle, Engine::stop_timer)? {
        notify(&handle, notice);
    }
    Ok(())
}

#[tauri::command]
async fn discard_timer(handle: AppHandle) -> CmdResult {
    with(&handle, Engine::discard_timer);
    Ok(())
}

#[tauri::command]
async fn import_file(handle: AppHandle, app: State<'_, App>) -> CmdResult<Option<usize>> {
    // With Drive connected the library comes from there.
    if app.auth.account().0.is_some() {
        return Err("signed_in");
    }
    let Some(path) = choose(&handle, "Chronex backup", &["json"]).await else { return Ok(None) };
    // Only now is there something to wait for: the window shows its loading screen.
    let _ = handle.emit("importing", ());
    let text = std::fs::read_to_string(path).map_err(|_| "invalid")?;
    with(&handle, |e| e.import(&text)).map(Some)
}

#[tauri::command]
async fn sign_in(handle: AppHandle, app: State<'_, App>) -> CmdResult {
    #[cfg(desktop)]
    let account = app
        .auth
        .sign_in(|url| {
            let _ = launch::open(url);
        })
        .await?;
    #[cfg(mobile)]
    let account = app.auth.sign_in().await?;
    app.status.lock().unwrap().error = None;
    with(&handle, |e| e.use_account(&account.email)).map_err(|_| "failed")?;
    spawn_sync(&handle);
    Ok(())
}

#[tauri::command]
async fn sign_out(handle: AppHandle, app: State<'_, App>) -> CmdResult {
    app.auth.sign_out().await;
    *app.status.lock().unwrap() = SyncStatus { last_attempt: now_ms(), ..Default::default() };
    with(&handle, |e| e.generation += 1);
    Ok(())
}

#[tauri::command]
async fn clear_library(handle: AppHandle, app: State<'_, App>) -> CmdResult {
    // A running sync is waited out, and none starts meanwhile.
    let _guard = app.sync_lock.lock().await;
    if app.engine.lock().unwrap().busy() {
        return Err("busy");
    }
    // First signed out: otherwise the next sync downloads everything again.
    let token = app.auth.forget().await;
    *app.status.lock().unwrap() = SyncStatus { last_attempt: now_ms(), ..Default::default() };
    app.queued.lock().unwrap().clear();
    let result = with(&handle, Engine::clear);
    if let Some(token) = token {
        let handle = handle.clone();
        tauri::async_runtime::spawn(async move { handle.state::<App>().auth.revoke(&token).await });
    }
    result
}

#[tauri::command]
async fn sync_now(handle: AppHandle) -> CmdResult {
    run_sync(&handle, true, true).await
}

#[tauri::command]
async fn resolve_missing(handle: AppHandle, add_back: bool) -> CmdResult {
    with(&handle, |e| e.resolve_missing(add_back)).map_err(|_| "failed")
}

#[tauri::command]
async fn set_settings(handle: AppHandle, settings: Settings) -> CmdResult {
    if !settings.valid() {
        return Err("failed");
    }
    // The system first: if it refuses, nothing changes and the page is told what really is.
    #[cfg(desktop)]
    if settings.autostart != autostart::enabled() && autostart::set(settings.autostart).is_err() {
        changed(&handle);
        return Err("autostart");
    }
    with(&handle, |e| e.set_settings(settings)).map_err(|_| "failed")?;
    let settings = handle.state::<App>().engine.lock().unwrap().settings.clone();
    let [r, g, b] = settings.background();
    #[cfg(desktop)]
    if let Some(window) = handle.get_webview_window("main") {
        let _ = window.set_background_color(Some(Color(r, g, b, 255)));
    }
    #[cfg(mobile)]
    phone::set_background([r, g, b]);
    Ok(())
}

#[tauri::command]
async fn streak_days(app: State<'_, App>) -> CmdResult<Vec<StreakDay>> {
    Ok(app.engine.lock().unwrap().streak_days())
}

#[tauri::command]
async fn set_setting(handle: AppHandle, key: String, value: String) -> CmdResult {
    with(&handle, |e| e.set_setting(&key, &value))
}

#[cfg(desktop)]
#[tauri::command]
async fn steam_account(app: State<'_, App>) -> CmdResult<SteamAccount> {
    Ok(app.steam.account().await)
}

#[cfg(desktop)]
#[tauri::command]
async fn steam_fetch(app: State<'_, App>, steam_id: String, key: Option<String>) -> CmdResult<SteamReview> {
    let _asking = app.steam_lock.try_lock().map_err(|_| "busy")?;
    let games = app.steam.fetch(&steam_id, key.as_deref()).await?;
    Ok(app.engine.lock().unwrap().steam_review(games))
}

#[cfg(desktop)]
#[tauri::command]
async fn steam_import(handle: AppHandle, choices: Vec<SteamChoice>) -> CmdResult<Imported> {
    with(&handle, |e| e.steam_import(&choices))
}

#[cfg(desktop)]
#[tauri::command]
async fn steam_forget(app: State<'_, App>) -> CmdResult {
    let _asking = app.steam_lock.lock().await;
    app.steam.forget().await;
    app.engine.lock().unwrap().steam_forget();
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn blocklist(app: State<'_, App>) -> CmdResult<Vec<Blocked>> {
    Ok(app.engine.lock().unwrap().blocklist())
}

#[cfg(desktop)]
#[tauri::command]
async fn steam_block(handle: AppHandle, appid: u64, name: String) -> CmdResult {
    with(&handle, |e| e.set_blocked(&[Blocked { appid, name }], true))
}

#[cfg(desktop)]
#[tauri::command]
async fn steam_unblock(handle: AppHandle, appid: u64) -> CmdResult {
    with(&handle, |e| e.set_blocked(&[Blocked { appid, name: String::new() }], false))
}

#[cfg(desktop)]
#[tauri::command]
async fn clear_blocklist(handle: AppHandle) -> CmdResult {
    with(&handle, Engine::clear_blocklist)
}

#[tauri::command]
#[cfg_attr(mobile, allow(unused_variables))]
async fn export_backup(app: State<'_, App>) -> CmdResult<String> {
    let path = app.engine.lock().unwrap().export_backup(&downloads()?).map_err(|_| "failed")?;
    #[cfg(mobile)]
    return phone::hand_over(path, phone::Hand::Document).await;
    #[cfg(desktop)]
    Ok(saved(&app, path))
}

#[tauri::command]
#[cfg_attr(mobile, allow(unused_variables))]
async fn save_recap(app: State<'_, App>, year: i32, png: String) -> CmdResult<String> {
    let bytes = recap::png(&png).ok_or("failed")?;
    let path = write_new(&downloads()?, &format!("chronex-year-{year}"), "png", &bytes).map_err(|_| "failed")?;
    #[cfg(mobile)]
    return phone::hand_over(path, phone::Hand::Picture).await;
    #[cfg(desktop)]
    Ok(saved(&app, path))
}

/// The picture of the year into the phone's share sheet.
#[cfg(mobile)]
#[tauri::command]
async fn share_recap(year: i32, png: String) -> CmdResult {
    let bytes = recap::png(&png).ok_or("failed")?;
    let path = downloads()?.join(format!("chronex-year-{year}.png"));
    data::write_atomic(&path, &bytes).map_err(|_| "failed")?;
    phone::hand_over(path, phone::Hand::Share).await.map(|_| ())
}

/// On the phone: a folder of the cache, emptied each time; the file goes on from there.
#[cfg(mobile)]
fn downloads() -> CmdResult<std::path::PathBuf> {
    let dir = data::data_dir().join("out");
    let _ = std::fs::remove_dir_all(&dir);
    Ok(dir)
}

/// The user's Downloads; a test copy keeps its files to itself.
#[cfg(desktop)]
fn downloads() -> CmdResult<std::path::PathBuf> {
    Ok(match std::env::var_os("CHRONEX_LAUNCHER_DATA_DIR").filter(|v| !v.is_empty()) {
        Some(_) => data::data_dir().join("downloads"),
        None => dirs::download_dir().or_else(dirs::home_dir).ok_or("failed")?,
    })
}

#[cfg(desktop)]
/// Remembers the file for `reveal_backup` and returns its name.
fn saved(app: &App, path: std::path::PathBuf) -> String {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    *app.saved_backup.lock().unwrap() = Some(path);
    name
}

#[cfg(desktop)]
#[tauri::command]
async fn reveal_backup(app: State<'_, App>) -> CmdResult {
    let path = app.saved_backup.lock().unwrap().clone().filter(|p| p.exists()).ok_or("missing")?;
    launch::reveal(&path)
}

#[cfg(desktop)]
#[tauri::command]
async fn open_steam_help(which: String) -> CmdResult {
    launch::open(match which.as_str() {
        "id" => STEAM_ID_URL,
        "key" => STEAM_KEY_URL,
        _ => return Err("failed"),
    })
}

#[cfg(desktop)]
#[tauri::command]
async fn open_data_folder(app: State<'_, App>) -> CmdResult {
    let dir = app.engine.lock().unwrap().dir().to_string_lossy().into_owned();
    launch::open(&dir)
}

#[tauri::command]
async fn open_site() -> CmdResult {
    launch::open(SITE_URL)
}

#[tauri::command]
async fn check_update(handle: AppHandle) -> CmdResult<bool> {
    update::check(&handle, true).await
}

#[tauri::command]
async fn install_update(handle: AppHandle) -> CmdResult {
    update::install(&handle)
}

#[tauri::command]
async fn later_update(handle: AppHandle) -> CmdResult {
    update::later(&handle);
    Ok(())
}

#[tauri::command]
async fn open_release() -> CmdResult {
    launch::open(update::RELEASE_PAGE)
}

#[tauri::command]
async fn open_support() -> CmdResult {
    launch::open(SUPPORT_URL)
}

#[tauri::command]
async fn upcoming(app: State<'_, App>) -> CmdResult<Releases> {
    app.upcoming.get().await
}

/// The releases page names its source.
#[tauri::command]
async fn open_igdb_site() -> CmdResult {
    launch::open("https://www.igdb.com/")
}

// ───────────────────────── start ─────────────────────────

pub fn run() {
    #[cfg(desktop)]
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|handle, args, _| {
            // A second start at sign-in asks for nothing.
            if !autostart::in_tray(&args) {
                open_window(handle);
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // For "Paste" in the launcher's own menu: the page may only read text (see capabilities).
        .plugin(tauri_plugin_clipboard_manager::init());
    #[cfg(mobile)]
    let builder = tauri::Builder::default().plugin(phone::plugin());
    #[cfg(target_os = "linux")]
    let builder = builder.plugin(tauri_plugin_dialog::init());
    #[cfg(desktop)]
    let builder = builder.on_window_event(|window, event| {
        let handle = window.app_handle();
        match event {
            // Only the tray may be left: looked at after the window is really gone.
            WindowEvent::Destroyed => {
                let handle = handle.clone();
                tauri::async_runtime::spawn(async move { refresh(&handle) });
            }
            WindowEvent::CloseRequested { api, .. } => {
                if let Some(w) = handle.get_webview_window("main") {
                    save_bounds(&w);
                }
                let app = handle.state::<App>();
                let (to_tray, watching) = {
                    let engine = app.engine.lock().unwrap();
                    (engine.settings.close_to_tray, engine.watcher.watching() || engine.watcher.lingering())
                };
                app.put_away.store(false, Ordering::SeqCst); // closed by the user: do not bring it back
                if !to_tray {
                    if watching {
                        // Stay until the game closes, to record the session, then exit.
                        app.quit_after_game.store(true, Ordering::SeqCst);
                    } else {
                        api.prevent_close();
                        quit(handle);
                    }
                }
            }
            // WebView2 goes on calling a minimized window visible: the page would show (and sound) what
            // nobody sees. Hiding the webview with it makes `document.hidden` true.
            #[cfg(windows)]
            WindowEvent::Resized(_) => {
                if let Some(w) = handle.get_webview_window("main") {
                    let webview: &tauri::Webview = w.as_ref();
                    let _ = if w.is_minimized().unwrap_or(false) { webview.hide() } else { webview.show() };
                }
            }
            WindowEvent::Focused(true) => {
                let due = now_ms() - handle.state::<App>().status.lock().unwrap().last_attempt >= SYNC_ON_FOCUS_MS;
                if due {
                    spawn_sync(handle);
                }
            }
            _ => {}
        }
    });
    builder
        .invoke_handler(tauri::generate_handler![
            get_state, game_sessions, all_sessions, add_game, start_timer, stop_timer, discard_timer, import_file, sign_in, sign_out, sync_now,
            resolve_missing, set_settings, open_site, open_support, dashboard, day_games, edit_game, set_status, clear_library, delete_session,
            delete_game, level_seen, achievements, achievements_seen, streak_days, set_setting, export_backup, game_detail, set_note, note_asked,
            game_stats, recap_years, recap, cover_image, save_recap, open_igdb, check_update, install_update, later_update, open_release,
            upcoming, open_igdb_site, profile_stats, profile_get, profile_save, profile_answer,
            #[cfg(desktop)]
            pick_file,
            #[cfg(desktop)]
            bind_file,
            #[cfg(desktop)]
            set_via_steam,
            #[cfg(desktop)]
            unbind_file,
            #[cfg(desktop)]
            play,
            #[cfg(desktop)]
            open_data_folder,
            #[cfg(desktop)]
            steam_account,
            #[cfg(desktop)]
            steam_fetch,
            #[cfg(desktop)]
            steam_import,
            #[cfg(desktop)]
            steam_forget,
            #[cfg(desktop)]
            blocklist,
            #[cfg(desktop)]
            steam_block,
            #[cfg(desktop)]
            steam_unblock,
            #[cfg(desktop)]
            clear_blocklist,
            #[cfg(desktop)]
            reveal_backup,
            #[cfg(desktop)]
            open_steam_help,
            #[cfg(desktop)]
            igdb_account,
            #[cfg(desktop)]
            igdb_save,
            #[cfg(desktop)]
            igdb_forget,
            #[cfg(desktop)]
            beat_find,
            #[cfg(desktop)]
            beat_find_all,
            #[cfg(desktop)]
            beat_stop,
            #[cfg(desktop)]
            beat_search,
            #[cfg(desktop)]
            beat_choose,
            #[cfg(desktop)]
            open_igdb_help,
            #[cfg(desktop)]
            add_scan_folder,
            #[cfg(desktop)]
            remove_scan_folder,
            #[cfg(desktop)]
            scan,
            #[cfg(desktop)]
            stop_scan,
            #[cfg(mobile)]
            share_recap,
        ])
        .setup(|tauri_app| {
            #[cfg(mobile)]
            data::set_data_dir(tauri_app.path().app_data_dir()?);
            let dir = data::data_dir();
            #[cfg(desktop)]
            let auth = Auth::new(
                option_env!("GOOGLE_DESKTOP_CLIENT_ID").unwrap_or(""),
                option_env!("GOOGLE_DESKTOP_CLIENT_SECRET").unwrap_or(""),
                Endpoints::google(),
                dir.clone(),
            );
            #[cfg(mobile)]
            let auth = Auth::new(std::sync::Arc::new(phone::PlayServices), &Endpoints::google().userinfo, dir.clone());
            // The notification's "Stop" may be writing a session right now: wait for it.
            #[cfg(mobile)]
            let mut running = phone::RUNNING.lock().unwrap();
            let mut engine = Engine::open(dir, Box::new(watch::System))?;
            #[cfg(desktop)]
            if let Some(marker) = crate::nimvoro::managed() {
                crate::nimvoro::adopt_language(&mut engine, &data::data_dir(), &marker);
            }
            let notices = engine.resume();
            #[cfg(desktop)]
            let discord = discord::system_target().map(|target| {
                let (discord, task) = discord::client(target, Default::default());
                tauri::async_runtime::spawn(task);
                discord
            });
            tauri_app.manage(App {
                engine: Mutex::new(engine),
                auth,
                drive: Drive::google(),
                upcoming: Upcoming::system(data::data_dir()),
                #[cfg(desktop)]
                steam: Steam::system(data::data_dir()),
                #[cfg(desktop)]
                steam_lock: Default::default(),
                #[cfg(desktop)]
                igdb: Igdb::system(data::data_dir()),
                #[cfg(desktop)]
                beat: Default::default(),
                #[cfg(desktop)]
                scan: Default::default(),
                #[cfg(desktop)]
                saved_backup: Default::default(),
                update: Default::default(),
                sync_lock: Default::default(),
                auth_loaded: Default::default(),
                status: Mutex::new(SyncStatus { last_attempt: now_ms(), ..Default::default() }),
                #[cfg(desktop)]
                put_away: Default::default(),
                #[cfg(desktop)]
                quit_after_game: Default::default(),
                queued: Mutex::new(notices),
                #[cfg(desktop)]
                tray: Default::default(),
                #[cfg(desktop)]
                discord,
            });
            let handle = tauri_app.handle().clone();
            #[cfg(mobile)]
            {
                *running = Some(handle.clone());
                drop(running);
                update::start(&handle);
                create_window(&handle, true, timed_game(&handle).as_deref());
            }
            #[cfg(desktop)]
            {
                build_tray(&handle)?;
                autostart::refresh();
                // After an update the window opens even if the program had been started in the tray.
                let updated = update::start(&handle);
                if updated || !autostart::in_tray(std::env::args()) {
                    create_window(&handle, true, None); // setup runs before the event loop: no deadlock here
                }
            }
            tauri::async_runtime::spawn({
                let handle = handle.clone();
                async move {
                    handle.state::<App>().auth.load().await;
                    handle.state::<App>().auth_loaded.store(true, Ordering::SeqCst);
                    #[cfg(desktop)]
                    handle.state::<App>().igdb.account().await;
                    changed(&handle);
                    let _ = run_sync(&handle, false, false).await;
                }
            });
            // The page shows whether Discord is there. Only the page: `refresh` would ask to show again
            // what leaving has just cleared.
            #[cfg(desktop)]
            if let Some(mut links) = handle.state::<App>().discord.as_ref().map(Discord::links) {
                let handle = handle.clone();
                tauri::async_runtime::spawn(async move {
                    while links.changed().await.is_ok() {
                        if handle.get_webview_window("main").is_some() && *links.borrow_and_update() != Link::Off {
                            let _ = handle.emit("state", &state_view(&handle));
                        }
                    }
                });
            }
            std::thread::spawn(move || heartbeat(handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("cannot start Chronex Launcher")
        .run(|_handle, event| {
            #[cfg(mobile)]
            phone::run_event(_handle, &event);
            // Closing the window must not end the program: the tray and the timer live on.
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
            }
        });
}

// ───────────────────────── phone ─────────────────────────

/// Sync at once on coming back to the app, and on leaving it with something not sent yet.
#[cfg(mobile)]
pub(crate) fn sync_on(handle: &AppHandle, back: bool) {
    let app = handle.state::<App>();
    let due = if back {
        now_ms() - app.status.lock().unwrap().last_attempt >= SYNC_ON_RETURN_MS
    } else {
        app.engine.lock().unwrap().pending_count() > 0
    };
    if due {
        spawn_sync(handle);
    }
}
