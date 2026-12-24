//! The numbers of the dashboard, counted by the rules of the site: `useDashboardData` (done, platinum,
//! most played, on this day), `calculateStreak` (the streak) and the year in review (time of day).
//! Days are stepped by the calendar: a day with a clock change is not 24 hours long.

use crate::engine::SessionView;
use crate::library::{self as lib, local, midnight, midnight_of};
use chrono::{Datelike, Days, NaiveDate, Timelike};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};

const HOUR_MS: f64 = 3_600_000.0;
/// shortcut: a longer "session" is a broken number; it is not walked day by day.
const MAX_EXACT_HOURS: f64 = 31.0 * 24.0;
const STREAK_MIN_HOURS: f64 = 0.5;
const FREEZE_EVERY_N_DAYS: u32 = 7;
const TOP: usize = 5;

#[derive(Serialize)]
pub struct DayHours {
    pub day: i64,
    pub hours: f64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameHours {
    pub game_id: String,
    pub hours: f64,
}

#[derive(Serialize)]
pub struct MostPlayed {
    pub all: Vec<GameHours>,
    pub year: Vec<GameHours>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnThisDay {
    pub game_id: String,
    pub event: &'static str,
    pub year: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dashboard {
    pub days: Vec<DayHours>,
    pub week: f64,
    pub prev_week: f64,
    pub year: f64,
    pub total: f64,
    pub streak: u32,
    pub best_streak: u32,
    pub done_this_year: usize,
    pub platinum: usize,
    pub most_played: MostPlayed,
    pub recent: Vec<SessionView>,
    pub hours_of_day: [f64; 24],
    pub on_this_day: Vec<OnThisDay>,
}

struct Session<'a> {
    game_id: &'a str,
    date: Option<i64>,
    /// The end, when the exact time is known.
    saved_at: Option<i64>,
    hours: f64,
}

impl Session<'_> {
    fn exact(&self) -> Option<(i64, i64)> {
        let end = self.saved_at.filter(|_| self.hours > 0.0 && self.hours <= MAX_EXACT_HOURS)?;
        Some((end - (self.hours * HOUR_MS) as i64, end))
    }

    /// The hours of each day: split at midnights by real time, else all on its `date`.
    fn days(&self) -> Vec<(NaiveDate, f64)> {
        let Some((start, end)) = self.exact() else {
            let date = self.date.or(self.saved_at).filter(|_| self.hours > 0.0);
            return date.map(|d| (local(d).date_naive(), self.hours)).into_iter().collect();
        };
        let mut out = Vec::new();
        let mut day = local(start).date_naive();
        let mut from = start;
        while from < end {
            let next = day + Days::new(1);
            let to = midnight_of(next).min(end);
            out.push((day, (to - from).max(0) as f64 / HOUR_MS));
            (day, from) = (next, to.max(from));
        }
        out
    }
}

fn sessions(merged: &Value) -> Vec<Session<'_>> {
    lib::list(merged, "sessions")
        .iter()
        .map(|s| Session {
            game_id: lib::str_of(s, "gameId"),
            date: lib::ms_of(s, "date"),
            saved_at: lib::ms_of(s, "savedAt").filter(|t| *t != 0),
            hours: lib::num_of(s, "durationDecimal").unwrap_or(0.0),
        })
        .collect()
}

fn top(mut games: Vec<(&str, f64)>) -> Vec<GameHours> {
    games.retain(|(_, hours)| *hours > 0.0);
    games.sort_by(|a, b| b.1.total_cmp(&a.1));
    games.into_iter().take(TOP).map(|(id, hours)| GameHours { game_id: id.into(), hours }).collect()
}

/// Sums in the order of first appearance, so that equal hours keep a stable order.
fn add<'a>(sums: &mut Vec<(&'a str, f64)>, id: &'a str, hours: f64) {
    match sums.iter_mut().find(|(i, _)| *i == id) {
        Some((_, sum)) => *sum += hours,
        None => sums.push((id, hours)),
    }
}

#[derive(Default)]
pub struct Streak {
    pub current: u32,
    pub longest: u32,
    /// Days a freeze was spent on.
    pub frozen: u32,
}

pub fn streak_of(merged: &Value, now: i64) -> Streak {
    streak(&sessions(merged), now)
}

/// `calculateStreak` of the site.
fn streak(sessions: &[Session], now: i64) -> Streak {
    let mut totals: HashMap<NaiveDate, f64> = HashMap::new();
    for s in sessions {
        let Some(end) = s.saved_at.or(s.date) else { continue };
        let key = local(end).date_naive();
        *totals.entry(key).or_default() += s.hours;
        // A session that crossed midnight also counts toward the earlier days it touched.
        if s.exact().is_some() {
            for (day, part) in s.days() {
                if day < key {
                    *totals.entry(day).or_default() += part;
                }
            }
        }
    }
    let today = local(now).date_naive();
    let Some(mut day) = totals.keys().min().copied() else { return Streak::default() };
    let (mut current, mut longest, mut freezes, mut frozen) = (0, 0, 0, 0);
    while day <= today {
        let active = totals.get(&day).copied().unwrap_or(0.0) >= STREAK_MIN_HOURS;
        if day == today && !active {
            break; // not over yet
        }
        if active {
            current += 1;
            if current % FREEZE_EVERY_N_DAYS == 0 {
                freezes += 1;
            }
        } else if freezes > 0 {
            freezes -= 1;
            frozen += 1;
        } else {
            current = 0;
        }
        longest = longest.max(current);
        day = day + Days::new(1);
    }
    Streak { current, longest, frozen }
}

fn hours_of_day(sessions: &[Session]) -> [f64; 24] {
    let mut out = [0.0; 24];
    for (start, end) in sessions.iter().filter_map(Session::exact) {
        let mut from = start;
        while from < end {
            let when = local(from);
            let into_hour = i64::from(when.minute() * 60 + when.second()) * 1000 + from.rem_euclid(1000);
            let to = (from - into_hour + 3_600_000).min(end);
            out[when.hour() as usize] += (to - from) as f64 / HOUR_MS;
            from = to;
        }
    }
    out
}

/// Games with a first launch, finish or last launch on today's date of an earlier year.
fn on_this_day(games: &[Value], now: i64) -> Vec<OnThisDay> {
    let today = local(now).date_naive();
    let mut entries: Vec<(&str, &str, Vec<(&'static str, i32)>)> = Vec::new();
    for g in games {
        let mut events: Vec<(&'static str, i32)> = [("firstLaunch", "firstLaunchAt"), ("firstFinish", "finishDateAt"), ("lastPlayed", "lastPlayedAt")]
            .into_iter()
            .filter_map(|(event, key)| {
                let date = local(lib::ms_of(g, key)?).date_naive();
                (date.month() == today.month() && date.day() == today.day() && date.year() != today.year()).then_some((event, date.year()))
            })
            .collect();
        events.sort_by_key(|e| std::cmp::Reverse(e.1));
        if !events.is_empty() {
            entries.push((lib::str_of(g, "id"), lib::str_of(g, "title"), events));
        }
    }
    entries.sort_by(|a, b| b.2[0].1.cmp(&a.2[0].1).then_with(|| a.1.to_lowercase().cmp(&b.1.to_lowercase())));
    entries.into_iter().flat_map(|(id, _, events)| events.into_iter().map(move |(event, year)| OnThisDay { game_id: id.into(), event, year })).collect()
}

pub fn dashboard(merged: &Value, now: i64, recent: Vec<SessionView>) -> Dashboard {
    let games = lib::list(merged, "games");
    let acts = lib::list(merged, "activities");
    let sessions = sessions(merged);
    let today = local(now).date_naive();
    let monday = today - Days::new(today.weekday().num_days_from_monday().into());
    let last_monday = monday - Days::new(7);
    let next_monday = monday + Days::new(7);

    let mut days: BTreeMap<NaiveDate, f64> = BTreeMap::new();
    for (day, hours) in sessions.iter().flat_map(Session::days) {
        *days.entry(day).or_default() += hours;
    }
    let sum = |keep: &dyn Fn(NaiveDate) -> bool| days.iter().filter(|(d, _)| keep(**d)).fold(0.0, |a, (_, h)| a + h);

    let known: HashSet<&str> = games.iter().map(|g| lib::str_of(g, "id")).collect();
    let year_start = NaiveDate::from_ymd_opt(today.year(), 1, 1).map_or(0, midnight_of);
    let mut this_year = Vec::new();
    for s in &sessions {
        if known.contains(s.game_id) && s.date.is_some_and(|d| d >= year_start) {
            add(&mut this_year, s.game_id, s.hours);
        }
    }
    let playtime: Vec<(&str, f64)> = games.iter().map(|g| (lib::str_of(g, "id"), lib::num_of(g, "totalPlaytimeDecimal").unwrap_or(0.0))).collect();
    let unique = |keep: &dyn Fn(&Value) -> bool| acts.iter().filter(|a| keep(a)).map(|a| lib::str_of(a, "gameId")).collect::<HashSet<_>>().len();
    let streak = streak(&sessions, now);

    Dashboard {
        week: sum(&|d| d >= monday && d < next_monday),
        prev_week: sum(&|d| d >= last_monday && d < monday),
        year: sum(&|d| d.year() == today.year()),
        total: playtime.iter().fold(0.0, |a, (_, h)| a + h),
        streak: streak.current,
        best_streak: streak.longest,
        done_this_year: unique(&|a| lib::str_of(a, "status") == "DONE" && lib::year_month(a).0 == i64::from(today.year())),
        platinum: unique(&|a| a.get("hasPlatinum").and_then(Value::as_bool) == Some(true)),
        most_played: MostPlayed { all: top(playtime), year: top(this_year) },
        recent,
        hours_of_day: hours_of_day(&sessions),
        on_this_day: on_this_day(games, now),
        days: days.into_iter().map(|(day, hours)| DayHours { day: midnight_of(day), hours }).collect(),
    }
}

/// The games of one day, the longest first.
pub fn day_games(merged: &Value, day: i64) -> Vec<GameHours> {
    let day = local(midnight(day)).date_naive();
    let mut sums = Vec::new();
    for s in &sessions(merged) {
        for (d, hours) in s.days() {
            if d == day {
                add(&mut sums, s.game_id, hours);
            }
        }
    }
    sums.sort_by(|a, b| b.1.total_cmp(&a.1));
    sums.into_iter().map(|(id, hours)| GameHours { game_id: id.into(), hours }).collect()
}
