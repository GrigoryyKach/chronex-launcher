//! The Steam import, the blocklist and the backup file, against a fake Steam.

mod common;

use chronex_launcher_lib::engine::Engine;
use chronex_launcher_lib::library as lib;
use chronex_launcher_lib::steam::{self, Blocked, Imported, Resolution, Steam, SteamChoice, SteamGame};
use common::{engine, server, Fake, Tmp};
use serde_json::{json, Value};
use std::path::Path;
use std::time::Instant;

const ID: &str = "76561198000000001";
const KEY: &str = "0123456789ABCDEF0123456789ABCDEF";
/// 2026-12-24 12:00 UTC; the month is the same in every time zone.
const NOW: i64 = 1_798_113_600_000;
/// 2025-06-15.
const PLAYED: i64 = 1_749_988_800;

fn game(id: &str, app: Option<&str>, title: &str, hours: f64) -> Value {
    let mut game = json!({ "id": id, "title": title, "coverUrl": "", "price": 5, "totalPlaytimeDecimal": hours, "hasPlatinum": true, "createdAt": 1, "updatedAt": 1, "mine": "kept" });
    if let Some(app) = app {
        game["steamAppId"] = json!(app);
    }
    game
}

fn library() -> Value {
    json!({
        "games": [
            game("a", Some("10"), "Alpha", 2.0),
            game("b", Some("20"), "Beta", 3.0),
            game("c", None, "  Gamma ", 1.0),
            game("e", None, "Twin", 1.0),
            game("f", None, "twin", 1.0),
        ],
        "activities": [
            { "id": "x1", "gameId": "a", "year": 2024, "month": 1, "status": "DONE", "platforms": ["PS5"] },
            { "id": "x2", "gameId": "a", "year": 2025, "month": 6, "status": "DROPPED", "platforms": ["PS5"], "note": "n" },
        ],
        "sessions": [],
        "blocklist": [{ "appid": 99, "name": "Ninety" }, { "odd": true }],
        "settings": { "currency": "UAH" },
        "exportedAt": 5,
        "version": 3,
        "unknown": [1, 2],
    })
}

fn steam_game(appid: u64, name: &str, hours: f64) -> SteamGame {
    SteamGame { appid, name: name.into(), hours, last_played_at: Some(PLAYED * 1000) }
}

fn owned() -> Vec<SteamGame> {
    vec![
        steam_game(50, "Delta", 4.5),
        steam_game(10, "Alpha", 10.0),
        steam_game(20, "Beta", 3.01),
        steam_game(30, "gamma", 5.0),
        steam_game(99, "Ninety", 1.0),
        steam_game(40, "Twin", 2.0),
        SteamGame { appid: 60, name: "Unplayed".into(), hours: 0.0, last_played_at: None },
    ]
}

fn imported(dir: &Path, library: &Value) -> Engine {
    let mut e = engine(dir, &Fake::at(NOW));
    e.import(&library.to_string()).unwrap();
    e
}

fn choice(appid: u64, status: &str, resolution: Resolution) -> SteamChoice {
    SteamChoice { appid, status: status.into(), resolution }
}

fn find<'a>(merged: &'a Value, key: &str, field: &str, value: &str) -> &'a Value {
    lib::list(merged, key).iter().find(|x| x[field] == value).unwrap()
}

#[test]
fn review_compares_as_the_site_does_and_knows_a_game_by_its_title() {
    let review = steam::review(&library(), &owned());
    assert_eq!((review.blocked, review.same), (1, 1));
    let ids: Vec<u64> = review.items.iter().map(|i| i.appid).collect();
    assert_eq!(ids, [10, 30, 50, 40, 60]);
    let alpha = review.items[0].local.as_ref().unwrap();
    assert_eq!((alpha.game_id.as_str(), alpha.status.as_str(), alpha.hours, alpha.by_title), ("a", "DROPPED", 2.0, false));
    let gamma = review.items[1].local.as_ref().unwrap();
    assert_eq!((gamma.game_id.as_str(), gamma.status.as_str(), gamma.by_title), ("c", "PLAYING", true));
    // Two games called Twin: neither is taken for the Steam one.
    assert!(review.items[3].local.is_none());
    let text = serde_json::to_string(&review).unwrap();
    assert!(text.contains(r#""byTitle":true"#) && text.contains(r#""gameId":"a""#) && text.contains(r#""lastPlayedAt""#));
}

#[test]
fn import_adds_and_updates_like_the_site() {
    let tmp = Tmp::new();
    let mut e = imported(tmp.path(), &library());
    e.steam_review(owned());
    let out = e.steam_import(&[choice(10, "PLAYING", Resolution::Add), choice(30, "DONE", Resolution::Replace), choice(50, "DONE", Resolution::Replace), choice(60, "PLANS", Resolution::Replace), choice(777, "PLANS", Resolution::Replace)]).unwrap();
    assert_eq!(out, Imported { added: 2, updated: 2 });
    let merged = e.merged();

    let alpha = find(&merged, "games", "id", "a");
    assert_eq!(alpha["totalPlaytimeDecimal"], json!(12.0));
    assert_eq!((alpha["lastPlayedAt"].clone(), alpha["updatedAt"].clone(), alpha["mine"].clone()), (json!(PLAYED * 1000), json!(NOW), json!("kept")));
    let month = lib::month_activity(&merged, "a", lib::month_at(PLAYED * 1000)).unwrap();
    assert_eq!((month["id"].clone(), month["status"].clone(), month["platforms"].clone(), month["note"].clone()), (json!("x2"), json!("PLAYING"), json!(["PS5"]), json!("n")));
    assert_eq!(find(&merged, "activities", "id", "x1")["status"], "DONE");

    let gamma = find(&merged, "games", "id", "c");
    assert_eq!((gamma["steamAppId"].clone(), gamma["totalPlaytimeDecimal"].clone(), gamma["title"].clone()), (json!("30"), json!(5.0), json!("  Gamma ")));
    assert!(gamma.get("finishDateAt").is_none(), "an import dates no finish");
    assert_eq!(lib::month_activity(&merged, "c", lib::month_at(PLAYED * 1000)).unwrap()["platforms"], json!(["PC"]));

    let delta = find(&merged, "games", "steamAppId", "50");
    assert_eq!(delta["coverUrl"], "https://cdn.akamai.steamstatic.com/steam/apps/50/library_600x900.jpg");
    assert_eq!((delta["price"].clone(), delta["totalPlaytimeDecimal"].clone(), delta["createdAt"].clone(), delta["hasPlatinum"].clone()), (json!(0), json!(4.5), json!(NOW), json!(false)));
    assert!(delta.get("finishDateAt").is_none() && delta.get("firstLaunchAt").is_none());
    let act = find(&merged, "activities", "gameId", delta["id"].as_str().unwrap());
    assert_eq!((act["status"].clone(), act["platforms"].clone(), act["lastPlayedAt"].clone()), (json!("DONE"), json!(["PC"]), json!(PLAYED * 1000)));
    // Never played: the month of the import.
    let unplayed = find(&merged, "games", "steamAppId", "60");
    let act = find(&merged, "activities", "gameId", unplayed["id"].as_str().unwrap());
    assert_eq!((act["year"].clone(), act["month"].clone(), act.get("lastPlayedAt")), (json!(2026), json!(12), None));
    assert_eq!(lib::list(&merged, "sessions").len(), 0);

    // The same answer again adds nothing and sums nothing twice.
    let again = e.steam_import(&[choice(10, "PLAYING", Resolution::Add), choice(50, "DONE", Resolution::Replace)]).unwrap();
    assert_eq!(again, Imported::default());
    assert_eq!(e.merged(), merged);
    // Nor does a restart, and what the site has and the launcher does not know stays.
    drop(e);
    let e = engine(tmp.path(), &Fake::at(NOW));
    let again = e.merged();
    assert_eq!(again["unknown"], json!([1, 2]));
    assert_eq!(find(&again, "games", "id", "a")["totalPlaytimeDecimal"], json!(12.0));
    assert_eq!(lib::list(&again, "games").len(), 7);
}

/// What `sync` does with a file downloaded from Drive.
fn adopt(e: &mut Engine, library: &Value, at: &str) {
    e.adopt(&library.to_string(), library.clone(), "file", at).unwrap();
}

#[test]
fn a_change_on_the_site_between_the_review_and_the_upload() {
    let tmp = Tmp::new();
    let mut e = imported(tmp.path(), &library());
    e.steam_review(owned());

    // Before the import: Delta has appeared, Alpha is gone, Gamma has other hours.
    let mut site = library();
    site["games"].as_array_mut().unwrap().remove(0);
    site["games"].as_array_mut().unwrap().push(game("d", Some("50"), "Delta", 1.0));
    site["games"][1]["totalPlaytimeDecimal"] = json!(2.0);
    adopt(&mut e, &site, "t1");
    let out = e.steam_import(&[choice(10, "PLAYING", Resolution::Add), choice(30, "DONE", Resolution::Add), choice(50, "DONE", Resolution::Replace), choice(60, "PLANS", Resolution::Replace)]).unwrap();
    assert_eq!(out, Imported { added: 1, updated: 1 });
    let merged = e.merged();
    assert_eq!(find(&merged, "games", "id", "c")["totalPlaytimeDecimal"], json!(7.0), "added to what is there now");
    assert_eq!(find(&merged, "games", "id", "d")["totalPlaytimeDecimal"], json!(1.0));

    // After the import: the site changes Gamma later and adds the unplayed game itself.
    let mut later = site.clone();
    later["games"][1]["totalPlaytimeDecimal"] = json!(9.0);
    later["games"][1]["updatedAt"] = json!(NOW + 1000);
    later["games"].as_array_mut().unwrap().push(game("u", Some("60"), "Unplayed", 0.0));
    adopt(&mut e, &later, "t2");
    let merged = e.merged();
    assert_eq!(find(&merged, "games", "id", "c")["totalPlaytimeDecimal"], json!(9.0), "the site is newer");
    assert_eq!(find(&merged, "games", "id", "c")["steamAppId"], "30", "what it did not touch still arrives");
    assert_eq!(lib::list(&merged, "games").iter().filter(|g| g["steamAppId"] == "60").count(), 1);

    let (body, ids) = e.build_upload(NOW).unwrap();
    e.commit(body, &ids, "file", "t3", true).unwrap();
    assert_eq!(e.pending_count(), 0);
}

#[test]
fn deletion_undo_and_missing_work_with_imported_games() {
    let tmp = Tmp::new();
    let mut e = imported(tmp.path(), &library());
    e.steam_review(owned());
    e.steam_import(&[choice(50, "PLANS", Resolution::Replace)]).unwrap();
    let id = find(&e.merged(), "games", "steamAppId", "50")["id"].as_str().unwrap().to_string();
    // Not sent: deleting takes it back with its month.
    e.delete_game(&id).unwrap();
    assert_eq!((e.pending_count(), lib::list(&e.merged(), "activities").len()), (0, 2));

    e.steam_review(owned());
    e.steam_import(&[choice(50, "PLAYING", Resolution::Replace)]).unwrap();
    let (body, ids) = e.build_upload(NOW).unwrap();
    e.commit(body, &ids, "file", "t1", true).unwrap();
    // Overwritten by the site, then added back: the game and its month.
    adopt(&mut e, &library(), "t2");
    assert_eq!(e.missing().len(), 1);
    e.resolve_missing(true).unwrap();
    let merged = e.merged();
    let id = find(&merged, "games", "steamAppId", "50")["id"].as_str().unwrap().to_string();
    assert_eq!(find(&merged, "activities", "gameId", &id)["status"], "PLAYING");
}

#[test]
fn blocklist_changes_one_entry_at_a_time() {
    let tmp = Tmp::new();
    let mut e = imported(tmp.path(), &library());
    let names = |e: &Engine| e.blocklist().into_iter().map(|b| b.appid).collect::<Vec<_>>();
    let entry = |appid| Blocked { appid, name: format!("g{appid}") };

    e.set_blocked(&[entry(1)], true).unwrap();
    e.set_blocked(&[entry(1)], true).unwrap();
    assert_eq!((names(&e), e.pending_count()), (vec![99, 1], 1));
    // Taken back before it was sent: nothing is left.
    e.set_blocked(&[entry(1)], false).unwrap();
    assert_eq!((names(&e), e.pending_count()), (vec![99], 0));
    e.set_blocked(&[entry(99)], false).unwrap();
    e.set_blocked(&[entry(99)], true).unwrap();
    assert_eq!((names(&e), e.pending_count()), (vec![99], 0));

    // The site blocks something of its own meanwhile: it stays, and so does the entry without an id.
    e.set_blocked(&[entry(2)], true).unwrap();
    let mut site = library();
    site["blocklist"].as_array_mut().unwrap().push(json!({ "appid": 3, "name": "Three" }));
    adopt(&mut e, &site, "t1");
    assert_eq!(names(&e), [99, 3, 2]);
    e.clear_blocklist().unwrap();
    assert!(names(&e).is_empty());
    assert_eq!(e.merged()["blocklist"], json!([{ "odd": true }]));

    let empty = Tmp::new();
    let mut e = engine(empty.path(), &Fake::at(NOW));
    e.set_blocked(&[entry(1)], true).unwrap();
    assert!(!e.has_content() && e.pending_count() == 1);
}

fn all_files(dir: &Path) -> Vec<Vec<u8>> {
    std::fs::read_dir(dir)
        .unwrap()
        .flat_map(|entry| {
            let path = entry.unwrap().path();
            if path.is_dir() {
                all_files(&path)
            } else {
                vec![std::fs::read(path).unwrap()]
            }
        })
        .collect()
}

fn has_key(bytes: &[u8]) -> bool {
    bytes.windows(KEY.len()).any(|w| w == KEY.as_bytes())
}

#[tokio::test]
async fn steam_is_asked_with_the_key_in_a_header_and_the_key_is_written_nowhere() {
    let base = server(|r| {
        assert!(!r.target.contains(KEY) && !r.target.contains("key="), "{}", r.target);
        assert!(r.target.starts_with("/IPlayerService/GetOwnedGames/v1/?steamid="), "{}", r.target);
        assert!(r.target.contains("include_appinfo=true") && r.target.contains("include_played_free_games=true"));
        if r.key != KEY {
            return Some((403, "<html>Forbidden</html>".into()));
        }
        let id = r.target.split("steamid=").nth(1)?.split('&').next()?;
        match &id[16..] {
            "1" => Some((200, json!({ "response": { "game_count": 2, "games": [
                { "appid": 10, "name": "Alpha", "playtime_forever": 90, "rtime_last_played": PLAYED },
                { "appid": 20, "name": "Beta", "playtime_forever": 0, "rtime_last_played": 0 },
            ] } }).to_string())),
            "2" => Some((200, r#"{"response":{}}"#.into())),
            "3" => Some((429, String::new())),
            "4" => Some((200, "not json".into())),
            "5" => Some((500, String::new())),
            _ => None,
        }
    });
    let tmp = Tmp::new();
    let steam = Steam::new(&base, tmp.path().to_path_buf());
    let id = |last: u8| format!("7656119800000000{last}");

    assert_eq!(steam.fetch(ID, None).await.unwrap_err(), "steam_key");
    assert_eq!(steam.fetch("123", Some(KEY)).await.unwrap_err(), "steam_id");
    assert_eq!(steam.fetch(ID, Some("bad\r\nkey")).await.unwrap_err(), "steam_key");
    assert_eq!(steam.fetch(ID, Some("WRONG")).await.unwrap_err(), "steam_key");
    for (last, code) in [(2, "steam_private"), (3, "steam_limit"), (4, "steam_failed"), (5, "steam_failed"), (6, "offline")] {
        assert_eq!(steam.fetch(&id(last), Some(KEY)).await.unwrap_err(), code);
    }
    let account = steam.account().await;
    assert_eq!((account.steam_id.as_str(), account.has_key), ("", false), "a failure remembers nothing");

    let games = steam.fetch(&format!(" https://steamcommunity.com/profiles/{ID}/ "), Some(KEY)).await.unwrap();
    assert_eq!(games[0], SteamGame { appid: 10, name: "Alpha".into(), hours: 1.5, last_played_at: Some(PLAYED * 1000) });
    assert_eq!((games[1].hours, games[1].last_played_at), (0.0, None));
    assert_eq!(steam.account().await.steam_id, ID);

    let mut e = imported(tmp.path(), &library());
    e.steam_review(games);
    e.steam_import(&[choice(10, "PLAYING", Resolution::Replace)]).unwrap();
    e.export_backup(&tmp.path().join("downloads")).unwrap();
    e.clear().unwrap();
    assert!(all_files(tmp.path()).iter().all(|f| !has_key(f)), "the key is in a file");

    // Another run finds what was kept, and clearing the library has not taken it.
    let steam = Steam::new(&base, tmp.path().to_path_buf());
    let account = steam.account().await;
    assert_eq!(account.steam_id, ID);
    if cfg!(windows) {
        assert!(account.has_key);
        assert_eq!(steam.fetch(ID, None).await.unwrap().len(), 2);
    }
    steam.forget().await;
    let account = steam.account().await;
    assert_eq!((account.steam_id.as_str(), account.has_key), ("", false));
    assert!(!tmp.path().join("steam-key.bin").exists());
}

#[test]
fn the_backup_file_is_what_would_go_to_drive_and_overwrites_nothing() {
    let tmp = Tmp::new();
    let out = tmp.path().join("downloads");
    let mut e = imported(tmp.path(), &library());
    e.steam_review(owned());
    e.steam_import(&[choice(50, "PLANS", Resolution::Replace)]).unwrap();
    let pending = e.pending_count();

    let first = e.export_backup(&out).unwrap();
    let day = lib::local(NOW).format("%Y-%m-%d");
    assert_eq!(first.file_name().unwrap().to_string_lossy(), format!("chronex-backup-{day}.json"));
    std::fs::write(&first, "mine").unwrap();
    for n in 1..3 {
        let next = e.export_backup(&out).unwrap();
        assert_eq!(next.file_name().unwrap().to_string_lossy(), format!("chronex-backup-{day} ({n}).json"));
    }
    assert_eq!(std::fs::read_to_string(&first).unwrap(), "mine");
    assert_eq!(e.pending_count(), pending);

    let text = std::fs::read_to_string(out.join(format!("chronex-backup-{day} (1).json"))).unwrap();
    assert!(text.starts_with("{\n  \"games\""), "two spaces, the order kept");
    let back = lib::validate(&text).unwrap();
    assert_eq!((back["exportedAt"].clone(), back["version"].clone()), (json!(NOW), json!(3)));
    let other = Tmp::new();
    let again = imported(other.path(), &back);
    let mut merged = e.merged();
    merged["exportedAt"] = json!(NOW);
    assert_eq!(again.merged(), merged);

    // A library made here has no settings or blocklist, and none are made up.
    let empty = Tmp::new();
    let mut e = engine(empty.path(), &Fake::at(NOW));
    e.add_game("Own", None, false, None, None).unwrap();
    let path = e.export_backup(&empty.path().join("downloads")).unwrap();
    let text: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    assert!(text.get("settings").is_none() && text.get("blocklist").is_none());
}

#[test]
fn a_thousand_games_are_one_quick_write() {
    let tmp = Tmp::new();
    // A library that already has 500 games, 250 of them among the thousand.
    let mut library = library();
    for n in 0..500u64 {
        library["games"].as_array_mut().unwrap().push(game(&format!("g{n}"), Some(&(1000 + n * 2).to_string()), &format!("Old {n}"), 1.0));
        library["activities"].as_array_mut().unwrap().push(json!({ "id": format!("h{n}"), "gameId": format!("g{n}"), "year": 2025, "month": 6, "status": "PLANS" }));
    }
    let mut e = imported(tmp.path(), &library);
    let start = Instant::now();
    e.merged();
    let before = start.elapsed();

    let games: Vec<SteamGame> = (0..1000u64).map(|n| steam_game(1000 + n, &format!("Steam {n}"), 7.0)).collect();
    let choices: Vec<SteamChoice> = games.iter().map(|g| choice(g.appid, "PLANS", Resolution::Add)).collect();
    let start = Instant::now();
    e.steam_review(games);
    let review = start.elapsed();
    let start = Instant::now();
    let out = e.steam_import(&choices).unwrap();
    let import = start.elapsed();
    assert_eq!(out.added + out.updated, 1000);
    let start = Instant::now();
    let merged = e.merged();
    let after = start.elapsed();
    let view = Instant::now();
    e.games(&merged, &common::env());
    e.achievements(&merged);
    e.level(&merged);
    let view = view.elapsed();
    let upload = Instant::now();
    adopt(&mut e, &library, "t1");
    let upload = upload.elapsed();
    let (body, ids) = e.build_upload(NOW).unwrap();
    let start = Instant::now();
    e.commit(body, &ids, "file", "t2", true).unwrap();
    println!("merged before {before:?}; review {review:?}; import {import:?}; merged after {after:?}; views {view:?}; adopt {upload:?}; commit {:?}", start.elapsed());
    assert_eq!(e.pending_count(), 0);
    assert!(import.as_secs_f64() < 1.0, "{import:?}");
}
