//! Sync against a fake Drive. The user's file must never lose anything.

mod common;

use chronex_launcher_lib::engine::{Engine, Settings};
use chronex_launcher_lib::sync::{sync, Drive, Report, SyncError, FILE_NAME};
use common::{Fake, Request, Tmp};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

const HOUR: i64 = 3_600_000;
const NOW: i64 = 1_794_312_000_000;

#[derive(Default)]
struct Cloud {
    file: Option<String>,
    version: u32,
    finds: u32,
    uploads: u32,
    creates: u32,
    /// On the n-th look at the metadata the "site" writes this text.
    site_writes_at: Option<(u32, String)>,
    /// The site writes before every look.
    always_changing: bool,
    /// The next upload is applied but its answer is lost.
    lose_answer: bool,
    status: Option<u16>,
    /// Runs when a request arrives, in the middle of a sync.
    on_request: Option<Box<dyn FnMut(&Request) + Send>>,
    /// `chronex-profile.json`, beside the library.
    profile: Option<String>,
    profile_version: u32,
    profile_writes: u32,
    /// Every request about the profile is refused.
    profile_down: bool,
}

impl Cloud {
    fn write(&mut self, text: String) {
        self.file = Some(text);
        self.version += 1;
    }
    fn meta(&self) -> Value {
        json!({ "id": "f1", "modifiedTime": format!("2026-11-10T00:00:{:02}.000Z", self.version) })
    }
    fn json(&self) -> Value {
        serde_json::from_str(self.file.as_deref().unwrap()).unwrap()
    }
}

struct Rig {
    tmp: Tmp,
    fake: Fake,
    cloud: Arc<Mutex<Cloud>>,
    engine: Arc<Mutex<Engine>>,
    drive: Drive,
}

/// The profile's file, apart: the counts and hooks above are of the library's.
fn answer_profile(cloud: &mut Cloud, r: &Request) -> Option<(u16, String)> {
    if cloud.profile_down {
        return Some((500, "{}".into()));
    }
    let meta = |c: &Cloud| json!({ "id": "p1", "modifiedTime": format!("2026-11-11T00:00:{:02}.000Z", c.profile_version) });
    if r.method == "GET" && r.target.starts_with("/files?") {
        let files = if cloud.profile.is_some() { vec![meta(cloud)] } else { vec![] };
        return Some((200, json!({ "files": files }).to_string()));
    }
    if r.method == "GET" {
        return Some((200, cloud.profile.clone()?));
    }
    let body = if r.method == "PATCH" {
        r.body.clone()
    } else {
        assert!(r.body.contains("\"parents\":[\"appDataFolder\"]"));
        r.body[r.body.find("\r\n\r\n{\"version\"").unwrap() + 4..r.body.rfind("\r\n--").unwrap()].to_string()
    };
    cloud.profile = Some(body);
    cloud.profile_version += 1;
    cloud.profile_writes += 1;
    Some((200, meta(cloud).to_string()))
}

fn answer(cloud: &mut Cloud, r: &Request) -> Option<(u16, String)> {
    assert_eq!(r.auth, "Bearer token");
    if r.target.contains("chronex-profile.json") || r.target.contains("/files/p1") || r.body.contains("chronex-profile.json") {
        return answer_profile(cloud, r);
    }
    if let Some(hook) = &mut cloud.on_request {
        hook(r);
    }
    if let Some(status) = cloud.status {
        return Some((status, "{}".into()));
    }
    if r.method == "GET" && r.target.starts_with("/files?") {
        assert!(r.target.contains("spaces=appDataFolder") && r.target.contains(FILE_NAME));
        cloud.finds += 1;
        if let Some((n, text)) = cloud.site_writes_at.clone() {
            if n == cloud.finds {
                cloud.write(text);
            }
        }
        if cloud.always_changing {
            let text = cloud.file.clone().unwrap();
            cloud.write(text);
        }
        let files = if cloud.file.is_some() { vec![cloud.meta()] } else { vec![] };
        return Some((200, json!({ "files": files }).to_string()));
    }
    if r.method == "GET" {
        assert!(r.target.starts_with("/files/f1?alt=media"));
        return Some((200, cloud.file.clone()?));
    }
    if r.method == "PATCH" {
        assert!(r.target.starts_with("/up/files/f1?uploadType=media"));
        cloud.uploads += 1;
        cloud.write(r.body.clone());
    } else {
        assert!(r.method == "POST" && r.target.starts_with("/up/files?uploadType=multipart"));
        assert!(r.body.contains("\"parents\":[\"appDataFolder\"]") && r.body.contains(FILE_NAME));
        cloud.creates += 1;
        let start = r.body.find("\r\n\r\n{\"games\"").or_else(|| r.body.rfind("\r\n\r\n{")).unwrap() + 4;
        let end = r.body.rfind("\r\n--").unwrap();
        cloud.write(r.body[start..end].to_string());
    }
    if std::mem::take(&mut cloud.lose_answer) {
        return None;
    }
    Some((200, cloud.meta().to_string()))
}

impl Rig {
    fn new(file: Option<Value>) -> Rig {
        let cloud = Arc::new(Mutex::new(Cloud::default()));
        if let Some(file) = file {
            cloud.lock().unwrap().write(file.to_string());
        }
        let shared = cloud.clone();
        let base = common::server(move |r| answer(&mut shared.lock().unwrap(), r));
        let tmp = Tmp::new();
        let fake = Fake::at(NOW);
        let engine = Arc::new(Mutex::new(common::engine(tmp.path(), &fake)));
        let drive = Drive { http: chronex_launcher_lib::sync::client(), api: base.clone(), upload: format!("{base}/up") };
        Rig { tmp, fake, cloud, engine, drive }
    }
    fn sync(&self) -> Result<Report, SyncError> {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(sync(&self.engine, &self.drive, "token", false))
    }
    /// The "Sync now" button.
    fn sync_now(&self) -> Result<Report, SyncError> {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(sync(&self.engine, &self.drive, "token", true))
    }
    /// One hour of `game`, recorded by hand.
    fn play(&self, game: &str) {
        let mut e = self.engine.lock().unwrap();
        e.start_timer(game).unwrap();
        self.fake.advance(HOUR);
        e.stop_timer().unwrap().unwrap();
    }
    fn cloud(&self) -> std::sync::MutexGuard<'_, Cloud> {
        self.cloud.lock().unwrap()
    }
    fn writes(&self) -> (u32, u32) {
        let c = self.cloud();
        (c.uploads, c.creates)
    }
    fn engine(&self) -> std::sync::MutexGuard<'_, Engine> {
        self.engine.lock().unwrap()
    }
    fn snapshots(&self) -> Vec<String> {
        let mut files: Vec<_> = std::fs::read_dir(self.tmp.path().join("snapshots")).map(|d| d.map(|e| e.unwrap().path()).collect()).unwrap_or_default();
        files.sort();
        files.iter().map(|f| std::fs::read_to_string(f).unwrap()).collect()
    }
}

fn site_file() -> Value {
    json!({
        "zzFutureTopLevel": { "keep": [1, 2.5, null, "ы"] },
        "games": [{ "title": "Hades", "id": "g1", "totalPlaytimeDecimal": 0.1234567890123456, "price": 19.99, "unknownField": { "a": 1 }, "createdAt": 1, "updatedAt": 1 }],
        "activities": [],
        "sessions": [{ "id": "s0", "gameId": "g1", "date": 0, "durationDecimal": 1, "note": "from the site" }],
        "blocklist": ["x"],
        "settings": { "locale": "ru" },
        "hardNumbers": [2.638344616030823e-256, 0.10000000000000002, 123456789.12345678],
        "exportedAt": 5,
        "version": 3
    })
}

fn ids(v: &Value, key: &str) -> Vec<String> {
    v[key].as_array().unwrap().iter().map(|x| x["id"].as_str().unwrap().to_string()).collect()
}

#[test]
fn the_first_sync_downloads_keeps_a_snapshot_and_sends_nothing() {
    let rig = Rig::new(Some(site_file()));
    let report = rig.sync().unwrap();
    assert!(report.changed && !report.replaced);
    assert_eq!(rig.cloud().uploads, 0);
    assert_eq!(rig.engine().library.as_ref().unwrap(), &site_file());
    assert_eq!(rig.snapshots(), [site_file().to_string()]);
    // Unchanged: not even downloaded again.
    assert_eq!(rig.sync().unwrap(), Report::default());
    assert!(rig.engine().cursor.last_sync_at.is_some());
}

#[test]
fn an_upload_adds_the_session_and_keeps_everything_else_as_it_was() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    rig.play("g1");
    assert_eq!(rig.engine().pending_count(), 1);
    rig.sync().unwrap();
    assert_eq!(rig.engine().pending_count(), 0);
    let out = rig.cloud().json();
    let before = site_file();
    for key in ["zzFutureTopLevel", "blocklist", "settings", "hardNumbers", "version"] {
        assert_eq!(out[key], before[key], "{key}");
    }
    assert_eq!(out["sessions"][0], before["sessions"][0]);
    assert_eq!(out["sessions"].as_array().unwrap().len(), 2);
    let game = &out["games"][0];
    assert_eq!(game["unknownField"], json!({ "a": 1 }));
    assert_eq!(game["price"], 19.99);
    assert_eq!(game["totalPlaytimeDecimal"].as_f64(), Some(0.1234567890123456 + 1.0));
    assert!(out["exportedAt"].as_i64().unwrap() > 5);
    // Key order is the site's, and numbers the launcher does not touch come back digit for digit.
    let text = rig.cloud().file.clone().unwrap();
    assert!(text.contains("[2.638344616030823e-256,0.10000000000000002,123456789.12345678]"), "{text}");
    assert!(text.find("zzFutureTopLevel").unwrap() < text.find("\"games\"").unwrap());
    assert!(text.find("\"title\"").unwrap() < text.find("\"id\":\"g1\"").unwrap());
    assert_eq!(rig.engine().library.as_ref().unwrap(), &out);
    assert_eq!(rig.sync().unwrap(), Report::default());
}

#[test]
fn the_site_writing_between_download_and_upload_is_not_overwritten() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    rig.play("g1");
    let mut newer = site_file();
    newer["games"].as_array_mut().unwrap().push(json!({ "id": "site-new", "title": "Added on the site" }));
    let finds = rig.cloud().finds;
    // Second look of the next sync is the one right before the upload.
    rig.cloud().site_writes_at = Some((finds + 2, newer.to_string()));
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(ids(&out, "games"), ["g1", "site-new"]);
    assert_eq!(out["sessions"].as_array().unwrap().len(), 2);
    assert_eq!(rig.cloud().uploads, 1);
}

#[test]
fn a_file_that_keeps_changing_is_given_up_without_an_upload() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    rig.play("g1");
    rig.cloud().always_changing = true;
    assert!(matches!(rig.sync(), Err(SyncError::Failed(_))));
    assert_eq!(rig.cloud().uploads, 0);
    assert_eq!(rig.engine().pending_count(), 1);
}

#[test]
fn a_repeat_after_a_lost_answer_does_not_duplicate_the_session() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    rig.play("g1");
    rig.cloud().lose_answer = true;
    assert_eq!(rig.sync(), Err(SyncError::Offline));
    assert_eq!(rig.engine().pending_count(), 1);
    assert_eq!(rig.cloud().json()["sessions"].as_array().unwrap().len(), 2);
    // Also after a restart of the launcher.
    *rig.engine() = common::engine(rig.tmp.path(), &rig.fake);
    rig.sync().unwrap();
    assert_eq!(rig.engine().pending_count(), 0);
    assert!(rig.engine().missing().is_empty());
    assert_eq!(rig.cloud().uploads, 1);
    let out = rig.cloud().json();
    assert_eq!(out["sessions"].as_array().unwrap().len(), 2);
    assert_eq!(out["games"][0]["totalPlaytimeDecimal"].as_f64(), Some(0.1234567890123456 + 1.0));
}

#[test]
fn sessions_the_site_wrote_over_are_reported_and_come_back_only_when_asked() {
    for add_back in [true, false] {
        let rig = Rig::new(Some(site_file()));
        rig.sync().unwrap();
        rig.play("g1");
        rig.sync().unwrap();
        rig.cloud().write(site_file().to_string()); // "back up my changes first" on the site
        rig.sync().unwrap();
        let missing = rig.engine().missing();
        assert_eq!((missing.len(), missing[0].kind, missing[0].title.as_str(), missing[0].hours), (1, "session", "Hades", 1.0));
        assert_eq!(rig.cloud().uploads, 1); // nothing was decided silently
        assert_eq!(rig.engine().merged()["sessions"].as_array().unwrap().len(), 1);

        rig.engine().resolve_missing(add_back).unwrap();
        rig.sync().unwrap();
        assert!(rig.engine().missing().is_empty());
        let sessions = rig.cloud().json()["sessions"].as_array().unwrap().len();
        assert_eq!((sessions, rig.cloud().uploads), if add_back { (2, 2) } else { (1, 1) });
    }
}

#[test]
fn a_deleted_game_is_not_resurrected_silently() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    rig.play("g1"); // not sent yet
    let mut without = site_file();
    without["games"] = json!([]);
    without["sessions"] = json!([]);
    rig.cloud().write(without.to_string());
    rig.sync().unwrap();
    assert_eq!(rig.cloud().uploads, 0);
    assert_eq!(rig.engine().missing().len(), 1);
    assert_eq!(rig.engine().pending_count(), 0);

    rig.engine().resolve_missing(true).unwrap();
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(ids(&out, "games"), ["g1"]);
    assert_eq!(out["sessions"].as_array().unwrap().len(), 1);
    assert_eq!(out["games"][0]["totalPlaytimeDecimal"].as_f64(), Some(0.1234567890123456 + 1.0));
}

#[test]
fn an_added_game_the_site_wrote_over_is_reported_with_its_session() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    let id = rig.engine().add_game("Celeste", None, true, None, None).unwrap();
    rig.play(&id);
    rig.sync().unwrap();
    assert_eq!(ids(&rig.cloud().json(), "games"), ["g1", id.as_str()]);
    rig.cloud().write(site_file().to_string());
    rig.sync().unwrap();
    assert_eq!(rig.engine().missing().len(), 1);
    rig.engine().resolve_missing(true).unwrap();
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(ids(&out, "games"), ["g1", id.as_str()]);
    assert_eq!(out["games"][1]["totalPlaytimeDecimal"].as_f64(), Some(1.0));
}

#[test]
fn a_newer_version_and_broken_files_are_never_written() {
    let mut newer = site_file();
    newer["version"] = json!(4);
    for (text, error) in [
        (newer.to_string(), SyncError::Newer),
        ("{\"games\":[".to_string(), SyncError::Invalid),
        ("{\"games\":{}}".to_string(), SyncError::Invalid),
        ("{\"games\":[],\"sessions\":5}".to_string(), SyncError::Invalid),
        ("<html>".to_string(), SyncError::Invalid),
    ] {
        let rig = Rig::new(Some(site_file()));
        rig.sync().unwrap();
        rig.play("g1");
        rig.cloud().write(text.clone());
        assert_eq!(rig.sync(), Err(error), "{text}");
        assert_eq!(rig.writes(), (0, 0));
        assert_eq!(rig.cloud().file.as_deref(), Some(text.as_str()));
        assert_eq!(rig.engine().pending_count(), 1);
        assert_eq!(rig.engine().library.as_ref().unwrap(), &site_file());
        assert_eq!(rig.snapshots().len(), 1); // good copies are not pushed out by bad ones
    }
}

#[test]
fn network_and_server_errors_keep_the_operations() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    rig.play("g1");
    rig.cloud().status = Some(401);
    assert_eq!(rig.sync(), Err(SyncError::Unauthorized));
    rig.cloud().status = Some(503);
    assert!(matches!(rig.sync(), Err(SyncError::Failed(_))));
    let offline = Drive { api: "http://127.0.0.1:1".into(), ..rig.drive.clone() };
    let result = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(sync(&rig.engine, &offline, "token", false));
    assert_eq!(result, Err(SyncError::Offline));
    assert_eq!(rig.engine().pending_count(), 1);
}

#[test]
fn without_a_file_one_is_created_only_out_of_a_real_library() {
    let empty = Rig::new(None);
    empty.sync().unwrap();
    assert_eq!(empty.cloud().creates, 0);

    let rig = Rig::new(None);
    rig.engine().import(&site_file().to_string()).unwrap();
    rig.sync().unwrap();
    assert_eq!(rig.cloud().creates, 1);
    assert_eq!(ids(&rig.cloud().json(), "games"), ["g1"]);
    assert_eq!(rig.sync().unwrap(), Report::default());

    // Only a game added here, no library at all.
    let added = Rig::new(None);
    let id = added.engine().add_game("Celeste", None, true, None, None).unwrap();
    added.play(&id);
    added.sync().unwrap();
    let out = added.cloud().json();
    assert_eq!((ids(&out, "games"), out["sessions"].as_array().unwrap().len(), &out["version"]), (vec![id], 1, &json!(3)));
    assert_eq!(added.engine().pending_count(), 0);
}

#[test]
fn drive_wins_over_an_imported_file_which_is_kept_in_snapshots() {
    let rig = Rig::new(Some(site_file()));
    let mine = json!({ "games": [{ "id": "old", "title": "From an old export" }], "activities": [], "sessions": [], "version": 3 });
    rig.engine().import(&mine.to_string()).unwrap();
    rig.play("old"); // its game is not in the Drive file
    let report = rig.sync().unwrap();
    assert!(report.replaced);
    assert_eq!(rig.writes(), (0, 0));
    assert_eq!(rig.cloud().json(), site_file());
    assert_eq!(rig.engine().library.as_ref().unwrap(), &site_file());
    assert!(rig.snapshots().iter().any(|s| s.contains("From an old export")));
    assert_eq!(rig.engine().missing().len(), 1);
}

#[test]
fn importing_an_old_file_while_synced_never_reaches_drive() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    let old = json!({ "games": [{ "id": "g1", "title": "Hades", "totalPlaytimeDecimal": 0 }], "version": 3 });
    rig.engine().import(&old.to_string()).unwrap();
    rig.play("g1");
    assert!(rig.sync().unwrap().replaced);
    let out = rig.cloud().json();
    assert_eq!(out["sessions"].as_array().unwrap().len(), 2);
    assert_eq!(out["blocklist"], json!(["x"]));
    assert_eq!(out["games"][0]["totalPlaytimeDecimal"].as_f64(), Some(0.1234567890123456 + 1.0));
}

#[test]
fn another_account_does_not_inherit_sent_operations() {
    let rig = Rig::new(Some(site_file()));
    rig.engine().use_account("a@example.com").unwrap();
    rig.sync().unwrap();
    rig.play("g1");
    rig.sync().unwrap();
    rig.engine().use_account("b@example.com").unwrap();
    rig.cloud().write(site_file().to_string());
    assert!(rig.sync().unwrap().replaced);
    assert!(rig.engine().missing().is_empty());
}

#[test]
fn import_checks_the_file() {
    let rig = Rig::new(None);
    let mut e = rig.engine();
    assert_eq!(e.import("nope"), Err("invalid"));
    assert_eq!(e.import("{\"games\":[],\"version\":4}"), Err("newer"));
    assert_eq!(e.import("\u{feff}{\"games\":[{\"id\":\"a\"}]}"), Ok(1));
}

#[test]
fn twenty_snapshots_and_a_broken_library_is_set_aside() {
    let tmp = Tmp::new();
    for i in 0..25 {
        chronex_launcher_lib::data::snapshot(tmp.path(), format!("{i}").as_bytes()).unwrap();
    }
    let dir = tmp.path().join("snapshots");
    let mut kept: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().path()).collect();
    kept.sort();
    assert_eq!(kept.len(), 20);
    assert_eq!(std::fs::read_to_string(&kept[0]).unwrap(), "5");

    std::fs::write(tmp.path().join("library.json"), "{half").unwrap();
    let engine = common::engine(tmp.path(), &Fake::at(NOW));
    assert!(engine.library.is_none());
    let aside: Vec<_> = std::fs::read_dir(tmp.path()).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with("library.json.broken-")).collect();
    assert_eq!(aside.len(), 1);
    assert_eq!(std::fs::read_to_string(tmp.path().join(&aside[0])).unwrap(), "{half");
}

#[test]
fn a_file_deleted_from_drive_comes_back_only_on_request() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    rig.play("g1");
    rig.cloud().file = None;
    assert_eq!(rig.sync(), Err(SyncError::Gone));
    // Also after a restart, and with nothing to send.
    *rig.engine() = common::engine(rig.tmp.path(), &rig.fake);
    assert_eq!(rig.sync(), Err(SyncError::Gone));
    assert_eq!((rig.writes(), rig.engine().pending_count()), ((0, 0), 1));
    rig.sync_now().unwrap();
    assert_eq!(rig.writes(), (0, 1));
    assert_eq!(rig.cloud().json()["sessions"].as_array().unwrap().len(), 2);
    assert_eq!(rig.engine().pending_count(), 0);
    assert_eq!(rig.sync().unwrap(), Report::default());
}

#[test]
fn an_added_game_without_sessions_is_reported_as_a_game() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    let id = rig.engine().add_game("Celeste", None, true, None, None).unwrap();
    rig.sync().unwrap();
    rig.cloud().write(site_file().to_string());
    rig.sync().unwrap();
    let missing = rig.engine().missing();
    assert_eq!((missing.len(), missing[0].kind, missing[0].session_id.as_str()), (1, "game", id.as_str()));
}

// ───────── edits of games ─────────

use chronex_launcher_lib::engine::Patch;
use chronex_launcher_lib::library::month_at;

fn title(t: &str) -> Patch {
    Patch { title: Some(t.into()), ..Patch::default() }
}

fn rating(r: f64) -> Patch {
    Patch { rating: Some(Some(r)), ..Patch::default() }
}

fn cover(c: &str) -> Patch {
    Patch { cover_url: Some(c.into()), ..Patch::default() }
}

const PICTURE: &str = "data:image/png;base64,iVBORw0KGgo=";

/// `site_file` with the game changed by `f`.
fn site_with(f: impl FnOnce(&mut Value)) -> Value {
    let mut file = site_file();
    f(&mut file);
    file
}

fn this_month(status: &str) -> Value {
    let (year, month) = month_at(NOW);
    json!({ "id": "a1", "gameId": "g1", "year": year, "month": month, "status": status, "platforms": ["PS5"], "zz": 1 })
}

fn synced(file: Value) -> Rig {
    let rig = Rig::new(Some(file));
    rig.sync().unwrap();
    rig.fake.advance(1000);
    rig
}

#[test]
fn each_field_is_sent_and_nothing_else_changes() {
    let rig = synced(site_file());
    {
        let mut e = rig.engine();
        e.edit_game("g1", title("  Hades II ")).unwrap();
        e.edit_game("g1", cover(PICTURE)).unwrap();
        e.edit_game("g1", rating(8.44)).unwrap();
        assert_eq!(e.pending_count(), 3);
        assert_eq!(e.merged()["games"][0]["title"], "Hades II");
    }
    rig.sync().unwrap();
    let out = rig.cloud().json();
    let mut expected = site_file();
    let game = &mut expected["games"][0];
    (game["title"], game["coverUrl"], game["personalRating"], game["updatedAt"]) = (json!("Hades II"), json!(PICTURE), json!(8.4), json!(NOW + 1000));
    expected["exportedAt"] = out["exportedAt"].clone();
    assert_eq!(out, expected);
    // The site's key order stays: the changed title is still first.
    assert!(rig.cloud().file.as_deref().unwrap().contains("\"games\":[{\"title\":\"Hades II\",\"id\":\"g1\""));
    assert!(rig.engine().ops.is_empty()); // sent edits are forgotten

    rig.fake.advance(1000);
    rig.engine().edit_game("g1", rating(0.0)).unwrap();
    rig.engine().edit_game("g1", cover("")).unwrap();
    rig.sync().unwrap();
    let game = rig.cloud().json()["games"][0].clone();
    assert!(game.get("personalRating").is_none());
    assert_eq!((&game["coverUrl"], &game["unknownField"]), (&json!(""), &json!({ "a": 1 })));
    assert!(rig.cloud().file.as_deref().unwrap().contains("\"title\":\"Hades II\",\"id\":\"g1\",\"totalPlaytimeDecimal\""));
}

#[test]
fn the_same_field_changed_on_the_site_later_wins_and_other_fields_still_apply() {
    let rig = synced(site_file());
    rig.engine().edit_game("g1", title("Mine")).unwrap();
    rig.engine().edit_game("g1", rating(7.0)).unwrap();
    let site = site_with(|f| {
        (f["games"][0]["title"], f["games"][0]["updatedAt"], f["games"][0]["price"]) = (json!("From the site"), json!(NOW + 5000), json!(5));
    });
    rig.cloud().write(site.to_string());
    rig.sync().unwrap();
    let game = rig.cloud().json()["games"][0].clone();
    assert_eq!((&game["title"], &game["personalRating"], &game["price"]), (&json!("From the site"), &json!(7.0), &json!(5)));
    assert_eq!(game["updatedAt"], json!(NOW + 5000)); // the maximum
    assert!(rig.engine().ops.is_empty() && rig.engine().missing().is_empty());
}

#[test]
fn an_older_change_on_the_site_gives_way_and_a_rejected_edit_is_not_uploaded() {
    let rig = synced(site_file());
    rig.engine().edit_game("g1", title("Mine")).unwrap();
    rig.cloud().write(site_with(|f| (f["games"][0]["title"], f["games"][0]["updatedAt"]) = (json!("Earlier"), json!(NOW))).to_string());
    rig.sync().unwrap();
    assert_eq!(rig.cloud().json()["games"][0]["title"], "Mine");

    rig.fake.advance(1000);
    rig.engine().edit_game("g1", title("Mine again")).unwrap();
    let site = site_with(|f| (f["games"][0]["title"], f["games"][0]["updatedAt"]) = (json!("Later"), json!(NOW + 9000)));
    rig.cloud().write(site.to_string());
    let writes = rig.writes();
    rig.sync().unwrap();
    assert_eq!(rig.writes(), writes);
    assert_eq!(rig.cloud().json(), site);
    assert!(rig.engine().ops.is_empty());
}

#[test]
fn done_is_finish_game_of_the_site_and_a_session_after_it_plays_again() {
    let rig = synced(site_file());
    rig.engine().set_status("g1", "DONE").unwrap();
    rig.sync().unwrap();
    let out = rig.cloud().json();
    let (year, month) = month_at(NOW);
    let act = &out["activities"][0];
    assert_eq!((&act["year"], &act["month"], &act["status"], &act["platforms"]), (&json!(year), &json!(month), &json!("DONE"), &json!(["PC"])));
    assert_eq!(out["games"][0]["finishDateAt"].as_i64(), Some(chronex_launcher_lib::library::midnight(NOW + 1000)));
    assert_eq!(out["games"][0]["updatedAt"].as_i64(), Some(NOW + 1000));
    assert_eq!(out["sessions"], site_file()["sessions"]);

    // Done, then a session, both waiting: the order of the journal is kept.
    let rig = synced(site_file());
    rig.engine().set_status("g1", "DROPPED").unwrap();
    rig.play("g1");
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(out["activities"].as_array().unwrap().len(), 1);
    assert_eq!(out["activities"][0]["status"], "PLAYING");
    assert_eq!(out["sessions"].as_array().unwrap().len(), 2);

    // A session, then Done.
    let rig = synced(site_file());
    rig.play("g1");
    rig.engine().set_status("g1", "DONE").unwrap();
    rig.sync().unwrap();
    assert_eq!(rig.cloud().json()["activities"][0]["status"], "DONE");
}

#[test]
fn done_taken_back_within_the_month_takes_its_date_back() {
    let rig = synced(site_file());
    rig.engine().set_status("g1", "DONE").unwrap();
    rig.sync().unwrap();
    rig.fake.advance(1000);
    rig.engine().set_status("g1", "PLAYING").unwrap();
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert!(out["games"][0].get("finishDateAt").is_none());
    assert_eq!((out["activities"].as_array().unwrap().len(), &out["activities"][0]["status"]), (1, &json!("PLAYING")));

    // A date of another month is history.
    let rig = synced(site_with(|f| {
        f["games"][0]["finishDateAt"] = json!(1000);
        f["activities"] = json!([this_month("DONE")]);
    }));
    rig.engine().set_status("g1", "PLANS").unwrap();
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(out["games"][0]["finishDateAt"], 1000);
    assert_eq!(out["activities"][0], {
        let mut act = this_month("PLANS");
        act["zz"] = json!(1);
        act
    });
}

/// Finished in March of last year, on 24 September of it for the site's date.
fn finished_last_year() -> Value {
    let (year, _) = month_at(NOW);
    site_with(|f| {
        f["activities"] = json!([{ "id": "a0", "gameId": "g1", "year": year - 1, "month": 3, "status": "DONE" }]);
        f["games"][0]["finishDateAt"] = json!(1000);
    })
}

fn view(rig: &Rig) -> (String, String, usize, bool, bool) {
    let e = rig.engine();
    let g = &e.games(&e.merged(), &common::env())[0];
    (g.status.clone(), g.current.clone(), g.done_count, g.done_before, g.replaying)
}

fn is(status: &str, current: &str, count: usize, before: bool, replaying: bool) -> (String, String, usize, bool, bool) {
    (status.into(), current.into(), count, before, replaying)
}

#[test]
fn a_finished_game_is_played_again_and_finished_again() {
    let past = finished_last_year();
    let rig = synced(past.clone());
    assert_eq!(view(&rig), is("DONE", "DONE", 1, true, false));
    let done_this_year = |rig: &Rig| rig.engine().dashboard().done.year as usize;
    assert_eq!(done_this_year(&rig), 0);
    assert_eq!(rig.engine().set_status("g1", "PLANS"), Err("locked"));
    assert_eq!(rig.engine().set_status("g1", "FINISHED"), Err("failed"));
    assert_eq!(rig.engine().set_status("nope", "PLANS"), Err("failed"));
    assert!(rig.engine().ops.is_empty());

    // A session starts the new playthrough.
    rig.play("g1");
    assert_eq!(view(&rig), is("DONE", "PLAYING", 1, true, true));
    rig.engine().set_status("g1", "DONE").unwrap();
    assert_eq!(view(&rig), is("DONE", "DONE", 2, true, false));
    assert_eq!(done_this_year(&rig), 1);
    // The site has a fresher file meanwhile.
    let mut site = past.clone();
    site["games"][0]["title"] = json!("Renamed there");
    rig.cloud().write(site.to_string());
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(out["games"][0]["title"], "Renamed there");
    assert_eq!(out["games"][0]["finishDateAt"], 1000);
    assert_eq!(out["activities"][0], past["activities"][0]);
    let (year, month) = month_at(NOW);
    let act = &out["activities"][1];
    assert_eq!((&act["year"], &act["month"], &act["status"]), (&json!(year), &json!(month), &json!("DONE")));
    assert_eq!((view(&rig), done_this_year(&rig)), (is("DONE", "DONE", 2, true, false), 1));

    // Done again in the same month: nothing to do.
    let ops = rig.engine().ops.len();
    assert_eq!(rig.engine().set_status("g1", "DONE"), Ok(()));
    assert_eq!(rig.engine().ops.len(), ops);
}

#[test]
fn a_new_playthrough_can_be_started_and_dropped_without_a_session() {
    let past = finished_last_year();
    let rig = synced(past.clone());
    assert_eq!(rig.engine().set_status("g1", "DONE"), Ok(())); // no activity this month yet: finished once more
    assert_eq!(view(&rig).2, 2);

    let rig = synced(past.clone());
    rig.engine().set_status("g1", "PLAYING").unwrap();
    assert_eq!(view(&rig), is("DONE", "PLAYING", 1, true, true));
    rig.engine().set_status("g1", "DROPPED").unwrap();
    assert_eq!(view(&rig), is("DONE", "DROPPED", 1, true, false));
    assert_eq!(rig.engine().set_status("g1", "PLANS"), Err("locked"));
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(out["games"][0]["finishDateAt"], 1000);
    assert_eq!((&out["activities"][0], &out["activities"][1]["status"]), (&past["activities"][0], &json!("DROPPED")));

    // A file that lost the date of the first time does not get this year's instead.
    let mut undated = past.clone();
    undated["games"][0].as_object_mut().unwrap().remove("finishDateAt");
    let rig = synced(undated);
    rig.engine().set_status("g1", "DONE").unwrap();
    rig.sync().unwrap();
    assert!(rig.cloud().json()["games"][0].get("finishDateAt").is_none());

    // Done in this month only is not "before": back to Plans is allowed.
    let rig = synced(site_with(|f| f["activities"] = json!([this_month("DONE")])));
    assert_eq!(view(&rig), is("DONE", "DONE", 1, false, false));
    assert_eq!(rig.engine().set_status("g1", "PLANS"), Ok(()));
}

#[test]
fn a_status_chosen_on_the_site_later_stays() {
    let rig = synced(site_with(|f| f["activities"] = json!([this_month("PLAYING")])));
    rig.engine().set_status("g1", "PLANS").unwrap();
    let site = site_with(|f| {
        f["activities"] = json!([this_month("DROPPED")]);
        f["games"][0]["updatedAt"] = json!(NOW + 5000);
    });
    rig.cloud().write(site.to_string());
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (0, 0));
    assert_eq!(rig.cloud().json(), site);

    // The game changed on the site, but not the status of the month: ours applies.
    let rig = synced(site_with(|f| f["activities"] = json!([this_month("PLAYING")])));
    rig.engine().set_status("g1", "PLANS").unwrap();
    let site = site_with(|f| {
        f["activities"] = json!([this_month("PLAYING")]);
        (f["games"][0]["title"], f["games"][0]["updatedAt"]) = (json!("Renamed"), json!(NOW + 5000));
    });
    rig.cloud().write(site.to_string());
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!((&out["activities"][0]["status"], &out["games"][0]["title"]), (&json!("PLANS"), &json!("Renamed")));
}

#[test]
fn edits_and_a_session_of_a_lost_answer_are_not_sent_twice() {
    let rig = synced(site_file());
    rig.engine().edit_game("g1", title("Mine")).unwrap();
    rig.engine().set_status("g1", "DONE").unwrap();
    rig.play("g1");
    rig.cloud().lose_answer = true;
    assert_eq!(rig.sync(), Err(SyncError::Offline));
    assert_eq!(rig.engine().pending_count(), 3);
    let sent = rig.cloud().file.clone();
    *rig.engine() = common::engine(rig.tmp.path(), &rig.fake); // the attempt is on disk
    rig.sync().unwrap();
    assert!(rig.engine().ops.iter().all(|op| !op.is_edit() && !op.pending()));
    assert!(rig.engine().cursor.attempt.is_none() && rig.engine().missing().is_empty());
    assert_eq!((rig.writes(), &rig.cloud().file), ((1, 0), &sent));
    let out = rig.cloud().json();
    assert_eq!(out["sessions"].as_array().unwrap().len(), 2);
    assert_eq!(out["games"][0]["title"], "Mine");
    assert_eq!(out["activities"][0]["status"], "PLAYING");
}

#[test]
fn an_edit_of_a_deleted_game_is_dropped() {
    let rig = synced(site_file());
    rig.engine().edit_game("g1", title("Mine")).unwrap();
    rig.engine().set_status("g1", "DONE").unwrap();
    let without = site_with(|f| f["games"] = json!([]));
    rig.cloud().write(without.to_string());
    rig.sync().unwrap();
    assert_eq!((rig.writes(), rig.cloud().json()), ((0, 0), without));
    assert!(rig.engine().ops.is_empty() && rig.engine().missing().is_empty());
}

#[test]
fn an_added_game_keeps_its_edits_also_when_it_is_added_back() {
    let rig = synced(site_file());
    let id = rig.engine().add_game("Celeste", None, true, None, Some(PICTURE)).unwrap();
    rig.engine().edit_game(&id, title("Celeste 2")).unwrap();
    rig.engine().edit_game(&id, rating(9.0)).unwrap();
    rig.play(&id);
    // A session does not carry the picture.
    let journal = std::fs::read_to_string(rig.tmp.path().join("ops.json")).unwrap();
    let journal: Value = serde_json::from_str(&journal).unwrap();
    let session = journal.as_array().unwrap().iter().find(|op| op["type"] == "addSession").unwrap();
    assert_eq!((&session["game"]["coverUrl"], &session["game"]["title"]), (&json!(""), &json!("Celeste 2")));
    rig.sync().unwrap();
    let added = rig.cloud().json()["games"][1].clone();
    assert_eq!((&added["title"], &added["personalRating"], &added["coverUrl"]), (&json!("Celeste 2"), &json!(9.0), &json!(PICTURE)));

    rig.cloud().write(site_file().to_string());
    rig.sync().unwrap();
    rig.engine().resolve_missing(true).unwrap();
    rig.sync().unwrap();
    let back = rig.cloud().json()["games"][1].clone();
    assert_eq!((&back["title"], &back["personalRating"], &back["coverUrl"]), (&json!("Celeste 2"), &json!(9.0), &json!(PICTURE)));
}

#[test]
fn edits_refuse_a_bad_title_cover_and_rating() {
    let rig = synced(site_with(|f| f["games"].as_array_mut().unwrap().push(json!({ "id": "g2", "title": "Celeste", "coverUrl": "http://old" }))));
    let mut e = rig.engine();
    assert_eq!(e.edit_game("g1", title("  ")), Err("title"));
    assert_eq!(e.edit_game("g1", title(" celeste")), Err("duplicate"));
    let huge = format!("data:image/jpeg;base64,{}", "AAAA".repeat(60_000));
    for bad in ["http://a/b.png", "javascript:alert(1)", "data:image/svg+xml;base64,AAAA", "data:image/png;base64,??", &huge, &format!("https://{}", "a".repeat(2000))] {
        assert_eq!(e.edit_game("g1", cover(bad)), Err("cover"), "{}", &bad[..bad.len().min(40)]);
        assert_eq!(e.add_game("New", None, true, None, Some(bad)), Err("cover"));
    }
    assert_eq!(e.edit_game("g1", rating(11.0)), Err("failed"));
    assert_eq!(e.edit_game("nope", rating(1.0)), Err("failed"));
    // Nothing changes: nothing is recorded, also with a cover only the site would accept.
    let same = Patch { title: Some("Celeste".into()), cover_url: Some("http://old".into()), rating: Some(Some(0.0)), ..Patch::default() };
    assert_eq!(e.edit_game("g2", same), Ok(()));
    assert!(e.ops.is_empty());
    // 150 KB fits.
    let fits = format!("data:image/webp;base64,{}", "AAAA".repeat(51_200));
    assert_eq!(e.edit_game("g1", cover(&fits)), Ok(()));
    assert_eq!(e.edit_game("g1", cover("https://example.com/c.jpg")), Ok(()));
}

#[test]
fn a_renamed_game_is_renamed_on_the_running_timer() {
    let rig = synced(site_file());
    let mut e = rig.engine();
    e.start_timer("g1").unwrap();
    e.edit_game("g1", title("Mine")).unwrap();
    assert_eq!(e.watcher.timer.as_ref().unwrap().game["title"], "Mine");
}

// ───────── delete the library ─────────

impl Rig {
    /// Clears the library when the n-th request starting with `method` from now arrives.
    fn clear_at(&self, method: &'static str, mut n: u32) {
        let engine = self.engine.clone();
        self.cloud().on_request = Some(Box::new(move |r| {
            if r.method == method && n > 0 {
                n -= 1;
                if n == 0 {
                    engine.lock().unwrap().clear().unwrap();
                }
            }
        }));
    }
    fn is_cleared(&self) {
        let e = self.engine();
        assert!(e.library.is_none() && e.ops.is_empty() && e.missing().is_empty());
        assert!(e.cursor.file_id.is_none() && e.cursor.account.is_none() && e.cursor.attempt.is_none());
        assert!(e.merged()["games"].as_array().unwrap().is_empty());
        assert!(!self.tmp.path().join("library.json").exists());
    }
}

#[test]
fn clear_keeps_a_copy_with_the_waiting_changes_and_never_touches_drive() {
    let rig = synced(site_file());
    rig.engine().use_account("a@example.com").unwrap();
    rig.engine().edit_game("g1", title("Mine")).unwrap();
    rig.play("g1");
    std::fs::write(rig.tmp.path().join("launch.json"), r#"{"g1":{"path":"game.exe","viaSteam":true}}"#).unwrap();
    *rig.engine() = common::engine(rig.tmp.path(), &rig.fake);
    let finds = rig.cloud().finds;
    rig.engine().clear().unwrap();
    rig.is_cleared();
    let after = rig.cloud().finds;
    assert_eq!((after, rig.writes()), (finds, (0, 0)));
    let kept: Value = serde_json::from_str(rig.snapshots().last().unwrap()).unwrap();
    assert_eq!((&kept["games"][0]["title"], kept["sessions"].as_array().unwrap().len()), (&json!("Mine"), 2));
    assert!(chronex_launcher_lib::library::validate(&kept.to_string()).is_ok());

    // After a restart: still empty, nothing to send, nothing created where Drive has no file.
    *rig.engine() = common::engine(rig.tmp.path(), &rig.fake);
    rig.is_cleared();
    let empty = Rig::new(None);
    empty.engine().clear().unwrap();
    empty.sync_now().unwrap();
    assert_eq!(empty.writes(), (0, 0));

    // Signing in again downloads the file as it is, and the launch file is there for it.
    assert!(!rig.sync().unwrap().replaced);
    assert_eq!(rig.writes(), (0, 0));
    assert_eq!(rig.cloud().json(), site_file());
    let e = rig.engine();
    let merged = e.merged();
    assert_eq!(e.games(&merged, &common::env())[0].launch.as_ref().unwrap().path, "game.exe");
}

#[test]
fn clear_is_refused_while_a_timer_runs() {
    let rig = synced(site_file());
    rig.engine().start_timer("g1").unwrap();
    assert_eq!(rig.engine().clear(), Err("busy"));
    assert!(rig.engine().library.is_some() && rig.engine().timer().is_some());
}

#[test]
fn a_sync_in_flight_neither_brings_the_library_back_nor_uploads_after_a_clear() {
    // During the download, during the look right before the upload, and during the first look.
    for (method, n) in [("GET", 1), ("GET", 2), ("GET", 3)] {
        let rig = synced(site_file());
        rig.play("g1");
        rig.clear_at(method, n);
        rig.sync().unwrap();
        rig.is_cleared();
        assert_eq!(rig.writes(), (0, 0), "{n}");
        assert_eq!(rig.cloud().json(), site_file());
    }
    // While the upload is on its way: it carries the old library, never an empty one.
    let rig = synced(site_file());
    rig.play("g1");
    rig.clear_at("PATCH", 1);
    rig.sync().unwrap();
    rig.is_cleared();
    assert_eq!(rig.cloud().json()["sessions"].as_array().unwrap().len(), 2);
    assert!(!rig.tmp.path().join("sync.json").exists());

    // Creating the file.
    for (method, n) in [("GET", 2), ("POST", 1)] {
        let rig = Rig::new(None);
        rig.engine().import(&site_file().to_string()).unwrap();
        rig.clear_at(method, n);
        rig.sync().unwrap();
        rig.is_cleared();
        assert_eq!(rig.cloud().creates, u32::from(method == "POST"), "{method}");
    }
}

// ───────── deleting ─────────

/// Two games; g1 has two sessions and an activity, everything carries fields of its own.
fn two_games() -> Value {
    let mut file = site_file();
    file["games"].as_array_mut().unwrap().push(json!({ "id": "g2", "title": "Celeste", "totalPlaytimeDecimal": 3, "createdAt": 1, "updatedAt": 1, "extra": true }));
    file["games"][0]["totalPlaytimeDecimal"] = json!(3.5);
    file["games"][0]["lastPlayedAt"] = json!(NOW - HOUR);
    file["sessions"] = json!([
        { "id": "s0", "gameId": "g1", "date": NOW - 48 * HOUR, "durationDecimal": 1, "note": "from the site" },
        { "id": "s1", "gameId": "g1", "date": NOW - 2 * HOUR, "savedAt": NOW - HOUR, "durationDecimal": 2.5 },
        { "id": "s2", "gameId": "g2", "date": NOW - 2 * HOUR, "savedAt": NOW - HOUR, "durationDecimal": 3, "mood": "ok" },
    ]);
    file["activities"] = json!([
        { "id": "a1", "gameId": "g1", "year": 2020, "month": 5, "status": "DONE" },
        { "id": "a2", "gameId": "g2", "year": 2020, "month": 5, "status": "PLAYING", "extra": 1 },
    ]);
    file
}

impl Rig {
    /// A library that is in step with `two_games()`.
    fn synced() -> Rig {
        let rig = Rig::new(Some(two_games()));
        rig.sync().unwrap();
        rig
    }
    fn session_of(&self, game: &str) -> String {
        let id = self.engine().game_sessions(game)[0].id.clone();
        id
    }
    fn bind(&self, game: &str) {
        let file = self.tmp.path().join("game.exe");
        std::fs::write(&file, "x").unwrap();
        let mut e = self.engine();
        let token = e.pick(file, &common::env()).unwrap().token;
        e.bind_file(game, &token, false).unwrap();
    }
    fn bound(&self, game: &str) -> bool {
        std::fs::read_to_string(self.tmp.path().join("launch.json")).unwrap_or_default().contains(game)
    }
    /// Runs `f` on the engine when the n-th look at the file's metadata arrives: in the middle of a sync.
    fn at_find(&self, mut n: u32, f: impl Fn(&mut Engine) + Send + 'static) {
        let engine = self.engine.clone();
        self.cloud().on_request = Some(Box::new(move |r| {
            if r.target.starts_with("/files?") && n > 0 {
                n -= 1;
                if n == 0 {
                    f(&mut engine.lock().unwrap());
                }
            }
        }));
    }
}

#[test]
fn a_deleted_session_takes_its_hours_and_date_and_nothing_else() {
    let rig = Rig::synced();
    rig.engine().delete_session("s1").unwrap();
    assert_eq!(rig.engine().pending_count(), 1);
    rig.sync().unwrap();
    let (out, before) = (rig.cloud().json(), two_games());
    assert_eq!(ids(&out, "sessions"), ["s0", "s2"]);
    assert_eq!(out["sessions"][0], before["sessions"][0]);
    assert_eq!(out["sessions"][1], before["sessions"][2]);
    let game = &out["games"][0];
    assert_eq!(game["totalPlaytimeDecimal"].as_f64(), Some(1.0));
    assert_eq!(game["lastPlayedAt"], before["sessions"][0]["date"]);
    assert_eq!(game["updatedAt"], json!(NOW));
    assert_eq!(game["unknownField"], json!({ "a": 1 }));
    assert_eq!(out["games"][1], before["games"][1]);
    for key in ["activities", "zzFutureTopLevel", "blocklist", "settings", "hardNumbers"] {
        assert_eq!(out[key], before[key], "{key}");
    }
    assert!(rig.engine().ops.is_empty() && rig.engine().missing().is_empty());
}

#[test]
fn deleting_the_last_session_clears_the_date_and_never_goes_below_zero() {
    let rig = Rig::synced();
    rig.engine().delete_session("s2").unwrap();
    rig.engine().delete_session("s0").unwrap();
    rig.engine().delete_session("s1").unwrap();
    assert_eq!(rig.engine().delete_session("s1"), Err("failed"));
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert!(ids(&out, "sessions").is_empty());
    for game in out["games"].as_array().unwrap() {
        assert_eq!(game["totalPlaytimeDecimal"].as_f64(), Some(0.0));
        assert!(game.get("lastPlayedAt").is_none());
    }
}

#[test]
fn a_session_the_site_deleted_already_is_left_alone() {
    let rig = Rig::synced();
    rig.engine().delete_session("s1").unwrap();
    let mut site = two_games();
    site["sessions"].as_array_mut().unwrap().remove(1);
    rig.cloud().write(site.to_string());
    rig.sync().unwrap();
    assert_eq!(rig.cloud().uploads, 0);
    assert!(rig.engine().ops.is_empty());
    assert_eq!(rig.cloud().json(), site);
}

#[test]
fn a_session_that_never_left_is_simply_forgotten() {
    let rig = Rig::synced();
    rig.play("g2");
    let id = rig.session_of("g2");
    rig.engine().delete_session(&id).unwrap();
    assert!(rig.engine().ops.is_empty());
    rig.sync().unwrap();
    assert_eq!(rig.cloud().uploads, 0);
}

#[test]
fn a_sent_session_deleted_here_does_not_come_back_as_missing() {
    for lost in [false, true] {
        let rig = Rig::synced();
        rig.play("g2");
        let id = rig.session_of("g2");
        rig.cloud().lose_answer = lost;
        assert_eq!(rig.sync().is_err(), lost);
        rig.engine().delete_session(&id).unwrap();
        assert_eq!(rig.engine().ops.len(), 1, "lost answer: {lost}");
        rig.sync().unwrap();
        assert_eq!(ids(&rig.cloud().json(), "sessions"), ["s0", "s1", "s2"]);
        assert_eq!(rig.cloud().json()["games"][1]["totalPlaytimeDecimal"].as_f64(), Some(3.0));
        assert!(rig.engine().ops.is_empty() && rig.engine().missing().is_empty());
    }
}

#[test]
fn a_lost_answer_to_a_deletion_changes_nothing_the_second_time() {
    let rig = Rig::synced();
    rig.bind("g2");
    rig.engine().delete_game("g2").unwrap();
    rig.cloud().lose_answer = true;
    assert_eq!(rig.sync(), Err(SyncError::Offline));
    assert!(rig.bound("g2"));
    rig.sync().unwrap();
    assert_eq!(rig.cloud().uploads, 1);
    assert!(rig.engine().ops.is_empty() && !rig.bound("g2"));
}

#[test]
fn a_new_session_and_a_deletion_of_the_same_game_go_together() {
    let rig = Rig::synced();
    rig.engine().delete_session("s1").unwrap();
    rig.play("g1");
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(ids(&out, "sessions").len(), 3);
    assert_eq!(out["games"][0]["totalPlaytimeDecimal"].as_f64(), Some(2.0));
    assert_eq!(out["games"][0]["lastPlayedAt"], json!(NOW + HOUR));
}

#[test]
fn a_deleted_game_goes_with_its_months_sessions_and_launch_file() {
    let rig = Rig::synced();
    rig.bind("g1");
    let snapshots = rig.snapshots().len();
    rig.engine().delete_session("s0").unwrap(); // its id must still count as known
    rig.engine().delete_game("g1").unwrap();
    assert_eq!(rig.snapshots().len(), snapshots + 1);
    assert!(rig.snapshots().last().unwrap().contains("Hades"));
    assert_eq!(ids(&rig.engine().merged(), "games"), ["g2"]);
    assert!(rig.bound("g1"), "the binding waits for the deletion to arrive");
    assert_eq!(rig.engine().ops.len(), 1);
    assert_eq!(rig.engine().delete_game("g1"), Err("failed"));
    rig.sync().unwrap();
    let (out, before) = (rig.cloud().json(), two_games());
    assert_eq!(out["games"], json!([before["games"][1]]));
    assert_eq!(out["sessions"], json!([before["sessions"][2]]));
    assert_eq!(out["activities"], json!([before["activities"][1]]));
    for key in ["zzFutureTopLevel", "blocklist", "settings", "hardNumbers"] {
        assert_eq!(out[key], before[key], "{key}");
    }
    assert!(rig.engine().ops.is_empty() && !rig.bound("g1") && rig.engine().notices.is_empty());
}

#[test]
fn a_game_played_elsewhere_since_is_kept_with_its_launch_file() {
    // Before the sync, and between the download and the upload.
    for during in [false, true] {
        let rig = Rig::synced();
        rig.bind("g1");
        rig.play("g1"); // unsent: comes back when the game is kept
        rig.engine().delete_game("g1").unwrap();
        let mut site = two_games();
        site["sessions"].as_array_mut().unwrap().push(json!({ "id": "elsewhere", "gameId": "g1", "date": NOW, "durationDecimal": 1 }));
        match during {
            false => rig.cloud().write(site.to_string()),
            true => {
                let finds = rig.cloud().finds;
                rig.cloud().site_writes_at = Some((finds + 2, site.to_string()));
            }
        }
        rig.sync().unwrap();
        assert_eq!(rig.cloud().uploads, 1, "during: {during}");
        let out = rig.cloud().json();
        assert_eq!(ids(&out, "sessions").len(), 5, "the hour played here is sent after all");
        assert_eq!(out["games"][0]["totalPlaytimeDecimal"].as_f64(), Some(4.5));
        let e = rig.engine();
        assert!(e.pending_count() == 0 && e.missing().is_empty());
        assert_eq!(e.notices, [chronex_launcher_lib::engine::Notice::new("delete_kept", json!({ "title": "Hades" }))]);
        assert_eq!(ids(&e.merged(), "games"), ["g1", "g2"]);
        drop(e);
        assert!(rig.bound("g1"));
    }
}

#[test]
fn a_game_that_never_left_disappears_with_its_changes() {
    let rig = Rig::synced();
    let id = rig.engine().add_game("New one", None, false, None, None).unwrap();
    rig.bind(&id);
    rig.play(&id);
    rig.engine().set_status(&id, "DONE").unwrap();
    rig.engine().delete_game(&id).unwrap();
    assert!(rig.engine().ops.is_empty() && !rig.bound(&id));
    rig.sync().unwrap();
    assert_eq!(rig.cloud().uploads, 0);
}

#[test]
fn an_added_game_whose_upload_may_have_arrived_is_deleted_for_real() {
    let rig = Rig::synced();
    let id = rig.engine().add_game("New one", None, false, None, None).unwrap();
    rig.cloud().lose_answer = true;
    assert!(rig.sync().is_err());
    rig.engine().delete_game(&id).unwrap();
    assert_eq!(rig.engine().ops.len(), 1);
    rig.sync().unwrap();
    assert_eq!(ids(&rig.cloud().json(), "games"), ["g1", "g2"]);
    assert!(rig.engine().missing().is_empty());
}

#[test]
fn what_is_deleted_while_a_sync_is_looking_is_not_uploaded() {
    let rig = Rig::synced();
    rig.play("g2");
    let id = rig.session_of("g2");
    let deleted = id.clone();
    rig.at_find(2, move |e| e.delete_session(&deleted).unwrap()); // after the body was built
    rig.sync().unwrap();
    assert_eq!(rig.cloud().uploads, 0);
    assert!(!rig.cloud().file.as_deref().unwrap().contains(&id));
    assert!(rig.engine().ops.is_empty());
}

#[test]
fn the_game_with_the_running_timer_cannot_be_deleted() {
    let rig = Rig::synced();
    rig.engine().start_timer("g1").unwrap();
    assert_eq!(rig.engine().delete_game("g1"), Err("busy"));
    rig.engine().delete_game("g2").unwrap();
    assert_eq!(rig.engine().delete_game("nope"), Err("failed"));
}

#[test]
fn the_dashboard_forgets_what_was_deleted() {
    let rig = Rig::synced();
    let day = two_games()["sessions"][1]["date"].as_i64().unwrap();
    let day = chronex_launcher_lib::library::midnight(day);
    rig.engine().delete_game("g2").unwrap();
    let d = rig.engine().dashboard();
    assert_eq!(d.hours.total, 3.5);
    assert!(d.recent.iter().all(|s| s.game_id == "g1"));
    assert!(d.most_played.all.iter().all(|g| g.game_id == "g1"));
    rig.engine().delete_session("s1").unwrap();
    let d = rig.engine().dashboard();
    assert_eq!(d.hours.total, 1.0);
    assert!(!d.recent.iter().any(|s| s.id == "s1"));
    assert!(rig.engine().day_games(day).iter().all(|g| g.game_id != "g2"));
}

#[test]
fn loading_a_file_that_still_has_it_takes_an_unsent_deletion_back() {
    let rig = Rig::synced();
    rig.engine().delete_game("g1").unwrap();
    rig.engine().delete_session("s2").unwrap();
    rig.engine().import(&two_games().to_string()).unwrap();
    assert!(rig.engine().ops.is_empty());
    assert_eq!(ids(&rig.engine().merged(), "games"), ["g1", "g2"]);
}

fn played_elsewhere() -> Value {
    let mut site = two_games();
    site["sessions"].as_array_mut().unwrap().push(json!({ "id": "elsewhere", "gameId": "g1", "date": NOW, "durationDecimal": 1 }));
    site
}

#[test]
fn a_kept_game_gets_its_unsent_hour_title_and_status_sent() {
    for restart in [false, true] {
        let rig = Rig::synced();
        rig.play("g1");
        rig.engine().edit_game("g1", Patch { title: Some("Hades II".into()), ..Patch::default() }).unwrap();
        rig.engine().set_status("g2", "DONE").unwrap(); // another game, between those of g1
        rig.play("g1");
        rig.engine().delete_session("s1").unwrap();
        rig.engine().delete_game("g1").unwrap();
        if restart {
            *rig.engine() = common::engine(rig.tmp.path(), &rig.fake);
        }
        rig.cloud().write(played_elsewhere().to_string());
        rig.sync().unwrap();
        let out = rig.cloud().json();
        assert_eq!(out["games"][0]["title"], "Hades II", "restart: {restart}");
        assert_eq!(out["games"][0]["totalPlaytimeDecimal"].as_f64(), Some(3.5 + 2.0 - 2.5));
        assert_eq!(ids(&out, "sessions").len(), 5); // s0, s2, elsewhere, the two played here
        assert!(!ids(&out, "sessions").contains(&"s1".to_string()), "deleted on its own: stays deleted");
        assert!(rig.engine().pending_count() == 0 && rig.engine().missing().is_empty());
    }
}

#[test]
fn a_kept_game_can_be_deleted_again_and_its_sent_sessions_are_still_watched() {
    let rig = Rig::synced();
    rig.play("g1");
    rig.sync().unwrap();
    let sent = rig.cloud().json();
    rig.play("g1"); // unsent
    rig.engine().delete_game("g1").unwrap();
    let mut site = sent.clone();
    site["sessions"].as_array_mut().unwrap().push(json!({ "id": "elsewhere", "gameId": "g1", "date": NOW, "durationDecimal": 1 }));
    rig.cloud().write(site.to_string());
    rig.at_find(2, |e| e.delete_game("g1").unwrap()); // right before the upload, the second time
    rig.sync().unwrap();
    assert!(!rig.cloud().file.as_deref().unwrap().contains("Hades"));
    assert!(rig.engine().ops.is_empty());

    // Kept, and the site's copy lacks a session that had been sent: asked about, as ever.
    let rig = Rig::synced();
    rig.play("g1");
    rig.sync().unwrap();
    rig.engine().delete_game("g1").unwrap();
    rig.cloud().write(played_elsewhere().to_string());
    rig.sync().unwrap();
    assert_eq!(rig.engine().missing().len(), 1);
}

#[test]
fn a_deletion_taken_back_by_loading_a_file_brings_the_unsent_hour_back() {
    let rig = Rig::synced();
    rig.play("g1");
    rig.engine().delete_session("s0").unwrap();
    rig.engine().delete_game("g1").unwrap();
    rig.engine().import(&two_games().to_string()).unwrap();
    let merged = rig.engine().merged();
    assert_eq!(merged["games"][0]["totalPlaytimeDecimal"].as_f64(), Some(3.5 + 1.0 - 1.0));
    assert!(!ids(&merged, "sessions").contains(&"s0".to_string()));
    assert_eq!(rig.engine().pending_count(), 2);
}

#[test]
fn done_or_dropped_during_a_session_outlasts_it() {
    let during = |rig: &Rig, status: &str| {
        rig.engine().start_timer("g1").unwrap();
        rig.fake.advance(HOUR / 2);
        rig.engine().set_status("g1", status).unwrap();
        rig.fake.advance(HOUR / 2);
        rig.engine().stop_timer().unwrap().unwrap();
    };
    for status in ["DONE", "DROPPED"] {
        let rig = synced(site_file());
        during(&rig, status);
        assert_eq!(view(&rig).1, status);
        // The site has a fresher file meanwhile: the order of the journal holds there too.
        let mut site = site_file();
        site["games"][0]["title"] = json!("Renamed there");
        rig.cloud().write(site.to_string());
        rig.sync().unwrap();
        let out = rig.cloud().json();
        assert_eq!((&out["activities"][0]["status"], out["activities"].as_array().unwrap().len()), (&json!(status), 1));
        assert_eq!(out["sessions"].as_array().unwrap().len(), 2);
        // A session started afterwards is playing again.
        rig.fake.advance(1000);
        rig.play("g1");
        assert_eq!(view(&rig).1, "PLAYING");
    }

    // A replay finished during its session, and finished once more in the same month.
    let rig = synced(finished_last_year());
    during(&rig, "DONE");
    assert_eq!(view(&rig), is("DONE", "DONE", 2, true, false));
    rig.fake.advance(1000);
    during(&rig, "DONE");
    assert_eq!(view(&rig), is("DONE", "DONE", 2, true, false));
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(out["activities"][1]["status"], "DONE");
    assert_eq!(out["games"][0]["finishDateAt"], 1000);
}

// ───────── the currency of the site ─────────

fn site_settings() -> Value {
    json!({ "locale": "uk", "currency": "EUR", "timeFormat": "24", "defaultPlatform": "PS5", "sessionNotePrompt": true })
}

/// The file of `two_games`, saved by the site at `saved` with these settings (null: none at all).
fn with_settings(settings: Value, saved: i64) -> Value {
    let mut file = two_games();
    file["exportedAt"] = json!(saved);
    match settings {
        Value::Null => _ = file.as_object_mut().unwrap().shift_remove("settings"),
        s => file["settings"] = s,
    }
    file
}

fn rig_with(file: Value) -> Rig {
    let rig = Rig::new(Some(file));
    rig.sync().unwrap();
    rig
}

fn currency_of(rig: &Rig) -> &'static str {
    chronex_launcher_lib::library::setting(&rig.engine().merged(), "currency")
}

#[test]
fn a_currency_chosen_here_changes_one_field_of_the_settings() {
    let rig = rig_with(with_settings(site_settings(), NOW - HOUR));
    rig.engine().set_setting("currency", "UAH").unwrap();
    assert_eq!((currency_of(&rig), rig.engine().pending_count()), ("UAH", 1));
    rig.sync().unwrap();
    let mut expected = site_settings();
    expected["currency"] = json!("UAH");
    // The same fields in the same order, one of them changed.
    assert_eq!(rig.cloud().json()["settings"].to_string(), expected.to_string());
    assert_eq!(rig.cloud().json()["games"], two_games()["games"]);
    // Sent: forgotten, as an edit is.
    assert!(rig.engine().ops.is_empty());
    assert_eq!(rig.engine().set_setting("currency", "GBP"), Err("failed"));
}

#[test]
fn a_later_choice_on_the_site_stays() {
    let rig = rig_with(with_settings(site_settings(), NOW - HOUR));
    rig.engine().set_setting("currency", "UAH").unwrap();
    let mut site = with_settings(site_settings(), NOW + HOUR);
    site["settings"]["currency"] = json!("USD");
    rig.cloud().write(site.to_string());
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (0, 0));
    assert_eq!((currency_of(&rig), rig.engine().pending_count()), ("USD", 0));
}

#[test]
fn an_older_file_or_an_untouched_value_takes_the_choice() {
    // Saved before the change, though with another value.
    let rig = rig_with(with_settings(site_settings(), NOW - HOUR));
    rig.engine().set_setting("currency", "UAH").unwrap();
    let mut site = with_settings(site_settings(), NOW - 1);
    site["settings"]["currency"] = json!("USD");
    rig.cloud().write(site.to_string());
    rig.sync().unwrap();
    assert_eq!(rig.cloud().json()["settings"]["currency"], "UAH");
    // Saved after the change, the value as it was.
    let rig = rig_with(with_settings(site_settings(), NOW - HOUR));
    rig.engine().set_setting("currency", "UAH").unwrap();
    rig.cloud().write(with_settings(site_settings(), NOW + HOUR).to_string());
    rig.sync().unwrap();
    assert_eq!(rig.cloud().json()["settings"]["currency"], "UAH");
}

#[test]
fn a_file_without_settings_gets_one_field_and_dollars_are_the_default() {
    for settings in [Value::Null, json!(null)] {
        let rig = rig_with(with_settings(settings, NOW - HOUR));
        assert_eq!(currency_of(&rig), "USD");
        rig.engine().set_setting("currency", "USD").unwrap();
        assert!(rig.engine().ops.is_empty());
        rig.engine().set_setting("currency", "EUR").unwrap();
        rig.sync().unwrap();
        assert_eq!(rig.cloud().json()["settings"], json!({ "currency": "EUR" }));
    }
}

#[test]
fn choosing_again_leaves_one_change_and_choosing_back_none() {
    let rig = rig_with(with_settings(site_settings(), NOW - HOUR));
    rig.engine().set_setting("currency", "UAH").unwrap();
    rig.engine().set_setting("currency", "USD").unwrap();
    assert_eq!((currency_of(&rig), rig.engine().pending_count()), ("USD", 1));
    rig.engine().set_setting("currency", "EUR").unwrap();
    assert!(rig.engine().ops.is_empty());
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (0, 0));
    // Without a currency in the file: dollars chosen back leave nothing either.
    let rig = rig_with(with_settings(Value::Null, NOW - HOUR));
    rig.engine().set_setting("currency", "UAH").unwrap();
    rig.engine().set_setting("currency", "USD").unwrap();
    assert!(rig.engine().ops.is_empty());
}

#[test]
fn a_currency_alone_makes_no_file_and_waits_for_the_library() {
    let rig = Rig::new(None);
    rig.engine().set_setting("currency", "UAH").unwrap();
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (0, 0));
    assert_eq!((currency_of(&rig), rig.engine().pending_count()), ("UAH", 1));
    rig.cloud().write(with_settings(site_settings(), NOW - HOUR).to_string());
    rig.sync().unwrap();
    let mut expected = site_settings();
    expected["currency"] = json!("UAH");
    assert_eq!(rig.cloud().json()["settings"], expected);
}

#[test]
fn an_imported_file_takes_the_currency_without_google() {
    let rig = Rig::new(None);
    rig.engine().import(&with_settings(site_settings(), NOW - HOUR).to_string()).unwrap();
    rig.engine().set_setting("currency", "UAH").unwrap();
    assert_eq!(currency_of(&rig), "UAH");
    // It is still there after a restart.
    let again = common::engine(rig.tmp.path(), &rig.fake);
    assert_eq!(chronex_launcher_lib::library::setting(&again.merged(), "currency"), "UAH");
}

// ───────── the format of hours, the other setting shared with the site ─────────

fn setting_of(rig: &Rig, key: &str) -> &'static str {
    chronex_launcher_lib::library::setting(&rig.engine().merged(), key)
}

#[test]
fn the_time_format_is_read_from_the_file_and_decimal_is_the_default() {
    for (stored, shown) in [(json!("hm"), "hm"), (json!("decimal"), "decimal"), (json!("24"), "decimal"), (json!(null), "decimal")] {
        let mut settings = site_settings();
        settings["timeFormat"] = stored;
        assert_eq!(setting_of(&rig_with(with_settings(settings, NOW - HOUR)), "timeFormat"), shown);
    }
    assert_eq!(setting_of(&rig_with(with_settings(Value::Null, NOW - HOUR)), "timeFormat"), "decimal");
}

#[test]
fn a_time_format_chosen_here_changes_its_field_and_leaves_the_currency_waiting_on_its_own() {
    let rig = rig_with(with_settings(site_settings(), NOW - HOUR));
    rig.engine().set_setting("currency", "UAH").unwrap();
    rig.engine().set_setting("timeFormat", "hm").unwrap();
    assert_eq!((setting_of(&rig, "timeFormat"), rig.engine().pending_count()), ("hm", 2));
    // Chosen back: only the currency is left to send.
    rig.engine().set_setting("timeFormat", "decimal").unwrap();
    assert_eq!(rig.engine().pending_count(), 1);
    rig.engine().set_setting("timeFormat", "hm").unwrap();
    rig.sync().unwrap();
    let mut expected = site_settings();
    expected["currency"] = json!("UAH");
    expected["timeFormat"] = json!("hm");
    assert_eq!(rig.cloud().json()["settings"].to_string(), expected.to_string());
    assert!(rig.engine().ops.is_empty());
    assert_eq!(rig.engine().set_setting("timeFormat", "24"), Err("failed"));
    assert_eq!(rig.engine().set_setting("locale", "en"), Err("failed"));
}

#[test]
fn a_later_time_format_of_the_site_stays() {
    let rig = rig_with(with_settings(site_settings(), NOW - HOUR));
    rig.engine().set_setting("timeFormat", "hm").unwrap();
    let mut site = with_settings(site_settings(), NOW + HOUR);
    site["settings"]["timeFormat"] = json!("decimal");
    rig.cloud().write(site.to_string());
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (0, 0));
    assert_eq!((setting_of(&rig, "timeFormat"), rig.engine().pending_count()), ("decimal", 0));
}

#[test]
fn a_time_format_alone_makes_no_file() {
    let rig = Rig::new(None);
    rig.engine().set_setting("timeFormat", "hm").unwrap();
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (0, 0));
    assert_eq!((setting_of(&rig, "timeFormat"), rig.engine().pending_count()), ("hm", 1));
}

#[test]
fn a_currency_waiting_since_the_earlier_version_is_still_read() {
    let old = json!({ "type": "setCurrency", "from": "EUR", "to": "UAH", "at": NOW, "id": "c1", "sentAt": null, "missing": false, "restore": false });
    let op: chronex_launcher_lib::library::Op = serde_json::from_value(old).unwrap();
    assert!(matches!(&op.change, chronex_launcher_lib::library::Change::SetSetting { key, to, .. } if key == "currency" && to == "UAH"));
}

// ───────── auto backup off ─────────

fn switch(rig: &Rig, auto_backup: bool) {
    rig.engine().set_settings(Settings { auto_backup, ..Settings::default() }).unwrap();
}

#[test]
fn with_auto_backup_off_only_sync_now_sends_and_newer_files_are_still_fetched() {
    let rig = synced(site_file());
    switch(&rig, false);
    rig.play("g1");
    rig.engine().edit_game("g1", rating(7.0)).unwrap();
    rig.sync().unwrap();
    assert_eq!((rig.writes(), rig.engine().pending_count()), ((0, 0), 2));

    // The site writes meanwhile: fetched, and what waits is still there on top of it.
    rig.cloud().write(site_with(|f| f["games"][0]["price"] = json!(5)).to_string());
    assert!(rig.sync().unwrap().changed);
    assert_eq!((rig.writes(), rig.engine().pending_count()), ((0, 0), 2));
    let merged = rig.engine().merged();
    assert_eq!((&merged["games"][0]["price"], &merged["games"][0]["personalRating"]), (&json!(5), &json!(7.0)));
    assert_eq!(merged["sessions"].as_array().unwrap().len(), 2);
    // Unchanged: not downloaded again, though something waits.
    assert_eq!(rig.sync().unwrap(), Report::default());

    rig.sync_now().unwrap();
    assert_eq!((rig.writes(), rig.engine().pending_count()), ((1, 0), 0));
    let out = rig.cloud().json();
    assert_eq!((&out["games"][0]["price"], &out["games"][0]["personalRating"]), (&json!(5), &json!(7.0)));
    assert_eq!(out["sessions"].as_array().unwrap().len(), 2);
}

#[test]
fn a_deletion_waits_with_auto_backup_off_and_turning_it_on_sends_at_once() {
    let rig = synced(site_file());
    switch(&rig, false);
    rig.engine().delete_session("s0").unwrap();
    rig.cloud().write(site_with(|f| f["blocklist"] = json!(["y"])).to_string());
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (0, 0));
    assert!(rig.engine().merged()["sessions"].as_array().unwrap().is_empty());

    rig.engine().dirty = false;
    switch(&rig, true);
    assert!(rig.engine().dirty);
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (1, 0));
    assert!(rig.cloud().json()["sessions"].as_array().unwrap().is_empty());
}

#[test]
fn with_auto_backup_off_a_missing_file_is_made_by_sync_now_only() {
    let rig = Rig::new(None);
    switch(&rig, false);
    rig.engine().import(&site_file().to_string()).unwrap();
    rig.play("g1");
    rig.sync().unwrap();
    assert_eq!((rig.writes(), rig.engine().pending_count()), ((0, 0), 1));
    rig.sync_now().unwrap();
    assert_eq!(rig.writes(), (0, 1));
}

#[test]
fn times_to_beat_wait_too_with_auto_backup_off() {
    let rig = synced(site_file());
    switch(&rig, false);
    let times = chronex_launcher_lib::igdb::Times { igdb_id: 7, name: "Hades".into(), year: Some(2020), main: Some(20.0), extra: None, full: None };
    rig.engine().beat_store(vec![("g1".into(), Some(times))], false).unwrap();
    rig.engine().beat_finish();
    assert!(rig.engine().beat_waiting());
    rig.sync().unwrap();
    assert_eq!(rig.writes(), (0, 0));
    rig.sync_now().unwrap();
    assert_eq!(rig.writes(), (1, 0));
    assert!(!rig.engine().beat_waiting());
}

#[test]
fn a_settings_file_without_the_switch_has_auto_backup_on() {
    let tmp = Tmp::new();
    std::fs::write(tmp.path().join("settings.json"), r#"{"language":"ru","closeToTray":false}"#).unwrap();
    let engine = common::engine(tmp.path(), &Fake::at(NOW));
    assert!(engine.settings.auto_backup && engine.settings.language == "ru");
}

/// The phone: the timer is stopped by its notification while the app is closed (a new engine on the same
/// folder), the site changes the file meanwhile, and the next start sends the one into the other.
#[test]
fn a_session_stopped_with_the_app_closed_joins_what_changed_elsewhere() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    rig.engine().start_timer("g1").unwrap();
    let started = rig.engine().timer().unwrap().started_at;
    rig.fake.advance(HOUR);
    *rig.engine() = common::engine(rig.tmp.path(), &rig.fake); // killed, then woken by "Stop"
    assert_eq!(rig.engine().timer().unwrap().started_at, started);
    rig.engine().stop_timer().unwrap().unwrap();
    *rig.engine() = common::engine(rig.tmp.path(), &rig.fake); // opened again
    let mut theirs = site_file();
    theirs["blocklist"] = json!(["x", "y"]);
    rig.cloud().write(theirs.to_string());
    rig.sync().unwrap();
    let out = rig.cloud().json();
    assert_eq!(out["blocklist"], json!(["x", "y"]));
    assert_eq!(out["sessions"].as_array().unwrap().len(), 2);
    assert_eq!(out["sessions"][1]["durationDecimal"].as_f64(), Some(1.0));
}

// ───────── the profile ─────────

/// A tiny "picture": the sync looks at the prefix, the size and the base64 alone.
const PHOTO: &str = "data:image/jpeg;base64,/9j/2Q==";

fn save(rig: &Rig, name: &str) {
    rig.engine().save_profile(name, PHOTO.into(), String::new()).unwrap();
}

fn remote(rig: &Rig, name: &str, updated_at: i64) {
    let mut c = rig.cloud();
    c.profile = Some(json!({ "version": 1, "name": name, "avatar": "", "banner": PHOTO, "updatedAt": updated_at }).to_string());
    c.profile_version += 1;
}

fn on_drive(rig: &Rig) -> Value {
    serde_json::from_str(rig.cloud().profile.as_deref().unwrap()).unwrap()
}

#[test]
fn a_saved_profile_goes_to_its_own_file_and_the_library_stays_as_it_was() {
    let rig = Rig::new(Some(site_file()));
    rig.sync().unwrap();
    assert!(rig.cloud().profile.is_none(), "a profile never saved is not sent");
    save(&rig, "Ada");
    rig.sync().unwrap();
    assert_eq!((on_drive(&rig)["name"].as_str(), on_drive(&rig)["avatar"].as_str()), (Some("Ada"), Some(PHOTO)));
    assert_eq!(rig.writes(), (0, 0));
    assert_eq!(rig.cloud().file.as_deref(), Some(site_file().to_string().as_str()));
    // Nothing new: nothing is sent again.
    rig.sync().unwrap();
    assert_eq!(rig.cloud().profile_writes, 1);
    // A removed picture is a change like any other.
    rig.engine().save_profile("Ada", String::new(), String::new()).unwrap();
    rig.sync().unwrap();
    assert_eq!(on_drive(&rig)["avatar"], "");
}

#[test]
fn the_newer_profile_wins_whole() {
    let rig = Rig::new(Some(site_file()));
    save(&rig, "Here");
    remote(&rig, "Drive", NOW + HOUR);
    rig.sync().unwrap();
    {
        let e = rig.engine();
        assert_eq!((e.profile.name.as_str(), e.profile.avatar.as_str(), e.profile.banner.as_str()), ("Drive", "", PHOTO));
    }
    assert_eq!(rig.cloud().profile_writes, 0);
    // A clock behind: the save is still later than the one from the future.
    save(&rig, "Again");
    assert_eq!(rig.engine().profile.updated_at, NOW + HOUR + 1);
    rig.sync().unwrap();
    assert_eq!(on_drive(&rig)["name"], "Again");
    // An older one on Drive gives way.
    remote(&rig, "Old", 5);
    rig.sync().unwrap();
    assert_eq!(on_drive(&rig)["name"], "Again");
    assert_eq!(rig.engine().profile.name, "Again");
}

#[test]
fn with_auto_backup_off_only_the_button_sends_the_profile() {
    let rig = Rig::new(Some(site_file()));
    let off = Settings { auto_backup: false, ..rig.engine().settings.clone() };
    rig.engine().set_settings(off).unwrap();
    save(&rig, "Ada");
    rig.sync().unwrap();
    assert!(rig.cloud().profile.is_none());
    rig.sync_now().unwrap();
    assert_eq!(on_drive(&rig)["name"], "Ada");
}

#[test]
fn another_account_has_its_own_profile() {
    let rig = Rig::new(Some(site_file()));
    rig.engine().use_account("a@example.com").unwrap();
    save(&rig, "Of A");
    rig.sync().unwrap();
    assert_eq!(rig.cloud().profile_writes, 1);

    // The new account has one: it wins, though older.
    rig.engine().use_account("b@example.com").unwrap();
    remote(&rig, "Of B", 5);
    rig.sync().unwrap();
    assert_eq!(rig.engine().profile.name, "Of B");
    assert_eq!(rig.cloud().profile_writes, 1);

    // The next one has none: nothing is sent until the user saves again.
    rig.engine().use_account("c@example.com").unwrap();
    rig.cloud().profile = None;
    rig.sync().unwrap();
    rig.sync_now().unwrap();
    assert!(rig.cloud().profile.is_none());
    save(&rig, "Of C");
    rig.sync().unwrap();
    assert_eq!(on_drive(&rig)["name"], "Of C");
}

#[test]
fn the_first_look_at_drive_takes_its_profile_whatever_the_time() {
    // A name typed on a new device before signing in must not take away what was made elsewhere.
    let rig = Rig::new(Some(site_file()));
    rig.engine().answer_name(Some("Typed here")).unwrap();
    rig.engine().use_account("a@example.com").unwrap();
    remote(&rig, "Old", 5);
    rig.sync().unwrap();
    {
        let e = rig.engine();
        assert_eq!((e.profile.name.as_str(), e.profile.banner.as_str()), ("Old", PHOTO));
    }
    assert_eq!(rig.cloud().profile_writes, 0);
    // From then on by time.
    save(&rig, "Newer");
    rig.sync().unwrap();
    assert_eq!(on_drive(&rig)["name"], "Newer");

    // Nothing there: the one of this device is sent, without the local mark of the window.
    let rig = Rig::new(Some(site_file()));
    save(&rig, "Here");
    rig.engine().use_account("a@example.com").unwrap();
    rig.sync().unwrap();
    assert_eq!(on_drive(&rig)["name"], "Here");
    assert!(on_drive(&rig).get("asked").is_none());
}

#[test]
fn signed_in_the_nickname_is_asked_after_drive_was_looked_at() {
    let rig = Rig::new(Some(site_file()));
    rig.engine().use_account("a@example.com").unwrap();
    assert!(!rig.engine().asks_name(true), "Drive not looked at yet");
    assert!(rig.engine().asks_name(false), "signed out, or the sign-in ran out: at once");
    // No network.
    rig.cloud().profile_down = true;
    rig.sync().unwrap();
    assert!(!rig.engine().asks_name(true));
    rig.cloud().profile_down = false;
    rig.sync().unwrap();
    assert!(rig.engine().asks_name(true), "nothing on Drive");

    // A name arrives from another device: never asked, even once removed.
    remote(&rig, "Elsewhere", NOW);
    rig.sync().unwrap();
    assert!(!rig.engine().asks_name(true));
    rig.engine().save_profile("", String::new(), String::new()).unwrap();
    assert!(!rig.engine().asks_name(true));

    // Another account: looked at anew.
    rig.engine().use_account("b@example.com").unwrap();
    assert!(!rig.engine().cursor.profile.checked);
}

#[test]
fn a_trouble_with_the_profile_does_not_touch_the_library() {
    let rig = Rig::new(Some(site_file()));
    rig.cloud().profile_down = true;
    save(&rig, "Ada");
    rig.sync().unwrap();
    rig.play("g1");
    rig.sync().unwrap();
    assert_eq!(rig.engine().pending_count(), 0);
    assert!(rig.engine().cursor.last_sync_at.is_some());
    // Tried again once Drive answers.
    rig.cloud().profile_down = false;
    rig.sync().unwrap();
    assert_eq!(on_drive(&rig)["name"], "Ada");
}

#[test]
fn a_profile_file_from_drive_is_not_trusted() {
    let rig = Rig::new(Some(site_file()));
    save(&rig, "Mine");
    // A newer version is neither read nor written over.
    let newer = json!({ "version": 2, "name": "Future", "updatedAt": NOW + HOUR }).to_string();
    rig.cloud().profile = Some(newer.clone());
    rig.sync().unwrap();
    rig.sync_now().unwrap();
    assert_eq!(rig.cloud().profile.as_deref(), Some(newer.as_str()));
    assert_eq!(rig.engine().profile.name, "Mine");

    // Too large a file is not read either.
    let huge = json!({ "version": 1, "name": "Huge", "updatedAt": NOW + HOUR, "banner": "x".repeat(1 << 20) }).to_string();
    remote(&rig, "", 0);
    rig.cloud().profile = Some(huge);
    rig.sync().unwrap();
    assert_eq!(rig.engine().profile.name, "Mine");

    // A bad field is dropped, the rest is taken.
    remote(&rig, "", 0);
    rig.cloud().profile = Some(json!({ "version": 1, "name": "  New\nname ", "avatar": "data:image/svg+xml;base64,AAAA", "banner": "https://example.com/a.jpg", "updatedAt": NOW + HOUR }).to_string());
    rig.sync().unwrap();
    {
        let e = rig.engine();
        assert_eq!((e.profile.name.as_str(), e.profile.avatar.as_str(), e.profile.banner.as_str()), ("Newname", "", ""));
    }

    // A broken file is written over by the profile here.
    remote(&rig, "", 0);
    rig.cloud().profile = Some("{ not json".into());
    rig.sync().unwrap();
    assert_eq!(on_drive(&rig)["name"], "Newname");
}

#[test]
fn a_lost_profile_is_taken_from_drive_again() {
    let rig = Rig::new(Some(site_file()));
    save(&rig, "Ada");
    rig.sync().unwrap();
    std::fs::write(rig.tmp.path().join("profile.json"), "{ broken").unwrap();
    let engine = common::engine(rig.tmp.path(), &rig.fake);
    assert_eq!(engine.profile, Default::default());
    *rig.engine() = engine;
    rig.sync().unwrap();
    assert_eq!(rig.engine().profile.name, "Ada");
}
