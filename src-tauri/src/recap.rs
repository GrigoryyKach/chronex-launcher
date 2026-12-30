//! The session cards of a game page (`app/games/[id]/page.tsx` of the site) and the year in review
//! (`useYearInReview.ts`, `playtimeByPeriod.ts`), by the same rules. Nothing is rounded for the page;
//! where the site compares rounded numbers, so does this.

use crate::library::{self as lib, local, midnight_of};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use chrono::{Datelike, Days, Local, NaiveDate, TimeZone};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeSet, HashSet};
use std::time::Duration;

const HOUR_MS: f64 = 3_600_000.0;
/// shortcut: a longer "session" is a broken number; it is not walked day by day.
const MAX_EXACT_HOURS: f64 = 31.0 * 24.0;
const TOP: usize = 5;

struct Session<'a> {
    id: &'a str,
    game_id: &'a str,
    date: i64,
    saved_at: i64,
    hours: f64,
}

fn sessions(merged: &Value) -> impl Iterator<Item = Session<'_>> {
    lib::list(merged, "sessions").iter().map(|s| Session {
        id: lib::str_of(s, "id"),
        game_id: lib::str_of(s, "gameId"),
        date: lib::ms_of(s, "date").unwrap_or(0),
        saved_at: lib::ms_of(s, "savedAt").unwrap_or(0),
        hours: lib::num_of(s, "durationDecimal").unwrap_or(0.0),
    })
}

// ───────── one game ─────────

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStats {
    pub today: f64,
    pub yesterday: f64,
    pub week: f64,
    pub last_week: f64,
    pub average: f64,
    pub sessions: usize,
}

/// By the `date` of the sessions; weeks start on Monday.
pub fn game_stats(merged: &Value, game_id: &str, now: i64) -> GameStats {
    let today = local(now).date_naive();
    let monday = today - Days::new(u64::from(today.weekday().num_days_from_monday()));
    let at = |d: NaiveDate| midnight_of(d);
    let (today_at, yesterday_at) = (at(today), at(today - Days::new(1)));
    let (week_at, last_week_at) = (at(monday), at(monday - Days::new(7)));
    let mut out = GameStats::default();
    let mut total = 0.0;
    for s in sessions(merged).filter(|s| s.game_id == game_id) {
        let in_range = |from: i64, to: i64| if s.date >= from && s.date < to { s.hours } else { 0.0 };
        out.today += in_range(today_at, i64::MAX);
        out.yesterday += in_range(yesterday_at, today_at);
        out.week += in_range(week_at, i64::MAX);
        out.last_week += in_range(last_week_at, week_at);
        total += s.hours;
        out.sessions += 1;
    }
    if out.sessions > 0 {
        out.average = total / out.sessions as f64;
    }
    out
}

// ───────── a year ─────────

#[derive(Debug, PartialEq, Serialize)]
pub struct RecapYear {
    pub year: i32,
    pub hours: f64,
    pub games: usize,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Longest {
    pub game_id: String,
    pub hours: f64,
    pub day: i64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frequent {
    pub game_id: String,
    pub sessions: usize,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Played {
    pub game_id: String,
    pub hours: f64,
    /// Its longest session of the year.
    pub longest: f64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hours {
    pub game_id: String,
    pub hours: f64,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Platform {
    pub name: String,
    pub games: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlatformMonth {
    pub name: String,
    /// Its share of the month's sessions; 0 where the month has none.
    pub hours: f64,
    /// Different games.
    pub games: usize,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Month {
    /// 1-12.
    pub month: u32,
    pub hours: f64,
    pub sessions: usize,
    pub top: Option<Hours>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Day {
    pub day: i64,
    pub sessions: usize,
    pub hours: f64,
}

/// Night, morning, day, evening.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Clock {
    pub hours: [f64; 4],
    /// Whole, summing to 100, or all 0.
    pub percents: [u32; 4],
    pub top: Option<usize>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recap {
    pub year: i32,
    pub sessions: usize,
    pub hours: f64,
    pub days_played: usize,
    pub longest_session: Option<Longest>,
    pub most_frequent: Option<Frequent>,
    pub most_played: Option<Played>,
    pub top_games: Vec<Hours>,
    pub top_platforms: Vec<Platform>,
    /// The platform most played in each month, from January.
    pub platform_months: [Option<PlatformMonth>; 12],
    pub games: usize,
    pub first_done: usize,
    pub replayed: usize,
    pub platinums: usize,
    pub best_month: Option<Month>,
    pub months: [f64; 12],
    /// Sessions by the seven days counted from 1 January; a year still going ends with the current one.
    pub weeks: Vec<usize>,
    pub most_sessions_day: Option<Day>,
    pub most_hours_day: Option<Day>,
    pub clock: Clock,
}

/// The sessions of a year by their `date`, in the order the site reads them: by id.
fn year_sessions(merged: &Value, year: i32) -> Vec<Session<'_>> {
    let start = |y: i32| NaiveDate::from_ymd_opt(y, 1, 1).map_or(0, midnight_of);
    let (from, to) = (start(year), start(year.saturating_add(1)));
    let mut out: Vec<_> = sessions(merged).filter(|s| s.date >= from && s.date < to).collect();
    out.sort_by(|a, b| a.id.cmp(b.id));
    out
}

/// The activities, in the order the site reads them.
fn activities(merged: &Value) -> Vec<&Value> {
    let mut out: Vec<&Value> = lib::list(merged, "activities").iter().collect();
    out.sort_by_key(|a| lib::str_of(a, "id"));
    out
}

fn one_decimal(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

/// The entry of `key`, in the order of first appearance.
fn slot<'v, K: PartialEq + Copy, V: Default>(list: &'v mut Vec<(K, V)>, key: K) -> &'v mut V {
    let i = list.iter().position(|(k, _)| *k == key).unwrap_or_else(|| {
        list.push((key, V::default()));
        list.len() - 1
    });
    &mut list[i].1
}

/// The first of the greatest by `hours`, compared as the site does: against the rounded best.
fn greatest<'a>(sums: impl Iterator<Item = (&'a str, f64)>) -> Option<(&'a str, f64)> {
    sums.fold(None, |best, (id, hours)| match best {
        Some((_, b)) if hours <= one_decimal(b) => best,
        _ => Some((id, hours)),
    })
}

/// Years with a session or a played month, newest first.
pub fn years(merged: &Value) -> Vec<RecapYear> {
    let mut years: BTreeSet<i32> = sessions(merged).filter(|s| s.date > 0).map(|s| local(s.date).year()).collect();
    years.extend(lib::list(merged, "activities").iter().filter(|a| lib::str_of(a, "status") != "PLANS").filter_map(|a| i32::try_from(lib::year_month(a).0).ok()));
    years
        .into_iter()
        .rev()
        .map(|year| RecapYear {
            year,
            hours: year_sessions(merged, year).iter().fold(0.0, |a, s| a + s.hours),
            games: games_played(&activities(merged), year),
        })
        .collect()
}

fn games_played(acts: &[&Value], year: i32) -> usize {
    acts.iter()
        .filter(|a| lib::year_month(a).0 == i64::from(year) && lib::str_of(a, "status") != "PLANS")
        .map(|a| lib::str_of(a, "gameId"))
        .collect::<HashSet<_>>()
        .len()
}

fn names(list: Option<&Value>) -> impl Iterator<Item = &str> {
    list.and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str)
}

/// What a session was played on: the platforms of the game's record of that month, else the game's newest.
/// Several split its hours evenly.
fn session_platforms(merged: &Value, game_id: &str, at: (i64, i64)) -> Vec<String> {
    let record = lib::month_activity(merged, game_id, at).and_then(|a| a.get("platforms"));
    let mut on: Vec<String> = names(record).map(String::from).collect();
    if on.is_empty() {
        on = lib::platforms_for(merged, game_id).iter().filter_map(Value::as_str).map(String::from).collect();
    }
    on
}

/// The platform of most games of all time, counted as the top platforms of a year; a tie goes to more hours.
pub(crate) fn favorite_platform(merged: &Value) -> Option<Platform> {
    let mut found: Vec<(String, (HashSet<&str>, f64))> = Vec::new();
    let mut at = |name: &str| match found.iter().position(|p| p.0 == name) {
        Some(i) => i,
        None => {
            found.push((name.into(), Default::default()));
            found.len() - 1
        }
    };
    let mut games = Vec::new();
    for a in activities(merged) {
        for name in names(a.get("platforms")) {
            games.push((at(name), lib::str_of(a, "gameId")));
        }
    }
    let mut hours = Vec::new();
    for s in sessions(merged).filter(|s| s.hours > 0.0) {
        let day = local(s.date);
        let on = session_platforms(merged, s.game_id, (day.year().into(), day.month().into()));
        for name in &on {
            hours.push((at(name), s.hours / on.len() as f64));
        }
    }
    for (i, game) in games {
        found[i].1 .0.insert(game);
    }
    for (i, part) in hours {
        found[i].1 .1 += part;
    }
    // Shares of a third must not differ by the order they were added in.
    let key = |p: &(String, (HashSet<&str>, f64))| (p.1 .0.len(), (p.1 .1 * 1e6).round() as i64);
    found
        .into_iter()
        .reduce(|best, p| if key(&p) > key(&best) { p } else { best })
        .map(|(name, (games, _))| Platform { name, games: games.len() })
}

/// The part of the day most played in, of all time.
pub(crate) fn time_of_day(merged: &Value) -> Option<usize> {
    clock(&sessions(merged).collect::<Vec<_>>()).top
}

/// By hours where the month has sessions (a game on several platforms splits them evenly), else by the
/// different games of its records. A tie goes to more games, then to the platform met first.
fn platform_months(merged: &Value, acts: &[&Value], sessions: &[Session], year: i32, today: NaiveDate) -> [Option<PlatformMonth>; 12] {
    fn add<'a>(found: &mut Vec<(String, f64, HashSet<&'a str>)>, name: &str, game: &'a str, hours: f64) {
        let i = found.iter().position(|p| p.0 == name).unwrap_or_else(|| {
            found.push((name.into(), 0.0, HashSet::new()));
            found.len() - 1
        });
        found[i].1 += hours;
        found[i].2.insert(game);
    }
    std::array::from_fn(|i| {
        let month = i as u32 + 1;
        if (year, month) > (today.year(), today.month()) {
            return None;
        }
        let at = (i64::from(year), i64::from(month));
        let mut found = Vec::new();
        for s in sessions.iter().filter(|s| s.hours > 0.0 && local(s.date).month() == month) {
            let on = session_platforms(merged, s.game_id, at);
            for name in &on {
                add(&mut found, name, s.game_id, s.hours / on.len() as f64);
            }
        }
        if found.is_empty() {
            for a in acts.iter().filter(|a| lib::year_month(a) == at && lib::str_of(a, "status") != "PLANS") {
                for name in names(a.get("platforms")) {
                    add(&mut found, name, lib::str_of(a, "gameId"), 0.0);
                }
            }
        }
        // Shares of a third must not differ by the order they were added in.
        let key = |p: &(String, f64, HashSet<&str>)| ((p.1 * 1e6).round() as i64, p.2.len());
        found
            .into_iter()
            .reduce(|best, p| if key(&p) > key(&best) { p } else { best })
            .map(|(name, hours, games)| PlatformMonth { name, hours, games: games.len() })
    })
}

pub fn recap(merged: &Value, year: i32, now: i64) -> Recap {
    let sessions = year_sessions(merged, year);
    let acts = activities(merged);

    let mut longest: Option<&Session> = None;
    let mut per_game: Vec<(&str, (usize, f64, f64))> = Vec::new();
    let mut per_day: Vec<(i64, (usize, f64))> = Vec::new();
    let mut per_month: Vec<(u32, (usize, f64))> = Vec::new();
    let mut months = [0.0; 12];
    let today = local(now).date_naive();
    let mut weeks = vec![0; if today.year() == year { today.ordinal0() as usize / 7 + 1 } else { 53 }];
    for s in &sessions {
        if longest.is_none_or(|b| s.hours > b.hours) {
            longest = Some(s);
        }
        let game = slot(&mut per_game, s.game_id);
        *game = (game.0 + 1, game.1 + s.hours, game.2.max(s.hours));
        let day = slot(&mut per_day, s.date);
        *day = (day.0 + 1, day.1 + s.hours);
        let month = local(s.date).month();
        let sum = slot(&mut per_month, month);
        *sum = (sum.0 + 1, sum.1 + s.hours);
        months[month as usize - 1] += s.hours;
        let week = local(s.date).ordinal0() as usize / 7;
        // A session dated after today (a clock set wrong) is shown too.
        weeks.resize(weeks.len().max(week + 1), 0);
        weeks[week] += 1;
    }

    let most_frequent = per_game.iter().fold(None::<Frequent>, |best, (id, (count, _, _))| match best {
        Some(b) if *count <= b.sessions => Some(b),
        _ => Some(Frequent { game_id: (*id).into(), sessions: *count }),
    });
    let most_played = greatest(per_game.iter().map(|(id, g)| (*id, g.1))).map(|(id, hours)| Played {
        game_id: id.into(),
        hours,
        longest: per_game.iter().find(|(i, _)| *i == id).map_or(0.0, |(_, g)| g.2),
    });
    let mut top: Vec<(&str, f64)> = per_game.iter().map(|(id, g)| (*id, g.1)).collect();
    top.sort_by(|a, b| one_decimal(b.1).total_cmp(&one_decimal(a.1)));
    let top_games = top.into_iter().take(TOP).map(|(id, hours)| Hours { game_id: id.into(), hours }).collect();

    // Days with an equal count are told apart by hours, and the other way round.
    let (mut most_sessions_day, mut most_hours_day) = (None::<Day>, None::<Day>);
    for &(day, (count, hours)) in &per_day {
        let this = Day { day, sessions: count, hours };
        if most_sessions_day.is_none_or(|b| count > b.sessions || (count == b.sessions && hours > b.hours)) {
            most_sessions_day = Some(this);
        }
        if most_hours_day.is_none_or(|b| hours > b.hours || (hours == b.hours && count > b.sessions)) {
            most_hours_day = Some(this);
        }
    }

    let best = per_month.iter().fold(None::<(u32, (usize, f64))>, |best, &(m, sum)| match best {
        Some((_, b)) if sum.1 <= b.1 => best,
        _ => Some((m, sum)),
    });
    let best_month = best.map(|(month, (count, hours))| {
        let mut games: Vec<(&str, f64)> = Vec::new();
        for s in sessions.iter().filter(|s| local(s.date).month() == month) {
            *slot(&mut games, s.game_id) += s.hours;
        }
        let top = greatest(games.into_iter()).map(|(id, hours)| Hours { game_id: id.into(), hours });
        Month { month, hours, sessions: count, top }
    });

    let done: Vec<(&str, i64)> = acts.iter().filter(|a| lib::str_of(a, "status") == "DONE").map(|a| (lib::str_of(a, "gameId"), lib::year_month(a).0)).collect();
    let this_year: HashSet<&str> = done.iter().filter(|d| d.1 == i64::from(year)).map(|d| d.0).collect();
    let replayed = this_year.iter().filter(|id| done.iter().any(|d| d.0 == **id && d.1 < i64::from(year))).count();

    let year_acts = acts.iter().filter(|a| lib::year_month(a).0 == i64::from(year));
    let platinums = year_acts.clone().filter(|a| a.get("hasPlatinum").and_then(Value::as_bool) == Some(true)).count();
    let mut platforms: Vec<(&str, HashSet<&str>)> = Vec::new();
    for a in year_acts {
        for name in a.get("platforms").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
            slot(&mut platforms, name).insert(lib::str_of(a, "gameId"));
        }
    }
    platforms.sort_by_key(|p| std::cmp::Reverse(p.1.len()));

    Recap {
        year,
        sessions: sessions.len(),
        hours: sessions.iter().fold(0.0, |a, s| a + s.hours),
        days_played: per_day.len(),
        longest_session: longest.map(|s| Longest { game_id: s.game_id.into(), hours: s.hours, day: s.date }),
        most_frequent,
        most_played,
        top_games,
        top_platforms: platforms.into_iter().take(TOP).map(|(name, games)| Platform { name: name.into(), games: games.len() }).collect(),
        platform_months: platform_months(merged, &acts, &sessions, year, today),
        games: games_played(&acts, year),
        first_done: this_year.len() - replayed,
        replayed,
        platinums,
        best_month,
        months,
        weeks,
        most_sessions_day,
        most_hours_day,
        clock: clock(&sessions),
    }
}

/// `playtimeByPeriod` of the site: sessions with an exact time, split by the local clock.
fn clock(sessions: &[Session]) -> Clock {
    let mut ms: [f64; 4] = [0.0; 4];
    for s in sessions.iter().filter(|s| s.saved_at != 0 && s.hours > 0.0 && s.hours <= MAX_EXACT_HOURS) {
        let end = s.saved_at;
        let start = end - (s.hours * HOUR_MS) as i64;
        let mut day = local(start).date_naive();
        while midnight_of(day) <= end {
            let next = day + Days::new(1);
            let at = |hour| day.and_hms_opt(hour, 0, 0).and_then(|t| Local.from_local_datetime(&t).earliest()).map_or_else(|| midnight_of(day) + i64::from(hour) * 3_600_000, |t| t.timestamp_millis());
            let edges = [midnight_of(day), at(6), at(12), at(18), midnight_of(next)];
            for (i, sum) in ms.iter_mut().enumerate() {
                *sum += (end.min(edges[i + 1]) - start.max(edges[i])).max(0) as f64;
            }
            day = next;
        }
    }
    let total: f64 = ms.iter().sum();
    if total == 0.0 {
        return Clock::default();
    }
    // Largest remainder: floor everything, the missing points go to the biggest fractions.
    let exact = ms.map(|h| h / total * 100.0);
    let mut percents = exact.map(|v| v.floor() as u32);
    let mut order = [0, 1, 2, 3];
    order.sort_by(|a, b| (exact[*b] - exact[*b].floor()).total_cmp(&(exact[*a] - exact[*a].floor())));
    for i in order.iter().take(100usize.saturating_sub(percents.iter().sum::<u32>() as usize)) {
        percents[*i] += 1;
    }
    let top = (1..4).fold(0, |best, i| if ms[i] > ms[best] { i } else { best });
    Clock { hours: ms.map(|h| h / HOUR_MS), percents, top: Some(top) }
}

// ───────── the picture of a year ─────────

const MAX_PICTURE: usize = 20 * 1024 * 1024;
const MAX_COVER: usize = 8 * 1024 * 1024;

/// The bytes of a PNG sent by the page, with or without the `data:` prefix.
pub fn png(base64: &str) -> Option<Vec<u8>> {
    let data = base64.strip_prefix("data:image/png;base64,").unwrap_or(base64);
    if data.len() > MAX_PICTURE.div_ceil(3) * 4 {
        return None;
    }
    STANDARD.decode(data).ok().filter(|b| b.len() <= MAX_PICTURE && b.starts_with(b"\x89PNG\r\n\x1a\n"))
}

/// The cover as a `data:` URL, so that a canvas with it can still be saved. A link is downloaded; only a
/// picture, small enough and in time.
pub async fn cover_data(url: &str) -> Option<String> {
    if url.starts_with("data:image/") {
        return Some(url.into());
    }
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return None;
    }
    let http = crate::sync::builder().timeout(Duration::from_secs(8)).build().ok()?;
    let mut answer = http.get(url).send().await.ok()?.error_for_status().ok()?;
    let kind = answer.headers().get(reqwest::header::CONTENT_TYPE)?.to_str().ok()?.split(';').next()?.trim().to_ascii_lowercase();
    if !["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"].contains(&kind.as_str()) {
        return None;
    }
    if answer.content_length().is_some_and(|n| n > MAX_COVER as u64) {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = answer.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX_COVER {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    Some(format!("data:{kind};base64,{}", STANDARD.encode(bytes)))
}

/// The cover of a game of the library.
pub fn cover_of(merged: &Value, game_id: &str) -> Option<String> {
    let game = lib::list(merged, "games").iter().find(|g| lib::str_of(g, "id") == game_id)?;
    Some(lib::str_of(game, "coverUrl").to_string()).filter(|c| !c.is_empty())
}
