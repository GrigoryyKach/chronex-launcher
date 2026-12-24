//! Time to beat as it is kept: the field `timeToBeat` of a game in the backup file, and the launcher's own
//! copy `beat.json`, because the game editor of the site drops the field. The newer of the two wins.

use crate::igdb::Times;
use crate::library as lib;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

const FIELD: &str = "timeToBeat";
/// "Nothing found" is asked again after this.
pub const AGAIN_MS: i64 = 30 * 24 * 3_600_000;

/// The field of the file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Beat {
    #[serde(flatten)]
    pub times: Times,
    #[serde(default)]
    pub manual: bool,
    #[serde(default)]
    pub updated_at: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// None: searched and nothing found, or taken away by hand (`manual`).
    pub data: Option<Times>,
    pub manual: bool,
    pub updated_at: i64,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Book {
    pub games: BTreeMap<String, Entry>,
    /// Something was found that the file on Drive does not have: worth an upload of its own.
    pub send: bool,
}

pub fn field(game: &Value) -> Option<Beat> {
    game.get(FIELD).and_then(|v| Beat::deserialize(v).ok())
}

impl Entry {
    /// What the field of `game` should become; None: it stays as it is.
    fn change(&self, game: &Value) -> Option<Option<Value>> {
        let there = field(game);
        if there.as_ref().is_some_and(|b| b.updated_at >= self.updated_at) {
            return None;
        }
        match &self.data {
            Some(times) => Some(serde_json::to_value(Beat { times: times.clone(), manual: self.manual, updated_at: self.updated_at }).ok()),
            None => there.map(|_| None),
        }
    }
}

impl Book {
    /// Puts the newer copies into the games of `library`.
    pub fn overlay(&self, library: &mut Value) {
        if self.games.is_empty() {
            return;
        }
        let Some(games) = library.get_mut("games").and_then(Value::as_array_mut) else { return };
        for game in games {
            let change = self.games.get(lib::str_of(game, "id")).and_then(|e| e.change(game));
            if let (Some(change), Some(object)) = (change, game.as_object_mut()) {
                match change {
                    Some(value) => _ = object.insert(FIELD.into(), value),
                    None => _ = object.shift_remove(FIELD),
                }
            }
        }
    }

    /// Takes over what the file knows better. Returns whether anything was taken.
    pub fn absorb(&mut self, library: &Value) -> bool {
        let mut taken = false;
        for game in lib::list(library, "games") {
            let Some(beat) = field(game) else { continue };
            let id = lib::str_of(game, "id");
            if self.games.get(id).is_none_or(|e| beat.updated_at > e.updated_at) {
                self.games.insert(id.into(), Entry { data: Some(beat.times), manual: beat.manual, updated_at: beat.updated_at });
                taken = true;
            }
        }
        taken
    }

    /// Has `library` less than the launcher knows?
    pub fn differs(&self, library: &Value) -> bool {
        lib::list(library, "games").iter().any(|g| self.games.get(lib::str_of(g, "id")).is_some_and(|e| e.change(g).is_some()))
    }

    /// Is the game to be searched? `all`: the user asked for every game without data.
    pub fn due(&self, id: &str, now: i64, all: bool) -> bool {
        match self.games.get(id) {
            None => true,
            Some(e) => e.data.is_none() && !e.manual && (all || now - e.updated_at >= AGAIN_MS),
        }
    }
}
