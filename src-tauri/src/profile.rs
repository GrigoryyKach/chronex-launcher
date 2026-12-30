//! The profile of the player (name, avatar, banner) and the numbers of all time on its page. The profile is
//! kept in `profile.json` and in a file of its own on Drive: the site rebuilds the backup file from its own
//! fields, so anything more in it would be lost.

use crate::library::{self as lib};
use crate::{achievements, recap, stats};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use unicode_segmentation::UnicodeSegmentation;

pub const FILE_NAME: &str = "chronex-profile.json";
const VERSION: u64 = 1;
/// A larger file on Drive is not read.
pub const MAX_FILE: usize = 1024 * 1024;
/// Largest pictures, as lengths of their data URLs.
pub const AVATAR_MAX: usize = 60 * 1024;
pub const BANNER_MAX: usize = 250 * 1024;
const NAME_MAX: usize = 24;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub version: u64,
    pub name: String,
    pub avatar: String,
    pub banner: String,
    /// When the user saved it; 0: never. The newer of two profiles wins.
    pub updated_at: i64,
    /// The window asking for a nickname has been answered on this device. Never goes to Drive.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub asked: bool,
}

impl Default for Profile {
    fn default() -> Self {
        Profile { version: VERSION, name: String::new(), avatar: String::new(), banner: String::new(), updated_at: 0, asked: false }
    }
}

/// `sync.json`: what is known of the profile's file on Drive.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Mark {
    pub modified_time: Option<String>,
    /// `updatedAt` of the profile in that file.
    pub sent: i64,
    /// Set when the account changed: the profile of that moment is not sent to the new one until the user saves
    /// again.
    pub held: Option<i64>,
    /// Drive has been looked at for a profile, so a name made elsewhere is here by now.
    pub checked: bool,
}

/// No line breaks or control characters, no spaces at the ends, at most 24 characters as the user sees them.
pub fn clean_name(name: &str) -> String {
    let plain: String = name.chars().filter(|c| !c.is_control() && !matches!(c, '\u{2028}' | '\u{2029}')).collect();
    let cut: String = plain.trim().graphemes(true).take(NAME_MAX).collect();
    cut.trim().to_string()
}

/// A JPEG as a data URL no longer than `max`, and nothing else.
pub fn is_picture(url: &str, max: usize) -> bool {
    url.len() <= max && url.strip_prefix("data:image/jpeg;base64,").is_some_and(|d| STANDARD.decode(d).is_ok_and(|b| !b.is_empty()))
}

impl Profile {
    /// A file from disk or Drive is not trusted: a field that is no good is dropped. None: it is of a newer
    /// version and must be left alone.
    pub fn read(file: &Value) -> Option<Profile> {
        if lib::num_of(file, "version").is_some_and(|v| v > VERSION as f64) {
            return None;
        }
        let picture = |key, max| Some(lib::str_of(file, key)).filter(|p| is_picture(p, max)).unwrap_or_default().to_string();
        Some(Profile {
            name: clean_name(lib::str_of(file, "name")),
            avatar: picture("avatar", AVATAR_MAX),
            banner: picture("banner", BANNER_MAX),
            updated_at: lib::ms_of(file, "updatedAt").unwrap_or(0).max(0),
            asked: file.get("asked").and_then(Value::as_bool) == Some(true),
            ..Profile::default()
        })
    }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub game_id: String,
    pub hours: f64,
    pub day: i64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Favorite {
    pub game_id: String,
    pub rating: f64,
    pub runs: u32,
    pub hours: f64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub games: usize,
    pub played: usize,
    pub done: usize,
    pub dropped: usize,
    /// Games finished twice or more.
    pub replayed: usize,
    pub platinum: usize,
    /// Of the games with a rating, to one decimal.
    pub rating: Option<f64>,
    pub rated: usize,
    pub hours: f64,
    pub sessions: usize,
    /// Different days with play.
    pub days: usize,
    /// The day of the earliest session.
    pub since: Option<i64>,
    pub longest: Option<Session>,
    pub most: Option<stats::GameHours>,
    pub favorite: Option<Favorite>,
    pub platform: Option<recap::Platform>,
    /// Night, morning, day or evening: 0..4.
    pub time_of_day: Option<usize>,
}

pub fn stats(merged: &Value, now: i64) -> Stats {
    let games = lib::list(merged, "games");
    let sessions = lib::list(merged, "sessions");
    let mut dashboard = stats::dashboard(merged, now, Vec::new());
    let runs = achievements::runs(merged);
    let runs_of = |g: &Value| runs.get(lib::str_of(g, "id")).copied().unwrap_or(0);
    let number = |g: &Value, key| lib::num_of(g, key).unwrap_or(0.0);
    let day = |s: &Value| lib::ms_of(s, "date").or_else(|| lib::ms_of(s, "savedAt")).unwrap_or(0);
    let hours = |s: &Value| number(s, "durationDecimal");

    // Of equally long ones the earlier.
    let longest = sessions
        .iter()
        .filter(|s| hours(s) > 0.0)
        .max_by(|a, b| hours(a).total_cmp(&hours(b)).then_with(|| (day(b), lib::ms_of(b, "savedAt")).cmp(&(day(a), lib::ms_of(a, "savedAt")))))
        .map(|s| Session { game_id: lib::str_of(s, "gameId").into(), hours: hours(s), day: day(s) });
    let ratings: Vec<f64> = games.iter().map(|g| number(g, "personalRating")).filter(|r| *r > 0.0).collect();
    let favorite = games
        .iter()
        .filter(|g| number(g, "personalRating") > 0.0)
        .max_by(|a, b| {
            number(a, "personalRating")
                .total_cmp(&number(b, "personalRating"))
                .then_with(|| runs_of(a).cmp(&runs_of(b)))
                .then_with(|| number(a, "totalPlaytimeDecimal").total_cmp(&number(b, "totalPlaytimeDecimal")))
                // Added earlier wins.
                .then_with(|| number(b, "createdAt").total_cmp(&number(a, "createdAt")))
        })
        .map(|g| Favorite { game_id: lib::str_of(g, "id").into(), rating: number(g, "personalRating"), runs: runs_of(g), hours: number(g, "totalPlaytimeDecimal") });

    Stats {
        games: games.len(),
        played: dashboard.played,
        done: dashboard.done.total as usize,
        dropped: dashboard.dropped.total as usize,
        replayed: runs.values().filter(|n| **n >= 2).count(),
        platinum: dashboard.platinum.total as usize,
        rating: (!ratings.is_empty()).then(|| (ratings.iter().sum::<f64>() / ratings.len() as f64 * 10.0).round() / 10.0),
        rated: ratings.len(),
        hours: dashboard.hours.total,
        sessions: sessions.len(),
        days: dashboard.days.len(),
        since: sessions.iter().map(day).filter(|d| *d > 0).min(),
        longest,
        most: (!dashboard.most_played.all.is_empty()).then(|| dashboard.most_played.all.remove(0)),
        favorite,
        platform: recap::favorite_platform(merged),
        time_of_day: recap::time_of_day(merged),
    }
}
