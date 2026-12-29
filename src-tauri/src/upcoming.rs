//! The releases of the next three months: a file a workflow of this repository makes once a day from IGDB
//! (`tools/upcoming.mjs`), kept beside the launcher's data and shown from there without a network.
//! The file comes from the network, so nothing of it is believed: a bad entry is left out.

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

const URL: &str = "https://raw.githubusercontent.com/GrigoryyKach/chronex-launcher/upcoming/upcoming.json";
/// The collector keeps 120 games, some 25 KB.
const MAX_BYTES: usize = 1024 * 1024;
const MAX_GAMES: usize = 600;
const FRESH: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Debug, PartialEq, Serialize)]
pub struct Release {
    pub id: u64,
    pub name: String,
    /// `2027-02-14`, or `2027-02` when only the month is known.
    pub date: String,
    /// IGDB's picture id; the page builds the address.
    pub cover: String,
    pub platforms: Vec<String>,
    #[serde(rename = "steamAppId", skip_serializing_if = "Option::is_none")]
    pub steam_app_id: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Releases {
    /// When the file was collected, ms.
    pub updated: i64,
    pub games: Vec<Release>,
}

fn date(text: &str) -> bool {
    let parts: Vec<&str> = text.split('-').collect();
    let number = |i: usize, len: usize| {
        parts.get(i).filter(|p| p.len() == len && p.bytes().all(|b| b.is_ascii_digit())).and_then(|p| p.parse::<u32>().ok())
    };
    let month = number(0, 4).is_some() && number(1, 2).is_some_and(|m| (1..=12).contains(&m));
    month && (parts.len() == 2 || (parts.len() == 3 && number(2, 2).is_some_and(|d| (1..=31).contains(&d))))
}

fn text(value: &Value, max: usize) -> Option<String> {
    let text = value.as_str()?.trim();
    (!text.is_empty() && text.chars().count() <= max && !text.chars().any(char::is_control)).then(|| text.to_string())
}

fn release(game: &Value) -> Option<Release> {
    let id = game["id"].as_u64().filter(|id| *id > 0)?;
    let name = text(&game["name"], 200)?;
    let day = game["date"].as_str().filter(|d| date(d))?.to_string();
    let cover = game["cover"].as_str().filter(|c| (1..=40).contains(&c.len()) && c.bytes().all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_')))?;
    let platforms = game["platforms"].as_array()?.iter().filter_map(|p| text(p, 30)).take(20).collect();
    let steam_app_id = match &game["steamAppId"] {
        Value::Null => None,
        id => Some(id.as_str().filter(|s| (1..=12).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit()))?.to_string()),
    };
    Some(Release { id, name, date: day, cover: cover.to_string(), platforms, steam_app_id })
}

/// `None`: not the file, or nothing in it can be shown.
pub fn parse(body: &[u8]) -> Option<Releases> {
    if body.len() > MAX_BYTES {
        return None;
    }
    let file: Value = serde_json::from_slice(body).ok()?;
    if file["version"].as_u64() != Some(1) {
        return None;
    }
    let mut seen = HashSet::new();
    let games: Vec<Release> = file["games"].as_array()?.iter().filter_map(release).filter(|g| seen.insert(g.id)).take(MAX_GAMES).collect();
    let updated = file["updated"].as_i64().filter(|ms| *ms > 0)?;
    (!games.is_empty()).then_some(Releases { updated, games })
}

pub struct Upcoming {
    url: String,
    file: PathBuf,
    http: reqwest::Client,
}

impl Upcoming {
    pub fn new(url: String, dir: PathBuf) -> Self {
        let http = crate::sync::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .redirect(reqwest::redirect::Policy::none())
            .https_only(url.starts_with("https://"))
            .build()
            .expect("HTTP client");
        Self { url, file: dir.join("upcoming.json"), http }
    }

    pub fn system(dir: PathBuf) -> Self {
        #[cfg(debug_assertions)]
        if let Ok(url) = std::env::var("CHRONEX_LAUNCHER_UPCOMING_URL") {
            return Self::new(url, dir);
        }
        Self::new(URL.into(), dir)
    }

    /// The copy on disk while it is under six hours old, else the file of the network; with no network,
    /// or nothing usable there, the copy however old.
    pub async fn get(&self) -> Result<Releases, &'static str> {
        let copy = std::fs::read(&self.file).ok().and_then(|bytes| parse(&bytes));
        // The file's own time says when it was fetched; one from the future (a clock set back) is stale.
        let fresh = std::fs::metadata(&self.file).and_then(|m| m.modified()).ok().and_then(|at| at.elapsed().ok()).is_some_and(|age| age < FRESH);
        match copy {
            Some(copy) if fresh => Ok(copy),
            copy => match self.fetch().await {
                Ok(releases) => Ok(releases),
                Err(e) => copy.ok_or(e),
            },
        }
    }

    async fn fetch(&self) -> Result<Releases, &'static str> {
        let answer = self.http.get(&self.url).send().await.map_err(|_| "upcoming_network")?;
        if !answer.status().is_success() {
            return Err("upcoming_none"); // a 404 until the first one is published
        }
        let mut answer = answer;
        let mut body = Vec::new();
        while let Some(chunk) = answer.chunk().await.map_err(|_| "upcoming_network")? {
            body.extend_from_slice(&chunk);
            if body.len() > MAX_BYTES {
                return Err("upcoming_none");
            }
        }
        let releases = parse(&body).ok_or("upcoming_none")?;
        // Not kept (a full disk): shown all the same, and asked for again.
        let _ = crate::data::write_atomic(&self.file, &body);
        Ok(releases)
    }
}
