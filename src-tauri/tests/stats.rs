//! The numbers of the dashboard, by the rules of the site. Times are built from local days, so any time zone works.

use chrono::NaiveDate;
use chronex_launcher_lib::library::{midnight_of, skeleton};
use chronex_launcher_lib::stats::{dashboard, day_games, Dashboard, GameHours};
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
    assert_eq!((d.week, d.prev_week, d.year, d.total, d.streak, d.best_streak, d.done_this_year, d.platinum), (0.0, 0.0, 0.0, 0.0, 0, 0, 0, 0));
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
fn weeks_start_on_monday_and_years_on_the_first_of_january() {
    // Friday, 2 January 2026: the week began on Monday, 29 December.
    let d = count(
        vec![
            dated("g1", day(2025, 12, 21), 16.0), // Sunday before the previous week
            dated("g1", day(2025, 12, 22), 1.0),
            dated("g2", day(2025, 12, 28), 2.0),
            dated("g1", day(2025, 12, 29), 4.0),
            dated("g2", day(2026, 1, 1), 8.0),
        ],
        day(2026, 1, 2) + 12 * HOUR,
    );
    assert_eq!((d.week, d.prev_week, d.year), (12.0, 3.0, 8.0));
    assert_eq!(d.most_played.year, [GameHours { game_id: "g2".into(), hours: 8.0 }]);
}

#[test]
fn the_streak_is_frozen_once_for_every_seven_days() {
    let run = |days: &[u32]| days.iter().map(|d| dated("g1", day(2026, 6, *d), 0.5)).collect::<Vec<_>>();
    let streak = |sessions, now: u32| {
        let d = count(sessions, day(2026, 6, now) + 12 * HOUR);
        (d.streak, d.best_streak)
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
    assert_eq!((d.done_this_year, d.platinum, d.total), (1, 2, 40.0));
    assert_eq!(d.most_played.all.iter().map(|g| g.game_id.as_str()).collect::<Vec<_>>(), ["g2", "g1"]);
    let events: Vec<_> = d.on_this_day.iter().map(|e| (e.game_id.as_str(), e.event, e.year)).collect();
    // Newest year first, then by title; this year is not an anniversary.
    assert_eq!(events, [("g2", "firstFinish", 2025), ("g1", "lastPlayed", 2025), ("g1", "firstLaunch", 2024)]);
}
