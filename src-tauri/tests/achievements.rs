//! Achievements: what each theme counts, when a step is earned and dated, and that it stays.

mod common;

use chronex_launcher_lib::achievements::{self as ach, Book, Rarity, THEMES};
use chronex_launcher_lib::engine::Engine;
use chronex_launcher_lib::library::local;
use chrono::{Local, TimeZone};
use common::{Fake, Tmp};
use serde_json::{json, Value};
use std::collections::HashSet;

const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;

fn at(day: u32, hour: u32, minute: u32) -> i64 {
    Local.with_ymd_and_hms(2026, 6, day, hour, minute, 0).unwrap().timestamp_millis()
}

fn file(games: Vec<Value>, activities: Vec<Value>, sessions: Vec<Value>) -> Value {
    json!({ "games": games, "activities": activities, "sessions": sessions, "dropSuggestShown": [], "exportedAt": 1, "version": 3 })
}

fn game(i: usize, more: Value) -> Value {
    let mut g = json!({ "id": format!("g{i}"), "title": format!("Game {i}"), "createdAt": 1, "updatedAt": 1 });
    g.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    g
}

fn activity(i: usize, game: usize, status: &str, more: Value) -> Value {
    let mut a = json!({ "id": format!("a{i}"), "gameId": format!("g{game}"), "year": 2000 + i, "month": 1, "status": status });
    a.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    a
}

fn session(i: usize, game: usize, end: i64, hours: f64) -> Value {
    json!({ "id": format!("s{i}"), "gameId": format!("g{game}"), "date": end, "savedAt": end, "durationDecimal": hours })
}

fn value(library: &Value, theme: &str, now: i64) -> f64 {
    let i = THEMES.iter().position(|(t, _)| *t == theme).unwrap();
    ach::values(library, now)[i]
}

#[test]
fn there_are_136_and_each_step_is_higher_and_no_less_rare() {
    let all = ach::list(&Book::default(), &[0.0; 25]);
    assert_eq!(all.len(), 136);
    assert_eq!(all.iter().map(|a| &a.id).collect::<HashSet<_>>().len(), 136);
    assert_eq!((all[0].id.as_str(), all[135].id.as_str()), ("collector:1", "perfectMonth:8"));
    for (theme, steps) in THEMES {
        assert!(steps.windows(2).all(|s| s[1].0 > s[0].0 && s[1].1 >= s[0].1), "{theme}");
    }
    let of = |rarity| all.iter().filter(|a| a.rarity == rarity).count();
    let counts = [Rarity::Common, Rarity::Uncommon, Rarity::Rare, Rarity::Epic, Rarity::Legendary].map(of);
    assert_eq!(counts.iter().sum::<usize>(), 136);
}

#[test]
fn a_step_is_earned_at_its_threshold_and_not_below() {
    for (i, (theme, steps)) in THEMES.iter().enumerate() {
        for (step, (need, _)) in steps.iter().enumerate() {
            let id = format!("{theme}:{}", step + 1);
            let earned = |v: f64| {
                let mut values = [0.0; 25];
                values[i] = v;
                let mut book = Book::default();
                ach::update(&mut book, &values, 1);
                book.earned.contains_key(&id)
            };
            assert!(earned(f64::from(*need)), "{id}");
            assert!(!earned(f64::from(*need) - 0.001), "{id}");
        }
    }
}

#[test]
fn each_theme_counts_what_the_site_counts() {
    let now = at(20, 12, 0);
    let games = vec![
        game(0, json!({ "price": 40.5, "totalPlaytimeDecimal": 1000.5, "personalRating": 8, "firstLaunchAt": DAY, "finishDateAt": 8 * DAY })),
        game(1, json!({ "price": 9.5, "totalPlaytimeDecimal": 2, "personalRating": 0, "firstLaunchAt": DAY, "finishDateAt": 8 * DAY + 1 })),
        game(2, json!({ "firstLaunchAt": DAY, "finishDateAt": 731 * DAY })),
        game(3, json!({ "firstLaunchAt": DAY, "finishDateAt": 731 * DAY - 1 })),
        game(4, json!({ "finishDateAt": DAY })),
        game(5, json!({ "firstLaunchAt": 0, "finishDateAt": DAY })),
    ];
    let acts = vec![
        activity(0, 0, "DONE", json!({ "platforms": ["PC", "PS5"], "hasPlatinum": true })),
        activity(1, 0, "DONE", json!({ "platforms": ["PC"], "hasPlatinum": true })),
        activity(2, 0, "PLAYING", json!({})),
        activity(3, 1, "DONE", json!({ "platforms": ["Switch"], "hasPlatinum": false })),
        activity(4, 2, "DROPPED", json!({})),
    ];
    // Three in a row in one game, then others; written out of order.
    let sessions = vec![
        session(3, 1, at(4, 12, 0), 0.5),
        session(0, 0, at(1, 12, 0), 1.0),
        session(2, 0, at(3, 12, 0), 5.25),
        session(1, 0, at(2, 12, 0), 1.0),
        session(4, 0, at(5, 12, 0), 1.0),
    ];
    let library = file(games, acts, sessions);
    let expected = [
        ("collector", 6.0),
        ("platformAgnostic", 3.0),
        ("bigSpender", 50.0),
        ("marathoner", 5.25),
        ("timeIsRelative", 1002.5),
        ("regular", 5.0),
        ("nightOwl", 0.0),
        ("finisher", 2.0),
        ("platinumHunter", 1.0),
        ("speedrunner", 1.0),
        ("patience", 1.0),
        ("critic", 1.0),
        ("replayValue", 2.0),
        ("focusMode", 3.0),
        ("dailyGrind", 5.0),
        ("iceBreaker", 0.0),
        ("storyteller", 0.0),
        ("earlyBird", 1.0), // 5.25 hours up to noon began at 6:45
        ("buffet", 1.0),
        ("soulmate", 1000.5),
        ("comeback", 0.0),
        ("masterpiece", 0.0),
        ("weekender", 0.0),
        ("newYear", 0.0),
        ("perfectMonth", 0.0),
    ];
    for (theme, want) in expected {
        assert_eq!(value(&library, theme, now), want, "{theme}");
    }
}

#[test]
fn the_night_is_from_two_to_five() {
    let night = |hour, minute| value(&file(vec![], vec![], vec![session(0, 0, at(3, hour, minute), 1.0)]), "nightOwl", at(9, 0, 0));
    assert_eq!([night(1, 59), night(2, 0), night(4, 59), night(5, 0)], [0.0, 1.0, 1.0, 0.0]);
    assert_eq!(local(at(3, 2, 0)).format("%H:%M").to_string(), "02:00");
}

fn on(year: i32, month: u32, day: u32, hour: u32, minute: u32) -> i64 {
    Local.with_ymd_and_hms(year, month, day, hour, minute, 0).unwrap().timestamp_millis()
}

/// The value of a theme for these sessions alone.
fn of(theme: &str, sessions: Vec<Value>) -> f64 {
    value(&file(vec![], vec![], sessions), theme, on(2030, 1, 1, 12, 0))
}

#[test]
fn a_note_is_a_note_only_with_words_in_it() {
    let noted = |note: Value| {
        let mut s = session(0, 0, at(3, 12, 0), 1.0);
        s["note"] = note;
        s
    };
    let sessions = vec![noted(json!("x")), noted(json!("  ")), noted(json!("")), noted(Value::Null), session(1, 0, at(3, 13, 0), 1.0)];
    assert_eq!(of("storyteller", sessions), 1.0);
}

#[test]
fn an_early_bird_starts_from_five_to_eight() {
    // An hour-long session: the start is what counts, not the end.
    let early = |hour, minute| of("earlyBird", vec![session(0, 0, at(3, hour, minute) + HOUR, 1.0)]);
    assert_eq!([early(4, 59), early(5, 0), early(7, 59), early(8, 0)], [0.0, 1.0, 1.0, 0.0]);
    // Without an exact end the time is not known.
    let dated = json!({ "id": "s", "gameId": "g0", "date": at(3, 6, 0), "durationDecimal": 1.0 });
    assert_eq!(of("earlyBird", vec![dated]), 0.0);
}

#[test]
fn a_buffet_is_different_games_on_one_day() {
    let three = |last_end| vec![session(0, 0, at(3, 12, 0), 1.0), session(1, 1, at(3, 13, 0), 1.0), session(2, 1, at(3, 15, 0), 1.0), session(3, 2, last_end, 1.0)];
    assert_eq!(of("buffet", three(at(3, 23, 59))), 3.0);
    // Ended at midnight it is all of the 3rd; started at midnight it is all of the 4th.
    assert_eq!(of("buffet", three(at(4, 0, 0))), 3.0);
    assert_eq!(of("buffet", three(at(4, 1, 0))), 2.0);
    // Across midnight it is on both days.
    assert_eq!(of("buffet", three(at(4, 0, 30))), 3.0);
}

#[test]
fn a_comeback_needs_180_days_between_two_sessions_of_a_game() {
    let back = |days: &[(i32, u32, u32)], game: usize| {
        let sessions = days.iter().enumerate().map(|(i, (y, m, d))| session(i, i * game, on(*y, *m, *d, 12, 0), 1.0)).collect();
        of("comeback", sessions)
    };
    // 1 October 2025 + 179 days is 29 March 2026, + 180 is 30 March.
    assert_eq!(back(&[(2025, 10, 1), (2026, 3, 29)], 0), 0.0);
    assert_eq!(back(&[(2025, 10, 1), (2026, 3, 30)], 0), 1.0);
    // Another game is not a return; small steps are not a break; two breaks are one game.
    assert_eq!(back(&[(2025, 10, 1), (2026, 3, 30)], 1), 0.0);
    assert_eq!(back(&[(2025, 1, 1), (2025, 4, 1), (2025, 7, 1), (2025, 10, 1)], 0), 0.0);
    assert_eq!(back(&[(2024, 1, 1), (2025, 1, 1), (2026, 1, 1)], 0), 1.0);
}

#[test]
fn hours_in_one_game_and_top_marks() {
    let games = vec![
        game(0, json!({ "totalPlaytimeDecimal": 49.9, "personalRating": 10 })),
        game(1, json!({ "totalPlaytimeDecimal": 30, "personalRating": 9.9 })),
    ];
    let library = file(games, vec![], vec![]);
    assert_eq!((value(&library, "soulmate", 1), value(&library, "masterpiece", 1)), (49.9, 1.0));
}

#[test]
fn a_weekend_needs_saturday_and_sunday() {
    // 6 June 2026 is a Saturday.
    let weekends = |ends: &[i64]| of("weekender", ends.iter().enumerate().map(|(i, e)| session(i, 0, *e, 1.0)).collect());
    assert_eq!(weekends(&[at(6, 12, 0)]), 0.0);
    assert_eq!(weekends(&[at(7, 12, 0), at(13, 12, 0)]), 0.0);
    assert_eq!(weekends(&[at(6, 12, 0), at(7, 12, 0), at(7, 18, 0)]), 1.0);
    assert_eq!(weekends(&[at(6, 12, 0), at(7, 12, 0), at(13, 12, 0), at(14, 12, 0)]), 2.0);
    // One session over the night between them.
    assert_eq!(weekends(&[at(7, 0, 30)]), 1.0);
    assert_eq!(weekends(&[at(7, 0, 0)]), 0.0);
}

#[test]
fn a_new_year_is_counted_once_for_its_two_days() {
    let years = |ends: &[i64]| of("newYear", ends.iter().enumerate().map(|(i, e)| session(i, 0, *e, 1.0)).collect());
    assert_eq!(years(&[on(2025, 12, 30, 12, 0), on(2026, 1, 2, 12, 0)]), 0.0);
    assert_eq!(years(&[on(2025, 12, 31, 12, 0), on(2026, 1, 1, 12, 0)]), 1.0);
    assert_eq!(years(&[on(2026, 1, 1, 0, 30)]), 1.0);
    assert_eq!(years(&[on(2025, 1, 1, 12, 0), on(2025, 12, 31, 12, 0)]), 2.0);
}

#[test]
fn a_book_of_the_sixteen_themes_keeps_its_dates() {
    let mut book: Book = serde_json::from_str(r#"{"earned":{"bigSpender:6":5,"speedrunner:5":6},"fresh":[]}"#).unwrap();
    let mut values = [1_000_000.0; 25];
    assert!(ach::update(&mut book, &values, 9));
    assert_eq!((book.earned["bigSpender:6"], book.earned["speedrunner:5"], book.earned["newYear:3"]), (5, 6, 9));
    assert_eq!(book.earned.len(), 136);
    values = [0.0; 25];
    assert!(ach::list(&book, &values).iter().all(|a| a.earned));
}

#[test]
fn a_streak_spends_a_freeze() {
    // Seven days earn a freeze, the eighth is skipped, two more follow; the eleventh has nothing and no freeze.
    let days = [1, 2, 3, 4, 5, 6, 7, 9, 10];
    let sessions = days.iter().enumerate().map(|(i, d)| session(i, 0, at(*d, 12, 0), 1.0)).collect();
    let library = file(vec![], vec![], sessions);
    let now = at(14, 12, 0);
    assert_eq!((value(&library, "dailyGrind", now), value(&library, "iceBreaker", now)), (9.0, 1.0));
}

/// An hour at noon on each of the days, the months counted at `now`.
fn months(days: impl IntoIterator<Item = (u32, u32)>, year: i32, now: i64) -> f64 {
    let sessions = days.into_iter().enumerate().map(|(i, (m, d))| session(i, 0, on(year, m, d, 12, 0), 1.0)).collect();
    value(&file(vec![], vec![], sessions), "perfectMonth", now)
}

fn whole(month: u32, days: u32) -> impl Iterator<Item = (u32, u32)> {
    (1..=days).map(move |d| (month, d))
}

#[test]
fn a_perfect_month_has_every_day_of_it_played() {
    let july = on(2026, 7, 1, 12, 0);
    assert_eq!(months(whole(6, 30), 2026, july), 1.0);
    assert_eq!(months(whole(7, 31), 2026, on(2026, 8, 1, 12, 0)), 1.0);
    assert_eq!(months(whole(7, 30), 2026, on(2026, 8, 1, 12, 0)), 0.0);
    // Begun on the 2nd it is not whole.
    assert_eq!(months(whole(6, 30).skip(1), 2026, july), 0.0);
    // The 20th is covered by a freeze, earned by the days before it.
    assert_eq!(months(whole(6, 30).filter(|d| d.1 != 20), 2026, july), 0.0);
    // The 3rd is missed: no freeze is earned yet.
    assert_eq!(months(whole(6, 30).filter(|d| d.1 != 3), 2026, july), 0.0);
}

#[test]
fn the_current_month_counts_once_its_last_day_is_played() {
    assert_eq!(months(whole(6, 29), 2026, on(2026, 6, 29, 20, 0)), 0.0);
    assert_eq!(months(whole(6, 29), 2026, on(2026, 6, 30, 20, 0)), 0.0);
    assert_eq!(months(whole(6, 30), 2026, on(2026, 6, 30, 20, 0)), 1.0);
}

#[test]
fn february_is_as_long_as_the_calendar_says() {
    let march = |year| on(year, 3, 1, 12, 0);
    assert_eq!(months(whole(2, 28), 2026, march(2026)), 1.0);
    assert_eq!(months(whole(2, 28), 2028, march(2028)), 0.0);
    assert_eq!(months(whole(2, 29), 2028, march(2028)), 1.0);
}

#[test]
fn perfect_months_need_not_follow_each_other() {
    assert_eq!(months(whole(1, 31).chain(whole(3, 31)), 2026, on(2026, 4, 1, 12, 0)), 2.0);
}

#[test]
fn a_day_of_29_minutes_spoils_the_month() {
    let sessions = (1..=30).map(|d| session(d as usize, 0, at(d, 12, 0), if d == 3 { 29.0 / 60.0 } else { 0.5 })).collect();
    assert_eq!(value(&file(vec![], vec![], sessions), "perfectMonth", on(2026, 7, 1, 12, 0)), 0.0);
}

#[test]
fn every_earned_one_is_dated_when_counted_and_keeps_its_date() {
    let mut book = Book::default();
    let mut values = [0.0; 25];
    assert!(!ach::update(&mut book, &values, 1));
    // A whole library at once, as at an import or the first count.
    for (i, v) in values.iter_mut().enumerate().take(6) {
        *v = f64::from(THEMES[i].1[0].0);
    }
    assert!(ach::update(&mut book, &values, 7));
    assert_eq!(book.earned.values().copied().collect::<Vec<_>>(), [7; 6]);
    values[6] = 1.0;
    assert!(ach::update(&mut book, &values, 9));
    assert_eq!((book.earned["collector:1"], book.earned["nightOwl:1"], book.fresh.len()), (7, 9, 7));
    // The same library again writes nothing.
    assert!(!ach::update(&mut book, &values, 11));
}

fn open(tmp: &Tmp) -> Engine {
    common::engine(tmp.path(), &Fake::at(at(20, 12, 0)))
}

fn fresh(engine: &mut Engine) -> Vec<String> {
    let merged = engine.merged();
    engine.achievement_summary(&merged).fresh.into_iter().map(|a| a.id).collect()
}

#[test]
fn earned_stays_fresh_waits_to_be_seen_and_clearing_forgets_all() {
    let tmp = Tmp::new();
    let mut engine = open(&tmp);
    let book = tmp.path().join("achievements.json");
    let merged = engine.merged();
    assert_eq!(engine.achievement_summary(&merged).earned, 0);
    assert!(!book.exists());

    let mut library = file(vec![game(0, json!({}))], vec![], vec![session(0, 0, at(3, 3, 0), 3.0)]);
    library["settings"] = json!({ "currency": "UAH" });
    engine.import(&library.to_string()).unwrap();
    assert_eq!(fresh(&mut engine), ["marathoner:1", "nightOwl:1"]);
    let merged = engine.merged();
    assert_eq!(chronex_launcher_lib::library::setting(&merged, "currency"), "UAH");

    // Not yet shown: they are still there after a restart.
    drop(engine);
    let mut engine = open(&tmp);
    assert_eq!(fresh(&mut engine), ["marathoner:1", "nightOwl:1"]);
    engine.achievements_seen(&["marathoner:1".into()]);
    drop(engine);
    let mut engine = open(&tmp);
    assert_eq!(fresh(&mut engine), ["nightOwl:1"]);
    engine.achievements_seen(&["nightOwl:1".into()]);
    assert!(fresh(&mut engine).is_empty());

    // The session goes, the trophy does not; the value is the true one.
    engine.delete_session("s0").unwrap();
    let merged = engine.merged();
    let all = engine.achievements(&merged);
    let marathoner = all.iter().find(|a| a.id == "marathoner:1").unwrap();
    assert!(marathoner.earned && marathoner.value == 0.0 && marathoner.at == Some(at(20, 12, 0)));
    assert_eq!(engine.achievement_summary(&merged).earned, 2);
    assert!(fresh(&mut engine).is_empty());

    engine.clear().unwrap();
    assert!(!book.exists());
    let merged = engine.merged();
    assert_eq!(engine.achievement_summary(&merged).earned, 0);

    // A broken book is set aside and counted anew.
    std::fs::write(&book, "{").unwrap();
    let mut engine = open(&tmp);
    engine.import(&library.to_string()).unwrap();
    assert_eq!(fresh(&mut engine).len(), 2);
}

#[test]
fn a_large_library_is_counted_quickly() {
    let now = at(20, 12, 0);
    let games = (0..600).map(|i| game(i, json!({ "price": 10, "totalPlaytimeDecimal": 20, "firstLaunchAt": DAY, "finishDateAt": 2 * DAY }))).collect();
    let acts = (0..600).map(|i| activity(i % 20, i, "DONE", json!({ "platforms": ["PC"] }))).collect();
    let sessions = (0..3000).map(|i| session(i, i % 600, now - i as i64 * 7 * HOUR, 2.5)).collect();
    let library = file(games, acts, sessions);
    let started = std::time::Instant::now();
    let mut book = Book::default();
    for _ in 0..10 {
        ach::update(&mut book, &ach::values(&library, now), now);
        assert_eq!(ach::list(&book, &ach::values(&library, now)).len(), 136);
    }
    println!("600 games, 3000 sessions: {:?} per count", started.elapsed() / 20);
}
