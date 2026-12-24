//! The numbers of the dashboard, by the rules of the site. Times are built from local days, so any time zone works.

use chrono::NaiveDate;
use chronex_launcher_lib::library::{midnight_of, skeleton};
use chronex_launcher_lib::stats::{dashboard, day_games, streak_of, Dashboard, GameHours, Streak, Yearly};
use serde_json::{json, Value};

const HOUR: i64 = 3_600_000;

fn day(year: i32, month: u32, day: u32) -> i64 {
    midnight_of(NaiveDate::from_ymd_opt(year, month, day).unwrap())
}

/// A session with an exact end.
fn timed(game: &str, ended_at: i64, hours: f64) -> Value {
    json!({ "id": uuid::Uuid::new_v4().to_string(), "gameId": game, "date": ended_at, "savedAt": ended_at, "durationDecimal": hours })
}

/// A session with a day only.
fn dated(game: &str, date: i64, hours: f64) -> Value {
    json!({ "id": uuid::Uuid::new_v4().to_string(), "gameId": game, "date": date, "durationDecimal": hours })
}

fn library(games: Value, activities: Value, sessions: Vec<Value>) -> Value {
    json!({ "games": games, "activities": activities, "sessions": sessions, "version": 3 })
}

fn count(sessions: Vec<Value>, now: i64) -> Dashboard {
    dashboard(&library(json!([{ "id": "g1", "title": "A" }, { "id": "g2", "title": "B" }]), json!([]), sessions), now, Vec::new())
}

fn days(d: &Dashboard) -> Vec<(i64, f64)> {
    d.days.iter().map(|x| (x.day, x.hours)).collect()
}

#[test]
fn an_empty_library_is_all_zeros() {
    let d = dashboard(&skeleton(), day(2026, 6, 10), Vec::new());
    assert!(d.days.is_empty() && d.recent.is_empty() && d.on_this_day.is_empty());
    assert!(d.most_played.all.is_empty() && d.most_played.year.is_empty());
    assert_eq!((d.played, d.active, d.spent, d.per_hour), (0, 0, 0.0, None));
    assert_eq!([d.hours, d.done, d.dropped, d.platinum], <[Yearly; 4]>::default());
    assert_eq!(d.hours_of_day, [0.0; 24]);
}

#[test]
fn a_session_over_midnight_is_split_and_one_without_time_stays_on_its_day() {
    // 23:00 to 01:30.
    let sessions = vec![timed("g1", day(2026, 6, 10) + HOUR * 3 / 2, 2.5), dated("g2", day(2026, 6, 10), 3.0), dated("g2", day(2026, 6, 8), 0.0)];
    let d = count(sessions.clone(), day(2026, 6, 10) + 12 * HOUR);
    assert_eq!(days(&d), [(day(2026, 6, 9), 1.0), (day(2026, 6, 10), 4.5)]);
    // Time of day: only the timed one.
    assert_eq!((d.hours_of_day[23], d.hours_of_day[0], d.hours_of_day[1]), (1.0, 1.0, 0.5));
    assert_eq!(d.hours_of_day.iter().sum::<f64>(), 2.5);
    let lib = library(json!([]), json!([]), sessions);
    let hours = |game: &str, hours| GameHours { game_id: game.into(), hours };
    assert_eq!(day_games(&lib, day(2026, 6, 10)), [hours("g2", 3.0), hours("g1", 1.5)]);
    assert_eq!(day_games(&lib, day(2026, 6, 9)), [hours("g1", 1.0)]);
    assert!(day_games(&lib, day(2026, 6, 8)).is_empty());
}

#[test]
fn a_broken_duration_does_not_hang_the_count() {
    let d = count(vec![timed("g1", day(2026, 6, 10), 1e12)], day(2026, 6, 11));
    assert_eq!(d.days.len(), 1);
    assert_eq!(d.hours_of_day, [0.0; 24]);
}

#[test]
fn hours_of_the_year_and_of_the_one_before() {
    let d = count(
        vec![
            dated("g1", day(2024, 12, 31), 16.0),
            dated("g1", day(2025, 1, 1), 1.0),
            dated("g2", day(2025, 12, 31), 2.0),
            dated("g2", day(2026, 1, 1), 8.0),
        ],
        day(2026, 1, 2) + 12 * HOUR,
    );
    assert_eq!((d.hours.year, d.hours.last_year), (8.0, 3.0));
    assert_eq!(d.most_played.year, [GameHours { game_id: "g2".into(), hours: 8.0 }]);
}

#[test]
fn the_cards() {
    let games = json!([
        { "id": "g1", "title": "A", "price": 30, "totalPlaytimeDecimal": 4 },
        { "id": "g2", "title": "B", "price": 10.5, "totalPlaytimeDecimal": 6 },
        { "id": "g3", "title": "C" },
        { "id": "g4", "title": "D" },
    ]);
    let act = |game: &str, year: i32, status: &str, platinum: bool| json!({ "gameId": game, "year": year, "month": 3, "status": status, "hasPlatinum": platinum });
    let acts = json!([
        // finished last year, played again and dropped this year
        act("g1", 2025, "DONE", true),
        act("g1", 2026, "DROPPED", false),
        // dropped last year, finished this year
        act("g2", 2025, "DROPPED", false),
        act("g2", 2026, "DONE", true),
        act("g3", 2026, "PLAYING", false),
        act("g4", 2026, "PLANS", false),
    ]);
    let d = dashboard(&library(games, acts, Vec::new()), day(2026, 6, 10), Vec::new());
    let yearly = |total, year, last_year| Yearly { total, year, last_year };
    assert_eq!((d.played, d.active), (3, 1));
    assert_eq!(d.done, yearly(2.0, 1.0, 1.0));
    assert_eq!(d.platinum, yearly(2.0, 1.0, 1.0));
    // Of all time none counts: both were finished some time. Each year by itself has one.
    assert_eq!(d.dropped, yearly(0.0, 1.0, 1.0));
    assert_eq!((d.hours.total, d.spent, d.per_hour), (10.0, 40.5, Some(4.05)));
    // Less than an hour: no price of an hour.
    let short = library(json!([{ "id": "g1", "price": 5, "totalPlaytimeDecimal": 0.9 }]), json!([]), Vec::new());
    assert_eq!(dashboard(&short, day(2026, 6, 10), Vec::new()).per_hour, None);
}

#[test]
fn the_days_of_the_streak_and_its_freezes() {
    let mut sessions: Vec<Value> = [1, 2, 3, 4, 5, 6, 7, 9].iter().map(|d| dated("g1", day(2026, 6, *d), 0.5)).collect();
    let of = |sessions: &[Value], now: u32| streak_of(&library(json!([]), json!([]), sessions.to_vec()), day(2026, 6, now) + 12 * HOUR);
    let states = |s: &Streak| s.days.iter().map(|d| d.state).collect::<Vec<_>>();
    let s = of(&sessions, 10);
    assert_eq!((s.current, s.longest, s.freezes, s.today), (8, 8, 0, false));
    assert_eq!(states(&s), ["active", "active", "active", "active", "active", "active", "active", "frozen", "active", "pending"]);
    assert_eq!((s.days[0].day, s.days[9].day), (day(2026, 6, 1), day(2026, 6, 10)));
    // The freeze is still there while the seventh day is the last.
    assert_eq!(of(&sessions[..7], 8).freezes, 1);
    sessions.push(dated("g1", day(2026, 6, 10), 0.5));
    let s = of(&sessions, 10);
    assert_eq!((s.current, s.today, s.days.last().unwrap().state), (9, true, "active"));
    assert_eq!(states(&of(&sessions, 12))[10..], ["missed", "pending"]);
    assert!(of(&[], 1).days.is_empty());
}

#[test]
fn the_streak_is_frozen_once_for_every_seven_days() {
    let run = |days: &[u32]| days.iter().map(|d| dated("g1", day(2026, 6, *d), 0.5)).collect::<Vec<_>>();
    let streak = |sessions, now: u32| {
        let d = streak_of(&library(json!([]), json!([]), sessions), day(2026, 6, now) + 12 * HOUR);
        (d.current, d.longest)
    };
    // Seven days earn a freeze that covers the 8th; today is not decided yet.
    assert_eq!(streak(run(&[1, 2, 3, 4, 5, 6, 7, 9]), 10), (8, 8));
    // A second missed day has none left.
    assert_eq!(streak(run(&[1, 2, 3, 4, 5, 6, 7, 10]), 10), (1, 7));
    // Less than half an hour is not a day.
    assert_eq!(streak(vec![dated("g1", day(2026, 6, 1), 1.0), dated("g1", day(2026, 6, 2), 0.4)], 3), (0, 1));
    // Past midnight counts for both days, as on the site: 20 minutes before, 40 after.
    assert_eq!(streak(vec![timed("g1", day(2026, 6, 2) + HOUR * 2 / 3, 1.0)], 2), (1, 1));
}

#[test]
fn done_platinum_most_played_and_on_this_day() {
    let at = |year, month, d| day(year, month, d) + 12 * HOUR;
    let games = json!([
        { "id": "g1", "title": "B", "totalPlaytimeDecimal": 10, "firstLaunchAt": at(2024, 6, 10), "lastPlayedAt": at(2025, 6, 10) },
        { "id": "g2", "title": "A", "totalPlaytimeDecimal": 30, "finishDateAt": at(2025, 6, 10), "lastPlayedAt": at(2026, 6, 10) },
        { "id": "g3", "title": "C", "totalPlaytimeDecimal": 0, "firstLaunchAt": at(2023, 6, 11) },
    ]);
    let acts = json!([
        { "gameId": "g1", "year": 2026, "month": 1, "status": "DONE", "hasPlatinum": true },
        { "gameId": "g1", "year": 2026, "month": 2, "status": "DONE", "hasPlatinum": true },
        { "gameId": "g2", "year": 2025, "month": 2, "status": "DONE", "hasPlatinum": true },
    ]);
    let d = dashboard(&library(games, acts, Vec::new()), at(2026, 6, 10), Vec::new());
    assert_eq!((d.done.year, d.platinum.total, d.hours.total), (1.0, 2.0, 40.0));
    assert_eq!(d.most_played.all.iter().map(|g| g.game_id.as_str()).collect::<Vec<_>>(), ["g2", "g1"]);
    let entries: Vec<_> = d.on_this_day.iter().map(|g| (g.game_id.as_str(), g.events.iter().map(|e| (e.event, e.year)).collect::<Vec<_>>())).collect();
    // One entry a game, the latest year first, then by title; this year is not an anniversary.
    assert_eq!(entries, [("g2", vec![("firstFinish", 2025)]), ("g1", vec![("firstLaunch", 2024), ("lastPlayed", 2025)])]);
}
