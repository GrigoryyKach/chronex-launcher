//! The owned games of a Steam account: the request, where its key is kept, and how the answer compares
//! with the library (`components/steam/useSteamSync.ts` of the site).

use crate::library as lib;
use crate::{data, secret};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::time::Duration;

const API: &str = "https://api.steampowered.com";

/// One game of the answer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SteamGame {
    pub appid: u64,
    pub name: String,
    pub hours: f64,
    pub last_played_at: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Local {
    pub game_id: String,
    pub title: String,
    pub hours: f64,
    pub status: String,
    /// Matched by its title: it has no Steam id yet.
    pub by_title: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamItem {
    pub appid: u64,
    pub name: String,
    pub hours: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_played_at: Option<i64>,
    /// There: the figures differ; none: a new game.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local: Option<Local>,
}

#[derive(Debug, Default, Serialize)]
pub struct SteamReview {
    pub items: Vec<SteamItem>,
    /// Hidden by the blocklist.
    pub blocked: usize,
    /// Already as Steam has them.
    pub same: usize,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Resolution {
    Replace,
    Add,
}

#[derive(Clone, Debug, Deserialize)]
pub struct SteamChoice {
    pub appid: u64,
    pub status: String,
    pub resolution: Resolution,
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Imported {
    pub added: usize,
    pub updated: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Blocked {
    pub appid: u64,
    pub name: String,
}

/// Conflicts first, then new games, both in the order of Steam.
pub fn review(library: &Value, games: &[SteamGame]) -> SteamReview {
    let blocked: HashSet<u64> = lib::list(library, "blocklist").iter().filter_map(lib::appid_of).collect();
    let mut by_id: HashMap<&str, &Value> = HashMap::new();
    // Games without a Steam id, by title; None: more than one is called so.
    let mut by_title: HashMap<String, Option<&Value>> = HashMap::new();
    for game in lib::list(library, "games") {
        match lib::str_of(game, "steamAppId") {
            "" => {
                by_title.entry(title_key(lib::str_of(game, "title"))).and_modify(|g| *g = None).or_insert(Some(game));
            }
            id => {
                by_id.insert(id, game);
            }
        }
    }
    let mut acts: HashMap<&str, Vec<&Value>> = HashMap::new();
    for act in lib::list(library, "activities") {
        acts.entry(lib::str_of(act, "gameId")).or_default().push(act);
    }

    let mut out = SteamReview::default();
    let mut new = Vec::new();
    for game in games {
        if blocked.contains(&game.appid) {
            out.blocked += 1;
            continue;
        }
        let found = by_id
            .get(game.appid.to_string().as_str())
            .map(|g| (*g, false))
            // Taken: a second Steam game of the same name is not the same game.
            .or_else(|| by_title.remove(&title_key(&game.name)).flatten().map(|g| (g, true)));
        let local = match found {
            Some((local, by_title)) => {
                let hours = lib::num_of(local, "totalPlaytimeDecimal").unwrap_or(0.0);
                if (game.hours - hours).abs() <= 1.0 / 60.0 {
                    out.same += 1;
                    continue;
                }
                let id = lib::str_of(local, "id");
                let status = match acts.get(id).map_or("", |a| lib::newest_status(a)) {
                    s @ ("PLANS" | "PLAYING" | "DONE" | "DROPPED") => s,
                    _ => "PLAYING",
                };
                Some(Local { game_id: id.into(), title: lib::str_of(local, "title").into(), hours, status: status.into(), by_title })
            }
            None => None,
        };
        let item = SteamItem { appid: game.appid, name: game.name.clone(), hours: game.hours, last_played_at: game.last_played_at, local };
        if item.local.is_some() {
            out.items.push(item);
        } else {
            new.push(item);
        }
    }
    out.items.append(&mut new);
    out
}

fn title_key(title: &str) -> String {
    title.trim().to_lowercase()
}

/// A SteamID64, or the address of a profile that holds one.
pub fn steam_id(input: &str) -> Result<String, &'static str> {
    let text = input.trim().trim_end_matches('/');
    let text = text.strip_prefix("https://").or_else(|| text.strip_prefix("http://")).unwrap_or(text);
    let text = text.strip_prefix("www.").unwrap_or(text);
    let id = text.strip_prefix("steamcommunity.com/profiles/").unwrap_or(text);
    if id.len() == 17 && id.bytes().all(|b| b.is_ascii_digit()) {
        Ok(id.into())
    } else {
        Err("steam_id")
    }
}

/// The games of an answer of `GetOwnedGames`.
fn parse(body: &Value) -> Result<Vec<SteamGame>, &'static str> {
    let response = body.get("response").filter(|r| r.is_object()).ok_or("steam_failed")?;
    let games = response.get("games").and_then(Value::as_array).ok_or("steam_private")?;
    let mut seen = HashSet::new();
    Ok(games
        .iter()
        .filter_map(|g| {
            let appid = g.get("appid").and_then(Value::as_u64)?;
            let name = lib::str_of(g, "name").trim().to_string();
            (!name.is_empty() && seen.insert(appid)).then(|| SteamGame {
                appid,
                name,
                hours: lib::num_of(g, "playtime_forever").unwrap_or(0.0).max(0.0) / 60.0,
                last_played_at: lib::ms_of(g, "rtime_last_played").filter(|t| *t > 0).map(|t| t.saturating_mul(1000)),
            })
        })
        .collect())
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    steam_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamAccount {
    pub steam_id: String,
    pub has_key: bool,
}

/// The account of this computer. The id is in `steam.json`, the key in the system's secret store;
/// neither is ever part of the library.
pub struct Steam {
    base: String,
    http: reqwest::Client,
    dir: PathBuf,
    /// The key of this run: all there is where the system keeps no secrets.
    key: tokio::sync::Mutex<Option<String>>,
}

impl Steam {
    /// `base` is Steam's address; anything else is only for tests.
    pub fn new(base: &str, dir: PathBuf) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(30))
            // The key is not to follow Steam anywhere else.
            .redirect(reqwest::redirect::Policy::none())
            .https_only(base == API)
            .build()
            .expect("HTTP client");
        Steam { base: base.into(), http, dir, key: Default::default() }
    }

    pub fn system(dir: PathBuf) -> Self {
        #[cfg(debug_assertions)]
        if let Ok(base) = std::env::var("CHRONEX_LAUNCHER_STEAM_URL") {
            return Steam::new(&base, dir);
        }
        Steam::new(API, dir)
    }

    fn file(&self) -> PathBuf {
        self.dir.join("steam.json")
    }

    async fn stored_key(&self) -> Option<String> {
        let mut key = self.key.lock().await;
        if key.is_none() {
            *key = secret::load(&self.dir, &secret::STEAM).await.and_then(|b| String::from_utf8(b).ok()).filter(|k| !k.is_empty());
        }
        key.clone()
    }

    pub async fn account(&self) -> SteamAccount {
        let stored: Stored = data::read_json(&self.file()).ok().flatten().unwrap_or_default();
        SteamAccount { steam_id: stored.steam_id, has_key: self.stored_key().await.is_some() }
    }

    /// Asks Steam, with the key given or the one kept. Both are remembered once Steam has answered with games.
    pub async fn fetch(&self, id: &str, key: Option<&str>) -> Result<Vec<SteamGame>, &'static str> {
        let id = steam_id(id)?;
        let given = key.map(str::trim).filter(|k| !k.is_empty());
        let key = match given {
            Some(key) => key.to_string(),
            None => self.stored_key().await.ok_or("steam_key")?,
        };
        if !key.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Err("steam_key");
        }
        let mut header = reqwest::header::HeaderValue::from_str(&key).map_err(|_| "steam_key")?;
        header.set_sensitive(true);
        let url = format!("{}/IPlayerService/GetOwnedGames/v1/?steamid={id}&include_appinfo=true&include_played_free_games=true&format=json", self.base);
        // Errors become codes here: nothing of the request gets out.
        let response = self.http.get(url).header("x-webapi-key", header).send().await.map_err(|_| "offline")?;
        match response.status().as_u16() {
            200 => {}
            401 | 403 => return Err("steam_key"),
            429 => return Err("steam_limit"),
            _ => return Err("steam_failed"),
        }
        let body = response.bytes().await.map_err(|_| "offline")?;
        let games = parse(&serde_json::from_slice(&body).map_err(|_| "steam_failed")?)?;
        data::write_json(&self.file(), &Stored { steam_id: id }).map_err(|_| "failed")?;
        if given.is_some() {
            secret::save(&self.dir, &secret::STEAM, key.as_bytes()).await;
            *self.key.lock().await = Some(key);
        }
        Ok(games)
    }

    pub async fn forget(&self) {
        *self.key.lock().await = None;
        secret::clear(&self.dir, &secret::STEAM).await;
        let _ = std::fs::remove_file(self.file());
    }
}
