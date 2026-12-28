//! The 0.9.2 core: the game editor with activities, session notes, the cards of a game and a year in review.

mod common;

use chrono::{Local, TimeZone};
use common::*;
use chronex_launcher_lib::engine::{write_new, ActivityView, Engine, Patch, Settings};
use chronex_launcher_lib::recap;
use serde_json::{json, Value};

fn ms(y: i32, m: u32, d: u32, h: u32) -> i64 {
    Local.with_ymd_and_hms(y, m, d, h, 0, 0).unwrap().timestamp_millis()
}

const HOUR: i64 = 3_600_000;

fn session(id: &str, game: &str, end: i64, hours: f64) -> Value {
    let day = chronex_launcher_lib::library::midnight(end);
    json!({ "id": id, "gameId": game, "date": day, "savedAt": end, "durationDecimal": hours })
}

fn act(id: &str, game: &str, year: i32, month: u32, status: &str) -> Value {
    json!({ "id": id, "gameId": game, "year": year, "month": month, "status": status, "platforms": ["PS5"], "zz": 1 })
}

fn file() -> Value {
    json!({
        "version": 3,
        "games": [{ "id": "g1", "title": "Hades", "coverUrl": "", "price": 10, "totalPlaytimeDecimal": 5, "updatedAt": 1000, "createdAt": 1,
                    "firstLaunchAt": ms(2025, 1, 10, 15), "hasPlatinum": false }],
        "activities": [act("a1", "g1", 2025, 1, "PLAYING"), act("a2", "g1", 2025, 3, "DONE")],
        "sessions": [session("s1", "g1", ms(2025, 3, 2, 20), 2.0)],
        "settings": {}
    })
}

struct Rig {
    tmp: Tmp,
    fake: Fake,
    n: u32,
}

impl Rig {
    fn new() -> (Rig, Engine) {
        let (tmp, fake) = (Tmp::new(), Fake::at(ms(2026, 5, 20, 12)));
        let mut e = engine(tmp.path(), &fake);
        e.import(&file().to_string()).unwrap();
        let mut rig = Rig { tmp, fake, n: 0 };
        rig.site(&mut e, |_| {});
        (rig, e)
    }
    /// A file downloaded from Drive: the fixture changed by `f`.
    fn site(&mut self, e: &mut Engine, f: impl FnOnce(&mut Value)) {
        let mut site = file();
        f(&mut site);
        self.n += 1;
        e.adopt(&site.to_string(), site, "f", &self.n.to_string()).unwrap();
    }
}

fn rows(e: &Engine) -> Vec<ActivityView> {
    e.game_detail("g1").unwrap().activities
}

/// The editor opened now and saved `activities`.
fn patch(e: &Engine, activities: Vec<ActivityView>) -> Patch {
    saved(rows(e), activities)
}

fn saved(opened: Vec<ActivityView>, activities: Vec<ActivityView>) -> Patch {
    Patch { activities: Some(activities), activities_from: Some(opened), ..Patch::default() }
}

fn new_row(id: &str, year: i64, month: i64, status: &str) -> ActivityView {
    ActivityView { id: id.into(), year, month, status: status.into(), platforms: vec!["PC".into()], last_played_at: None, has_platinum: false }
}

fn acts(v: &Value) -> Vec<Value> {
    v["activities"].as_array().unwrap().clone()
}

#[test]
fn an_edit_with_activities_is_one_operation_and_keeps_the_rest() {
    let (rig, mut e) = Rig::new();
    let mut list = rows(&e);
    assert_eq!(list.iter().map(|a| a.id.as_str()).collect::<Vec<_>>(), ["a2", "a1"]);
    list[1].has_platinum = true; // a1
    list.remove(0); // a2
    list.push(new_row("n1", 2026, 5, "DONE"));
    e.edit_game("g1", Patch { hours: Some(7.5), price: Some(12.0), steam_app_id: Some("1145360".into()), ..patch(&e, list) }).unwrap();
    assert_eq!(e.pending_count(), 1);

    // The journal is read again after a restart.
    drop(e);
    let e = engine(rig.tmp.path(), &rig.fake);
    let m = e.merged();
    let a = acts(&m);
    assert_eq!(a.len(), 2);
    assert_eq!((a[0]["id"].as_str(), a[0]["hasPlatinum"].as_bool(), a[0]["zz"].as_i64()), (Some("a1"), Some(true), Some(1)));
    assert_eq!((a[1]["id"].as_str(), a[1]["gameId"].as_str()), (Some("n1"), Some("g1")));
    let g = &m["games"][0];
    assert_eq!((g["totalPlaytimeDecimal"].as_f64(), g["price"].as_f64(), g["steamAppId"].as_str(), g["hasPlatinum"].as_bool()), (Some(7.5), Some(12.0), Some("1145360"), Some(true)));
    // The library filters by what is not sent yet: the price and the months, as the editor gets them.
    let view = &e.games(&m, &common::env())[0];
    assert_eq!(view.price, 12.0);
    assert_eq!(json!(view.activities), json!(e.game_detail("g1").unwrap().activities));
    // Applied to its own result, nothing changes.
    let (body, ids) = e.build_upload(rig.fake.now()).unwrap();
    assert_eq!((ids.len(), body["activities"] == m["activities"]), (1, true));
}

#[test]
fn a_change_on_the_site_is_kept_and_nothing_is_doubled_or_revived() {
    let (mut rig, mut e) = Rig::new();
    let mut list = rows(&e);
    list[0].status = "DROPPED".into(); // a2
    list[1].platforms = vec!["PC".into()]; // a1
    list.push(new_row("n1", 2026, 4, "PLAYING"));
    e.edit_game("g1", patch(&e, list)).unwrap();

    // Meanwhile the site removed a2, added April itself and changed nothing of the game's `updatedAt`.
    rig.site(&mut e, |f| {
        f["activities"] = json!([act("a1", "g1", 2025, 1, "PLAYING"), act("site", "g1", 2026, 4, "PLANS")]);
    });
    let a = acts(&e.merged());
    assert_eq!(a.iter().map(|a| a["id"].as_str().unwrap()).collect::<Vec<_>>(), ["a1", "site"]);
    assert_eq!((a[0]["platforms"].clone(), a[1]["status"].as_str(), a[1]["zz"].as_i64()), (json!(["PC"]), Some("PLAYING"), Some(1)));

    // A later edit of the site wins over an older one here.
    rig.site(&mut e, |f| {
        f["games"][0]["updatedAt"] = json!(rig_later());
        f["activities"][0]["platforms"] = json!(["PS4"]);
    });
    assert_eq!(acts(&e.merged())[0]["platforms"], json!(["PS4"]));
}

fn rig_later() -> i64 {
    ms(2026, 6, 1, 0)
}

#[test]
fn a_removal_loses_to_a_later_change_of_the_site_and_a_month_is_not_taken_twice() {
    let (mut rig, mut e) = Rig::new();
    let mut list = rows(&e);
    list.remove(0); // a2
    e.edit_game("g1", patch(&e, list)).unwrap();
    rig.site(&mut e, |f| {
        f["games"][0]["updatedAt"] = json!(rig_later());
        f["activities"][1]["status"] = json!("DROPPED");
    });
    assert_eq!(rows(&e).len(), 2);

    // Moved onto a month that the site has just filled: stays where it was.
    let (mut rig, mut e2) = Rig::new();
    let mut moved = rows(&e2);
    moved[0].month = 7;
    e2.edit_game("g1", patch(&e2, moved)).unwrap();
    rig.site(&mut e2, |f| f["activities"].as_array_mut().unwrap().push(act("x", "g1", 2025, 7, "PLANS")));
    assert_eq!(rows(&e2).iter().map(|a| (a.id.clone(), a.month)).collect::<Vec<_>>(), [("x".into(), 7), ("a2".into(), 3), ("a1".into(), 1)]);
}

#[test]
fn a_month_made_by_a_status_or_a_session_keeps_its_id_and_can_be_edited() {
    let (rig, mut e) = Rig::new();
    e.set_status("g1", "DROPPED").unwrap();
    let mut list = rows(&e);
    assert_eq!(list[0].id, rows(&e)[0].id);
    list[0].status = "DONE".into();
    e.edit_game("g1", patch(&e, list)).unwrap();
    assert_eq!(rows(&e)[0].status, "DONE");

    e.start_timer("g1").unwrap();
    rig.fake.advance(HOUR);
    let mut list = rows(&e);
    list[0].has_platinum = true;
    e.edit_game("g1", patch(&e, list)).unwrap();
    e.stop_timer().unwrap();
    assert_eq!(rows(&e).len(), 3);
    assert!(rows(&e)[0].has_platinum);
    e.delete_game("g1").unwrap();
    assert!(e.merged()["activities"].as_array().unwrap().is_empty());
}

#[test]
fn the_editor_refuses_what_the_contract_refuses() {
    let (_rig, mut e) = Rig::new();
    let opened = rows(&e);
    let mut bad = |p: Patch| e.edit_game("g1", p).unwrap_err();
    let with = |row: ActivityView| saved(opened.clone(), vec![row]);
    assert_eq!(bad(Patch { activities_from: None, ..with(new_row("n", 2025, 5, "DONE")) }), "failed");
    assert_eq!(bad(with(new_row("n", 1989, 1, "DONE"))), "year");
    assert_eq!(bad(with(new_row("n", 2025, 13, "DONE"))), "month");
    assert_eq!(bad(saved(opened.clone(), vec![new_row("n", 2025, 1, "DONE"), new_row("m", 2025, 1, "DONE")])), "month_twice");
    assert_eq!(bad(with(ActivityView { platforms: vec!["Abacus".into()], ..new_row("n", 2025, 1, "DONE") })), "platform");
    assert_eq!(bad(Patch { hours: Some(100_001.0), ..Patch::default() }), "hours");
    assert_eq!(bad(Patch { price: Some(-1.0), ..Patch::default() }), "price");
    assert_eq!(bad(Patch { steam_app_id: Some("12a".into()), ..Patch::default() }), "app_id");
    assert_eq!(bad(Patch { finished_at: Some(Some(ms(2025, 1, 9, 0))), ..Patch::default() }), "date_order");
    assert_eq!(e.pending_count(), 0);
    // The midnight of the day of the first launch is not before it; null clears.
    e.edit_game("g1", Patch { finished_at: Some(Some(ms(2025, 1, 10, 0))), ..Patch::default() }).unwrap();
    e.edit_game("g1", Patch { first_launch_at: Some(None), ..Patch::default() }).unwrap();
    assert_eq!(e.game_detail("g1").unwrap().first_launch_at, None);
    // What the page sends back unchanged is no change.
    let before = e.pending_count();
    let d = e.game_detail("g1").unwrap();
    let same = Patch { title: Some(d.title), hours: Some(d.hours), price: Some(d.price), steam_app_id: Some(d.steam_app_id), finished_at: Some(d.finished_at), activities: Some(d.activities.clone()), activities_from: Some(d.activities), ..Patch::default() };
    e.edit_game("g1", same).unwrap();
    assert_eq!(e.pending_count(), before);
    let sent: Patch = serde_json::from_value(json!({ "rating": null, "finishedAt": null })).unwrap();
    assert!(sent.rating == Some(None) && sent.finished_at == Some(None) && sent.first_launch_at.is_none());
}

#[test]
fn notes_are_written_asked_for_and_removed_with_their_session() {
    let (mut rig, mut e) = Rig::new();
    let note = |e: &Engine| e.merged()["sessions"][0]["note"].as_str().map(String::from);
    e.set_note("s1", "  boss down \n").unwrap();
    assert_eq!(note(&e).as_deref(), Some("boss down"));
    assert_eq!(e.merged()["games"][0]["updatedAt"], json!(1000));
    assert_eq!(e.game_sessions("g1")[0].note.as_deref(), Some("boss down"));
    assert!(e.game_sessions("g1")[0].pending);
    assert_eq!(e.set_note("s1", &"😀".repeat(501)).unwrap_err(), "note");
    e.set_note("s1", " ").unwrap();
    assert_eq!(note(&e), None);
    // A file without the session forgets the note.
    e.set_note("s1", "x").unwrap();
    rig.site(&mut e, |f| f["sessions"] = json!([]));
    assert_eq!(e.pending_count(), 0);
    rig.site(&mut e, |_| {});

    // No question unless the setting is on.
    let play = |e: &mut Engine| {
        e.start_timer("g1").unwrap();
        rig.fake.advance(HOUR);
        e.stop_timer().unwrap();
    };
    play(&mut e);
    assert!(e.ask_note.is_none());
    e.set_settings(Settings { note_prompt: true, ..Settings::default() }).unwrap();
    play(&mut e);
    let ask = e.ask_note.clone().unwrap();
    assert_eq!((ask.game_id.as_str(), ask.hours), ("g1", 1.0));
    e.set_note(&ask.session_id, "new").unwrap();
    assert!(e.ask_note.is_none());
    // A note of a session that was not sent goes with it.
    let before = e.pending_count();
    e.delete_session(&ask.session_id).unwrap();
    assert_eq!(e.pending_count(), before - 2);
    let old: Settings = serde_json::from_str("{}").unwrap();
    assert!(!old.note_prompt);
    // An older file shows the map, and so does a value of a newer version.
    assert_eq!(old.playtime, "map");
    for (asked, kept) in [("graph", "graph"), ("rings", "map")] {
        e.set_settings(Settings { playtime: asked.into(), ..Settings::default() }).unwrap();
        assert_eq!(e.settings.playtime, kept);
    }
}

#[test]
fn the_cards_of_a_game_count_weeks_from_monday() {
    // Wednesday, 20 May 2026.
    let lib = json!({ "sessions": [
        session("1", "g", ms(2026, 5, 20, 10), 1.0),
        session("2", "g", ms(2026, 5, 19, 10), 2.0),
        session("3", "g", ms(2026, 5, 18, 10), 3.0),
        session("4", "g", ms(2026, 5, 17, 10), 4.0),
        session("5", "g", ms(2026, 5, 11, 10), 5.0),
        session("6", "g", ms(2026, 5, 10, 10), 9.0),
        session("7", "other", ms(2026, 5, 20, 10), 100.0),
    ] });
    let s = recap::game_stats(&lib, "g", ms(2026, 5, 20, 12));
    assert_eq!(s, recap::GameStats { today: 1.0, yesterday: 2.0, week: 6.0, last_week: 9.0, average: 4.0, sessions: 6 });
    assert_eq!(recap::game_stats(&lib, "none", 0), recap::GameStats::default());
}

#[test]
fn a_year_is_counted_as_the_site_counts_it() {
    let lib = json!({
        "games": [],
        "sessions": [
            // Out of id order: the site reads them by id, so "a" is the first of every tie.
            session("b", "g2", ms(2025, 2, 1, 20), 2.0),
            session("a", "g1", ms(2025, 3, 1, 20), 2.0),
            // Over New Year: its `date` is in 2026, so is the session.
            session("c", "g1", ms(2026, 1, 1, 1), 3.0),
            // Over midnight within the year: on the day it ended, split by the clock.
            session("d", "g2", ms(2025, 3, 2, 1), 2.0),
            session("e", "gone", ms(2025, 3, 2, 9), 1.0),
        ],
        "activities": [
            act("1", "g1", 2025, 3, "DONE"), act("2", "g2", 2024, 1, "DONE"), act("3", "g2", 2025, 2, "DONE"),
            act("4", "g3", 2025, 4, "PLANS"),
            { "id": "5", "gameId": "g1", "year": 2025, "month": 2, "status": "PLAYING", "platforms": ["PC", "PS5"], "hasPlatinum": true },
        ]
    });
    let now = ms(2026, 5, 20, 12);
    let r = recap::recap(&lib, 2025, now);
    assert_eq!((r.sessions, r.hours, r.days_played), (4, 7.0, 3));
    let longest = r.longest_session.unwrap();
    assert_eq!((longest.game_id.as_str(), longest.hours), ("g1", 2.0));
    assert_eq!(r.most_frequent.unwrap().game_id, "g2");
    let played = r.most_played.unwrap();
    assert_eq!((played.game_id.as_str(), played.hours, played.longest), ("g2", 4.0, 2.0));
    assert_eq!(r.top_games.iter().map(|g| g.game_id.as_str()).collect::<Vec<_>>(), ["g2", "g1", "gone"]);
    assert_eq!((r.games, r.first_done, r.replayed, r.platinums), (2, 1, 1, 1));
    assert_eq!(r.top_platforms.iter().map(|p| (p.name.as_str(), p.games)).collect::<Vec<_>>(), [("PS5", 3), ("PC", 1)]);
    let month = r.best_month.unwrap();
    assert_eq!((month.month, month.hours, month.sessions, month.top.unwrap().game_id.as_str()), (3, 5.0, 3, "g1"));
    assert_eq!((r.months[1], r.months[2]), (2.0, 5.0));
    // 2 March has two sessions and 3 hours; 1 March and 1 February one of 2 hours each.
    let day = r.most_sessions_day.unwrap();
    assert_eq!((day.sessions, day.hours, r.most_hours_day.unwrap().day), (2, 3.0, day.day));
    // 18-20 twice (b, a), 23-01 (d), 08-09 (e).
    assert_eq!(r.clock.hours, [1.0, 1.0, 0.0, 5.0]);
    assert_eq!((r.clock.percents.iter().sum::<u32>(), r.clock.percents[3], r.clock.top), (100, 72, Some(3)));

    assert_eq!(recap::recap(&lib, 2026, now).sessions, 1);
    let years = recap::years(&lib);
    assert_eq!(years.iter().map(|y| (y.year, y.hours, y.games)).collect::<Vec<_>>(), [(2026, 3.0, 0), (2025, 7.0, 2), (2024, 0.0, 1)]);
    let empty = recap::recap(&json!({}), 2025, now);
    assert_eq!((empty.sessions, empty.clock.top, empty.best_month, empty.most_hours_day), (0, None, None, None));
}

#[test]
fn a_picture_is_saved_beside_the_old_one_and_a_cover_is_only_a_small_picture() {
    let png = "iVBORw0KGgo=";
    let bytes = recap::png(&format!("data:image/png;base64,{png}")).unwrap();
    assert!(recap::png(png).is_some() && recap::png("aGVsbG8=").is_none() && recap::png("*").is_none());
    let tmp = Tmp::new();
    let name = |p: std::path::PathBuf| p.file_name().unwrap().to_string_lossy().into_owned();
    assert_eq!(name(write_new(tmp.path(), "chronex-year-2026", "png", &bytes).unwrap()), "chronex-year-2026.png");
    assert_eq!(name(write_new(tmp.path(), "chronex-year-2026", "png", &bytes).unwrap()), "chronex-year-2026 (1).png");

    // The test server answers `application/json`: not a picture.
    let server = server(|_| Some((200, "{}".into())));
    let get = |url: &str| tauri::async_runtime::block_on(recap::cover_data(url));
    assert_eq!(get(&format!("{server}/x")), None);
    assert_eq!(get("file:///etc/passwd"), None);
    assert_eq!(get("data:image/png;base64,iVBORw0KGgo=").as_deref(), Some("data:image/png;base64,iVBORw0KGgo="));
}

#[test]
fn a_timer_while_the_editor_is_open_loses_nothing() {
    let (rig, mut e) = Rig::new();
    let opened = rows(&e);
    // The first session of May is written while the editor is open.
    e.start_timer("g1").unwrap();
    rig.fake.advance(HOUR);
    e.stop_timer().unwrap();
    let mut list = opened.clone();
    list[1].status = "DROPPED".into(); // a1
    e.edit_game("g1", saved(opened.clone(), list.clone())).unwrap();
    assert_eq!(rows(&e).iter().map(|a| (a.month, a.status.clone())).collect::<Vec<_>>(), [(5, "PLAYING".into()), (3, "DONE".into()), (1, "DROPPED".into())]);

    // The user adds May too: it goes into the record of the session, no month_twice.
    list.push(ActivityView { has_platinum: true, ..new_row("n1", 2026, 5, "DONE") });
    e.edit_game("g1", saved(opened, list)).unwrap();
    let may = rows(&e).remove(0);
    assert_eq!((rows(&e).len(), may.status.as_str(), may.has_platinum, may.platforms, may.last_played_at.is_some()), (3, "DONE", true, vec!["PS5".to_string(), "PC".into()], true));
    assert_eq!(e.merged()["games"][0]["hasPlatinum"], json!(true));
}

#[test]
fn a_sync_while_the_editor_is_open_is_not_rolled_back() {
    let (mut rig, mut e) = Rig::new();
    let opened = rows(&e);
    rig.site(&mut e, |f| {
        f["activities"] = json!([act("a1", "g1", 2025, 1, "DONE"), act("new", "g1", 2026, 2, "PLAYING")]);
    });
    // a2 was removed on the site, a1 finished there, February added; here only a1's platforms change.
    let mut list = opened.clone();
    list[1].platforms = vec!["PC".into()];
    e.edit_game("g1", saved(opened.clone(), list)).unwrap();
    assert_eq!(rows(&e).iter().map(|a| (a.id.clone(), a.status.clone())).collect::<Vec<_>>(), [("new".into(), "PLAYING".into()), ("a1".into(), "DONE".into())]);
    assert_eq!(rows(&e)[1].platforms, ["PC"]);
    // A removal in the editor removes only what the editor had.
    e.edit_game("g1", saved(opened, Vec::new())).unwrap();
    assert_eq!(rows(&e).iter().map(|a| a.id.as_str()).collect::<Vec<_>>(), ["new"]);
}

#[test]
fn sessions_are_counted_by_the_week_of_the_year() {
    // A leap year: 31 December is the 366th day, the second of the 53rd seven.
    let lib = json!({ "sessions": [
        session("1", "g", ms(2024, 1, 1, 12), 1.0),
        session("2", "g", ms(2024, 1, 7, 12), 1.0),
        session("3", "g", ms(2024, 1, 8, 12), 1.0),
        session("4", "g", ms(2024, 12, 31, 12), 1.0),
    ] });
    let past = recap::recap(&lib, 2024, ms(2026, 5, 20, 12));
    assert_eq!((past.weeks.len(), past.weeks[0], past.weeks[1], past.weeks[52]), (53, 2, 1, 1));
    assert_eq!(past.weeks.iter().sum::<usize>(), past.sessions);
    // 15 January is in the third seven: the year so far ends there.
    let going = recap::recap(&lib, 2025, ms(2025, 1, 15, 12));
    assert_eq!(going.weeks, [0, 0, 0]);
    assert_eq!(recap::recap(&lib, 2024, ms(2024, 1, 2, 12)).weeks.iter().sum::<usize>(), 4);
}

/// An activity of a month with its own platforms.
fn on(game: &str, month: u32, status: &str, platforms: &[&str]) -> Value {
    json!({ "id": format!("{game}-{month}"), "gameId": game, "year": 2025, "month": month, "status": status, "platforms": platforms })
}

#[test]
fn each_month_has_its_platform() {
    let lib = json!({
        "settings": { "defaultPlatform": "Steam Deck" },
        "sessions": [
            // January: one long game beats two short ones.
            session("1", "a", ms(2025, 1, 5, 12), 5.0),
            session("2", "b", ms(2025, 1, 6, 12), 1.0),
            session("3", "c", ms(2025, 1, 7, 12), 1.0),
            // February: 6 h of a game on two platforms are 3 h each, and 4 h on a third beat them.
            session("4", "two", ms(2025, 2, 5, 12), 6.0),
            session("5", "a", ms(2025, 2, 6, 12), 4.0),
            // March: no record of the month, so the game's latest platforms; "gone" has none at all.
            session("6", "b", ms(2025, 3, 5, 12), 2.0),
            session("7", "gone", ms(2025, 3, 6, 12), 3.0),
            // June: equal hours, more games win.
            session("8", "a", ms(2025, 6, 5, 12), 2.0),
            session("9", "b", ms(2025, 6, 6, 12), 1.0),
            session("10", "c", ms(2025, 6, 7, 12), 1.0),
            // July: equal in everything, the first met stays.
            session("11", "a", ms(2025, 7, 5, 12), 2.0),
            session("12", "b", ms(2025, 7, 6, 12), 2.0),
            // The border of two months.
            session("13", "a", ms(2025, 8, 31, 23), 1.0),
            session("14", "b", ms(2025, 9, 1, 1), 1.0),
        ],
        "activities": [
            on("a", 1, "PLAYING", &["PS5"]), on("b", 1, "PLAYING", &["PC"]), on("c", 1, "PLAYING", &["PC"]),
            on("two", 2, "PLAYING", &["PC", "Mobile"]), on("a", 2, "PLAYING", &["PS5"]),
            // April and May: no sessions; records count different games, plans not at all.
            on("a", 4, "DONE", &["PS4"]), on("b", 4, "PLAYING", &["PC"]), on("c", 4, "DROPPED", &["PC"]),
            on("a", 5, "PLANS", &["PC"]),
            on("a", 6, "PLAYING", &["PS5"]), on("b", 6, "PLAYING", &["PC"]), on("c", 6, "PLAYING", &["PC"]),
            on("a", 7, "PLAYING", &["PS5"]), on("b", 7, "PLAYING", &["PC"]),
            on("a", 8, "PLAYING", &["PS5"]), on("b", 9, "PLAYING", &["PC"]),
            // A month still to come is empty, whatever is written there.
            on("a", 12, "PLAYING", &["PC"]),
        ]
    });
    let months = recap::recap(&lib, 2025, ms(2025, 10, 15, 12)).platform_months;
    let got: Vec<_> = months.iter().map(|m| m.as_ref().map(|m| (m.name.as_str(), m.hours, m.games))).collect();
    assert_eq!(got, [
        Some(("PS5", 5.0, 1)),
        Some(("PS5", 4.0, 1)),
        Some(("Steam Deck", 3.0, 1)),
        Some(("PC", 0.0, 2)),
        None,
        Some(("PC", 2.0, 2)),
        Some(("PS5", 2.0, 1)),
        Some(("PS5", 1.0, 1)),
        Some(("PC", 1.0, 1)),
        None,
        None,
        None,
    ]);
}
