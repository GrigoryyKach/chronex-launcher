//! Time to beat from IGDB (api-docs.igdb.com): the user's Twitch keys, the requests and the matching of
//! games. A name that is only similar is never taken.

use crate::library as lib;
use crate::{data, secret};
use chrono::Datelike;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const TOKEN_URL: &str = "https://id.twitch.tv/oauth2/token";
const API: &str = "https://api.igdb.com/v4";
/// IGDB allows four requests a second.
const PACE: Duration = Duration::from_millis(260);
/// Queries of one `multiquery`.
const MULTI: usize = 10;
/// The largest `limit`.
const LIMIT: usize = 500;

/// What IGDB says about one game. Hours.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Times {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub main: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub full: Option<f64>,
    pub igdb_id: u64,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub year: Option<i32>,
}

/// A game to look up.
#[derive(Clone, Debug)]
pub struct Wanted {
    pub id: String,
    pub title: String,
    pub steam_app_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IgdbAccount {
    pub client_id: String,
    pub has_secret: bool,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    client_id: String,
}

/// A game of an answer, with the edition it is a version of.
#[derive(Clone)]
struct Candidate {
    id: u64,
    name: String,
    year: Option<i32>,
    parent: Option<Box<Candidate>>,
}

const FIELDS: &str = "name,first_release_date,version_parent.name,version_parent.first_release_date";

fn candidate(game: &Value) -> Option<Candidate> {
    Some(Candidate {
        id: game.get("id").and_then(Value::as_u64)?,
        name: lib::str_of(game, "name").into(),
        year: lib::ms_of(game, "first_release_date").and_then(|s| chrono::DateTime::from_timestamp(s, 0)).map(|d| d.year()),
        parent: game.get("version_parent").and_then(candidate).map(Box::new),
    })
}

/// Lower case, without marks and punctuation, single spaces.
pub fn normalize(title: &str) -> String {
    let text: String = title
        .to_lowercase()
        .chars()
        .filter(|c| !matches!(c, '\'' | '’' | '™' | '®' | '©'))
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// A title as it can stand between quotes in a query.
fn quoted(title: &str) -> String {
    title.chars().map(|c| if matches!(c, '"' | '\\' | '™' | '®' | '©') || c.is_control() { ' ' } else { c }).collect::<String>().trim().into()
}

fn set_of<T: std::fmt::Display>(values: impl IntoIterator<Item = T>) -> String {
    values.into_iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",")
}

/// Times of games by id: the values and how many players sent them.
type Beats = HashMap<u64, (Option<f64>, Option<f64>, Option<f64>, u64)>;

/// The times of a candidate: its own, else those of the game it is an edition of.
fn times_of(game: &Candidate, beats: &Beats) -> Option<(Times, u64)> {
    let own = beats.get(&game.id).map(|&(main, extra, full, count)| (Times { main, extra, full, igdb_id: game.id, name: game.name.clone(), year: game.year }, count));
    own.or_else(|| times_of(game.parent.as_deref()?, beats))
}

/// Of several games of the same name, the one most players sent times for.
fn best(games: &[Candidate], beats: &Beats) -> Option<Times> {
    games.iter().filter_map(|g| times_of(g, beats)).max_by_key(|(_, count)| *count).map(|(times, _)| times)
}

pub struct Igdb {
    token_url: String,
    api: String,
    pace: Duration,
    http: reqwest::Client,
    dir: PathBuf,
    ready: AtomicBool,
    /// The secret of this run: all there is where the system keeps none.
    secret: tokio::sync::Mutex<Option<String>>,
    token: tokio::sync::Mutex<Option<(String, Instant)>>,
    last: tokio::sync::Mutex<Option<Instant>>,
    /// IGDB's number for Steam among the external sources.
    steam_source: tokio::sync::Mutex<Option<u64>>,
}

impl Igdb {
    /// Other addresses than the real ones are only for tests.
    pub fn new(token_url: &str, api: &str, dir: PathBuf, pace: Duration) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::none())
            .https_only(api == API)
            .build()
            .expect("HTTP client");
        Igdb {
            token_url: token_url.into(),
            api: api.into(),
            pace,
            http,
            dir,
            ready: AtomicBool::new(false),
            secret: Default::default(),
            token: Default::default(),
            last: Default::default(),
            steam_source: Default::default(),
        }
    }

    pub fn system(dir: PathBuf) -> Self {
        #[cfg(debug_assertions)]
        if let Ok(base) = std::env::var("CHRONEX_LAUNCHER_IGDB_URL") {
            return Igdb::new(&format!("{base}/token"), &base, dir, PACE);
        }
        Igdb::new(TOKEN_URL, API, dir, PACE)
    }

    fn file(&self) -> PathBuf {
        self.dir.join("igdb.json")
    }

    fn client_id(&self) -> String {
        data::read_json::<Stored>(&self.file()).ok().flatten().unwrap_or_default().client_id
    }

    async fn stored_secret(&self) -> Option<String> {
        let mut kept = self.secret.lock().await;
        if kept.is_none() {
            *kept = secret::load(&self.dir, &secret::IGDB).await.and_then(|b| String::from_utf8(b).ok()).filter(|s| !s.is_empty());
        }
        kept.clone()
    }

    /// Also finds out whether the keys are there (`ready`).
    pub async fn account(&self) -> IgdbAccount {
        let client_id = self.client_id();
        let has_secret = self.stored_secret().await.is_some();
        self.ready.store(has_secret && !client_id.is_empty(), Ordering::SeqCst);
        IgdbAccount { client_id, has_secret }
    }

    pub fn ready(&self) -> bool {
        self.ready.load(Ordering::SeqCst)
    }

    /// Asks Twitch for a token; only keys that get one are kept.
    pub async fn save(&self, client_id: &str, secret: Option<&str>) -> Result<(), &'static str> {
        let client_id = client_id.trim();
        let given = secret.map(str::trim).filter(|s| !s.is_empty());
        let secret = match given {
            Some(secret) => secret.to_string(),
            None => self.stored_secret().await.ok_or("igdb_keys")?,
        };
        if client_id.is_empty() || !client_id.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Err("igdb_keys");
        }
        let token = self.request_token(client_id, &secret).await?;
        data::write_json(&self.file(), &Stored { client_id: client_id.into() }).map_err(|_| "failed")?;
        if given.is_some() {
            secret::save(&self.dir, &secret::IGDB, secret.as_bytes()).await;
        }
        *self.secret.lock().await = Some(secret);
        *self.token.lock().await = Some(token);
        self.ready.store(true, Ordering::SeqCst);
        Ok(())
    }

    pub async fn forget(&self) {
        self.ready.store(false, Ordering::SeqCst);
        *self.secret.lock().await = None;
        *self.token.lock().await = None;
        secret::clear(&self.dir, &secret::IGDB).await;
        let _ = std::fs::remove_file(self.file());
    }

    /// The keys go in the body: an address may end up in a log.
    async fn request_token(&self, client_id: &str, secret: &str) -> Result<(String, Instant), &'static str> {
        let form = [("client_id", client_id), ("client_secret", secret), ("grant_type", "client_credentials")];
        let response = self.http.post(&self.token_url).form(&form).send().await.map_err(|_| "offline")?;
        match response.status().as_u16() {
            200 => {}
            400 | 401 | 403 => return Err("igdb_keys"),
            429 => return Err("igdb_limit"),
            _ => return Err("igdb_failed"),
        }
        let body: Value = serde_json::from_slice(&response.bytes().await.map_err(|_| "offline")?).map_err(|_| "igdb_failed")?;
        let token = Some(lib::str_of(&body, "access_token")).filter(|t| !t.is_empty()).ok_or("igdb_failed")?;
        let seconds = body.get("expires_in").and_then(Value::as_u64).unwrap_or(3600);
        Ok((token.into(), Instant::now() + Duration::from_secs(seconds.saturating_sub(60))))
    }

    async fn access(&self, fresh: bool) -> Result<String, &'static str> {
        let mut kept = self.token.lock().await;
        if let Some((token, _)) = kept.as_ref().filter(|(_, until)| !fresh && Instant::now() < *until) {
            return Ok(token.clone());
        }
        let secret = self.stored_secret().await.ok_or("igdb_keys")?;
        let token = self.request_token(&self.client_id(), &secret).await?;
        let access = token.0.clone();
        *kept = Some(token);
        Ok(access)
    }

    async fn post(&self, endpoint: &str, query: &str) -> Result<Vec<Value>, &'static str> {
        for fresh in [false, true] {
            let token = self.access(fresh).await?;
            let mut auth = reqwest::header::HeaderValue::from_str(&format!("Bearer {token}")).map_err(|_| "igdb_failed")?;
            auth.set_sensitive(true);
            {
                let mut last = self.last.lock().await;
                if let Some(t) = *last {
                    tokio::time::sleep(self.pace.saturating_sub(t.elapsed())).await;
                }
                *last = Some(Instant::now());
            }
            let request = self.http.post(format!("{}/{endpoint}", self.api)).header("Client-ID", self.client_id()).header("Authorization", auth);
            let response = request.body(query.to_string()).send().await.map_err(|_| "offline")?;
            match response.status().as_u16() {
                200 => {}
                401 | 403 => continue,
                429 => return Err("igdb_limit"),
                _ => return Err("igdb_failed"),
            }
            let body = response.bytes().await.map_err(|_| "offline")?;
            return serde_json::from_slice(&body).map_err(|_| "igdb_failed");
        }
        Err("igdb_keys")
    }

    async fn source(&self) -> Result<u64, &'static str> {
        let mut kept = self.steam_source.lock().await;
        if let Some(id) = *kept {
            return Ok(id);
        }
        let sources = self.post("external_game_sources", "fields name; limit 500;").await?;
        let id = sources.iter().find(|s| lib::str_of(s, "name").eq_ignore_ascii_case("steam")).and_then(|s| s.get("id")?.as_u64()).ok_or("igdb_failed")?;
        *kept = Some(id);
        Ok(id)
    }

    async fn beats(&self, games: &[&Candidate]) -> Result<Beats, &'static str> {
        let mut ids: Vec<u64> = games.iter().flat_map(|g| [Some(g.id), g.parent.as_ref().map(|p| p.id)]).flatten().collect();
        ids.sort_unstable();
        ids.dedup();
        let mut out = Beats::new();
        for chunk in ids.chunks(LIMIT) {
            let query = format!("fields game_id,hastily,normally,completely,count; where game_id = ({}); limit {LIMIT};", set_of(chunk));
            for row in self.post("game_time_to_beats", &query).await? {
                let hours = |key| lib::num_of(&row, key).filter(|s| *s > 0.0).map(|s| (s / 36.0).round() / 100.0);
                let values = (hours("hastily"), hours("normally"), hours("completely"));
                if let Some(id) = row.get("game_id").and_then(Value::as_u64).filter(|_| values != (None, None, None)) {
                    out.insert(id, (values.0, values.1, values.2, row.get("count").and_then(Value::as_u64).unwrap_or(0)));
                }
            }
        }
        Ok(out)
    }

    /// The times of each game, by its Steam id, else by its exact name; None: IGDB has nothing.
    pub async fn lookup(&self, games: &[Wanted]) -> Result<Vec<(String, Option<Times>)>, &'static str> {
        let mut found: Vec<Vec<Candidate>> = vec![Vec::new(); games.len()];

        let app_id = |g: &Wanted| g.steam_app_id.clone().filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()));
        let apps: Vec<String> = games.iter().filter_map(app_id).collect();
        if !apps.is_empty() {
            let source = self.source().await?;
            let mut by_app: HashMap<String, Vec<Candidate>> = HashMap::new();
            let fields = FIELDS.split(',').map(|f| format!("game.{f}")).collect::<Vec<_>>().join(",");
            for chunk in apps.chunks(LIMIT) {
                let uids = set_of(chunk.iter().map(|a| format!("\"{a}\"")));
                let query = format!("fields uid,{fields}; where external_game_source = {source} & uid = ({uids}); limit {LIMIT};");
                for row in self.post("external_games", &query).await? {
                    if let Some(game) = row.get("game").and_then(candidate) {
                        by_app.entry(lib::str_of(&row, "uid").into()).or_default().push(game);
                    }
                }
            }
            for (game, found) in games.iter().zip(&mut found) {
                if let Some(list) = app_id(game).and_then(|a| by_app.get(&a)) {
                    found.clone_from(list);
                }
            }
        }

        let by_name: Vec<usize> = (0..games.len()).filter(|&i| found[i].is_empty() && !normalize(&games[i].title).is_empty()).collect();
        for chunk in by_name.chunks(MULTI) {
            let query: String = chunk
                .iter()
                .map(|&i| format!("query games \"{i}\" {{ search \"{}\"; fields {FIELDS},alternative_names.name; limit 20; }};\n", quoted(&games[i].title)))
                .collect();
            for answer in self.post("multiquery", &query).await? {
                let Some(i) = lib::str_of(&answer, "name").parse::<usize>().ok().filter(|i| chunk.contains(i)) else { continue };
                let wanted = normalize(&games[i].title);
                let is_it = |v: &&Value| normalize(lib::str_of(v, "name")) == wanted;
                found[i] = lib::list(&answer, "result").iter().filter(|g| is_it(g) || lib::list(g, "alternative_names").iter().any(|n| is_it(&n))).filter_map(candidate).collect();
            }
        }

        let all: Vec<&Candidate> = found.iter().flatten().collect();
        let beats = if all.is_empty() { Beats::new() } else { self.beats(&all).await? };
        Ok(games.iter().zip(&found).map(|(g, found)| (g.id.clone(), best(found, &beats))).collect())
    }

    async fn games(&self, query: &str) -> Result<Vec<(Candidate, Option<Times>)>, &'static str> {
        let games: Vec<Candidate> = self.post("games", query).await?.iter().filter_map(candidate).collect();
        let beats = if games.is_empty() { Beats::new() } else { self.beats(&games.iter().collect::<Vec<_>>()).await? };
        Ok(games.into_iter().map(|g| {
            let times = times_of(&g, &beats).map(|(t, _)| t);
            (g, times)
        }).collect())
    }

    /// For the choice by hand: what IGDB finds for the words, with or without times.
    pub async fn search(&self, words: &str) -> Result<Vec<Times>, &'static str> {
        let words = quoted(words);
        if words.is_empty() {
            return Ok(Vec::new());
        }
        let found = self.games(&format!("search \"{words}\"; fields {FIELDS}; limit 20;")).await?;
        Ok(found
            .into_iter()
            .map(|(g, times)| {
                let times = times.unwrap_or_default();
                Times { igdb_id: g.id, name: g.name, year: g.year, ..times }
            })
            .collect())
    }

    /// The times of the game the user chose; None: it has none.
    pub async fn by_id(&self, id: u64) -> Result<Option<Times>, &'static str> {
        let found = self.games(&format!("fields {FIELDS}; where id = {id};")).await?;
        Ok(found.into_iter().next().and_then(|(g, times)| times.map(|t| Times { igdb_id: g.id, name: g.name, year: g.year, ..t })))
    }
}
