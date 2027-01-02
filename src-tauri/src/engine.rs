//! The launcher's state and everything that changes it. No window and no network in here.
//! "What the user sees" is always `library.json` plus the operations that are not sent yet.

use crate::profile::{self, Profile};
use crate::beat::{self, Beat};
use crate::igdb::{Times, Wanted};
use crate::steam::{self, Blocked, Imported, Resolution, SteamChoice, SteamGame, SteamItem, SteamReview};
use crate::data::{self, now_ms};
use crate::folder::{self, Env, Target};
use crate::achievements::{self, Achievement, Book, Summary};
use crate::level::{self, Celebrate, LevelView};
use crate::library::{self as lib, Change, Delta, Op, Row};
use crate::scan;
use crate::recap::{self, GameStats, Recap, RecapYear};
use crate::stats::{self, Dashboard, GameHours, Streak, StreakDay};
use crate::watch::{Event, Sys, Timer, Watcher};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};

/// The themes of the page and the background of each: the window is painted with it before the page is.
const THEMES: [(&str, [u8; 3]); 6] = [
    ("chronex", [0x0d, 0x11, 0x17]),
    ("onyx", [0x00, 0x00, 0x00]),
    ("ember", [0x14, 0x10, 0x0d]),
    ("aurora", [0x09, 0x14, 0x13]),
    ("sakura", [0x16, 0x0e, 0x15]),
    ("synthwave", [0x0f, 0x0a, 0x1f]),
];

/// Sent operations are remembered this long, to notice that the site wrote over them.
const KEEP_SENT_MS: i64 = 30 * 24 * 3_600_000;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub language: String,
    /// Put the window away when a game or a timer starts. Off unless the user turns it on.
    pub hide_on_play: bool,
    /// Where to, then: `tray` | `minimize`.
    pub when_playing: String,
    pub close_to_tray: bool,
    pub theme: String,
    /// Ask for a note after a session, as the site's setting does. Off unless the user turns it on.
    pub note_prompt: bool,
    /// How the dashboard shows the playtime: `map` | `graph`.
    pub playtime: String,
    /// Start with the system. The system holds the truth: the state is read from there, see `autostart`.
    pub autostart: bool,
    /// Send changes to Drive by itself. Off: only "Sync now" sends; newer files are still fetched.
    pub auto_backup: bool,
    /// Where games are looked for. Changed by its own commands only, never sent anywhere.
    pub scan_folders: Vec<String>,
    /// Show the game and the streak in Discord. Off unless the user turns it on: others see it.
    pub discord: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { language: "en".into(), hide_on_play: false, when_playing: "tray".into(), close_to_tray: true, theme: "chronex".into(), note_prompt: false, playtime: "map".into(), autostart: false, auto_backup: true, scan_folders: Vec::new(), discord: false }
    }
}

impl Settings {
    pub fn valid(&self) -> bool {
        ["en", "ru", "uk"].contains(&self.language.as_str()) && ["tray", "minimize"].contains(&self.when_playing.as_str())
    }

    /// A file of 0.8 may say `stay`; a theme of a newer version may be unknown.
    fn normalized(mut self) -> Self {
        if self.when_playing == "stay" {
            (self.when_playing, self.hide_on_play) = ("tray".into(), false);
        }
        if self.playtime != "graph" {
            self.playtime = "map".into();
        }
        if !THEMES.iter().any(|(id, _)| *id == self.theme) {
            self.theme = "chronex".into();
        }
        self
    }

    pub fn background(&self) -> [u8; 3] {
        THEMES.iter().find(|(id, _)| *id == self.theme).map_or(THEMES[0].1, |t| t.1)
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Binding {
    path: String,
    via_steam: bool,
}

/// `level.json`: the last level the user was shown.
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Shown {
    seen: Option<u64>,
}

/// `sync.json`: which version of the Drive file `library.json` is.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Cursor {
    /// E-mail of the account the sent operations belong to.
    pub account: Option<String>,
    pub file_id: Option<String>,
    pub modified_time: Option<String>,
    pub last_sync_at: Option<i64>,
    /// `library.json` came from an imported file that Drive knows nothing about.
    pub from_import: bool,
    /// The upload whose answer has not arrived: an edit cannot be recognized in the file by its id.
    pub attempt: Option<Attempt>,
    pub profile: profile::Mark,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attempt {
    pub exported_at: i64,
    pub ids: Vec<String>,
}

/// What `edit_game` may change, only what did. `rating: 0` or null removes the rating, `coverUrl: ""` the
/// cover, null a date.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Patch {
    pub title: Option<String>,
    pub cover_url: Option<String>,
    #[serde(deserialize_with = "nullable")]
    pub rating: Option<Option<f64>>,
    pub steam_app_id: Option<String>,
    pub price: Option<f64>,
    pub hours: Option<f64>,
    #[serde(deserialize_with = "nullable")]
    pub first_launch_at: Option<Option<i64>>,
    #[serde(deserialize_with = "nullable")]
    pub finished_at: Option<Option<i64>>,
    #[serde(deserialize_with = "nullable")]
    pub last_played_at: Option<Option<i64>>,
    /// The whole list as it should be; a new row has an id of its own.
    pub activities: Option<Vec<ActivityView>>,
    /// The list the editor got when it opened; needed with `activities`.
    pub activities_from: Option<Vec<ActivityView>>,
}

/// Absent is None, null is Some(None).
fn nullable<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Option<Option<T>>, D::Error> {
    Option::deserialize(d).map(Some)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityView {
    pub id: String,
    pub year: i64,
    pub month: i64,
    pub status: String,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_played_at: Option<i64>,
    #[serde(default)]
    pub has_platinum: bool,
}

/// What the editor shows and `GameView` does not have.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameDetail {
    pub id: String,
    pub title: String,
    pub cover_url: String,
    pub steam_app_id: String,
    pub price: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating: Option<f64>,
    pub hours: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_launch_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_played_at: Option<i64>,
    /// Newest first.
    pub activities: Vec<ActivityView>,
}

fn activity_view(a: &Value) -> ActivityView {
    let (year, month) = lib::year_month(a);
    ActivityView {
        id: lib::str_of(a, "id").into(),
        year,
        month,
        status: lib::str_of(a, "status").into(),
        platforms: a.get("platforms").and_then(Value::as_array).into_iter().flatten().filter_map(|p| p.as_str().map(String::from)).collect(),
        last_played_at: lib::ms_of(a, "lastPlayedAt"),
        has_platinum: a.get("hasPlatinum").and_then(Value::as_bool) == Some(true),
    }
}

fn newest_first<'a>(acts: impl Iterator<Item = &'a Value>) -> Vec<ActivityView> {
    let mut views: Vec<ActivityView> = acts.map(activity_view).collect();
    views.sort_by_key(|a| std::cmp::Reverse((a.year, a.month)));
    views
}

/// `PLATFORMS` of the site.
pub const PLATFORMS: [&str; 20] = [
    "PC", "PS5", "PS4", "PS3", "PS2", "PS1", "PSP", "PS Vita", "Xbox Series X/S", "Xbox One", "Xbox 360",
    "Nintendo Switch 2", "Nintendo Switch", "Nintendo Wii", "GameCube", "Nintendo 64", "Steam Deck", "Steam Machine", "Mobile", "VR",
];

/// The rows to write, removals first: what the user did to the list the editor got (`base`), put on what the
/// game has now. A timer or a sync may have written since: what the user did not touch stays as it is.
fn activity_rows(game_id: &str, now: &[&Value], base: &[ActivityView], desired: &[ActivityView]) -> Result<Vec<Row>, &'static str> {
    let ids: HashSet<&str> = desired.iter().map(|a| a.id.as_str()).collect();
    if ids.len() != desired.len() || ids.contains("") {
        return Err("failed");
    }
    let record = |id: &str| now.iter().find(|a| lib::str_of(a, "id") == id).copied();
    let row = |from: &Value, to: Option<Value>| Row { id: lib::str_of(from, "id").into(), from: Some(from.clone()), to };
    let mut rows: Vec<Row> = base.iter().filter(|b| !ids.contains(b.id.as_str())).filter_map(|b| record(&b.id)).map(|a| row(a, None)).collect();
    let mut added = Vec::new();
    for want in desired {
        let had = base.iter().find(|b| b.id == want.id);
        // Only what the user touched is checked: a file of the site may hold anything.
        if had.is_none_or(|h| (h.year, h.month) != (want.year, want.month)) {
            if !(1990..=2100).contains(&want.year) {
                return Err("year");
            }
            if !(1..=12).contains(&want.month) {
                return Err("month");
            }
            if desired.iter().filter(|a| (a.year, a.month) == (want.year, want.month)).count() > 1 {
                return Err("month_twice");
            }
        }
        if had.is_none_or(|h| h.status != want.status) && !["PLANS", "PLAYING", "DONE", "DROPPED"].contains(&want.status.as_str()) {
            return Err("failed");
        }
        // A platform the game already has stays, known to the site or not.
        let known = |p: &String| PLATFORMS.contains(&p.as_str()) || base.iter().any(|b| b.platforms.contains(p)) || now.iter().any(|a| activity_view(a).platforms.contains(p));
        if !want.platforms.iter().all(known) {
            return Err("platform");
        }
        if let Some(had) = had {
            let Some(from) = record(&want.id) else { continue }; // removed meanwhile: not brought back
            let mut to = from.clone();
            if had.year != want.year {
                to["year"] = json!(want.year);
            }
            if had.month != want.month {
                to["month"] = json!(want.month);
            }
            if had.status != want.status {
                to["status"] = json!(want.status);
            }
            if had.platforms != want.platforms {
                to["platforms"] = json!(want.platforms);
            }
            if had.has_platinum != want.has_platinum {
                to["hasPlatinum"] = json!(want.has_platinum);
            }
            if had.last_played_at != want.last_played_at {
                match (want.last_played_at, to.as_object_mut()) {
                    (Some(t), _) => to["lastPlayedAt"] = json!(t),
                    (None, Some(o)) => _ = o.shift_remove("lastPlayedAt"),
                    (None, None) => {}
                }
            }
            if *from != to {
                rows.push(row(from, Some(to)));
            }
            continue;
        }
        // A new month that has got a record meanwhile is added into it.
        let appeared = now.iter().find(|a| lib::year_month(a) == (want.year, want.month) && !base.iter().any(|b| b.id == lib::str_of(a, "id")));
        if let Some(from) = appeared {
            let there = activity_view(from);
            let mut to = (*from).clone();
            to["status"] = json!(want.status);
            let mut platforms = there.platforms.clone();
            platforms.extend(want.platforms.iter().filter(|p| !there.platforms.contains(p)).cloned());
            if platforms != there.platforms {
                to["platforms"] = json!(platforms);
            }
            if want.has_platinum && !there.has_platinum {
                to["hasPlatinum"] = json!(true);
            }
            if want.last_played_at > there.last_played_at {
                to["lastPlayedAt"] = json!(want.last_played_at);
            }
            if **from != to {
                rows.push(row(from, Some(to)));
            }
            continue;
        }
        let mut to = json!({ "id": want.id, "gameId": game_id, "year": want.year, "month": want.month, "status": want.status, "platforms": want.platforms, "hasPlatinum": want.has_platinum });
        if let Some(t) = want.last_played_at {
            to["lastPlayedAt"] = json!(t);
        }
        added.push(Row { id: want.id.clone(), from: None, to: Some(to) });
    }
    rows.append(&mut added);
    Ok(rows)
}

/// A session just written whose note the page may ask for.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AskNote {
    pub session_id: String,
    pub game_id: String,
    pub day: i64,
    pub hours: f64,
}

/// Longest note, in UTF-16 units as the page counts.
const MAX_NOTE: usize = 1000;

/// A new file `stem.ext` in `folder`, or `stem (n).ext`: an existing one is never written over.
pub fn write_new(folder: &Path, stem: &str, ext: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    std::fs::create_dir_all(folder)?;
    for n in 0..1000 {
        let suffix = if n == 0 { String::new() } else { format!(" ({n})") };
        let path = folder.join(format!("{stem}{suffix}.{ext}"));
        let mut file = match std::fs::File::create_new(&path) {
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            file => file?,
        };
        if let Err(e) = io::Write::write_all(&mut file, bytes).and_then(|()| file.sync_all()) {
            drop(file);
            let _ = std::fs::remove_file(&path);
            return Err(e);
        }
        return Ok(path);
    }
    Err(io::ErrorKind::AlreadyExists.into())
}

/// Largest picture kept inside the backup file.
const MAX_COVER_BYTES: usize = 160 * 1024;

/// A link, a small embedded picture or nothing.
fn valid_cover(cover: &str) -> bool {
    if cover.is_empty() || (cover.starts_with("https://") && cover.len() <= 2000) {
        return true;
    }
    let data = ["jpeg", "png", "webp"].iter().find_map(|kind| cover.strip_prefix(&format!("data:image/{kind};base64,")));
    // The length first: a huge string is not decoded.
    data.is_some_and(|d| d.len() <= MAX_COVER_BYTES.div_ceil(3) * 4 && STANDARD.decode(d).is_ok_and(|b| !b.is_empty() && b.len() <= MAX_COVER_BYTES))
}

/// A copy of a game without an embedded picture, for the journal: 100 KB per session would pile up.
fn snapshot_of(mut game: Value) -> Value {
    if lib::str_of(&game, "coverUrl").starts_with("data:") {
        game["coverUrl"] = json!("");
    }
    game
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchView {
    pub path: String,
    pub name: String,
    pub exists: bool,
    pub watchable: bool,
    pub steam: bool,
    pub via_steam: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameView {
    pub id: String,
    pub title: String,
    pub cover_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steam_app_id: Option<String>,
    pub status: String,
    pub hours: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating: Option<f64>,
    pub has_platinum: bool,
    pub platforms: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_launch_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_played_at: Option<i64>,
    pub created_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<i64>,
    /// Done in another month: the site counts the game as Done whatever this month says.
    pub done_before: bool,
    /// Months with Done: the "×2" of the site.
    pub done_count: usize,
    /// The status of the newest month: what the player does with the game now.
    pub current: String,
    /// Finished before and played again.
    pub replaying: bool,
    /// What the library's filters need: the price (0: free) and the months, newest first.
    pub price: f64,
    pub activities: Vec<ActivityView>,
    pub launch: Option<LaunchView>,
    /// Time to beat. Absent: not searched yet; null: searched, nothing found.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub beat: Option<Option<Beat>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionView {
    pub id: String,
    pub game_id: String,
    pub hours: f64,
    pub day: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<i64>,
    pub pending: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerView {
    pub game_id: String,
    pub started_at: i64,
    pub watching: bool,
    pub phase: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Missing {
    /// `session`, or `game`: an added game that disappeared without sessions (`session_id` is its id).
    pub kind: &'static str,
    pub session_id: String,
    pub title: String,
    pub hours: f64,
    pub ended_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scan {
    pub found: Vec<Found>,
    pub bound: usize,
    pub missing: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub token: String,
    pub launch: LaunchView,
    pub suggested_title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steam_app_id: Option<String>,
    pub group: String,
    pub folder: String,
    pub extra: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Picked {
    pub token: String,
    pub launch: LaunchView,
    pub suggested_title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steam_app_id: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Notice {
    pub code: &'static str,
    pub params: Value,
}

impl Notice {
    pub fn new(code: &'static str, params: Value) -> Self {
        Notice { code, params }
    }
}

/// How to start a game; carried out outside the engine (it may sit at the UAC prompt).
#[derive(Debug, PartialEq)]
pub enum Plan {
    Url(String),
    File(PathBuf),
}

pub struct Engine {
    dir: PathBuf,
    pub library: Option<Value>,
    pub ops: Vec<Op>,
    pub cursor: Cursor,
    pub settings: Settings,
    pub watcher: Watcher,
    launch: BTreeMap<String, Binding>,
    shown: Shown,
    /// `profile.json`.
    pub profile: Profile,
    /// `achievements.json`.
    book: Book,
    /// `beat.json`.
    beat: beat::Book,
    /// The last answer of Steam, and what of it the user was shown (by app id).
    steam: Vec<SteamGame>,
    steam_shown: HashMap<u64, SteamItem>,
    /// Files returned by the system dialog during this run: the page can only name them by token.
    picked: HashMap<String, PathBuf>,
    /// The same for the files of the last search of the folders.
    scanned: HashMap<String, PathBuf>,
    launching: bool,
    /// The last session written while `notePrompt` is on. In memory: the window may be closed to the tray.
    pub ask_note: Option<AskNote>,
    /// Bumped when the library is replaced by hand (import, sign-out): a sync in flight gives up.
    pub generation: u64,
    /// Set when the user's own change was recorded: a sync should follow.
    pub dirty: bool,
    /// What a sync has to tell the user.
    pub notices: Vec<Notice>,
}

/// The status of the newest month. A game finished before and merely planned again still reads as Done.
fn current_status(acts: &[&Value], done_before: bool) -> &'static str {
    match lib::newest_status(acts) {
        "PLAYING" => "PLAYING",
        "DROPPED" => "DROPPED",
        "DONE" => "DONE",
        _ if done_before => "DONE",
        _ => "PLANS",
    }
}

fn done_elsewhere(acts: &[&Value], month: (i64, i64)) -> bool {
    acts.iter().any(|a| lib::str_of(a, "status") == "DONE" && lib::year_month(a) != month)
}

fn name_of(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

fn launch_view(file: &str, via_steam: bool, env: &Env) -> LaunchView {
    let path = Path::new(file);
    let target = folder::resolve_target(path, env);
    let steam = target.as_ref().and_then(|t| t.exe.as_deref()).and_then(folder::steam_id_of).is_some();
    LaunchView { path: file.into(), name: name_of(path), exists: path.exists(), watchable: target.is_some(), steam, via_steam }
}

/// A game as IGDB is asked about it.
fn wanted(game: &Value) -> Wanted {
    let steam_app_id = Some(lib::str_of(game, "steamAppId").to_string()).filter(|s| !s.is_empty());
    Wanted { id: lib::str_of(game, "id").into(), title: lib::str_of(game, "title").into(), steam_app_id }
}

/// The Steam app id behind a launch file, however it points at the game.
fn app_id_of(target: &Target) -> Option<String> {
    match (&target.exe, &target.dir) {
        (Some(exe), _) => folder::steam_id_of(exe),
        (None, Some(dir)) => folder::steam_id_of(&Path::new(dir).join("x").to_string_lossy()),
        _ => None,
    }
}

impl Engine {
    pub fn open(dir: PathBuf, sys: Box<dyn Sys>) -> io::Result<Self> {
        std::fs::create_dir_all(&dir)?;
        let mut engine = Engine {
            library: data::read_json(&dir.join("library.json"))?,
            ops: data::read_json(&dir.join("ops.json"))?.unwrap_or_default(),
            cursor: data::read_json(&dir.join("sync.json"))?.unwrap_or_default(),
            settings: data::read_json::<Settings>(&dir.join("settings.json"))?.unwrap_or_default().normalized(),
            launch: data::read_json(&dir.join("launch.json"))?.unwrap_or_default(),
            shown: data::read_json(&dir.join("level.json"))?.unwrap_or_default(),
            // A profile that cannot be read is the default one: it is no reason not to start.
            profile: data::read_json(&dir.join("profile.json")).ok().flatten().and_then(|v| Profile::read(&v)).unwrap_or_default(),
            book: data::read_json(&dir.join("achievements.json"))?.unwrap_or_default(),
            beat: data::read_json(&dir.join("beat.json"))?.unwrap_or_default(),
            watcher: Watcher::load(dir.join("watch.json"), sys)?,
            dir,
            steam: Vec::new(),
            steam_shown: HashMap::new(),
            picked: HashMap::new(),
            scanned: HashMap::new(),
            launching: false,
            ask_note: None,
            generation: 0,
            dirty: false,
            notices: Vec::new(),
        };
        if engine.library.is_none() {
            engine.cursor.modified_time = None; // whatever sync.json says, there is no copy of that file
        }
        engine.absorb_beat();
        Ok(engine)
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn save_ops(&mut self) -> io::Result<()> {
        let limit = now_ms() - KEEP_SENT_MS;
        self.ops.retain(|op| op.missing || op.sent_at.is_none_or(|t| t > limit));
        data::write_json(&self.dir.join("ops.json"), &self.ops)
    }

    fn save_library(&self) -> io::Result<()> {
        match &self.library {
            Some(library) => data::write_json(&self.dir.join("library.json"), library),
            None => Ok(()),
        }
    }

    pub fn save_cursor(&self) -> io::Result<()> {
        data::write_json(&self.dir.join("sync.json"), &self.cursor)
    }

    pub fn set_settings(&mut self, settings: Settings) -> io::Result<()> {
        let mut settings = settings.normalized();
        settings.scan_folders = self.settings.scan_folders.clone();
        data::write_json(&self.dir.join("settings.json"), &settings)?;
        self.dirty |= settings.auto_backup && !self.settings.auto_backup; // what waited goes now
        self.settings = settings;
        Ok(())
    }

    pub fn add_scan_folder(&mut self, path: PathBuf) -> Result<(), &'static str> {
        let new = scan::key(&path);
        if self.settings.scan_folders.iter().any(|f| scan::inside(&new, &scan::key(Path::new(f)))) {
            return Err("folder_known");
        }
        self.settings.scan_folders.push(path.to_string_lossy().into_owned());
        data::write_json(&self.dir.join("settings.json"), &self.settings).map_err(|_| "failed")
    }

    pub fn remove_scan_folder(&mut self, path: &str) -> Result<(), &'static str> {
        self.settings.scan_folders.retain(|f| f != path);
        data::write_json(&self.dir.join("settings.json"), &self.settings).map_err(|_| "failed")
    }

    /// The launch files of all games.
    pub fn bound_files(&self) -> Vec<PathBuf> {
        self.launch.values().map(|b| PathBuf::from(&b.path)).collect()
    }

    /// Gives the files of a search their tokens; those of the search before are forgotten.
    pub fn keep_scan(&mut self, outcome: scan::Outcome, env: &Env) -> Scan {
        self.scanned.clear();
        let found = outcome
            .entries
            .into_iter()
            .map(|e| {
                let token = uuid::Uuid::new_v4().to_string();
                let path = e.path.to_string_lossy().into_owned();
                let launch = LaunchView {
                    name: name_of(&e.path),
                    exists: true,
                    watchable: folder::resolve_target(&e.path, env).is_some(),
                    steam: e.steam_app_id.is_some(),
                    via_steam: true,
                    path,
                };
                self.scanned.insert(token.clone(), e.path);
                Found { token, launch, suggested_title: e.title, steam_app_id: e.steam_app_id, group: e.group, folder: e.folder, extra: e.extra }
            })
            .collect();
        Scan { found, bound: outcome.bound, missing: outcome.missing }
    }

    fn save_launch(&self) -> io::Result<()> {
        data::write_json(&self.dir.join("launch.json"), &self.launch)
    }

    // ───────── views ─────────

    /// `library.json` plus the operations still to be sent.
    pub fn merged(&self) -> Value {
        let mut merged = self.library.clone().unwrap_or_else(lib::skeleton);
        for op in self.ops.iter().filter(|op| op.pending()) {
            lib::apply(&mut merged, op);
        }
        self.beat.overlay(&mut merged);
        merged
    }

    pub fn games(&self, merged: &Value, env: &Env) -> Vec<GameView> {
        let this_month = lib::month_at(self.watcher.now());
        let mut acts: HashMap<&str, Vec<&Value>> = HashMap::new();
        for act in lib::list(merged, "activities") {
            acts.entry(lib::str_of(act, "gameId")).or_default().push(act);
        }
        lib::list(merged, "games")
            .iter()
            .map(|g| {
                let id = lib::str_of(g, "id");
                let acts = acts.get(id).map_or(&[][..], Vec::as_slice);
                let text = |key| Some(lib::str_of(g, key).to_string()).filter(|s| !s.is_empty());
                let done_before = done_elsewhere(acts, this_month);
                let current = current_status(acts, done_before);
                let done_months: HashSet<_> = acts.iter().filter(|a| lib::str_of(a, "status") == "DONE").map(|a| lib::year_month(a)).collect();
                GameView {
                    id: id.into(),
                    title: lib::str_of(g, "title").into(),
                    cover_url: lib::str_of(g, "coverUrl").into(),
                    steam_app_id: text("steamAppId"),
                    status: lib::status(acts),
                    hours: lib::num_of(g, "totalPlaytimeDecimal").unwrap_or(0.0),
                    rating: lib::num_of(g, "personalRating"),
                    has_platinum: g.get("hasPlatinum").and_then(Value::as_bool).unwrap_or(false),
                    platforms: lib::latest_platforms(acts.iter().copied())
                        .unwrap_or_default()
                        .iter()
                        .filter_map(|p| p.as_str().map(String::from))
                        .collect(),
                    first_launch_at: lib::ms_of(g, "firstLaunchAt"),
                    last_played_at: lib::ms_of(g, "lastPlayedAt"),
                    created_at: lib::ms_of(g, "createdAt").unwrap_or(0),
                    finished_at: lib::ms_of(g, "finishDateAt"),
                    done_before,
                    done_count: done_months.len(),
                    current: current.into(),
                    replaying: done_before && current == "PLAYING",
                    price: lib::num_of(g, "price").unwrap_or(0.0),
                    activities: newest_first(acts.iter().copied()),
                    launch: self.launch.get(id).map(|b| launch_view(&b.path, b.via_steam, env)),
                    beat: beat::field(g).map(Some).or_else(|| self.beat.games.contains_key(id).then_some(None)),
                }
            })
            .collect()
    }

    fn sessions<'a>(&self, merged: &'a Value, keep: impl Fn(&'a Value) -> bool) -> Vec<SessionView> {
        let pending: HashSet<&str> = self.ops.iter().filter(|op| op.pending()).map(Op::id).collect();
        let noted: HashSet<&str> = self
            .ops
            .iter()
            .filter(|op| op.pending())
            .filter_map(|op| match &op.change {
                Change::SetNote { session_id, .. } => Some(session_id.as_str()),
                _ => None,
            })
            .collect();
        let mut out: Vec<SessionView> = lib::list(merged, "sessions")
            .iter()
            .filter(|s| keep(s))
            .map(|s| {
                let hours = lib::num_of(s, "durationDecimal").unwrap_or(0.0);
                let ended_at = lib::ms_of(s, "savedAt");
                SessionView {
                    id: lib::str_of(s, "id").into(),
                    game_id: lib::str_of(s, "gameId").into(),
                    hours,
                    day: lib::ms_of(s, "date").unwrap_or(0),
                    started_at: ended_at.map(|end| end - (hours * 3_600_000.0) as i64),
                    ended_at,
                    pending: pending.contains(lib::str_of(s, "id")) || noted.contains(lib::str_of(s, "id")),
                    note: Some(lib::str_of(s, "note").to_string()).filter(|n| !n.is_empty()),
                }
            })
            .collect();
        out.sort_by_key(|s| std::cmp::Reverse(s.ended_at.unwrap_or(s.day)));
        out
    }

    pub fn dashboard(&self) -> Dashboard {
        let merged = self.merged();
        let mut recent = self.sessions(&merged, |_| true);
        recent.truncate(6); // the page shows five; the sixth says there are more
        stats::dashboard(&merged, self.watcher.now(), recent)
    }

    /// One of the site's settings (`lib::SETTINGS`). A change is one more operation for the file; nothing
    /// else of the settings is touched.
    pub fn set_setting(&mut self, key: &str, value: &str) -> Result<(), &'static str> {
        if !lib::values_of(key).is_some_and(|all| all.contains(&value)) {
            return Err("failed");
        }
        let merged = self.merged();
        if lib::setting(&merged, key) == value {
            return Ok(());
        }
        // A change that has not left this computer is replaced, keeping what the file had before it.
        let unsent = |op: &Op| matches!(&op.change, Change::SetSetting { key: of, .. } if of == key) && self.never_sent(op);
        let before = self.ops.iter().find(|op| unsent(op)).and_then(|op| match &op.change {
            Change::SetSetting { from, .. } => Some(from.clone()),
            _ => None,
        });
        let replaced: HashSet<String> = self.ops.iter().filter(|op| unsent(op)).map(|op| op.id().to_string()).collect();
        // Chosen back: nothing is left to send.
        let back = before.as_ref().is_some_and(|from| lib::known_value(key, from.as_str()) == value);
        let then = (!back).then(|| Change::SetSetting {
            key: key.into(),
            from: before.unwrap_or_else(|| lib::raw_setting(&merged, key)),
            to: value.into(),
            at: self.watcher.now(),
            id: uuid::Uuid::new_v4().to_string(),
        });
        self.replace_ops(|op| replaced.contains(op.id()), then)?;
        self.dirty = true;
        Ok(())
    }

    /// Is there anything to make a file on Drive of? A setting or a blocklist of an empty launcher is not.
    pub fn has_content(&self) -> bool {
        let settings_only = |op: &Op| matches!(op.change, Change::SetSetting { .. } | Change::Blocklist { .. });
        self.library.is_some() || self.ops.iter().any(|op| op.pending() && !settings_only(op))
    }

    pub fn streak(&self, merged: &Value) -> Streak {
        stats::streak_of(merged, self.watcher.now())
    }

    pub fn streak_days(&self) -> Vec<StreakDay> {
        self.streak(&self.merged()).days
    }

    pub fn day_games(&self, day: i64) -> Vec<GameHours> {
        stats::day_games(&self.merged(), day)
    }

    /// Every session of the library, newest first; asked for only when the window with them opens.
    pub fn all_sessions(&self) -> Vec<SessionView> {
        let merged = self.merged();
        self.sessions(&merged, |_| true)
    }

    pub fn game_sessions(&self, game_id: &str) -> Vec<SessionView> {
        let merged = self.merged();
        self.sessions(&merged, |s| lib::str_of(s, "gameId") == game_id)
    }

    /// Awards what `merged` has earned and returns all achievements.
    pub fn achievements(&mut self, merged: &Value) -> Vec<Achievement> {
        let now = self.watcher.now();
        let values = achievements::values(merged, now);
        if achievements::update(&mut self.book, &values, now) {
            self.save_book();
        }
        achievements::list(&self.book, &values)
    }

    pub fn achievement_summary(&mut self, merged: &Value) -> Summary {
        let all = self.achievements(merged);
        let fresh = &self.book.fresh;
        Summary {
            earned: all.iter().filter(|a| a.earned).count(),
            total: all.len(),
            fresh: all.into_iter().filter(|a| fresh.contains(&a.id)).collect(),
        }
    }

    /// The user has been shown these.
    pub fn achievements_seen(&mut self, ids: &[String]) {
        let before = self.book.fresh.len();
        self.book.fresh.retain(|id| !ids.contains(id));
        if self.book.fresh.len() != before {
            self.save_book();
        }
    }

    fn save_book(&self) {
        // Not written: the worst is a trophy announced twice.
        let _ = data::write_json(&self.dir.join("achievements.json"), &self.book);
    }

    /// The level of `merged` and what there is to congratulate on.
    pub fn level(&mut self, merged: &Value) -> LevelView {
        let (points, sessions) = level::sessions(merged);
        let now = level::of(points);
        let seen = self.shown.seen;
        // Level 1 is nothing to celebrate, but it is remembered: the next one is then a level-up.
        if now.level == 1 && sessions > 0 && seen.is_none() {
            self.show_level(1);
        }
        let celebrate = (now.level > seen.unwrap_or(1)).then(|| Celebrate { from: seen.unwrap_or(1), to: now.level, counted: seen.is_none() });
        LevelView { level: now.level, xp: now.xp, need: level::NEED, sessions, celebrate }
    }

    /// The user closed the window of the new level. A level that fell does not take `seen` with it.
    pub fn level_seen(&mut self) {
        let now = level::of(level::sessions(&self.merged()).0).level;
        self.show_level(now.max(self.shown.seen.unwrap_or(1)));
    }

    fn show_level(&mut self, seen: u64) {
        self.shown.seen = Some(seen);
        // Not written: the worst is a congratulation shown twice.
        let _ = data::write_json(&self.dir.join("level.json"), &self.shown);
    }

    pub fn timer(&self) -> Option<TimerView> {
        self.watcher.timer.as_ref().map(|t| TimerView {
            game_id: t.game_id.clone(),
            started_at: t.started_at,
            watching: self.watcher.watching(),
            phase: if self.watcher.waiting() { "waiting" } else { "running" },
        })
    }

    pub fn missing(&self) -> Vec<Missing> {
        let mut out = Vec::new();
        let mut with_sessions = HashSet::new();
        for op in self.ops.iter().filter(|op| op.missing) {
            if let Change::AddSession { session_id, game_id, started_at, ended_at, game } = &op.change {
                with_sessions.insert(game_id.as_str());
                out.push(Missing {
                    kind: "session",
                    session_id: session_id.clone(),
                    title: lib::str_of(game, "title").into(),
                    hours: (ended_at - started_at) as f64 / 3_600_000.0,
                    ended_at: *ended_at,
                });
            }
        }
        // An added game that disappeared without any session of its own.
        for op in self.ops.iter().filter(|op| op.missing) {
            if let Change::AddGame { game, .. } = &op.change {
                if !with_sessions.contains(op.id()) {
                    let at = lib::ms_of(game, "createdAt").unwrap_or(0);
                    out.push(Missing { kind: "game", session_id: op.id().into(), title: lib::str_of(game, "title").into(), hours: 0.0, ended_at: at });
                }
            }
        }
        out
    }

    pub fn pending_count(&self) -> usize {
        self.ops.iter().filter(|op| op.pending()).count()
    }

    pub fn resolve_missing(&mut self, add_back: bool) -> io::Result<()> {
        if add_back {
            for op in self.ops.iter_mut().filter(|op| op.missing) {
                (op.missing, op.restore, op.sent_at) = (false, true, None);
            }
            self.dirty = true;
        } else {
            self.ops.retain(|op| !op.missing);
        }
        self.save_ops()
    }

    // ───────── launch files ─────────

    pub fn pick(&mut self, path: PathBuf, env: &Env) -> Result<Picked, &'static str> {
        if !folder::is_allowed_file(&path, cfg!(windows)) {
            return Err("unsupported");
        }
        let target = folder::resolve_target(&path, env);
        let steam_app_id = target.as_ref().and_then(app_id_of);
        let in_steam = steam_app_id.is_some();
        let title = target
            .as_ref()
            .and_then(|t| t.dir.as_deref())
            .filter(|_| in_steam)
            .map(|d| name_of(Path::new(d)))
            .unwrap_or_else(|| path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
        let token = uuid::Uuid::new_v4().to_string();
        let launch = launch_view(&path.to_string_lossy(), true, env);
        self.picked.insert(token.clone(), path);
        Ok(Picked { token, launch, suggested_title: title, steam_app_id })
    }

    fn picked_file(&self, token: &str) -> Result<String, &'static str> {
        self.picked.get(token).or_else(|| self.scanned.get(token)).map(|p| p.to_string_lossy().into_owned()).ok_or("failed")
    }

    fn has_game(&self, id: &str) -> bool {
        lib::list(&self.merged(), "games").iter().any(|g| lib::str_of(g, "id") == id)
    }

    pub fn bind_file(&mut self, game_id: &str, token: &str, via_steam: bool) -> Result<(), &'static str> {
        let path = self.picked_file(token)?;
        if !self.has_game(game_id) {
            return Err("failed");
        }
        self.launch.insert(game_id.into(), Binding { path, via_steam });
        self.save_launch().map_err(|_| "failed")
    }

    pub fn set_via_steam(&mut self, game_id: &str, via_steam: bool) -> Result<(), &'static str> {
        self.launch.get_mut(game_id).ok_or("missing")?.via_steam = via_steam;
        self.save_launch().map_err(|_| "failed")
    }

    pub fn unbind_file(&mut self, game_id: &str) -> Result<(), &'static str> {
        self.launch.remove(game_id);
        self.save_launch().map_err(|_| "failed")
    }

    pub fn add_game(&mut self, title: &str, token: Option<&str>, via_steam: bool, steam_app_id: Option<&str>, cover_url: Option<&str>) -> Result<String, &'static str> {
        let title = title.trim();
        let steam = steam_app_id.filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()));
        if title.is_empty() {
            return Err("failed");
        }
        let cover = cover_url.unwrap_or_default().trim();
        if !valid_cover(cover) {
            return Err("cover");
        }
        let cover = match steam {
            Some(s) if cover.is_empty() => format!("https://cdn.akamai.steamstatic.com/steam/apps/{s}/library_600x900.jpg"),
            _ => cover.to_string(),
        };
        let path = token.map(|t| self.picked_file(t)).transpose()?;
        let merged = self.merged();
        let duplicate = lib::list(&merged, "games").iter().any(|g| {
            lib::str_of(g, "title").trim().to_lowercase() == title.to_lowercase() || steam.is_some_and(|id| lib::str_of(g, "steamAppId") == id)
        });
        if duplicate {
            return Err("duplicate");
        }
        let id = uuid::Uuid::new_v4().to_string();
        let now = self.watcher.now();
        let mut game = json!({
            "id": id,
            "title": title,
            "coverUrl": cover,
            "price": 0,
            "totalPlaytimeDecimal": 0,
            "hasPlatinum": false,
            "createdAt": now,
            "updatedAt": now,
        });
        if let Some(steam) = steam {
            game["steamAppId"] = json!(steam);
        }
        self.record(Op::new(Change::AddGame { game, activity: None })).map_err(|_| "failed")?;
        if let Some(path) = path {
            self.launch.insert(id.clone(), Binding { path, via_steam });
            self.save_launch().map_err(|_| "failed")?;
        }
        Ok(id)
    }

    pub fn edit_game(&mut self, game_id: &str, patch: Patch) -> Result<(), &'static str> {
        let merged = self.merged();
        let games = lib::list(&merged, "games");
        let game = games.iter().find(|g| lib::str_of(g, "id") == game_id).ok_or("failed")?;
        let mut changes = BTreeMap::new();
        let mut change = |key: &str, to: Value| {
            let from = game.get(key).cloned().unwrap_or(Value::Null);
            let same = from == to || to.as_f64().is_some_and(|n| from.as_f64() == Some(n));
            // No value and an empty one are the same to the site.
            let empty = |v: &Value| v.is_null() || v == &json!("") || v == &json!(false) || v.as_f64() == Some(0.0);
            if !same && !(empty(&from) && empty(&to)) {
                changes.insert(key.to_string(), Delta { from, to });
            }
        };
        if let Some(title) = patch.title.as_deref().map(str::trim) {
            if title.is_empty() {
                return Err("title");
            }
            let taken = |g: &Value| lib::str_of(g, "id") != game_id && lib::str_of(g, "title").trim().to_lowercase() == title.to_lowercase();
            // Two games the site already named alike must not block an edit of anything else.
            if title != lib::str_of(game, "title").trim() && games.iter().any(taken) {
                return Err("duplicate");
            }
            change("title", json!(title));
        }
        if let Some(cover) = patch.cover_url.as_deref().map(str::trim) {
            // An unchanged cover is not checked: the site accepts anything.
            if cover != lib::str_of(game, "coverUrl") {
                if !valid_cover(cover) {
                    return Err("cover");
                }
                change("coverUrl", json!(cover));
            }
        }
        if let Some(app_id) = patch.steam_app_id.as_deref().map(str::trim) {
            if app_id != lib::str_of(game, "steamAppId") {
                if app_id.len() > 12 || !app_id.bytes().all(|b| b.is_ascii_digit()) {
                    return Err("app_id");
                }
                change("steamAppId", if app_id.is_empty() { Value::Null } else { json!(app_id) });
            }
        }
        for (key, value, code, max) in [("price", patch.price, "price", f64::MAX), ("totalPlaytimeDecimal", patch.hours, "hours", 100_000.0)] {
            if let Some(n) = value {
                if lib::num_of(game, key) != Some(n) {
                    if !(n.is_finite() && (0.0..=max).contains(&n)) {
                        return Err(code);
                    }
                    change(key, json!(n));
                }
            }
        }
        let dates = [("firstLaunchAt", patch.first_launch_at), ("finishDateAt", patch.finished_at), ("lastPlayedAt", patch.last_played_at)];
        let new_date = |key| dates.iter().find(|d| d.0 == key).and_then(|d| d.1).filter(|v| *v != lib::ms_of(game, key));
        let date_after = |key| new_date(key).unwrap_or_else(|| lib::ms_of(game, key));
        if dates.iter().any(|d| new_date(d.0).is_some()) {
            // By calendar days: a finish date is a midnight, the first launch of that day is later.
            let day = |key| date_after(key).filter(|t| *t > 0).map(|t| lib::local(t).date_naive());
            let early = |key| day(key).zip(day("firstLaunchAt")).is_some_and(|(d, first)| d < first);
            if early("finishDateAt") || early("lastPlayedAt") {
                return Err("date_order");
            }
        }
        for (key, _) in dates {
            if let Some(value) = new_date(key) {
                change(key, value.map_or(Value::Null, |t| json!(t)));
            }
        }
        let mut activities = Vec::new();
        if let Some(desired) = &patch.activities {
            let old: Vec<&Value> = lib::list(&merged, "activities").iter().filter(|a| lib::str_of(a, "gameId") == game_id).collect();
            let base = patch.activities_from.as_ref().ok_or("failed")?;
            activities = activity_rows(game_id, &old, base, desired)?;
            if !activities.is_empty() {
                // Of the months as they will be, those written meanwhile included.
                let mut after = merged.clone();
                let edit = Change::EditGame { game_id: game_id.into(), at: self.watcher.now(), id: String::new(), changes: BTreeMap::new(), activities: activities.clone() };
                lib::apply(&mut after, &Op::new(edit));
                let platinum = lib::list(&after, "activities").iter().any(|a| lib::str_of(a, "gameId") == game_id && activity_view(a).has_platinum);
                change("hasPlatinum", json!(platinum));
            }
        }
        if let Some(rating) = patch.rating {
            let rating = rating.unwrap_or(0.0);
            if !(0.0..=10.0).contains(&rating) {
                return Err("failed");
            }
            let rating = (rating * 10.0).round() / 10.0; // one decimal, as on the site
            change("personalRating", if rating == 0.0 { Value::Null } else { json!(rating) });
        }
        if changes.is_empty() && activities.is_empty() {
            return Ok(());
        }
        let edit = Change::EditGame { game_id: game_id.into(), at: self.watcher.now(), id: uuid::Uuid::new_v4().to_string(), changes, activities };
        self.record(Op::new(edit)).map_err(|_| "failed")?;
        // The running timer shows the new name at once.
        if self.watcher.timer.as_ref().is_some_and(|t| t.game_id == game_id) {
            let game = lib::list(&self.merged(), "games").iter().find(|g| lib::str_of(g, "id") == game_id).cloned();
            if let (Some(timer), Some(game)) = (&mut self.watcher.timer, game) {
                timer.game = snapshot_of(game);
                self.watcher.save();
            }
        }
        Ok(())
    }

    pub fn game_detail(&self, game_id: &str) -> Result<GameDetail, &'static str> {
        let merged = self.merged();
        let g = lib::list(&merged, "games").iter().find(|g| lib::str_of(g, "id") == game_id).ok_or("failed")?;
        let activities = newest_first(lib::list(&merged, "activities").iter().filter(|a| lib::str_of(a, "gameId") == game_id));
        Ok(GameDetail {
            id: game_id.into(),
            title: lib::str_of(g, "title").into(),
            cover_url: lib::str_of(g, "coverUrl").into(),
            steam_app_id: lib::str_of(g, "steamAppId").into(),
            price: lib::num_of(g, "price").unwrap_or(0.0),
            rating: lib::num_of(g, "personalRating"),
            hours: lib::num_of(g, "totalPlaytimeDecimal").unwrap_or(0.0),
            first_launch_at: lib::ms_of(g, "firstLaunchAt"),
            finished_at: lib::ms_of(g, "finishDateAt"),
            last_played_at: lib::ms_of(g, "lastPlayedAt"),
            activities,
        })
    }

    pub fn set_note(&mut self, session_id: &str, text: &str) -> Result<(), &'static str> {
        let to = text.trim();
        if to.encode_utf16().count() > MAX_NOTE {
            return Err("note");
        }
        let merged = self.merged();
        let session = lib::list(&merged, "sessions").iter().find(|s| lib::str_of(s, "id") == session_id).ok_or("failed")?;
        let from = Some(lib::str_of(session, "note").to_string()).filter(|n| !n.is_empty());
        if from.as_deref().unwrap_or("") != to {
            let change = Change::SetNote {
                session_id: session_id.into(),
                game_id: lib::str_of(session, "gameId").into(),
                from,
                to: to.into(),
                at: self.watcher.now(),
                id: uuid::Uuid::new_v4().to_string(),
            };
            self.record(Op::new(change)).map_err(|_| "failed")?;
        }
        if self.ask_note.as_ref().is_some_and(|a| a.session_id == session_id) {
            self.ask_note = None;
        }
        Ok(())
    }

    pub fn set_status(&mut self, game_id: &str, status: &str) -> Result<(), &'static str> {
        if !["PLANS", "PLAYING", "DONE", "DROPPED"].contains(&status) || !self.has_game(game_id) {
            return Err("failed");
        }
        let merged = self.merged();
        let acts: Vec<&Value> = lib::list(&merged, "activities").iter().filter(|a| lib::str_of(a, "gameId") == game_id).collect();
        let at = self.watcher.now();
        let month = lib::month_at(at);
        let done_before = done_elsewhere(&acts, month);
        // Its status for the site stays Done whatever the month says, so "Plans" would do nothing visible.
        if done_before && status == "PLANS" {
            return Err("locked");
        }
        // It is the month's status that changes; without one, nothing to do if the game reads so already.
        let from = lib::month_activity(&merged, game_id, month).map(|a| lib::str_of(a, "status").to_string());
        let same = match &from {
            Some(from) => from == status,
            None => !done_before && lib::status(&acts) == status,
        };
        // While its timer runs, Done or Dropped is said again: the session would turn the month back to Playing.
        let running = matches!(status, "DONE" | "DROPPED") && self.watcher.timer.as_ref().is_some_and(|t| t.game_id == game_id);
        if same && !running {
            return Ok(());
        }
        let change = Change::SetStatus { game_id: game_id.into(), status: status.into(), from, at, id: uuid::Uuid::new_v4().to_string() };
        self.record(Op::new(change)).map_err(|_| "failed")
    }

    // ───────── deleting ─────────

    /// Was the operation in an upload whose answer has not arrived? Then it may be on Drive already.
    fn in_flight(&self, id: &str) -> bool {
        self.cursor.attempt.as_ref().is_some_and(|a| a.ids.iter().any(|x| x == id))
    }

    /// Has the addition never left this computer: then taking it out of the journal undoes it.
    fn never_sent(&self, op: &Op) -> bool {
        op.sent_at.is_none() && !self.in_flight(op.id()) && !self.library.as_ref().is_some_and(|l| lib::contains(l, op))
    }

    /// Takes operations out of the journal and records `then`; on a write error nothing is changed.
    fn replace_ops(&mut self, remove: impl Fn(&Op) -> bool, then: Option<Change>) -> Result<(), &'static str> {
        let before = self.ops.clone();
        self.ops.retain(|op| !remove(op));
        let written = match then {
            Some(change) => self.record(Op::new(change)),
            None => self.save_ops(),
        };
        written.map_err(|_| {
            self.ops = before;
            "failed"
        })
    }

    pub fn delete_session(&mut self, session_id: &str) -> Result<(), &'static str> {
        let merged = self.merged();
        let session = lib::list(&merged, "sessions").iter().find(|s| lib::str_of(s, "id") == session_id).ok_or("failed")?;
        let game_id = lib::str_of(session, "gameId").to_string();
        let addition = |op: &Op| match &op.change {
            Change::AddSession { .. } => op.id() == session_id,
            Change::SetNote { session_id: of, .. } => of == session_id, // its note goes with it
            _ => false,
        };
        let unsent = self.ops.iter().any(|op| matches!(op.change, Change::AddSession { .. }) && op.id() == session_id && self.never_sent(op));
        let then = (!unsent).then(|| Change::DeleteSession {
            session_id: session_id.into(),
            game_id,
            at: self.watcher.now(),
            id: uuid::Uuid::new_v4().to_string(),
        });
        self.replace_ops(addition, then)?;
        if self.ask_note.as_ref().is_some_and(|a| a.session_id == session_id) {
            self.ask_note = None;
        }
        Ok(())
    }

    /// The launch file stays bound until the deletion is sent: the site may have a reason to keep the game.
    pub fn delete_game(&mut self, game_id: &str) -> Result<(), &'static str> {
        if self.launching || self.watcher.timer.as_ref().is_some_and(|t| t.game_id == game_id) {
            return Err("busy");
        }
        let merged = self.merged();
        let game = lib::list(&merged, "games").iter().find(|g| lib::str_of(g, "id") == game_id).ok_or("failed")?;
        let title = lib::str_of(game, "title").to_string();
        let copy = serde_json::to_vec(&merged).map_err(|_| "failed")?;
        data::snapshot(&self.dir, &copy).map_err(|_| "failed")?;

        let unsent = self.ops.iter().any(|op| matches!(op.change, Change::AddGame { .. }) && op.game_id() == game_id && self.never_sent(op));
        let removed = self.ops.iter().enumerate().filter(|(_, op)| op.game_id() == game_id).map(|(at, op)| lib::Removed { at, op: op.clone() }).collect();
        let then = (!unsent).then(|| {
            // Every session known here, also those already deleted here or gone missing.
            let mut ids: Vec<String> = [Some(&merged), self.library.as_ref()]
                .into_iter()
                .flatten()
                .flat_map(|l| lib::list(l, "sessions"))
                .filter(|s| lib::str_of(s, "gameId") == game_id)
                .map(|s| lib::str_of(s, "id").to_string())
                .chain(self.ops.iter().filter(|op| op.game_id() == game_id).filter_map(|op| match &op.change {
                    Change::AddSession { session_id, .. } | Change::DeleteSession { session_id, .. } => Some(session_id.clone()),
                    _ => None,
                }))
                .collect();
            ids.sort();
            ids.dedup();
            Change::DeleteGame { game_id: game_id.into(), title, at: self.watcher.now(), id: uuid::Uuid::new_v4().to_string(), session_ids: ids, removed }
        });
        self.replace_ops(|op| op.game_id() == game_id, then)?;
        if self.ask_note.as_ref().is_some_and(|a| a.game_id == game_id) {
            self.ask_note = None;
        }
        if unsent && self.launch.remove(game_id).is_some() {
            self.save_launch().map_err(|_| "failed")?;
        }
        Ok(())
    }

    /// Games whose deletion waits to be sent.
    fn deleting(&self) -> Vec<String> {
        self.ops.iter().filter(|op| matches!(op.change, Change::DeleteGame { .. })).map(|op| op.game_id().to_string()).collect()
    }

    /// Forgets the launch files of the games whose deletion (`before`) has arrived.
    fn unbind_deleted(&mut self, before: Vec<String>) -> io::Result<()> {
        let waiting = self.deleting();
        let mut changed = false;
        for id in before {
            if !waiting.contains(&id) && !self.has_game(&id) {
                changed |= self.launch.remove(&id).is_some();
            }
        }
        if changed {
            self.save_launch()?;
        }
        Ok(())
    }

    /// Adds an operation and writes the journal; on a write error nothing is changed.
    fn record(&mut self, op: Op) -> io::Result<()> {
        if self.ops.iter().any(|o| o.id() == op.id()) {
            return Ok(());
        }
        self.record_all(vec![op])
    }

    /// New operations, the journal written once.
    fn record_all(&mut self, ops: Vec<Op>) -> io::Result<()> {
        let before = self.ops.clone();
        for op in ops {
            self.follow_edit(&op);
            self.ops.push(op);
        }
        lib::reconcile(self.library.as_ref(), &mut self.ops, false, now_ms());
        if let Err(e) = self.save_ops() {
            self.ops = before;
            return Err(e);
        }
        self.dirty = true;
        Ok(())
    }

    /// The copies of the game kept for "add them back" follow its edits.
    fn follow_edit(&mut self, op: &Op) {
        if let Change::EditGame { game_id, changes, .. } | Change::SteamUpdate { game_id, changes, .. } = &op.change {
            for stored in &mut self.ops {
                let (game, with_picture) = match &mut stored.change {
                    Change::AddGame { game, .. } => (game, true),
                    Change::AddSession { game, .. } => (game, false),
                    _ => continue,
                };
                if lib::str_of(game, "id") != game_id {
                    continue;
                }
                for (key, delta) in changes {
                    match game.as_object_mut() {
                        Some(o) if delta.to.is_null() => _ = o.shift_remove(key),
                        Some(o) => _ = o.insert(key.clone(), delta.to.clone()),
                        None => {}
                    }
                }
                if !with_picture {
                    *game = snapshot_of(game.take());
                }
            }
        }
    }

    // ───────── Steam and the blocklist ─────────

    /// Compares what Steam answered with the library (`fetchGames` of the site) and keeps both.
    pub fn steam_review(&mut self, games: Vec<SteamGame>) -> SteamReview {
        let review = steam::review(&self.merged(), &games);
        self.steam = games;
        self.steam_shown = review.items.iter().map(|i| (i.appid, i.clone())).collect();
        review
    }

    pub fn steam_forget(&mut self) {
        self.steam.clear();
        self.steam_shown.clear();
    }

    /// `handleImport` of the site, all choices in one write of the journal. Every game is compared again:
    /// one that is no longer what the user was shown is left alone.
    pub fn steam_import(&mut self, choices: &[SteamChoice]) -> Result<Imported, &'static str> {
        let merged = self.merged();
        let now = self.watcher.now();
        let mut current: HashMap<u64, SteamItem> = steam::review(&merged, &self.steam).items.into_iter().map(|i| (i.appid, i)).collect();
        let mut statuses: HashMap<(&str, (i64, i64)), &str> = HashMap::new();
        for act in lib::list(&merged, "activities") {
            statuses.entry((lib::str_of(act, "gameId"), lib::year_month(act))).or_insert(lib::str_of(act, "status"));
        }
        let (mut ops, mut done, mut out) = (Vec::new(), HashSet::new(), Imported::default());
        for choice in choices {
            if !["PLANS", "PLAYING", "DONE", "DROPPED"].contains(&choice.status.as_str()) {
                return Err("failed");
            }
            let Some(item) = current.remove(&choice.appid) else { continue };
            let game_of = |i: &SteamItem| i.local.as_ref().map(|l| l.game_id.clone());
            if self.steam_shown.get(&choice.appid).is_none_or(|shown| game_of(shown) != game_of(&item)) {
                continue;
            }
            done.insert(choice.appid);
            let month = lib::month_at(item.last_played_at.unwrap_or(now));
            let id = uuid::Uuid::new_v4().to_string();
            let change = match &item.local {
                None => {
                    out.added += 1;
                    let mut game = json!({
                        "id": id,
                        "steamAppId": item.appid.to_string(),
                        "title": item.name,
                        "coverUrl": format!("https://cdn.akamai.steamstatic.com/steam/apps/{}/library_600x900.jpg", item.appid),
                        "price": 0,
                        "totalPlaytimeDecimal": item.hours,
                        "hasPlatinum": false,
                    });
                    if let Some(t) = item.last_played_at {
                        game["lastPlayedAt"] = json!(t);
                    }
                    game["createdAt"] = json!(now);
                    game["updatedAt"] = json!(now);
                    let activity = lib::activity(&uuid::Uuid::new_v4().to_string(), &id, month, &choice.status, item.last_played_at);
                    Change::AddGame { game, activity: Some(activity) }
                }
                Some(local) => {
                    out.updated += 1;
                    let hours = match choice.resolution {
                        Resolution::Replace => item.hours,
                        Resolution::Add => local.hours + item.hours,
                    };
                    let mut changes = BTreeMap::from([("totalPlaytimeDecimal".to_string(), Delta { from: json!(local.hours), to: json!(hours) })]);
                    if local.by_title {
                        changes.insert("steamAppId".into(), Delta { from: Value::Null, to: json!(item.appid.to_string()) });
                    }
                    Change::SteamUpdate {
                        from: statuses.get(&(local.game_id.as_str(), month)).map(|s| s.to_string()),
                        game_id: local.game_id.clone(),
                        at: now,
                        id,
                        changes,
                        last_played_at: item.last_played_at,
                        year: month.0,
                        month: month.1,
                        status: choice.status.clone(),
                    }
                }
            };
            ops.push(Op::new(change));
        }
        if !ops.is_empty() {
            self.record_all(ops).map_err(|_| "failed")?;
            // Importing the same answer again must not add the hours twice.
            self.steam.retain(|g| !done.contains(&g.appid));
        }
        Ok(out)
    }

    pub fn blocklist(&self) -> Vec<Blocked> {
        lib::list(&self.merged(), "blocklist")
            .iter()
            .filter_map(|b| lib::appid_of(b).map(|appid| Blocked { appid, name: lib::str_of(b, "name").into() }))
            .collect()
    }

    /// Adds or removes entries of the site's blocklist, one operation each. A change that has not left
    /// this computer is taken back instead of being answered with another.
    pub fn set_blocked(&mut self, entries: &[Blocked], blocked: bool) -> Result<(), &'static str> {
        let ids: HashSet<u64> = entries.iter().map(|e| e.appid).collect();
        let opposite: HashSet<String> = self
            .ops
            .iter()
            .filter(|op| matches!(&op.change, Change::Blocklist { appid, blocked: b, .. } if *b != blocked && ids.contains(appid)) && self.never_sent(op))
            .map(|op| op.id().to_string())
            .collect();
        let before = self.ops.clone();
        self.ops.retain(|op| !opposite.contains(op.id()));
        let listed: HashSet<u64> = self.blocklist().iter().map(|b| b.appid).collect();
        let at = self.watcher.now();
        let ops = entries
            .iter()
            .filter(|e| listed.contains(&e.appid) != blocked)
            .map(|e| Op::new(Change::Blocklist { appid: e.appid, name: e.name.clone(), blocked, at, id: uuid::Uuid::new_v4().to_string() }))
            .collect();
        self.record_all(ops).map_err(|_| {
            self.ops = before;
            "failed"
        })
    }

    pub fn clear_blocklist(&mut self) -> Result<(), &'static str> {
        let all = self.blocklist();
        self.set_blocked(&all, false)
    }

    // ───────── time to beat ─────────

    /// The games to ask IGDB about. `all`: every game without data, not only those never or long ago asked.
    pub fn beat_due(&self, all: bool) -> Vec<Wanted> {
        let now = self.watcher.now();
        lib::list(&self.merged(), "games")
            .iter()
            .filter(|g| beat::field(g).is_none() && self.beat.due(lib::str_of(g, "id"), now, all))
            .map(wanted)
            .collect()
    }

    pub fn beat_wanted(&self, game_id: &str) -> Option<Wanted> {
        lib::list(&self.merged(), "games").iter().find(|g| lib::str_of(g, "id") == game_id).map(wanted)
    }

    pub fn beat_of(&self, game_id: &str) -> Option<Beat> {
        lib::list(&self.merged(), "games").iter().find(|g| lib::str_of(g, "id") == game_id).and_then(beat::field)
    }

    /// Keeps what was found (`manual`: chosen by hand). Nothing is sent before `beat_finish`.
    pub fn beat_store(&mut self, found: Vec<(String, Option<Times>)>, manual: bool) -> Result<(), &'static str> {
        let now = self.watcher.now();
        for (id, times) in found {
            // Never older than what it replaces, whatever the clock of the other computer said.
            let after = self.beat_of(&id).map_or(0, |b| b.updated_at + 1);
            self.beat.games.insert(id, beat::Entry { data: times, manual, updated_at: now.max(after) });
        }
        self.save_beat().map_err(|_| "failed")
    }

    /// The end of a search that changed something: one upload for all of it.
    pub fn beat_finish(&mut self) {
        if self.library.as_ref().is_some_and(|l| self.beat.differs(l)) {
            (self.beat.send, self.dirty) = (true, true);
            let _ = self.save_beat(); // not written: the next upload takes it along anyway
        }
    }

    /// Is an upload wanted for the times alone?
    pub fn beat_waiting(&self) -> bool {
        self.beat.send
    }

    fn save_beat(&self) -> io::Result<()> {
        data::write_json(&self.dir.join("beat.json"), &self.beat)
    }

    /// Times that came with the library are kept beside it too.
    fn absorb_beat(&mut self) {
        if self.library.as_ref().is_some_and(|l| self.beat.absorb(l)) {
            let _ = self.save_beat();
        }
    }

    // ───────── backup file ─────────

    /// Writes what would go to Drive, changes not sent included, as a new file in `folder`.
    pub fn export_backup(&self, folder: &Path) -> io::Result<PathBuf> {
        let now = self.watcher.now();
        let mut body = self.merged();
        body["exportedAt"] = json!(now);
        body["version"] = json!(3);
        let bytes = serde_json::to_vec_pretty(&body)?;
        let day = lib::local(now).format("%Y-%m-%d");
        write_new(folder, &format!("chronex-backup-{day}"), "json", &bytes)
    }

    // ───────── the numbers of the game page and of a year ─────────

    pub fn game_stats(&self, game_id: &str) -> GameStats {
        recap::game_stats(&self.merged(), game_id, self.watcher.now())
    }

    pub fn recap_years(&self) -> Vec<RecapYear> {
        recap::years(&self.merged())
    }

    pub fn recap(&self, year: i32) -> Recap {
        recap::recap(&self.merged(), year, self.watcher.now())
    }

    // ───────── timer and launch ─────────

    pub fn busy(&self) -> bool {
        self.watcher.timer.is_some() || self.launching
    }

    fn start(&mut self, game_id: &str) -> Result<i64, &'static str> {
        let game = lib::list(&self.merged(), "games").iter().find(|g| lib::str_of(g, "id") == game_id).cloned().ok_or("failed")?;
        let started_at = self.watcher.now();
        self.watcher.timer = Some(Timer { game_id: game_id.into(), started_at, session_id: uuid::Uuid::new_v4().to_string(), game: snapshot_of(game) });
        Ok(started_at)
    }

    /// A game without a file: the timer is stopped by hand.
    pub fn start_timer(&mut self, game_id: &str) -> Result<(), &'static str> {
        if self.busy() {
            return Err("busy");
        }
        let started_at = self.start(game_id)?;
        self.watcher.sync(Some(started_at));
        Ok(())
    }

    /// Checks the bound file and remembers what runs already. Follow with `finish_play`.
    pub fn prepare_play(&mut self, game_id: &str, env: &Env) -> Result<Plan, &'static str> {
        if self.busy() {
            return Err("busy");
        }
        let binding = self.launch.get(game_id).cloned().ok_or("missing")?;
        let file = PathBuf::from(&binding.path);
        if !file.exists() {
            return Err("missing");
        }
        if !folder::is_allowed_file(&file, cfg!(windows)) {
            return Err("unsupported");
        }
        let mut target = folder::resolve_target(&file, env);
        // A Steam game started by its exe restarts itself through Steam: ask Steam for it instead.
        let app_id = target.as_ref().filter(|_| binding.via_steam).and_then(|t| t.exe.as_deref()).and_then(folder::steam_id_of);
        if let (Some(_), Some(t)) = (&app_id, &mut target) {
            t.store = true;
        }
        // Before the start: what already runs in the game's folder is not the game.
        self.watcher.prepare(game_id, target);
        self.launching = true;
        Ok(app_id.map_or(Plan::File(file), |id| Plan::Url(format!("steam://rungameid/{id}"))))
    }

    /// Starts the timer if the game was started (a refused UAC prompt leaves no timer).
    pub fn finish_play(&mut self, game_id: &str, launched: Result<(), &'static str>) -> Result<(), &'static str> {
        self.launching = false;
        launched?;
        let started_at = self.start(game_id)?;
        if !self.watcher.track(game_id, started_at) {
            self.watcher.sync(Some(started_at));
        }
        Ok(())
    }

    /// Writes the running timer as a session ending at `ended_at` and stops it. A failed write keeps the timer.
    fn write_session(&mut self, ended_at: i64) -> io::Result<Option<Notice>> {
        let Some(timer) = self.watcher.timer.clone() else { return Ok(None) };
        let merged = self.merged();
        let (points, sessions) = level::sessions(&merged);
        // The very first session: a level it brings is a level-up, not sessions "found in the library".
        if sessions == 0 && self.shown.seen.is_none() {
            self.show_level(1);
        }
        let game = lib::list(&merged, "games")
            .iter()
            .find(|g| lib::str_of(g, "id") == timer.game_id)
            .cloned()
            .unwrap_or_else(|| timer.game.clone());
        let title = lib::str_of(&game, "title").to_string();
        let ended_at = ended_at.max(timer.started_at);
        let (session_id, game_id) = (timer.session_id.clone(), timer.game_id.clone());
        self.record(Op::new(Change::AddSession {
            session_id: timer.session_id,
            game_id: timer.game_id,
            started_at: timer.started_at,
            ended_at,
            game: snapshot_of(game),
        }))?;
        self.watcher.timer = None;
        let hours = (ended_at - timer.started_at) as f64 / 3_600_000.0;
        let xp = level::gain(points, level::raw(hours));
        if self.settings.note_prompt {
            self.ask_note = Some(AskNote { session_id, game_id, day: lib::midnight(ended_at), hours });
        }
        Ok(Some(Notice::new("session_saved", json!({ "title": title, "hours": hours, "xp": xp }))))
    }

    pub fn stop_timer(&mut self) -> Result<Option<Notice>, &'static str> {
        let notice = self.write_session(self.watcher.now()).map_err(|_| "failed")?;
        self.watcher.sync(None);
        Ok(notice)
    }

    pub fn discard_timer(&mut self) {
        self.watcher.timer = None;
        self.watcher.sync(None);
    }

    fn title_of_timer(&self) -> String {
        self.watcher.timer.as_ref().map(|t| lib::str_of(&t.game, "title").to_string()).unwrap_or_default()
    }

    /// Acts on what the watcher found. An event stays in `watch.json` until its session is written.
    fn process_events(&mut self) -> Vec<Notice> {
        let mut notices = Vec::new();
        let events = self.watcher.events();
        if events.is_empty() {
            return notices;
        }
        for event in events {
            let ours = |started: i64, timer: &Option<Timer>| timer.as_ref().is_some_and(|t| t.started_at == started);
            match event {
                Event::Closed { started_at, ended_at, .. } if ours(started_at, &self.watcher.timer) => {
                    match self.write_session(ended_at) {
                        Ok(notice) => notices.extend(notice),
                        Err(_) => return notices, // try again on the next tick
                    }
                    self.watcher.sync(None);
                }
                Event::NotDetected { started_at, .. } if ours(started_at, &self.watcher.timer) => {
                    notices.push(Notice::new("not_detected", json!({ "title": self.title_of_timer() })));
                }
                Event::Resumed { game_id, started_at } => match &self.watcher.timer {
                    None => {
                        if self.start(&game_id).is_ok() {
                            if let Some(t) = &mut self.watcher.timer {
                                t.started_at = started_at;
                            }
                            notices.push(Notice::new("resumed", json!({ "title": self.title_of_timer() })));
                        } else {
                            self.watcher.sync(None);
                        }
                    }
                    Some(t) => {
                        let current = t.started_at;
                        self.watcher.sync(Some(current));
                    }
                },
                _ => {}
            }
        }
        self.watcher.clear_events();
        notices
    }

    /// Once a second.
    pub fn tick(&mut self) -> Vec<Notice> {
        self.watcher.tick();
        self.process_events()
    }

    /// At startup: go on where `watch.json` left off.
    pub fn resume(&mut self) -> Vec<Notice> {
        self.watcher.resume();
        self.process_events()
    }

    // ───────── the profile ─────────

    pub fn profile_stats(&self) -> profile::Stats {
        profile::stats(&self.merged(), self.watcher.now())
    }

    /// What the user saves in the profile's window. An empty picture removes it.
    pub fn save_profile(&mut self, name: &str, avatar: String, banner: String) -> Result<(), &'static str> {
        let good = |p: &str, max| p.is_empty() || profile::is_picture(p, max);
        if !good(&avatar, profile::AVATAR_MAX) || !good(&banner, profile::BANNER_MAX) {
            return Err("failed");
        }
        // Later than the one before even by a clock behind: a time from the future must not block edits.
        let updated_at = self.watcher.now().max(self.profile.updated_at.saturating_add(1));
        let next = Profile { name: profile::clean_name(name), avatar, banner, updated_at, asked: true, ..Profile::default() };
        data::write_json(&self.dir.join("profile.json"), &next).map_err(|_| "failed")?;
        self.profile = next;
        self.dirty = true;
        Ok(())
    }

    /// Is the window asking for a nickname due? Signed in, Drive has to be looked at first.
    pub fn asks_name(&self, signed_in: bool) -> bool {
        self.profile.name.is_empty() && !self.profile.asked && (!signed_in || self.cursor.profile.checked)
    }

    /// The answer to that window: a nickname, or None for "Later". It does not come again.
    pub fn answer_name(&mut self, name: Option<&str>) -> Result<(), &'static str> {
        if let Some(name) = name {
            return self.save_profile(name, self.profile.avatar.clone(), self.profile.banner.clone());
        }
        // Not a change of the profile: its time stays, and nothing is sent.
        self.profile.asked = true;
        data::write_json(&self.dir.join("profile.json"), &self.profile).map_err(|_| "failed")
    }

    /// The profile of the file on Drive. It is taken if it is newer, and whatever its time when this device
    /// has not met the account's file yet: a name typed on a new device must not take the pictures away.
    pub fn adopt_profile(&mut self, mut file: Profile, modified_time: &str) -> io::Result<()> {
        let mark = &mut self.cursor.profile;
        let first = mark.modified_time.is_none();
        (mark.sent, mark.modified_time) = (file.updated_at, Some(modified_time.into()));
        if file.updated_at > 0 && (first || file.updated_at > self.profile.updated_at) {
            mark.held = None;
            file.asked = self.profile.asked || !file.name.is_empty();
            data::write_json(&self.dir.join("profile.json"), &file)?;
            self.profile = file;
        }
        self.save_cursor()
    }

    // ───────── import and sync ─────────

    /// Deletes the library of this computer (Drive is not touched). It is kept in `snapshots` first, with
    /// the changes not sent yet. Settings and launch files stay. Sign out before, or a sync brings it back.
    pub fn clear(&mut self) -> Result<(), &'static str> {
        if self.busy() {
            return Err("busy");
        }
        if self.library.is_some() || !self.ops.is_empty() {
            let copy = serde_json::to_vec(&self.merged()).map_err(|_| "failed")?;
            data::snapshot(&self.dir, &copy).map_err(|_| "failed")?;
        }
        // The library goes last: without it nothing is left that could be sent or reported as missing.
        for name in ["achievements.json", "level.json", "beat.json", "profile.json", "sync.json", "ops.json", "library.json"] {
            match std::fs::remove_file(self.dir.join(name)) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err("failed"),
                _ => {}
            }
        }
        (self.library, self.cursor, self.dirty) = (None, Cursor::default(), false);
        (self.shown, self.book, self.profile) = (Shown::default(), Book::default(), Profile::default());
        self.ask_note = None;
        self.steam_forget();
        self.beat = beat::Book::default();
        self.ops.clear();
        self.generation += 1;
        self.watcher.sync(None);
        Ok(())
    }

    /// Returns the number of games. The former library is kept in `snapshots`.
    pub fn import(&mut self, text: &str) -> Result<usize, &'static str> {
        let library = lib::validate(text)?;
        let count = lib::list(&library, "games").len();
        self.keep_old_library().map_err(|_| "failed")?;
        // First forget which Drive file the old copy was: Drive must win over an imported one.
        self.cursor.modified_time = None;
        self.cursor.from_import = true;
        self.save_cursor().map_err(|_| "failed")?;
        // Loading a file by hand that still has something deleted here takes that deletion back.
        // (Sessions deleted one by one before their game stay deleted.)
        self.ops.retain(|op| match &op.change {
            Change::DeleteSession { session_id, .. } => !lib::list(&library, "sessions").iter().any(|s| lib::str_of(s, "id") == session_id),
            _ => true,
        });
        lib::restore_games(&mut self.ops, |id, _| lib::list(&library, "games").iter().any(|g| lib::str_of(g, "id") == id));
        self.library = Some(library);
        self.save_library().map_err(|_| "failed")?;
        lib::reconcile(self.library.as_ref(), &mut self.ops, false, now_ms());
        self.save_ops().map_err(|_| "failed")?;
        self.absorb_beat();
        self.generation += 1;
        Ok(count)
    }

    fn keep_old_library(&self) -> io::Result<()> {
        match &self.library {
            Some(old) => data::snapshot(&self.dir, &serde_json::to_vec(old)?),
            None => Ok(()),
        }
    }

    /// The sent operations of another account say nothing about this one's file.
    pub fn use_account(&mut self, email: &str) -> io::Result<()> {
        if self.cursor.account.as_deref() == Some(email) {
            return Ok(());
        }
        if self.cursor.account.is_some() {
            self.ops.retain(|op| op.sent_at.is_none());
            for op in &mut self.ops {
                if let Change::DeleteGame { removed, .. } = &mut op.change {
                    removed.retain(|r| r.op.sent_at.is_none());
                }
            }
            self.save_ops()?;
            // The other account's library gives way like an imported one: kept in snapshots, with a notice.
            // Nor do its pictures go to this account by themselves.
            let profile = profile::Mark { held: Some(self.profile.updated_at), ..Default::default() };
            self.cursor = Cursor { from_import: true, profile, ..Cursor::default() };
            self.generation += 1;
        }
        self.cursor.account = Some(email.into());
        self.save_cursor()
    }

    /// Takes the file downloaded from Drive as the new library. Returns true when it replaced an imported one.
    pub fn adopt(&mut self, text: &str, library: Value, file_id: &str, modified_time: &str) -> io::Result<bool> {
        let changed = self.cursor.modified_time.as_deref() != Some(modified_time) || self.cursor.file_id.as_deref() != Some(file_id);
        if changed {
            data::snapshot(&self.dir, text.as_bytes())?;
        }
        let deleting = self.deleting();
        let mut replaced = false;
        if self.cursor.from_import {
            let same = |v: &Value| {
                let mut v = v.clone();
                if let Some(o) = v.as_object_mut() {
                    o.remove("exportedAt");
                }
                v
            };
            replaced = self.library.as_ref().is_some_and(|old| same(old) != same(&library));
            if replaced {
                self.keep_old_library()?;
            }
        }
        // Played somewhere else since the user deleted it: the game stays, and so do its changes.
        for title in lib::restore_games(&mut self.ops, |id, known| lib::has_new_session(&library, id, known)) {
            self.notices.push(Notice::new("delete_kept", json!({ "title": title })));
        }
        // Our own upload whose answer was lost: everything in it has arrived.
        if let Some(attempt) = &self.cursor.attempt {
            if lib::ms_of(&library, "exportedAt") == Some(attempt.exported_at) {
                mark_sent(&mut self.ops, &attempt.ids);
            }
        }
        // Order matters: the library, then the journal, and only then the version they stand for.
        self.library = Some(library);
        self.save_library()?;
        self.absorb_beat();
        lib::reconcile(self.library.as_ref(), &mut self.ops, true, now_ms());
        // An edit that changes nothing in this file (already there, or the site is newer) is not sent.
        let mut probe = self.library.clone().unwrap_or_default();
        // A note waits with its session while the user decides about a missing one.
        let undecided: HashSet<String> = self.ops.iter().filter(|op| op.missing).map(|op| op.id().to_string()).collect();
        self.ops.retain(|op| {
            if !op.pending() || matches!(&op.change, Change::SetNote { session_id, .. } if undecided.contains(session_id)) {
                return true;
            }
            // Nor is an imported game that the site has added meanwhile.
            lib::apply(&mut probe, op) || !(op.is_edit() || matches!(op.change, Change::AddGame { activity: Some(_), .. }))
        });
        self.save_ops()?;
        self.unbind_deleted(deleting)?;
        self.cursor.attempt = None;
        self.cursor.file_id = Some(file_id.into());
        self.cursor.modified_time = Some(modified_time.into());
        self.cursor.from_import = false;
        self.save_cursor()?;
        Ok(replaced)
    }

    /// Are all these operations still in the journal (none taken back by a deletion)?
    pub fn still_has(&self, ids: &[String]) -> bool {
        ids.iter().all(|id| self.ops.iter().any(|op| op.id() == id))
    }

    /// Written down before an upload, see `adopt`.
    pub fn attempt(&mut self, body: &Value, ids: &[String]) -> io::Result<()> {
        self.cursor.attempt = lib::ms_of(body, "exportedAt").map(|exported_at| Attempt { exported_at, ids: ids.to_vec() });
        self.save_cursor()
    }

    /// The downloaded library with the pending operations in it, and their ids. None: nothing to send.
    pub fn build_upload(&self, now: i64) -> Option<(Value, Vec<String>)> {
        let ids: Vec<String> = self.ops.iter().filter(|op| op.pending()).map(|op| op.id().to_string()).collect();
        if ids.is_empty() && !(self.beat.send && self.library.as_ref().is_some_and(|l| self.beat.differs(l))) {
            return None;
        }
        let mut body = self.merged();
        body["exportedAt"] = json!(now);
        Some((body, ids))
    }

    /// After a successful upload. `keep`: the body is still what the library should be.
    pub fn commit(&mut self, body: Value, ids: &[String], file_id: &str, modified_time: &str, keep: bool) -> io::Result<()> {
        if keep {
            self.library = Some(body);
            self.save_library()?;
            if self.beat.send && self.library.as_ref().is_some_and(|l| !self.beat.differs(l)) {
                self.beat.send = false;
                self.save_beat()?;
            }
        }
        let deleting = self.deleting();
        mark_sent(&mut self.ops, ids);
        self.save_ops()?;
        self.unbind_deleted(deleting)?;
        self.cursor.attempt = None;
        if keep {
            self.cursor.file_id = Some(file_id.into());
            self.cursor.modified_time = Some(modified_time.into());
            self.cursor.from_import = false;
        }
        self.save_cursor()
    }
}

/// Sent edits and deletions are forgotten: overwriting one cannot be told from a change made on the site.
fn mark_sent(ops: &mut Vec<Op>, ids: &[String]) {
    let now = now_ms();
    for op in ops.iter_mut() {
        // What a deletion holds may have been in the upload too.
        if let Change::DeleteGame { removed, .. } = &mut op.change {
            for r in removed.iter_mut().filter(|r| ids.iter().any(|id| id == r.op.id())) {
                r.op.sent_at = Some(now);
            }
            removed.retain(|r| !(r.op.is_edit() && r.op.sent_at.is_some()));
        }
        if ids.iter().any(|id| id == op.id()) {
            op.sent_at = Some(now);
            (op.missing, op.restore) = (false, false);
        }
    }
    ops.retain(|op| !(op.is_edit() && op.sent_at.is_some()));
}
