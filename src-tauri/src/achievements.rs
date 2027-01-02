//! Achievements: the sixteen themes of the site (`lib/achievements/metrics.ts`) and nine of the launcher's own,
//! each step its own trophy.
//! What was earned stays earned and is kept on this computer only, in `achievements.json`.

use crate::library::{self as lib, local};
use crate::stats;
use chrono::{Datelike, Days, Months, NaiveDate, Timelike, Weekday};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

const DAY_MS: i64 = 86_400_000;
const HOUR_MS: f64 = 3_600_000.0;
/// As in `stats`: a longer session has no trustworthy start.
const MAX_EXACT_HOURS: f64 = 31.0 * 24.0;

#[derive(Debug, Clone, Copy, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Rarity {
    Common,
    Uncommon,
    Rare,
    Epic,
    Legendary,
}
use Rarity::{Common as C, Epic as E, Legendary as L, Rare as R, Uncommon as U};

/// Themes and their steps, in the order of the tab; `values` counts in the same order.
pub const THEMES: [(&str, &[(u32, Rarity)]); 25] = [
    ("collector", &[(50, C), (100, U), (250, R), (500, E), (1000, L)]),
    ("platformAgnostic", &[(3, C), (5, R), (10, E)]),
    ("bigSpender", &[(100, C), (500, C), (1000, U), (5000, R), (10000, R), (25000, E), (50000, E), (100000, L), (200000, L)]),
    ("marathoner", &[(3, C), (5, U), (8, R), (12, E)]),
    ("timeIsRelative", &[(100, C), (500, U), (1000, R), (5000, E), (10000, E), (25000, L), (50000, L), (100000, L)]),
    ("regular", &[(50, C), (100, U), (250, R), (500, E)]),
    ("nightOwl", &[(1, C), (10, R), (50, E)]),
    ("finisher", &[(5, C), (25, U), (50, R), (100, R), (250, E), (500, L), (1000, L)]),
    ("platinumHunter", &[(1, U), (5, R), (15, R), (30, E), (50, E), (100, L)]),
    ("speedrunner", &[(1, C), (5, U), (15, U), (30, R), (50, R), (100, E), (250, E), (500, L), (1000, L)]),
    ("patience", &[(1, U), (5, R), (15, R), (30, E), (50, E), (100, E), (250, L), (500, L), (1000, L)]),
    ("critic", &[(10, C), (50, U), (100, R), (250, R), (500, E), (1000, L)]),
    ("replayValue", &[(3, U), (5, R), (7, E), (10, E), (20, L)]),
    ("focusMode", &[(5, C), (15, R)]),
    ("dailyGrind", &[(3, C), (7, U), (30, R), (100, E), (200, E), (365, L), (500, L)]),
    ("iceBreaker", &[(1, C), (5, U), (10, U), (25, R), (50, R), (100, E), (200, E), (365, L), (500, L)]),
    ("storyteller", &[(1, C), (10, U), (50, R), (100, E), (250, L)]),
    ("earlyBird", &[(1, C), (10, R), (50, E)]),
    ("buffet", &[(3, C), (5, U), (7, R), (10, E)]),
    ("soulmate", &[(50, C), (100, U), (250, R), (500, E), (1000, L)]),
    ("comeback", &[(1, C), (5, U), (10, R), (25, E)]),
    ("masterpiece", &[(1, C), (5, U), (10, R), (25, E)]),
    ("weekender", &[(5, C), (25, U), (52, R), (104, E)]),
    ("newYear", &[(1, C), (3, R), (5, E)]),
    ("perfectMonth", &[(1, U), (2, U), (3, R), (6, R), (9, E), (12, E), (18, L), (24, L)]),
];

/// What the themes of the launcher's own count, from the sessions in local time. A session is played on
/// every day it touched, as on the map.
struct Own {
    noted: f64,
    early: f64,
    most_in_a_day: f64,
    returned: f64,
    weekends: f64,
    new_years: f64,
}

fn own(sessions: &[Value]) -> Own {
    let (mut noted, mut early) = (0, 0);
    let mut days: BTreeMap<NaiveDate, HashSet<&str>> = BTreeMap::new();
    let mut games: HashMap<&str, BTreeSet<NaiveDate>> = HashMap::new();
    for s in sessions {
        noted += u32::from(!lib::str_of(s, "note").trim().is_empty());
        let end = lib::ms_of(s, "savedAt").filter(|t| *t != 0);
        let hours = lib::num_of(s, "durationDecimal").unwrap_or(0.0);
        // The start is known only beside an exact end.
        let start = end.filter(|_| hours > 0.0 && hours <= MAX_EXACT_HOURS).map(|end| end - (hours * HOUR_MS) as i64);
        early += u32::from(start.is_some_and(|t| (5..8).contains(&local(t).hour())));
        let (from, to) = match (start, end) {
            (Some(start), Some(end)) => (start, (end - 1).max(start)), // over at midnight is not the next day
            _ => match lib::ms_of(s, "date").or(end) {
                Some(day) => (day, day),
                None => continue,
            },
        };
        let (game, last) = (lib::str_of(s, "gameId"), local(to).date_naive());
        let mut day = local(from).date_naive();
        while day <= last {
            days.entry(day).or_default().insert(game);
            games.entry(game).or_default().insert(day);
            let Some(next) = day.succ_opt() else { break };
            day = next;
        }
    }
    let returned = games.values().filter(|d| d.iter().zip(d.iter().skip(1)).any(|(a, b)| (*b - *a).num_days() >= 180));
    let weekends = days.keys().filter(|d| d.weekday() == Weekday::Sat && d.succ_opt().is_some_and(|sun| days.contains_key(&sun)));
    // 31 December and 1 January see in the same year.
    let new_years: HashSet<i32> = days
        .keys()
        .filter_map(|d| match (d.month(), d.day()) {
            (12, 31) => Some(d.year() + 1),
            (1, 1) => Some(d.year()),
            _ => None,
        })
        .collect();
    Own {
        noted: noted.into(),
        early: early.into(),
        most_in_a_day: days.values().map(HashSet::len).max().unwrap_or(0) as f64,
        returned: returned.count() as f64,
        weekends: weekends.count() as f64,
        new_years: new_years.len() as f64,
    }
}

/// Calendar months, in any order, with every day of them played: none frozen, missed or still to come.
fn perfect_months(days: &[stats::StreakDay]) -> usize {
    let mut months: HashMap<NaiveDate, u32> = HashMap::new();
    for d in days.iter().filter(|d| d.state == "active") {
        let day = local(d.day).date_naive();
        *months.entry(day - Days::new(day.day0().into())).or_default() += 1;
    }
    months.iter().filter(|(first, played)| (**first + Months::new(1) - **first).num_days() == i64::from(**played)).count()
}

/// The runs of each finished game: its DONE records.
pub fn runs(library: &Value) -> HashMap<&str, u32> {
    let mut done = HashMap::new();
    for a in lib::list(library, "activities").iter().filter(|a| lib::str_of(a, "status") == "DONE") {
        *done.entry(lib::str_of(a, "gameId")).or_default() += 1;
    }
    done
}

/// The value of every theme for a library.
pub fn values(library: &Value, now: i64) -> [f64; 25] {
    let games = lib::list(library, "games");
    let acts = lib::list(library, "activities");
    let sessions = lib::list(library, "sessions");
    let hours = |s: &Value| lib::num_of(s, "durationDecimal").unwrap_or(0.0);
    let sum = |key| games.iter().fold(0.0, |a, g| a + lib::num_of(g, key).unwrap_or(0.0));
    let count = |keep: &dyn Fn(&Value) -> bool| games.iter().filter(|g| keep(g)).count() as f64;

    let platforms: HashSet<&str> =
        acts.iter().filter_map(|a| a.get("platforms")?.as_array()).flatten().filter_map(Value::as_str).collect();
    let night = sessions
        .iter()
        .filter(|s| lib::ms_of(s, "savedAt").is_some_and(|t| t != 0 && (2..5).contains(&local(t).hour())))
        .count();
    let done = runs(library);
    let platinum: HashSet<&str> = acts
        .iter()
        .filter(|a| a.get("hasPlatinum").and_then(Value::as_bool) == Some(true))
        .map(|a| lib::str_of(a, "gameId"))
        .collect();
    // From the first launch to the finish, when both are known.
    let took = |g: &Value| {
        let at = |key| lib::ms_of(g, key).filter(|t| *t != 0);
        Some(at("finishDateAt")? - at("firstLaunchAt")?)
    };
    let mut ordered: Vec<&Value> = sessions.iter().collect();
    ordered.sort_by_key(|s| lib::ms_of(s, "savedAt").or_else(|| lib::ms_of(s, "date")));
    let (mut focus, mut run, mut last) = (0, 0, None);
    for s in ordered {
        let game = Some(lib::str_of(s, "gameId"));
        run = if game == last { run + 1 } else { 1 };
        last = game;
        focus = focus.max(run);
    }
    let streak = stats::streak_of(library, now);
    let own = own(sessions);

    [
        games.len() as f64,
        platforms.len() as f64,
        sum("price"),
        sessions.iter().map(hours).fold(0.0, f64::max),
        sum("totalPlaytimeDecimal"),
        sessions.len() as f64,
        night as f64,
        done.len() as f64,
        platinum.len() as f64,
        count(&|g| took(g).is_some_and(|t| t <= 7 * DAY_MS)),
        count(&|g| took(g).is_some_and(|t| t >= 2 * 365 * DAY_MS)),
        count(&|g| lib::num_of(g, "personalRating").is_some_and(|r| r > 0.0)),
        done.values().copied().max().unwrap_or(0).into(),
        focus.into(),
        streak.longest.into(),
        streak.frozen.into(),
        own.noted,
        own.early,
        own.most_in_a_day,
        games.iter().filter_map(|g| lib::num_of(g, "totalPlaytimeDecimal")).fold(0.0, f64::max),
        own.returned,
        count(&|g| lib::num_of(g, "personalRating").is_some_and(|r| r >= 10.0)),
        own.weekends,
        own.new_years,
        perfect_months(&streak.days) as f64,
    ]
}

/// `achievements.json`: when each was earned, and those the user has not been shown.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Book {
    pub earned: BTreeMap<String, i64>,
    pub fresh: Vec<String>,
}

/// Adds what `values` has earned, dated `now`. True when the book grew and has to be written.
pub fn update(book: &mut Book, values: &[f64; 25], now: i64) -> bool {
    let before = book.fresh.len();
    for ((theme, steps), value) in THEMES.iter().zip(values) {
        let reached = steps.iter().take_while(|(need, _)| *value >= f64::from(*need)).count();
        for step in 1..=reached {
            let id = format!("{theme}:{step}");
            if !book.earned.contains_key(&id) {
                book.earned.insert(id.clone(), now);
                book.fresh.push(id);
            }
        }
    }
    book.fresh.len() > before
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Achievement {
    pub id: String,
    pub theme: &'static str,
    pub need: u32,
    pub value: f64,
    pub rarity: Rarity,
    pub earned: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<i64>,
}

/// All of them, in the order of the table.
pub fn list(book: &Book, values: &[f64; 25]) -> Vec<Achievement> {
    let mut all = Vec::with_capacity(136);
    for ((theme, steps), value) in THEMES.iter().zip(values) {
        for (step, (need, rarity)) in steps.iter().enumerate() {
            let id = format!("{theme}:{}", step + 1);
            let at = book.earned.get(&id).copied();
            all.push(Achievement { theme, need: *need, value: *value, rarity: *rarity, earned: at.is_some(), at, id });
        }
    }
    all
}

#[derive(Debug, Serialize)]
pub struct Summary {
    pub earned: usize,
    pub total: usize,
    pub fresh: Vec<Achievement>,
}
