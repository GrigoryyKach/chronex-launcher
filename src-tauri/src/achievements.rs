//! Achievements: the sixteen themes of the site (`lib/achievements/metrics.ts`), each step its own trophy.
//! What was earned stays earned and is kept on this computer only, in `achievements.json`.

use crate::library::{self as lib, local};
use crate::stats;
use chrono::Timelike;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};

const DAY_MS: i64 = 86_400_000;
/// This many at once is a library that arrived, not today's victory: they get no date.
const UNDATED_FROM: usize = 5;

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
pub const THEMES: [(&str, &[(u32, Rarity)]); 16] = [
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
];

/// The value of every theme for a library.
pub fn values(library: &Value, now: i64) -> [f64; 16] {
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
    let mut done: HashMap<&str, u32> = HashMap::new();
    for a in acts.iter().filter(|a| lib::str_of(a, "status") == "DONE") {
        *done.entry(lib::str_of(a, "gameId")).or_default() += 1;
    }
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
    ]
}

/// `achievements.json`: the earned ones with their date, and those the user has not been shown.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Book {
    pub earned: BTreeMap<String, Option<i64>>,
    pub fresh: Vec<String>,
}

/// Adds what `values` has earned. True when the book has to be written: it did not exist, or it grew.
/// `filled`: the library has games; until then there is nothing to start a book for.
pub fn update(book: &mut Option<Book>, values: &[f64; 16], filled: bool, now: i64) -> bool {
    let first = book.is_none();
    if first && !filled {
        return false;
    }
    let book = book.get_or_insert_default();
    let new: Vec<String> = THEMES
        .iter()
        .zip(values)
        .flat_map(|((theme, steps), value)| {
            let reached = steps.iter().take_while(|(need, _)| *value >= f64::from(*need)).count();
            (1..=reached).map(move |step| format!("{theme}:{step}"))
        })
        .filter(|id| !book.earned.contains_key(id))
        .collect();
    let at = (!first && new.len() < UNDATED_FROM).then_some(now);
    for id in &new {
        book.earned.insert(id.clone(), at);
    }
    let grew = !new.is_empty();
    book.fresh.extend(new);
    first || grew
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
pub fn list(book: Option<&Book>, values: &[f64; 16]) -> Vec<Achievement> {
    let mut all = Vec::with_capacity(96);
    for ((theme, steps), value) in THEMES.iter().zip(values) {
        for (step, (need, rarity)) in steps.iter().enumerate() {
            let id = format!("{theme}:{}", step + 1);
            let at = book.and_then(|b| b.earned.get(&id));
            all.push(Achievement { theme, need: *need, value: *value, rarity: *rarity, earned: at.is_some(), at: at.copied().flatten(), id });
        }
    }
    all
}

#[derive(Debug, Serialize)]
pub struct Summary {
    pub earned: usize,
    pub total: usize,
    pub fresh: Vec<Achievement>,
    pub currency: String,
}

/// The currency chosen on the site, from the settings in its file.
pub fn currency(library: &Value) -> String {
    let code = library.get("settings").map_or("", |s| lib::str_of(s, "currency"));
    if matches!(code, "USD" | "UAH" | "EUR") { code } else { "USD" }.into()
}
