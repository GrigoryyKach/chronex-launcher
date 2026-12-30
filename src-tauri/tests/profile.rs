//! The profile and its numbers of all time.

mod common;

use chrono::NaiveDate;
use chronex_launcher_lib::library::midnight_of;
use chronex_launcher_lib::profile::{clean_name, is_picture, stats, Favorite, Profile, Session, AVATAR_MAX};
use chronex_launcher_lib::stats::dashboard;
use common::{Fake, Tmp};
use serde_json::{json, Value};

const HOUR: i64 = 3_600_000;
const PICTURE: &str = "data:image/jpeg;base64,/9j/2Q==";

fn day(year: i32, month: u32, day: u32) -> i64 {
    midnight_of(NaiveDate::from_ymd_opt(year, month, day).unwrap())
}

fn game(id: &str, rating: f64, hours: f64, created: i64) -> Value {
    json!({ "id": id, "title": id, "personalRating": rating, "totalPlaytimeDecimal": hours, "createdAt": created })
}

fn act(game: &str, year: i32, month: u32, status: &str, platforms: &[&str]) -> Value {
    json!({ "id": uuid::Uuid::new_v4().to_string(), "gameId": game, "year": year, "month": month, "status": status, "platforms": platforms })
}

fn session(game: &str, ended_at: i64, hours: f64) -> Value {
    json!({ "id": uuid::Uuid::new_v4().to_string(), "gameId": game, "date": ended_at, "savedAt": ended_at, "durationDecimal": hours })
}

fn library(games: Vec<Value>, activities: Vec<Value>, sessions: Vec<Value>) -> Value {
    json!({ "games": games, "activities": activities, "sessions": sessions, "version": 3 })
}

fn now() -> i64 {
    day(2026, 6, 20) + 12 * HOUR
}

#[test]
fn an_empty_library_has_nothing_to_show() {
    let s = stats(&library(vec![], vec![], vec![]), now());
    assert_eq!((s.games, s.played, s.done, s.dropped, s.replayed, s.platinum, s.rated, s.sessions, s.days), (0, 0, 0, 0, 0, 0, 0, 0, 0));
    assert_eq!((s.rating, s.since, s.hours), (None, None, 0.0));
    assert!(s.longest.is_none() && s.most.is_none() && s.favorite.is_none() && s.platform.is_none() && s.time_of_day.is_none());
}

#[test]
fn the_numbers_are_those_of_the_dashboard_and_runs_are_done_records() {
    let merged = library(
        vec![game("a", 8.0, 10.5, 1), game("b", 0.0, 2.0, 2), game("c", 7.0, 0.0, 3), game("d", 0.0, 0.0, 4)],
        vec![
            act("a", 2025, 1, "DONE", &["PC"]),
            act("a", 2026, 2, "DONE", &["PC"]),
            act("b", 2026, 3, "DROPPED", &["PC"]),
            act("c", 2026, 3, "DONE", &["PS5"]),
            act("d", 2026, 3, "PLANS", &["PS5"]),
        ],
        vec![session("a", day(2026, 6, 1) + 20 * HOUR, 2.0), session("a", day(2026, 6, 1) + 23 * HOUR, 1.0), session("b", day(2025, 5, 5) + 10 * HOUR, 2.0)],
    );
    let s = stats(&merged, now());
    let d = dashboard(&merged, now(), Vec::new());
    assert_eq!((s.games, s.played, s.done as f64, s.dropped as f64), (4, d.played, d.done.total, d.dropped.total));
    assert_eq!((s.played, s.done, s.dropped, s.replayed), (3, 2, 1, 1));
    assert_eq!((s.hours, s.sessions, s.days), (d.hours.total, 3, d.days.len()));
    assert_eq!(s.days, 2);
    assert_eq!(s.since, Some(day(2025, 5, 5) + 10 * HOUR));
    assert_eq!((s.rating, s.rated), (Some(7.5), 2));
    assert_eq!(s.most.unwrap().game_id, "a");
}

#[test]
fn of_equally_long_sessions_the_earlier_and_a_deleted_game_keeps_its_row() {
    let merged = library(
        vec![game("a", 0.0, 0.0, 1)],
        vec![],
        vec![session("a", day(2026, 3, 1) + 20 * HOUR, 5.0), session("gone", day(2026, 1, 1) + 20 * HOUR, 5.0), session("a", day(2025, 1, 1) + 20 * HOUR, 4.0)],
    );
    assert_eq!(stats(&merged, now()).longest, Some(Session { game_id: "gone".into(), hours: 5.0, day: day(2026, 1, 1) + 20 * HOUR }));
}

#[test]
fn the_favourite_is_rated_highest_then_run_most_then_played_most_then_added_first() {
    let favourite = |games: Vec<Value>, acts: Vec<Value>| stats(&library(games, acts, vec![]), now()).favorite.map(|f| f.game_id);
    let done = |id: &str, n: u32| (1..=n).map(|m| act(id, 2025, m, "DONE", &[])).collect::<Vec<_>>();
    // Without a rating nothing is loved, however much it was played.
    assert_eq!(favourite(vec![game("a", 0.0, 99.0, 1)], done("a", 3)), None);
    assert_eq!(favourite(vec![game("a", 8.0, 99.0, 1), game("b", 9.0, 1.0, 2)], done("a", 3)).as_deref(), Some("b"));
    assert_eq!(favourite(vec![game("a", 9.0, 99.0, 1), game("b", 9.0, 1.0, 2)], done("b", 1)).as_deref(), Some("b"));
    assert_eq!(favourite(vec![game("a", 9.0, 1.0, 1), game("b", 9.0, 2.0, 2)], vec![]).as_deref(), Some("b"));
    assert_eq!(favourite(vec![game("b", 9.0, 2.0, 2), game("a", 9.0, 2.0, 1)], vec![]).as_deref(), Some("a"));
    let s = stats(&library(vec![game("a", 9.0, 3.0, 1)], done("a", 2), vec![]), now());
    assert_eq!(s.favorite, Some(Favorite { game_id: "a".into(), rating: 9.0, runs: 2, hours: 3.0 }));
}

#[test]
fn the_favourite_platform_has_most_games_then_most_hours() {
    let acts = vec![act("a", 2026, 6, "PLAYING", &["PC"]), act("b", 2026, 6, "PLAYING", &["PS5"]), act("c", 2026, 6, "DONE", &["PS5"])];
    let games = vec![game("a", 0.0, 0.0, 1), game("b", 0.0, 0.0, 2), game("c", 0.0, 0.0, 3)];
    let s = stats(&library(games.clone(), acts.clone(), vec![session("a", day(2026, 6, 2), 50.0)]), now()).platform.unwrap();
    assert_eq!((s.name.as_str(), s.games), ("PS5", 2));
    // Two platforms of one game each: the hours decide.
    let tie = stats(&library(games, acts[..2].to_vec(), vec![session("b", day(2026, 6, 2), 3.0), session("a", day(2026, 6, 3), 1.0)]), now());
    assert_eq!(tie.platform.unwrap().name, "PS5");
}

#[test]
fn the_time_of_day_of_all_years() {
    let evening = vec![session("a", day(2020, 1, 1) + 22 * HOUR, 3.0), session("a", day(2026, 1, 1) + 9 * HOUR, 1.0)];
    assert_eq!(stats(&library(vec![], vec![], evening), now()).time_of_day, Some(3));
}

#[test]
fn a_name_is_one_line_of_24_characters_as_seen() {
    assert_eq!(clean_name("  Ada\r\n\tLovelace\u{2028} "), "AdaLovelace");
    assert_eq!(clean_name("   "), "");
    let family = "👨‍👩‍👧";
    assert_eq!(clean_name(&family.repeat(30)), family.repeat(24));
    assert_eq!(clean_name(&format!("{} tail", "ы".repeat(23))), "ы".repeat(23));
}

#[test]
fn only_a_small_jpeg_is_a_picture() {
    assert!(is_picture(PICTURE, AVATAR_MAX));
    for bad in ["", "data:image/png;base64,AAAA", "data:image/jpeg;base64,", "data:image/jpeg;base64,!!!!", "https://example.com/a.jpg"] {
        assert!(!is_picture(bad, AVATAR_MAX), "{bad}");
    }
    assert!(!is_picture(&format!("data:image/jpeg;base64,{}", "A".repeat(AVATAR_MAX)), AVATAR_MAX));
}

#[test]
fn the_profile_is_kept_cleaned_and_survives_a_broken_file() {
    let tmp = Tmp::new();
    let fake = Fake::at(now());
    let mut engine = common::engine(tmp.path(), &fake);
    assert!(engine.save_profile("Ada", "data:image/png;base64,AAAA".into(), String::new()).is_err());
    assert_eq!(engine.profile, Profile::default());
    engine.save_profile(" Ada\n", PICTURE.into(), String::new()).unwrap();
    assert!(engine.dirty);
    let again = common::engine(tmp.path(), &fake);
    assert_eq!((again.profile.name.as_str(), again.profile.avatar.as_str(), again.profile.updated_at), ("Ada", PICTURE, now()));

    std::fs::write(tmp.path().join("profile.json"), "{ broken").unwrap();
    assert_eq!(common::engine(tmp.path(), &fake).profile, Profile::default());

    let mut engine = common::engine(tmp.path(), &fake);
    engine.save_profile("Ada", PICTURE.into(), String::new()).unwrap();
    engine.clear().unwrap();
    assert_eq!(engine.profile, Profile::default());
    assert!(!tmp.path().join("profile.json").exists());
}

#[test]
fn the_nickname_is_asked_once_of_a_new_user_and_of_one_with_old_data() {
    let tmp = Tmp::new();
    let fake = Fake::at(now());
    // An old data folder: a library and no profile.json.
    std::fs::write(tmp.path().join("library.json"), json!({ "games": [], "activities": [], "sessions": [], "version": 3 }).to_string()).unwrap();
    let mut engine = common::engine(tmp.path(), &fake);
    assert!(engine.asks_name(false));
    engine.answer_name(None).unwrap();
    assert!(!engine.asks_name(false) && !engine.dirty, "Later: nothing to send");
    assert_eq!(engine.profile.updated_at, 0);
    assert!(!common::engine(tmp.path(), &fake).asks_name(false), "not after a restart either");

    engine.clear().unwrap();
    assert!(engine.asks_name(false), "after the data is deleted the user is new");
    engine.answer_name(Some(" Ada ")).unwrap();
    assert_eq!(engine.profile.name, "Ada");
    assert!(engine.dirty && !engine.asks_name(false));
}
