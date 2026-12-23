//! The backup file of the site (`chronex-backup.json`) as a `serde_json::Value`, and the launcher's own
//! changes as operations on top of it. Nothing the launcher does not know about is dropped or reordered.

use chrono::{Datelike, Local, TimeZone};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashSet;

/// The newest backup version this build understands.
pub const BACKUP_VERSION: f64 = 3.0;
const HOUR_MS: f64 = 3_600_000.0;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Change {
    #[serde(rename_all = "camelCase")]
    AddSession { session_id: String, game_id: String, started_at: i64, ended_at: i64, game: Value },
    AddGame { game: Value },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Op {
    #[serde(flatten)]
    pub change: Change,
    /// When it reached the Drive file; None: still to be sent.
    #[serde(default)]
    pub sent_at: Option<i64>,
    /// Not in the file although it should be (or its game is gone): the user decides.
    #[serde(default)]
    pub missing: bool,
    /// The user chose "add them back": a deleted game may be restored from the snapshot.
    #[serde(default)]
    pub restore: bool,
}

impl Op {
    pub fn new(change: Change) -> Self {
        Op { change, sent_at: None, missing: false, restore: false }
    }

    /// The session id, or the game id of an added game.
    pub fn id(&self) -> &str {
        match &self.change {
            Change::AddSession { session_id, .. } => session_id,
            Change::AddGame { game } => str_of(game, "id"),
        }
    }

    pub fn pending(&self) -> bool {
        self.sent_at.is_none() && !self.missing
    }
}

pub fn str_of<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or_default()
}

pub fn num_of(v: &Value, key: &str) -> Option<f64> {
    v.get(key).and_then(Value::as_f64)
}

pub fn ms_of(v: &Value, key: &str) -> Option<i64> {
    num_of(v, key).map(|n| n as i64)
}

pub fn list<'a>(lib: &'a Value, key: &str) -> &'a [Value] {
    lib.get(key).and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

fn list_mut<'a>(lib: &'a mut Value, key: &str) -> &'a mut Vec<Value> {
    if !lib.is_object() {
        *lib = json!({});
    }
    let slot = lib.as_object_mut().unwrap().entry(key).or_insert_with(|| json!([]));
    if !slot.is_array() {
        *slot = json!([]); // validate() lets only null through here
    }
    slot.as_array_mut().unwrap()
}

/// A file the launcher may work with, or the code `newer` / `invalid`.
pub fn validate(text: &str) -> Result<Value, &'static str> {
    let lib: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| "invalid")?;
    match lib.get("version") {
        None | Some(Value::Null) => {}
        Some(v) if v.as_f64().is_some_and(|n| n <= BACKUP_VERSION) => {}
        Some(v) if v.as_f64().is_some() => return Err("newer"),
        Some(_) => return Err("invalid"),
    }
    let array_or_absent = |key| matches!(lib.get(key), None | Some(Value::Null | Value::Array(_)));
    if !lib.get("games").is_some_and(Value::is_array) || !array_or_absent("activities") || !array_or_absent("sessions") {
        return Err("invalid");
    }
    Ok(lib)
}

/// What a library created by the launcher itself looks like.
pub fn skeleton() -> Value {
    json!({ "games": [], "activities": [], "sessions": [], "dropSuggestShown": [], "exportedAt": 0, "version": 3 })
}

pub fn local(ms: i64) -> chrono::DateTime<Local> {
    Local.timestamp_millis_opt(ms).earliest().unwrap_or_else(Local::now)
}

/// Local midnight of the day of `ms` (the first moment of the day where clocks skip midnight).
pub fn midnight(ms: i64) -> i64 {
    let day = local(ms).date_naive();
    (0..24)
        .find_map(|h| day.and_hms_opt(h, 0, 0).and_then(|t| Local.from_local_datetime(&t).earliest()))
        .map_or(ms, |t| t.timestamp_millis())
}

/// Month of an activity; old files have none (same rule as `normalizeActivitiesForImport`).
fn month_of(act: &Value) -> i64 {
    match num_of(act, "month") {
        Some(m) if m != 0.0 => m as i64,
        _ => ms_of(act, "lastPlayedAt").map_or(12, |t| i64::from(local(t).month())),
    }
}

fn year_month(act: &Value) -> (i64, i64) {
    (num_of(act, "year").unwrap_or(0.0) as i64, month_of(act))
}

fn platforms(act: &Value) -> Option<&Vec<Value>> {
    act.get("platforms").and_then(Value::as_array).filter(|p| !p.is_empty())
}

/// The newest non-empty platform list of the game's activities.
pub fn latest_platforms<'a>(acts: impl Iterator<Item = &'a Value>) -> Option<Vec<Value>> {
    let mut best: Option<((i64, i64), &Vec<Value>)> = None;
    for act in acts {
        if let Some(p) = platforms(act) {
            if best.is_none_or(|(k, _)| year_month(act) > k) {
                best = Some((year_month(act), p));
            }
        }
    }
    best.map(|(_, p)| p.clone())
}

/// `deriveGlobalStatus` of the site.
pub fn status(acts: &[&Value]) -> String {
    if acts.iter().any(|a| str_of(a, "status") == "DONE") {
        return "DONE".into();
    }
    // Like the site's stable sort: the first of the newest month.
    let latest = acts.iter().rev().max_by_key(|a| year_month(a));
    match latest.map(|a| str_of(a, "status")) {
        Some(s @ ("PLANS" | "PLAYING" | "DROPPED")) => s.into(),
        _ => "PLANS".into(),
    }
}

fn set_max(obj: &mut Map<String, Value>, key: &str, ms: i64) {
    if obj.get(key).and_then(Value::as_f64).is_none_or(|old| old < ms as f64) {
        obj.insert(key.into(), json!(ms));
    }
}

fn has(lib: &Value, key: &str, id: &str) -> bool {
    list(lib, key).iter().any(|x| str_of(x, "id") == id)
}

/// Is the change already in this file?
pub fn contains(lib: &Value, op: &Op) -> bool {
    match &op.change {
        Change::AddSession { .. } => has(lib, "sessions", op.id()),
        Change::AddGame { .. } => has(lib, "games", op.id()),
    }
}

/// Puts one change into a file, exactly as `writeGameSession` of the site does. Safe to repeat.
pub fn apply(lib: &mut Value, op: &Op) {
    if contains(lib, op) {
        return;
    }
    match &op.change {
        Change::AddGame { game } => list_mut(lib, "games").push(game.clone()),
        Change::AddSession { session_id, game_id, started_at, ended_at, game } => {
            let (end, hours) = (*ended_at, (*ended_at - *started_at).max(0) as f64 / HOUR_MS);
            if !has(lib, "games", game_id) {
                if !op.restore {
                    return; // the game was deleted: see reconcile()
                }
                list_mut(lib, "games").push(game.clone());
            }
            let default_platform = lib
                .get("settings")
                .and_then(|s| s.get("defaultPlatform"))
                .and_then(Value::as_str)
                .unwrap_or("PC")
                .to_string();

            let games = list_mut(lib, "games");
            let Some(g) = games.iter_mut().find(|g| str_of(g, "id") == game_id).and_then(Value::as_object_mut) else { return };
            let changed_at = g.get("updatedAt").and_then(Value::as_f64).unwrap_or(0.0);
            let total = g.get("totalPlaytimeDecimal").and_then(Value::as_f64).unwrap_or(0.0);
            g.insert("totalPlaytimeDecimal".into(), json!(total + hours));
            if g.get("firstLaunchAt").and_then(Value::as_f64).is_none() {
                g.insert("firstLaunchAt".into(), json!(end));
            }
            set_max(g, "lastPlayedAt", end);
            set_max(g, "updatedAt", end);

            list_mut(lib, "sessions").push(json!({
                "id": session_id,
                "gameId": game_id,
                "date": midnight(end),
                "savedAt": end,
                "durationDecimal": hours,
            }));

            let when = local(end);
            let month = (i64::from(when.year()), i64::from(when.month()));
            let acts = list_mut(lib, "activities");
            let platforms_for = latest_platforms(acts.iter().filter(|a| str_of(a, "gameId") == game_id))
                .unwrap_or_else(|| vec![json!(default_platform)]);
            let act = acts.iter_mut().find(|a| str_of(a, "gameId") == game_id && year_month(a) == month);
            match act.and_then(Value::as_object_mut) {
                Some(act) => {
                    // Finished or dropped on the site after this session ended: that stays.
                    let status = act.get("status").and_then(Value::as_str);
                    if !(matches!(status, Some("DONE" | "DROPPED")) && changed_at > end as f64) {
                        act.insert("status".into(), json!("PLAYING"));
                    }
                    set_max(act, "lastPlayedAt", end);
                    if act.get("platforms").and_then(Value::as_array).is_none_or(Vec::is_empty) {
                        act.insert("platforms".into(), Value::Array(platforms_for));
                    }
                }
                None => acts.push(json!({
                    "id": uuid::Uuid::new_v4().to_string(),
                    "gameId": game_id,
                    "year": month.0,
                    "month": month.1,
                    "status": "PLAYING",
                    "platforms": platforms_for,
                    "lastPlayedAt": end,
                })),
            }
        }
    }
}

/// Compares the operations with a new library. `from_drive`: the library is the file on Drive, so what is
/// in it counts as sent and what was sent but is not there has gone missing (overwritten or deleted).
pub fn reconcile(lib: Option<&Value>, ops: &mut [Op], from_drive: bool, now: i64) {
    let empty = Value::Null;
    let lib = lib.unwrap_or(&empty);
    let mut games: HashSet<String> = list(lib, "games").iter().map(|g| str_of(g, "id").to_string()).collect();
    for op in ops {
        if from_drive && contains(lib, op) {
            op.sent_at.get_or_insert(now);
            (op.missing, op.restore) = (false, false);
        } else if op.sent_at.is_some() {
            // An imported file is not the site's: it says nothing about what was sent.
            op.missing |= from_drive;
        } else if let Change::AddSession { game_id, .. } = &op.change {
            op.missing = !op.restore && !games.contains(game_id.as_str());
        }
        if let (true, Change::AddGame { game }) = (op.pending(), &op.change) {
            games.insert(str_of(game, "id").to_string());
        }
    }
}
