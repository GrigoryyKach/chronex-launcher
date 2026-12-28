//! The backup file of the site (`chronex-backup.json`) as a `serde_json::Value`, and the launcher's own
//! changes as operations on top of it. Nothing the launcher does not know about is dropped or reordered.

use chrono::{Datelike, Local, TimeZone};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashSet};

/// The newest backup version this build understands.
pub const BACKUP_VERSION: f64 = 3.0;
const HOUR_MS: f64 = 3_600_000.0;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Change {
    #[serde(rename_all = "camelCase")]
    AddSession { session_id: String, game_id: String, started_at: i64, ended_at: i64, game: Value },
    /// `activity`: the month of a game imported from Steam, which arrives together with it.
    AddGame {
        game: Value,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        activity: Option<Value>,
    },
    /// A game that Steam knows otherwise. `changes` as in `EditGame`; `status` goes into the month
    /// (`year`, `month`), which had `from` when the user chose.
    #[serde(rename_all = "camelCase")]
    SteamUpdate {
        game_id: String,
        at: i64,
        id: String,
        changes: BTreeMap<String, Delta>,
        last_played_at: Option<i64>,
        year: i64,
        month: i64,
        status: String,
        from: Option<String>,
    },
    /// One entry of the site's `blocklist`, added or removed.
    Blocklist { appid: u64, name: String, blocked: bool, at: i64, id: String },
    /// Fields of a game changed here, each with the value it had when the user changed it.
    #[serde(rename_all = "camelCase")]
    EditGame {
        game_id: String,
        at: i64,
        id: String,
        changes: BTreeMap<String, Delta>,
        /// Activities the editor changed, added or removed: removed first, added last.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        activities: Vec<Row>,
    },
    /// `setSessionNote` of the site; an empty `to` removes the note.
    #[serde(rename_all = "camelCase")]
    SetNote { session_id: String, game_id: String, from: Option<String>, to: String, at: i64, id: String },
    /// `from`: the status of the month of `at` when the user chose, if that month had one.
    #[serde(rename_all = "camelCase")]
    SetStatus { game_id: String, status: String, from: Option<String>, at: i64, id: String },
    /// One of `SETTINGS`, a field of the file's `settings`. `from`: what was there when the user chose
    /// (null: nothing). Journals written when the currency was the only one name neither.
    #[serde(alias = "setCurrency")]
    SetSetting {
        #[serde(default = "currency_key")]
        key: String,
        from: Value,
        to: String,
        at: i64,
        id: String,
    },
    /// `deleteGameSession` of the site.
    #[serde(rename_all = "camelCase")]
    DeleteSession { session_id: String, game_id: String, at: i64, id: String },
    /// A game with its activities and sessions. `session_ids`: the sessions the user knew of; a file with
    /// any other session of the game keeps the game.
    #[serde(rename_all = "camelCase")]
    DeleteGame {
        game_id: String,
        title: String,
        at: i64,
        id: String,
        session_ids: Vec<String>,
        /// The operations of the game that the deletion took out of the journal: back if the game stays.
        #[serde(default)]
        removed: Vec<Removed>,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Removed {
    /// Where in the journal it was.
    pub at: usize,
    pub op: Op,
}

/// One activity as the editor found it (`from`, None: a new one) and as the user left it (`to`, None: removed).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Row {
    pub id: String,
    pub from: Option<Value>,
    pub to: Option<Value>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Delta {
    pub from: Value,
    pub to: Value,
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

    /// The session id, the game id of an added game, or the id of an edit or deletion.
    pub fn id(&self) -> &str {
        match &self.change {
            Change::AddSession { session_id, .. } => session_id,
            Change::AddGame { game, .. } => str_of(game, "id"),
            Change::SteamUpdate { id, .. } | Change::Blocklist { id, .. } | Change::EditGame { id, .. } | Change::SetStatus { id, .. } | Change::SetSetting { id, .. } | Change::DeleteSession { id, .. } | Change::DeleteGame { id, .. } | Change::SetNote { id, .. } => id,
        }
    }

    /// The game the change is about.
    pub fn game_id(&self) -> &str {
        match &self.change {
            Change::AddSession { game_id, .. }
            | Change::EditGame { game_id, .. }
            | Change::SteamUpdate { game_id, .. }
            | Change::SetStatus { game_id, .. }
            | Change::DeleteSession { game_id, .. }
            | Change::DeleteGame { game_id, .. }
            | Change::SetNote { game_id, .. } => game_id,
            Change::AddGame { game, .. } => str_of(game, "id"),
            Change::SetSetting { .. } | Change::Blocklist { .. } => "",
        }
    }

    /// An edit or a deletion: it cannot be recognized in a file, and is forgotten once sent.
    pub fn is_edit(&self) -> bool {
        !matches!(self.change, Change::AddSession { .. } | Change::AddGame { .. })
    }

    pub fn pending(&self) -> bool {
        self.sent_at.is_none() && !self.missing
    }
}

/// The settings of the site that are changed here too, each with its values; the first stands for a
/// missing or unknown one.
pub const SETTINGS: [(&str, &[&str]); 2] = [("currency", &["USD", "UAH", "EUR"]), ("timeFormat", &["decimal", "hm"])];

fn currency_key() -> String {
    "currency".into()
}

pub fn values_of(key: &str) -> Option<&'static [&'static str]> {
    SETTINGS.iter().find(|s| s.0 == key).map(|s| s.1)
}

/// The value in use for what a file says.
pub fn known_value(key: &str, raw: Option<&str>) -> &'static str {
    let values = values_of(key).unwrap_or(&[""]);
    values.iter().copied().find(|v| raw == Some(*v)).unwrap_or(values[0])
}

pub fn raw_setting(lib: &Value, key: &str) -> Value {
    lib.get("settings").and_then(|s| s.get(key)).cloned().unwrap_or(Value::Null)
}

pub fn setting(lib: &Value, key: &str) -> &'static str {
    known_value(key, raw_setting(lib, key).as_str())
}

/// Written where the file still has the old value, or where the file was saved before the change: a later
/// choice on the site stays. Only this one field is touched.
fn set_setting(lib: &mut Value, key: &str, from: &Value, to: &str, at: i64) -> bool {
    let now = raw_setting(lib, key);
    if now.as_str() == Some(to) || (now != *from && lib.get("exportedAt").and_then(Value::as_f64).is_some_and(|t| t > at as f64)) {
        return false;
    }
    let Some(file) = lib.as_object_mut() else { return false };
    let settings = file.entry("settings").or_insert(Value::Null);
    if settings.is_null() {
        *settings = json!({});
    }
    // Something that is not an object is not ours to replace.
    let Some(settings) = settings.as_object_mut() else { return false };
    settings.insert(key.into(), json!(to));
    true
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
    midnight_of(local(ms).date_naive())
}

pub fn midnight_of(day: chrono::NaiveDate) -> i64 {
    (0..24)
        .find_map(|h| day.and_hms_opt(h, 0, 0).and_then(|t| Local.from_local_datetime(&t).earliest()))
        .map_or_else(|| day.and_time(Default::default()).and_utc().timestamp_millis(), |t| t.timestamp_millis())
}

/// Month of an activity; old files have none (same rule as `normalizeActivitiesForImport`).
fn month_of(act: &Value) -> i64 {
    match num_of(act, "month") {
        Some(m) if m != 0.0 => m as i64,
        _ => ms_of(act, "lastPlayedAt").map_or(12, |t| i64::from(local(t).month())),
    }
}

pub fn year_month(act: &Value) -> (i64, i64) {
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
    match newest_status(acts) {
        s @ ("PLANS" | "PLAYING" | "DROPPED") => s.into(),
        _ => "PLANS".into(),
    }
}

/// Returns whether it changed.
fn set_max(obj: &mut Map<String, Value>, key: &str, ms: i64) -> bool {
    let later = obj.get(key).and_then(Value::as_f64).is_none_or(|old| old < ms as f64);
    if later {
        obj.insert(key.into(), json!(ms));
    }
    later
}

fn has(lib: &Value, key: &str, id: &str) -> bool {
    list(lib, key).iter().any(|x| str_of(x, "id") == id)
}

/// (year, month) of a moment, as activities name it.
pub fn month_at(ms: i64) -> (i64, i64) {
    let when = local(ms);
    (i64::from(when.year()), i64::from(when.month()))
}

/// The activity of the game in a month (the site takes the first one).
pub fn month_activity<'a>(lib: &'a Value, game_id: &str, month: (i64, i64)) -> Option<&'a Value> {
    list(lib, "activities").iter().find(|a| str_of(a, "gameId") == game_id && year_month(a) == month)
}

/// `platformsFor` of the site: the newest list of the game, else the default.
pub(crate) fn platforms_for(lib: &Value, game_id: &str) -> Vec<Value> {
    latest_platforms(list(lib, "activities").iter().filter(|a| str_of(a, "gameId") == game_id)).unwrap_or_else(|| {
        let default = lib.get("settings").and_then(|s| s.get("defaultPlatform")).and_then(Value::as_str);
        vec![json!(default.unwrap_or("PC"))]
    })
}

fn game_mut<'a>(lib: &'a mut Value, id: &str) -> Option<&'a mut Map<String, Value>> {
    list_mut(lib, "games").iter_mut().find(|g| str_of(g, "id") == id).and_then(Value::as_object_mut)
}

/// Equal values; 7 and 7.0 are the same number.
fn same(a: &Value, b: &Value) -> bool {
    a == b || a.as_f64().is_some_and(|x| b.as_f64() == Some(x))
}

/// A field is written where the file still has the old value, or where the file is older than the change.
fn edit_game(lib: &mut Value, game_id: &str, at: i64, changes: &BTreeMap<String, Delta>, activities: &[Row]) -> bool {
    let Some(g) = game_mut(lib, game_id) else { return false };
    let site_is_newer = g.get("updatedAt").and_then(Value::as_f64).is_some_and(|t| t > at as f64);
    let mut changed = false;
    for (key, delta) in changes {
        changed |= write(g, key, &delta.from, &delta.to, site_is_newer);
    }
    changed |= edit_activities(lib, game_id, activities, site_is_newer);
    if changed {
        if let Some(g) = game_mut(lib, game_id) {
            set_max(g, "updatedAt", at);
        }
    }
    changed
}

/// One field by the rule above; null is no field.
fn write(obj: &mut Map<String, Value>, key: &str, from: &Value, to: &Value, site_is_newer: bool) -> bool {
    let now = obj.get(key).unwrap_or(&Value::Null);
    if same(now, to) || (site_is_newer && !same(now, from)) {
        return false;
    }
    if to.is_null() {
        obj.shift_remove(key); // `remove` would reorder the other fields
    } else {
        obj.insert(key.into(), to.clone());
    }
    true
}

const ACTIVITY_FIELDS: [&str; 6] = ["year", "month", "status", "platforms", "lastPlayedAt", "hasPlatinum"];

/// Rows are found by id, else by the month they were in (the month may have got another record meanwhile).
/// A removed row is never brought back by a change of it, and a month never gets a second record.
fn edit_activities(lib: &mut Value, game_id: &str, rows: &[Row], site_is_newer: bool) -> bool {
    if rows.is_empty() {
        return false;
    }
    let touched: HashSet<&str> = rows.iter().map(|r| r.id.as_str()).collect();
    let null = Value::Null;
    let mut changed = false;
    for row in rows {
        let acts = list_mut(lib, "activities");
        let ours = |a: &Value| str_of(a, "gameId") == game_id;
        let month = row.from.as_ref().or(row.to.as_ref()).map(year_month);
        let found = acts
            .iter()
            .position(|a| ours(a) && str_of(a, "id") == row.id)
            .or_else(|| acts.iter().position(|a| ours(a) && !touched.contains(str_of(a, "id")) && Some(year_month(a)) == month));
        match (&row.from, &row.to, found) {
            (Some(from), None, Some(i)) => {
                let edited = ACTIVITY_FIELDS.iter().any(|k| !same(acts[i].get(k).unwrap_or(&null), from.get(k).unwrap_or(&null)));
                if !(site_is_newer && edited) {
                    acts.remove(i);
                    changed = true;
                }
            }
            (None, Some(to), None) => {
                acts.push(to.clone());
                changed = true;
            }
            (from, Some(to), Some(i)) => {
                let value = |v: Option<&Value>, k: &str| v.and_then(|v| v.get(k)).cloned().unwrap_or(Value::Null);
                // Moved onto a month that has a record of its own: it stays where it was.
                let mut moved = acts[i].clone();
                for k in ["year", "month"] {
                    moved[k] = value(Some(to), k);
                }
                let taken = from.is_some() && year_month(&moved) != year_month(&acts[i])
                    && acts.iter().any(|a| ours(a) && !touched.contains(str_of(a, "id")) && year_month(a) == year_month(&moved));
                let Some(act) = acts[i].as_object_mut() else { continue };
                for k in ACTIVITY_FIELDS {
                    let (before, after) = (value(from.as_ref(), k), value(Some(to), k));
                    // A new row whose month is there already: its "nothing" takes nothing away.
                    let nothing = from.is_none() && (after == Value::Bool(false) || after.as_array().is_some_and(Vec::is_empty));
                    if nothing || same(&before, &after) || (taken && matches!(k, "year" | "month")) {
                        continue;
                    }
                    changed |= write(act, k, &before, &after, site_is_newer);
                }
            }
            _ => {} // gone already
        }
    }
    changed
}

fn set_note(lib: &mut Value, session_id: &str, from: Option<&str>, to: &str, at: i64) -> bool {
    let game_id = list(lib, "sessions").iter().find(|s| str_of(s, "id") == session_id).map(|s| str_of(s, "gameId").to_string());
    let Some(game_id) = game_id else { return false };
    let site_is_newer = game_mut(lib, &game_id).and_then(|g| g.get("updatedAt").and_then(Value::as_f64)).is_some_and(|t| t > at as f64);
    let note = |v: Option<&str>| v.filter(|v| !v.is_empty()).map_or(Value::Null, |v| json!(v));
    let Some(session) = list_mut(lib, "sessions").iter_mut().find(|s| str_of(s, "id") == session_id).and_then(Value::as_object_mut) else { return false };
    write(session, "note", &note(from), &note(Some(to)), site_is_newer)
}

/// Is there a Done month before this one?
fn done_before_month(lib: &Value, game_id: &str, month: (i64, i64)) -> bool {
    list(lib, "activities").iter().any(|a| str_of(a, "gameId") == game_id && str_of(a, "status") == "DONE" && year_month(a) < month)
}

/// The status of the newest month, the first of them as in the site's stable sort.
pub fn newest_status<'a>(acts: &[&'a Value]) -> &'a str {
    acts.iter().rev().max_by_key(|a| year_month(a)).map_or("", |a| str_of(a, "status"))
}

/// `finishGame` of the site for Done and Dropped, dated `at`; Plans and Playing change the month the same way.
/// `id`: of a new month, the same on every replay so that the editor can name it.
fn set_status(lib: &mut Value, id: &str, game_id: &str, status: &str, from: Option<&str>, at: i64) -> bool {
    let month = month_at(at);
    let current = month_activity(lib, game_id, month).map(|a| str_of(a, "status").to_string());
    let current = current.as_deref();
    let platforms_for = platforms_for(lib, game_id);
    let again = done_before_month(lib, game_id, month);
    let Some(game) = game_mut(lib, game_id) else { return false };
    let site_is_newer = game.get("updatedAt").and_then(Value::as_f64).is_some_and(|t| t > at as f64);
    if site_is_newer && current != from && current != Some(status) {
        return false; // the status of this month was chosen on the site later
    }

    let finished = game.get("finishDateAt").and_then(Value::as_f64).filter(|t| *t != 0.0);
    let date = midnight(at);
    let mut changed = false;
    let mut said_again = false;
    // The date is that of the first time: playing again never makes one up.
    if status == "DONE" && finished.map_or(!again, |t| (date as f64) < t) {
        game.insert("finishDateAt".into(), json!(date));
        changed = true;
    }
    // Done taken back within its month: so is the date it gave.
    if matches!(status, "PLANS" | "PLAYING") && current == Some("DONE") && finished.is_some_and(|t| month_at(t as i64) == month) {
        game.shift_remove("finishDateAt");
        changed = true;
    }

    let acts = list_mut(lib, "activities");
    match acts.iter_mut().find(|a| str_of(a, "gameId") == game_id && year_month(a) == month).and_then(Value::as_object_mut) {
        Some(act) => {
            if current != Some(status) {
                act.insert("status".into(), json!(status));
                if act.get("platforms").and_then(Value::as_array).is_none_or(Vec::is_empty) {
                    act.insert("platforms".into(), Value::Array(platforms_for));
                }
                changed = true;
            }
            // Chosen again while a session ran: the date of the choice is what makes it outlast the session.
            said_again = from == Some(status) && current == Some(status);
        }
        None => {
            acts.push(json!({
                "id": id,
                "gameId": game_id,
                "year": month.0,
                "month": month.1,
                "status": status,
                "platforms": platforms_for,
            }));
            changed = true;
        }
    }
    if changed || said_again {
        if let Some(game) = game_mut(lib, game_id) {
            changed |= set_max(game, "updatedAt", at);
        }
    }
    changed
}

/// `handleImport` of the site for a game that is in the library: the figures, and the status of one month.
#[allow(clippy::too_many_arguments)]
fn steam_update(lib: &mut Value, op_id: &str, game_id: &str, at: i64, changes: &BTreeMap<String, Delta>, last_played_at: Option<i64>, month: (i64, i64), status: &str, from: Option<&str>) -> bool {
    let current = month_activity(lib, game_id, month).map(|a| str_of(a, "status").to_string());
    let Some(game) = game_mut(lib, game_id) else { return false };
    let site_is_newer = game.get("updatedAt").and_then(Value::as_f64).is_some_and(|t| t > at as f64);
    let played = last_played_at.is_some_and(|t| set_max(game, "lastPlayedAt", t));
    let mut changed = edit_game(lib, game_id, at, changes, &[]) || played;
    let status_stays = current.as_deref() == Some(status) || (site_is_newer && current.as_deref() != from);
    if !status_stays {
        let acts = list_mut(lib, "activities");
        match acts.iter_mut().find(|a| str_of(a, "gameId") == game_id && year_month(a) == month).and_then(Value::as_object_mut) {
            Some(act) => _ = act.insert("status".into(), json!(status)),
            None => acts.push(activity(op_id, game_id, month, status, last_played_at)),
        }
        changed = true;
    }
    if changed {
        if let Some(game) = game_mut(lib, game_id) {
            set_max(game, "updatedAt", at);
        }
    }
    changed
}

/// A month as the Steam import of the site writes it.
pub fn activity(id: &str, game_id: &str, month: (i64, i64), status: &str, last_played_at: Option<i64>) -> Value {
    let mut act = json!({ "id": id, "gameId": game_id, "year": month.0, "month": month.1, "status": status, "platforms": ["PC"] });
    if let Some(t) = last_played_at {
        act["lastPlayedAt"] = json!(t);
    }
    act
}

pub fn appid_of(entry: &Value) -> Option<u64> {
    num_of(entry, "appid").map(|n| n as u64)
}

fn set_blocked(lib: &mut Value, appid: u64, name: &str, blocked: bool) -> bool {
    if blocked == list(lib, "blocklist").iter().any(|b| appid_of(b) == Some(appid)) {
        return false;
    }
    let entries = list_mut(lib, "blocklist");
    if blocked {
        entries.push(json!({ "appid": appid, "name": name }));
    } else {
        entries.retain(|b| appid_of(b) != Some(appid));
    }
    true
}

/// Takes back the unsent deletions of games that `keep` picks, with the operations each had taken out.
/// Returns their titles.
pub fn restore_games(ops: &mut Vec<Op>, keep: impl Fn(&str, &[String]) -> bool) -> Vec<String> {
    let mut titles = Vec::new();
    let kept = |op: &Op| matches!(&op.change, Change::DeleteGame { game_id, session_ids, .. } if op.pending() && keep(game_id, session_ids));
    while let Some(pos) = ops.iter().position(&kept) {
        let Change::DeleteGame { title, removed, .. } = ops.remove(pos).change else { unreachable!() };
        for (n, r) in removed.into_iter().enumerate() {
            ops.insert(r.at.min(pos + n), r.op);
        }
        titles.push(title);
    }
    titles
}

/// Is the change already in this file?
pub fn contains(lib: &Value, op: &Op) -> bool {
    match &op.change {
        Change::AddSession { .. } => has(lib, "sessions", op.id()),
        Change::AddGame { .. } => has(lib, "games", op.id()),
        _ => false,
    }
}

/// Has the file a session of the game that is not in `known`: was it played somewhere else meanwhile?
pub fn has_new_session(lib: &Value, game_id: &str, known: &[String]) -> bool {
    has(lib, "games", game_id)
        && list(lib, "sessions").iter().any(|s| str_of(s, "gameId") == game_id && !known.iter().any(|id| id == str_of(s, "id")))
}

fn delete_session(lib: &mut Value, session_id: &str, game_id: &str, at: i64) -> bool {
    let Some(session) = list(lib, "sessions").iter().find(|s| str_of(s, "id") == session_id) else { return false };
    let hours = num_of(session, "durationDecimal").unwrap_or(0.0);
    list_mut(lib, "sessions").retain(|s| str_of(s, "id") != session_id);
    let last = list(lib, "sessions")
        .iter()
        .filter(|s| str_of(s, "gameId") == game_id)
        .filter_map(|s| ms_of(s, "savedAt").or_else(|| ms_of(s, "date")))
        .max();
    let Some(game) = game_mut(lib, game_id) else { return true };
    let total = game.get("totalPlaytimeDecimal").and_then(Value::as_f64).unwrap_or(0.0);
    game.insert("totalPlaytimeDecimal".into(), json!((total - hours).max(0.0)));
    match last {
        Some(last) => _ = game.insert("lastPlayedAt".into(), json!(last)),
        None => _ = game.shift_remove("lastPlayedAt"),
    }
    set_max(game, "updatedAt", at);
    true
}

/// Puts one change into a file, exactly as `writeGameSession` of the site does. Safe to repeat.
/// Returns whether the file changed.
pub fn apply(lib: &mut Value, op: &Op) -> bool {
    if contains(lib, op) {
        return false;
    }
    match &op.change {
        Change::AddGame { game, activity } => {
            // Imported from Steam, and the site has added the same game since.
            let steam = str_of(game, "steamAppId");
            if activity.is_some() && !steam.is_empty() && list(lib, "games").iter().any(|g| str_of(g, "steamAppId") == steam) {
                return false;
            }
            list_mut(lib, "games").push(game.clone());
            if let Some(activity) = activity {
                list_mut(lib, "activities").push(activity.clone());
            }
            true
        }
        Change::SteamUpdate { game_id, at, id, changes, last_played_at, year, month, status, from } => {
            steam_update(lib, id, game_id, *at, changes, *last_played_at, (*year, *month), status, from.as_deref())
        }
        Change::Blocklist { appid, name, blocked, .. } => set_blocked(lib, *appid, name, *blocked),
        Change::EditGame { game_id, at, changes, activities, .. } => edit_game(lib, game_id, *at, changes, activities),
        Change::SetNote { session_id, from, to, at, .. } => set_note(lib, session_id, from.as_deref(), to, *at),
        Change::SetStatus { game_id, status, from, at, id } => set_status(lib, id, game_id, status, from.as_deref(), *at),
        Change::SetSetting { key, from, to, at, .. } => set_setting(lib, key, from, to, *at),
        Change::DeleteSession { session_id, game_id, at, .. } => delete_session(lib, session_id, game_id, *at),
        Change::DeleteGame { game_id, session_ids, .. } => {
            let gone = has(lib, "games", game_id) && !has_new_session(lib, game_id, session_ids);
            if gone {
                list_mut(lib, "games").retain(|g| str_of(g, "id") != game_id);
                for key in ["activities", "sessions"] {
                    list_mut(lib, key).retain(|x| str_of(x, "gameId") != game_id);
                }
            }
            gone
        }
        Change::AddSession { session_id, game_id, started_at, ended_at, game } => {
            let (end, hours) = (*ended_at, (*ended_at - *started_at).max(0) as f64 / HOUR_MS);
            if !has(lib, "games", game_id) {
                if !op.restore {
                    return false; // the game was deleted: see reconcile()
                }
                list_mut(lib, "games").push(game.clone());
            }
            let games = list_mut(lib, "games");
            let Some(g) = games.iter_mut().find(|g| str_of(g, "id") == game_id).and_then(Value::as_object_mut) else { return false };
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

            let month = month_at(end);
            let platforms_for = platforms_for(lib, game_id);
            let acts = list_mut(lib, "activities");
            let act = acts.iter_mut().find(|a| str_of(a, "gameId") == game_id && year_month(a) == month);
            match act.and_then(Value::as_object_mut) {
                Some(act) => {
                    // Finished or dropped while the session ran, or on the site since: that stays.
                    let status = act.get("status").and_then(Value::as_str);
                    if !(matches!(status, Some("DONE" | "DROPPED")) && changed_at > *started_at as f64) {
                        act.insert("status".into(), json!("PLAYING"));
                    }
                    set_max(act, "lastPlayedAt", end);
                    if act.get("platforms").and_then(Value::as_array).is_none_or(Vec::is_empty) {
                        act.insert("platforms".into(), Value::Array(platforms_for));
                    }
                }
                None => acts.push(json!({
                    "id": session_id,
                    "gameId": game_id,
                    "year": month.0,
                    "month": month.1,
                    "status": "PLAYING",
                    "platforms": platforms_for,
                    "lastPlayedAt": end,
                })),
            }
            true
        }
    }
}

/// Compares the operations with a new library. `from_drive`: the library is the file on Drive, so what is
/// in it counts as sent and what was sent but is not there has gone missing (overwritten or deleted).
/// Edits of a game the site deleted are dropped.
pub fn reconcile(lib: Option<&Value>, ops: &mut Vec<Op>, from_drive: bool, now: i64) {
    let empty = Value::Null;
    let lib = lib.unwrap_or(&empty);
    let mut games: HashSet<String> = list(lib, "games").iter().map(|g| str_of(g, "id").to_string()).collect();
    let mut dropped = HashSet::new();
    for op in ops.iter_mut() {
        if from_drive && contains(lib, op) {
            op.sent_at.get_or_insert(now);
            (op.missing, op.restore) = (false, false);
        } else if op.sent_at.is_some() {
            // An imported file is not the site's: it says nothing about what was sent.
            op.missing |= from_drive;
        } else if let Change::AddSession { game_id, .. } = &op.change {
            op.missing = !op.restore && !games.contains(game_id.as_str());
            if op.restore {
                games.insert(game_id.clone());
            }
        } else if let Change::EditGame { game_id, .. } | Change::SetStatus { game_id, .. } | Change::SteamUpdate { game_id, .. } = &op.change {
            if from_drive && !games.contains(game_id.as_str()) {
                dropped.insert(op.id().to_string());
            }
        }
        if let (true, Change::AddGame { game, .. }) = (op.pending(), &op.change) {
            games.insert(str_of(game, "id").to_string());
        }
    }
    ops.retain(|op| !dropped.contains(op.id()));
}
