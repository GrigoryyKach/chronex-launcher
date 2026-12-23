//! Sync against a fake Drive. The user's file must never lose anything.

mod common;

use chronex_launcher_lib::engine::Engine;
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
    engine: Mutex<Engine>,
    drive: Drive,
}

fn answer(cloud: &mut Cloud, r: &Request) -> Option<(u16, String)> {
    assert_eq!(r.auth, "Bearer token");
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
        let engine = Mutex::new(common::engine(tmp.path(), &fake));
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
    let id = rig.engine().add_game("Celeste", None, true, None).unwrap();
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
    let id = added.engine().add_game("Celeste", None, true, None).unwrap();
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
    let id = rig.engine().add_game("Celeste", None, true, None).unwrap();
    rig.sync().unwrap();
    rig.cloud().write(site_file().to_string());
    rig.sync().unwrap();
    let missing = rig.engine().missing();
    assert_eq!((missing.len(), missing[0].kind, missing[0].session_id.as_str()), (1, "game", id.as_str()));
}
