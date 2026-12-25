//! The session is written exactly like `writeGameSession` of the site, and survives restarts.

mod common;

use chronex_launcher_lib::library::{self, midnight};
use common::{env, Fake, Tmp};
use serde_json::{json, Value};

const HOUR: i64 = 3_600_000;
/// 2026-11-10 12:00 UTC: the same local month in every time zone.
const NOW: i64 = 1_794_312_000_000;

fn library(game_extra: Value, activities: Value, settings: Value) -> String {
    let mut game = json!({ "id": "g1", "title": "Hades", "coverUrl": "", "price": 0, "totalPlaytimeDecimal": 2, "hasPlatinum": false, "createdAt": 1, "updatedAt": 1 });
    for (k, v) in game_extra.as_object().unwrap() {
        game[k] = v.clone();
    }
    json!({ "games": [game], "activities": activities, "sessions": [], "settings": settings, "version": 3 }).to_string()
}

fn play_one_hour(lib_text: &str) -> Value {
    let tmp = Tmp::new();
    let fake = Fake::at(NOW);
    let mut engine = common::engine(tmp.path(), &fake);
    engine.import(lib_text).unwrap();
    engine.start_timer("g1").unwrap();
    fake.advance(HOUR);
    let notice = engine.stop_timer().unwrap().unwrap();
    assert_eq!((notice.code, notice.params["hours"].as_f64()), ("session_saved", Some(1.0)));
    engine.merged()
}

fn local_month(ms: i64) -> (i64, i64) {
    use chrono::Datelike;
    let d = library::local(ms);
    (d.year().into(), d.month().into())
}

#[test]
fn game_session_and_new_month_activity() {
    let (year, month) = local_month(NOW + HOUR);
    let old = json!([{ "id": "a0", "gameId": "g1", "year": year - 1, "month": 3, "status": "DROPPED", "platforms": ["PS5"] }]);
    let out = play_one_hour(&library(json!({}), old, json!({ "defaultPlatform": "Switch" })));
    let end = NOW + HOUR;
    let game = &out["games"][0];
    assert_eq!(game["totalPlaytimeDecimal"].as_f64(), Some(3.0));
    assert_eq!((game["firstLaunchAt"].as_i64(), game["lastPlayedAt"].as_i64(), game["updatedAt"].as_i64()), (Some(end), Some(end), Some(end)));
    let session = &out["sessions"][0];
    assert_eq!(session["gameId"], "g1");
    assert_eq!(session["date"].as_i64(), Some(midnight(end)));
    assert_eq!(session["savedAt"].as_i64(), Some(end));
    assert_eq!(session["durationDecimal"].as_f64(), Some(1.0));
    assert_eq!(session["id"].as_str().unwrap().len(), 36);
    let act = &out["activities"][1];
    assert_eq!((act["year"].as_i64(), act["month"].as_i64(), act["status"].as_str()), (Some(year), Some(month), Some("PLAYING")));
    assert_eq!(act["platforms"], json!(["PS5"])); // from the latest activity, before the default
    assert_eq!(act["lastPlayedAt"].as_i64(), Some(end));
}

#[test]
fn platforms_default_and_existing_values() {
    let none = play_one_hour(&library(json!({}), json!([]), json!({ "defaultPlatform": "Switch" })));
    assert_eq!(none["activities"][0]["platforms"], json!(["Switch"]));
    let pc = play_one_hour(&library(json!({ "firstLaunchAt": 5, "lastPlayedAt": NOW + 10 * HOUR }), json!([]), Value::Null));
    assert_eq!(pc["activities"][0]["platforms"], json!(["PC"]));
    assert_eq!(pc["games"][0]["firstLaunchAt"], 5); // only when empty
    assert_eq!(pc["games"][0]["lastPlayedAt"].as_i64(), Some(NOW + 10 * HOUR)); // the maximum
}

#[test]
fn done_or_dropped_on_the_site_after_the_session_stays() {
    let (year, month) = local_month(NOW + HOUR);
    for status in ["DONE", "DROPPED"] {
        let act = json!([{ "id": "a1", "gameId": "g1", "year": year, "month": month, "status": status, "platforms": [] }]);
        let later = play_one_hour(&library(json!({ "updatedAt": NOW + 2 * HOUR }), act.clone(), Value::Null));
        assert_eq!(later["activities"][0]["status"], status);
        assert_eq!(later["activities"][0]["platforms"], json!(["PC"]));
        assert_eq!(later["games"][0]["updatedAt"].as_i64(), Some(NOW + 2 * HOUR));
        // Finished before this session: playing again, as on the site.
        let before = play_one_hour(&library(json!({}), act, Value::Null));
        assert_eq!(before["activities"][0]["status"], "PLAYING");
        assert_eq!(before["activities"].as_array().unwrap().len(), 1);
    }
}

#[test]
fn views_week_status_and_history() {
    let tmp = Tmp::new();
    let fake = Fake::at(NOW);
    let mut engine = common::engine(tmp.path(), &fake);
    let day = |back: i64| midnight(NOW - back * 24 * HOUR);
    let text = json!({
        "games": [{ "id": "g1", "title": "A", "totalPlaytimeDecimal": 4.5, "personalRating": 8, "createdAt": 7 }],
        "activities": [{ "id": "a", "gameId": "g1", "year": 2025, "status": "DONE", "platforms": ["PC"] },
                       { "id": "b", "gameId": "g1", "year": 2026, "month": 1, "status": "PLAYING", "platforms": [] }],
        "sessions": [{ "id": "old", "gameId": "g1", "date": day(30), "durationDecimal": 1 },
                     { "id": "six", "gameId": "g1", "date": day(6), "durationDecimal": 1 },
                     { "id": "now", "gameId": "g1", "date": day(0), "savedAt": NOW, "durationDecimal": 0.5 }],
    });
    engine.import(&text.to_string()).unwrap();
    let merged = engine.merged();
    let game = serde_json::to_value(&engine.games(&merged, &env())[0]).unwrap();
    assert_eq!(game["status"], "DONE");
    assert_eq!((game["hours"].as_f64(), game["rating"].as_f64()), (Some(4.5), Some(8.0)));
    assert_eq!(game["platforms"], json!(["PC"]));
    assert!(game["launch"].is_null());
    let sessions = serde_json::to_value(engine.game_sessions("g1")).unwrap();
    assert_eq!(sessions.as_array().unwrap().len(), 3);
    assert_eq!(sessions[0]["startedAt"].as_i64(), Some(NOW - HOUR / 2));
    assert!(sessions[1].get("startedAt").is_none() && sessions[1].get("endedAt").is_none());
}

#[test]
fn add_game_refuses_a_duplicate_and_a_timer_survives_a_restart() {
    let tmp = Tmp::new();
    let fake = Fake::at(NOW);
    let mut engine = common::engine(tmp.path(), &fake);
    let id = engine.add_game(" Celeste ", None, true, Some("504230"), None).unwrap();
    assert_eq!(engine.add_game("celeste", None, true, None, None), Err("duplicate"));
    assert_eq!(engine.add_game("Other", None, true, Some("504230"), None), Err("duplicate"));
    assert_eq!(engine.add_game("  ", None, true, None, None), Err("failed"));
    assert_eq!(engine.merged()["games"][0]["title"], "Celeste");
    engine.start_timer(&id).unwrap();
    assert_eq!(engine.start_timer(&id), Err("busy"));

    let mut again = common::engine(tmp.path(), &fake);
    assert!(again.resume().is_empty());
    assert_eq!(again.timer().unwrap().game_id, id);
    fake.advance(HOUR);
    again.stop_timer().unwrap();
    assert!(again.timer().is_none());
    assert_eq!(common::engine(tmp.path(), &fake).merged()["sessions"].as_array().unwrap().len(), 1);
    assert_eq!(again.stop_timer(), Ok(None));
}

#[cfg(windows)]
#[test]
fn closing_the_game_writes_the_session_even_under_a_minute() {
    use chronex_launcher_lib::procs::Proc;
    let tmp = Tmp::new();
    let fake = Fake::at(NOW);
    let mut engine = common::engine(&tmp.path().join("data"), &fake);
    let file = tmp.path().join("g").join("game.exe");
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, "x").unwrap();
    let token = engine.pick(file.clone(), &env()).unwrap().token;
    let id = engine.add_game("Game", Some(&token), true, None, None).unwrap();
    engine.prepare_play(&id, &env()).unwrap();
    engine.finish_play(&id, Ok(())).unwrap();
    fake.set(vec![Proc { pid: 9, name: "game.exe".into(), path: file.to_string_lossy().into_owned() }]);
    for _ in 0..20 {
        fake.advance(1000);
        assert!(engine.tick().is_empty());
    }
    assert_eq!(engine.timer().unwrap().phase, "running");
    fake.set(vec![]);
    // Gone after a short run of an exe: it may be restarting itself, so a minute is waited.
    let mut notices = Vec::new();
    let mut waited = 0;
    while notices.is_empty() && waited < 70 {
        fake.advance(1000);
        notices = engine.tick();
        waited += 1;
    }
    assert_eq!(notices[0].code, "session_saved");
    assert!(engine.timer().is_none());
    let out = engine.merged();
    assert_eq!(out["sessions"][0]["savedAt"].as_i64(), Some(NOW + 20_000));
}

#[test]
fn settings_of_an_older_version_are_read_and_hiding_stays_off() {
    for (file, place) in [(r#"{"language":"ru","whenPlaying":"tray","closeToTray":false}"#, "tray"), (r#"{"whenPlaying":"minimize"}"#, "minimize"), (r#"{"whenPlaying":"stay"}"#, "tray")] {
        let tmp = Tmp::new();
        std::fs::write(tmp.path().join("settings.json"), file).unwrap();
        let engine = common::engine(tmp.path(), &Fake::at(NOW));
        let s = &engine.settings;
        assert_eq!((s.when_playing.as_str(), s.hide_on_play, s.theme.as_str()), (place, false, "chronex"), "{file}");
        assert!(s.valid());
    }
    let tmp = Tmp::new();
    let mut engine = common::engine(tmp.path(), &Fake::at(NOW));
    let mut s = engine.settings.clone();
    (s.hide_on_play, s.theme) = (true, "sakura".into());
    engine.set_settings(s.clone()).unwrap();
    assert_eq!(engine.settings.background(), [0x16, 0x0e, 0x15]);
    s.theme = "no such".into();
    engine.set_settings(s).unwrap();
    let engine = common::engine(tmp.path(), &Fake::at(NOW));
    assert_eq!((engine.settings.theme.as_str(), engine.settings.hide_on_play), ("chronex", true));
}

#[test]
fn the_dashboard_knows_of_a_sixth_session_and_the_window_gets_all() {
    let tmp = Tmp::new();
    let fake = Fake::at(NOW);
    let mut engine = common::engine(tmp.path(), &fake);
    let day = |back: i64| midnight(NOW - back * 24 * HOUR);
    let session = |i: i64| json!({ "id": format!("s{i}"), "gameId": if i % 2 == 0 { "g1" } else { "g2" }, "date": day(i), "durationDecimal": 1 });
    let games = json!([{ "id": "g1", "title": "A", "createdAt": 1 }, { "id": "g2", "title": "B", "createdAt": 2 }]);
    let text = |n: i64| json!({ "games": games, "activities": [], "sessions": (0..n).rev().map(session).collect::<Vec<_>>() }).to_string();
    for (n, told) in [(0, 0), (5, 5), (7, 6)] {
        engine.import(&text(n)).unwrap();
        assert_eq!(engine.dashboard().recent.len(), told, "{n}");
        assert_eq!(engine.all_sessions().len(), n as usize);
    }
    let ids: Vec<String> = engine.all_sessions().into_iter().map(|s| s.id).collect();
    assert_eq!(ids, ["s0", "s1", "s2", "s3", "s4", "s5", "s6"]); // newest first, of every game
    engine.delete_session("s3").unwrap();
    assert_eq!(engine.all_sessions().len(), 6);
    assert!(engine.all_sessions().iter().all(|s| s.id != "s3"));
}
