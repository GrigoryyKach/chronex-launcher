//! Time to beat against a fake IGDB: the matching, the errors and how the figures are kept.

mod common;

use chronex_launcher_lib::engine::Engine;
use chronex_launcher_lib::igdb::{self, Igdb, Times, Wanted};
use chronex_launcher_lib::library as lib;
use common::{engine, server, Fake, Tmp};
use serde_json::{json, Value};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

const CLIENT: &str = "client0id";
const SECRET: &str = "topsecretTopSecret1234567890xx";
const NOW: i64 = 1_798_113_600_000;

/// The games of the fake IGDB.
fn entry(id: u64) -> Value {
    match id {
        100 => json!({ "id": 100, "name": "Alpha", "first_release_date": 1_600_000_000 }),
        200 => json!({ "id": 200, "name": "Beta GOTY", "version_parent": { "id": 201, "name": "Beta", "first_release_date": 1_500_000_000 } }),
        300 => json!({ "id": 300, "name": "Gamma" }),
        301 => json!({ "id": 301, "name": "GAMMA!™" }),
        302 => json!({ "id": 302, "name": "Gamma 2" }),
        400 => json!({ "id": 400, "name": "Delta Force" }),
        500 => json!({ "id": 500, "name": "The Fifth", "alternative_names": [{ "name": "Epsilon" }] }),
        _ => Value::Null,
    }
}

fn beat(id: u64) -> Option<Value> {
    let (count, full) = match id {
        100 => (5, 36_000),
        201 => (3, 7_200),
        300 => (1, 100),
        301 => (9, 18_000),
        302 => (100, 1),
        400 | 500 => (2, 3_600),
        _ => return None,
    };
    // `normally` is absent or zero for some.
    Some(json!({ "game_id": id, "hastily": full / 2, "normally": 0, "completely": full, "count": count }))
}

/// The values between `open` and `)` after `key`.
fn values(body: &str, key: &str) -> Vec<String> {
    let part = body.split(&format!("{key} = (")).nth(1).unwrap_or("").split(')').next().unwrap_or("");
    part.split(',').map(|v| v.trim_matches('"').to_string()).collect()
}

/// Answers the first `limit` API requests, then what `after` says (None: the connection drops).
fn fake(requests: Arc<AtomicUsize>, limit: usize, after: Option<u16>) -> String {
    server(move |r| {
        assert!(!r.target.contains(SECRET), "{}", r.target);
        if r.target == "/token" {
            let ok = r.body.contains(&format!("client_secret={SECRET}")) && r.body.contains("grant_type=client_credentials");
            return Some(if ok { (200, json!({ "access_token": "tok", "expires_in": 5_000_000 }).to_string()) } else { (403, "{}".into()) });
        }
        assert_eq!(r.auth, "Bearer tok");
        if requests.fetch_add(1, Ordering::SeqCst) >= limit {
            return after.map(|status| (status, "[]".into()));
        }
        let answer = match r.target.as_str() {
            "/external_game_sources" => json!([{ "id": 5, "name": "GOG" }, { "id": 1, "name": "Steam" }]),
            "/external_games" => {
                assert!(r.body.contains("external_game_source = 1 "), "{}", r.body);
                let rows: Vec<Value> = values(&r.body, "uid").iter().filter_map(|u| match u.as_str() {
                    "10" => Some(json!({ "uid": "10", "game": entry(100) })),
                    "20" => Some(json!({ "uid": "20", "game": entry(200) })),
                    _ => None,
                }).collect();
                json!(rows)
            }
            "/multiquery" => {
                let answers: Vec<Value> = r.body.lines().filter(|l| l.starts_with("query games")).map(|line| {
                    let name = line.split('"').nth(1).unwrap();
                    let words = line.split('"').nth(3).unwrap().to_lowercase();
                    let ids: &[u64] = if words.starts_with("gamma") { &[302, 300, 301] } else if words.starts_with("delta") { &[400] } else if words == "epsilon" { &[500] } else { &[] };
                    json!({ "name": name, "result": ids.iter().map(|&i| entry(i)).collect::<Vec<_>>() })
                }).collect();
                assert!(answers.len() <= 10);
                json!(answers)
            }
            "/game_time_to_beats" => json!(values(&r.body, "game_id").iter().filter_map(|i| beat(i.parse().ok()?)).collect::<Vec<_>>()),
            "/games" if r.body.starts_with("search") => json!([entry(100), entry(302), { "id": 999, "name": "No times" }]),
            "/games" => json!([entry(r.body.split("id = ").nth(1)?.split(';').next()?.parse().ok()?)]),
            other => panic!("{other}"),
        };
        Some((200, answer.to_string()))
    })
}

fn client(base: &str, dir: &Path) -> Igdb {
    Igdb::new(&format!("{base}/token"), base, dir.to_path_buf(), Duration::ZERO)
}

fn wanted(id: &str, title: &str, app: Option<&str>) -> Wanted {
    Wanted { id: id.into(), title: title.into(), steam_app_id: app.map(String::from) }
}

fn all_files(dir: &Path) -> Vec<Vec<u8>> {
    std::fs::read_dir(dir).unwrap().flat_map(|e| {
        let path = e.unwrap().path();
        if path.is_dir() { all_files(&path) } else { vec![std::fs::read(path).unwrap()] }
    }).collect()
}

#[test]
fn titles_are_compared_without_marks_and_punctuation() {
    assert_eq!(igdb::normalize("  Assassin's  Creed®: Origins™ "), "assassins creed origins");
    assert_eq!(igdb::normalize("Half-Life 2"), igdb::normalize("half life 2"));
    assert_eq!(igdb::normalize("Відьмак III"), "відьмак iii");
    assert_ne!(igdb::normalize("Gamma"), igdb::normalize("Gamma 2"));
}

#[tokio::test]
async fn games_are_matched_by_steam_id_and_by_exact_name_only() {
    let requests = Arc::new(AtomicUsize::new(0));
    let base = fake(requests.clone(), usize::MAX, None);
    let tmp = Tmp::new();
    let igdb = client(&base, tmp.path());
    assert_eq!(igdb.lookup(&[wanted("x", "x", None)]).await.unwrap_err(), "igdb_keys");
    assert_eq!(igdb.save(CLIENT, Some("wrong")).await.unwrap_err(), "igdb_keys");
    assert!(!igdb.ready() && !tmp.path().join("igdb.json").exists());
    igdb.save(CLIENT, Some(SECRET)).await.unwrap();
    assert!(igdb.ready());

    let games = [
        wanted("a", "Something else in Steam", Some("10")),
        wanted("b", "Beta", Some("20")),
        wanted("c", "Gamma", None),
        wanted("d", "Delta", None),
        wanted("e", "Epsilon", Some("77")),
        wanted("z", "Zeta \"quoted\" \\ name", None),
    ];
    let found = igdb.lookup(&games).await.unwrap();
    let of = |id: &str| found.iter().find(|(g, _)| g == id).unwrap().1.clone();
    assert_eq!(of("a").unwrap(), Times { main: Some(5.0), extra: None, full: Some(10.0), igdb_id: 100, name: "Alpha".into(), year: Some(2020) });
    // An edition without figures of its own: those of the game it is a version of.
    let beta = of("b").unwrap();
    assert_eq!((beta.igdb_id, beta.name.as_str(), beta.year, beta.full), (201, "Beta", Some(2017), Some(2.0)));
    // Two of the same name: the one more players sent times for; "Gamma 2" is not it.
    assert_eq!(of("c").unwrap().igdb_id, 301);
    assert_eq!(of("d"), None, "a similar name is not taken");
    assert_eq!(of("e").unwrap().igdb_id, 500, "an alternative name, after the Steam id is unknown to IGDB");
    assert_eq!(of("z"), None);

    let list = igdb.search("alp").await.unwrap();
    // Found by words: with times where IGDB has them.
    assert_eq!(list.iter().map(|t| (t.igdb_id, t.full.is_some())).collect::<Vec<_>>(), [(100, true), (302, true), (999, false)]);
    assert_eq!(igdb.by_id(301).await.unwrap().unwrap().full, Some(5.0));

    assert!(all_files(tmp.path()).iter().all(|f| !f.windows(SECRET.len()).any(|w| w == SECRET.as_bytes())), "the secret is in a file");
    if cfg!(windows) {
        let again = client(&base, tmp.path());
        let account = again.account().await;
        assert!(account.has_secret && again.ready() && account.client_id == CLIENT);
        again.forget().await;
        assert!(!again.ready() && !tmp.path().join("igdb-secret.bin").exists());
    }
}

#[tokio::test]
async fn failures_are_codes() {
    for (after, code) in [(Some(429), "igdb_limit"), (Some(500), "igdb_failed"), (Some(401), "igdb_keys"), (None, "offline")] {
        let requests = Arc::new(AtomicUsize::new(0));
        // Breaks off in the middle of a search.
        let base = fake(requests.clone(), 1, after);
        let tmp = Tmp::new();
        let igdb = client(&base, tmp.path());
        igdb.save(CLIENT, Some(SECRET)).await.unwrap();
        assert_eq!(igdb.lookup(&[wanted("a", "A", Some("10"))]).await.unwrap_err(), code);
    }
}

#[tokio::test]
async fn a_thousand_games_need_few_requests() {
    let requests = Arc::new(AtomicUsize::new(0));
    let base = fake(requests.clone(), usize::MAX, None);
    let tmp = Tmp::new();
    let igdb = client(&base, tmp.path());
    igdb.save(CLIENT, Some(SECRET)).await.unwrap();
    let games: Vec<Wanted> = (0..1000).map(|n| wanted(&n.to_string(), &format!("Game {n}"), (n < 500).then(|| (1000 + n).to_string()).as_deref())).collect();
    // As the launcher does it, in batches of 50.
    for batch in games.chunks(50) {
        assert_eq!(igdb.lookup(batch).await.unwrap().len(), batch.len());
    }
    let count = requests.load(Ordering::SeqCst);
    println!("requests for 1000 games: {count}");
    assert!(count <= 112, "{count}");
}

// ───────── what is kept ─────────

fn times(full: f64) -> Times {
    Times { main: Some(full / 2.0), extra: None, full: Some(full), igdb_id: 7, name: "Seven".into(), year: Some(2001) }
}

fn library(field: Option<Value>) -> Value {
    let mut game = json!({ "id": "a", "title": "Alpha", "coverUrl": "", "price": 0, "totalPlaytimeDecimal": 1, "createdAt": 1, "updatedAt": 1, "mine": 1 });
    if let Some(field) = field {
        game["timeToBeat"] = field;
    }
    json!({ "games": [game], "activities": [], "sessions": [], "exportedAt": 5, "version": 3 })
}

fn game(e: &Engine) -> Value {
    e.merged()["games"][0].clone()
}

fn adopt(e: &mut Engine, library: &Value, at: &str) {
    e.adopt(&library.to_string(), library.clone(), "file", at).unwrap();
}

#[test]
fn the_figures_outlive_the_editor_of_the_site() {
    let tmp = Tmp::new();
    let mut e = engine(tmp.path(), &Fake::at(NOW));
    e.import(&library(None).to_string()).unwrap();
    assert_eq!(e.beat_due(false).len(), 1);
    assert_eq!(e.games(&e.merged(), &common::env())[0].beat, None);

    e.beat_store(vec![("a".into(), Some(times(10.0)))], false).unwrap();
    assert!(e.build_upload(NOW).is_none() && !e.beat_waiting(), "not before the search ends");
    e.beat_finish();
    assert!(e.beat_waiting() && e.dirty);
    assert_eq!((game(&e)["timeToBeat"]["full"].clone(), game(&e)["timeToBeat"]["igdbId"].clone(), game(&e)["updatedAt"].clone()), (json!(10.0), json!(7), json!(1)));
    assert!(e.beat_due(true).is_empty());

    let (body, ids) = e.build_upload(NOW).unwrap();
    assert!(ids.is_empty() && body["games"][0]["timeToBeat"]["manual"] == false);
    e.commit(body.clone(), &ids, "file", "t1", true).unwrap();
    assert!(e.build_upload(NOW).is_none() && !e.beat_waiting());

    // The editor of the site drops the field: it is still shown, and no upload is made for it alone.
    adopt(&mut e, &library(None), "t2");
    assert_eq!(game(&e)["timeToBeat"]["full"], json!(10.0));
    assert!(e.build_upload(NOW).is_none() && !e.beat_waiting());
    // It goes along with the next ordinary change.
    e.set_status("a", "PLAYING").unwrap();
    let (body, ids) = e.build_upload(NOW).unwrap();
    assert_eq!(body["games"][0]["timeToBeat"]["full"], json!(10.0));
    e.commit(body, &ids, "file", "t3", true).unwrap();

    // A newer copy from another computer wins, an older one does not.
    let field = |full: f64, at: i64| json!({ "full": full, "igdbId": 9, "name": "Nine", "manual": true, "updatedAt": at });
    adopt(&mut e, &library(Some(field(3.0, NOW - 1000))), "t4");
    assert_eq!(game(&e)["timeToBeat"]["full"], json!(10.0));
    adopt(&mut e, &library(Some(field(4.0, NOW + 1000))), "t5");
    assert_eq!(game(&e)["timeToBeat"]["full"], json!(4.0));
    // Still there after a restart, without keys and without a network.
    drop(e);
    let mut e = engine(tmp.path(), &Fake::at(NOW));
    let view = e.games(&e.merged(), &common::env());
    assert_eq!(view[0].beat.as_ref().unwrap().as_ref().unwrap().times.full, Some(4.0));

    // Taken away by hand: gone from the file too, and not searched again.
    e.beat_store(vec![("a".into(), None)], true).unwrap();
    e.beat_finish();
    assert!(game(&e).get("timeToBeat").is_none() && e.beat_waiting());
    assert_eq!(e.games(&e.merged(), &common::env())[0].beat, Some(None));
    assert!(e.beat_due(true).is_empty());
}

#[test]
fn nothing_found_is_asked_again_after_a_month_and_export_and_import_carry_the_field() {
    let tmp = Tmp::new();
    let fake = Fake::at(NOW);
    let mut e = engine(tmp.path(), &fake);
    e.import(&library(None).to_string()).unwrap();
    e.beat_store(vec![("a".into(), None)], false).unwrap();
    e.beat_finish();
    assert!(!e.beat_waiting() && game(&e).get("timeToBeat").is_none());
    assert!(e.beat_due(false).is_empty());
    assert_eq!(e.beat_due(true).len(), 1);
    fake.advance(31 * 24 * 3_600_000);
    assert_eq!(e.beat_due(false).len(), 1);

    e.beat_store(vec![("a".into(), Some(times(10.0)))], false).unwrap();
    let path = e.export_backup(&tmp.path().join("downloads")).unwrap();
    let text = std::fs::read_to_string(path).unwrap();
    let other = Tmp::new();
    let mut again = engine(other.path(), &fake);
    again.import(&text).unwrap();
    assert_eq!(game(&again)["timeToBeat"]["name"], "Seven");
    assert!(other.path().join("beat.json").exists() && again.beat_due(true).is_empty());

    e.clear().unwrap();
    assert!(!tmp.path().join("beat.json").exists());
    assert_eq!(lib::list(&e.merged(), "games").len(), 0);
}
