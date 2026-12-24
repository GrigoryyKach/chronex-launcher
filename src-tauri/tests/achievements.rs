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
fn there_are_96_and_each_step_is_higher_and_no_less_rare() {
    let all = ach::list(None, &[0.0; 16]);
    assert_eq!(all.len(), 96);
    assert_eq!(all.iter().map(|a| &a.id).collect::<HashSet<_>>().len(), 96);
    assert_eq!((all[0].id.as_str(), all[95].id.as_str()), ("collector:1", "iceBreaker:9"));
    for (theme, steps) in THEMES {
        assert!(steps.windows(2).all(|s| s[1].0 > s[0].0 && s[1].1 >= s[0].1), "{theme}");
    }
    let of = |rarity| all.iter().filter(|a| a.rarity == rarity).count();
    let counts = [Rarity::Common, Rarity::Uncommon, Rarity::Rare, Rarity::Epic, Rarity::Legendary].map(of);
    assert_eq!(counts.iter().sum::<usize>(), 96);
}

#[test]
fn a_step_is_earned_at_its_threshold_and_not_below() {
    for (i, (theme, steps)) in THEMES.iter().enumerate() {
        for (step, (need, _)) in steps.iter().enumerate() {
            let id = format!("{theme}:{}", step + 1);
            let earned = |v: f64| {
                let mut values = [0.0; 16];
                values[i] = v;
                let mut book = None;
                ach::update(&mut book, &values, true, 1);
                book.unwrap().earned.contains_key(&id)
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

#[test]
fn a_streak_spends_a_freeze() {
    // Seven days earn a freeze, the eighth is skipped, two more follow; the eleventh has nothing and no freeze.
    let days = [1, 2, 3, 4, 5, 6, 7, 9, 10];
    let sessions = days.iter().enumerate().map(|(i, d)| session(i, 0, at(*d, 12, 0), 1.0)).collect();
    let library = file(vec![], vec![], sessions);
    let now = at(14, 12, 0);
    assert_eq!((value(&library, "dailyGrind", now), value(&library, "iceBreaker", now)), (9.0, 1.0));
}

fn dates(book: &Option<Book>) -> Vec<Option<i64>> {
    book.as_ref().unwrap().earned.values().copied().collect()
}

#[test]
fn the_first_count_and_five_at_once_have_no_date() {
    // `n` achievements: one step of each of the first themes.
    let values = |n: usize| {
        let mut values = [0.0; 16];
        for (i, v) in values.iter_mut().enumerate().take(n) {
            *v = f64::from(THEMES[i].1[0].0);
        }
        values
    };
    // Nothing to start a book for.
    let mut book = None;
    assert!(!ach::update(&mut book, &values(0), false, 1) && book.is_none());
    assert!(ach::update(&mut book, &values(1), true, 7));
    assert_eq!(dates(&book), [None]);

    for (n, dated) in [(1, true), (4, true), (5, false)] {
        let mut book = None;
        assert!(ach::update(&mut book, &values(0), true, 1));
        assert!(ach::update(&mut book, &values(n), true, 7));
        assert_eq!(dates(&book), vec![dated.then_some(7); n], "{n} at once");
        assert_eq!(book.as_ref().unwrap().fresh.len(), n);
        // The same library again writes nothing.
        assert!(!ach::update(&mut book, &values(n), true, 9));
    }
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
    assert_eq!(engine.achievement_summary(&merged).currency, "UAH");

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
    assert!(marathoner.earned && marathoner.value == 0.0 && marathoner.at.is_none());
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
    let mut book = None;
    for _ in 0..10 {
        ach::update(&mut book, &ach::values(&library, now), true, now);
        assert_eq!(ach::list(book.as_ref(), &ach::values(&library, now)).len(), 96);
    }
    println!("600 games, 3000 sessions: {:?} per count", started.elapsed() / 20);
}
