//! Watches a launched game and reports when it is closed (port of `desktop/src/game-watch.js`).
//! `watch.json` also holds the running timer. Events are kept there until the session they stand for
//! is written, so a crash or a restart loses none.

use crate::data;
use crate::folder::Target;
use crate::procs::{self, Proc};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::LazyLock;

pub const POLL_MS: i64 = 1000; // are the known processes still there?
pub const FULL_MS: i64 = 3000; // the whole process list, for new ones
pub const APPEAR_MS: i64 = 3 * 60 * 1000; // the first process of the game
pub const GONE_MS: i64 = 2 * 1000; // no process left...
pub const HANDOVER_RUN_MS: i64 = 10 * 1000; // ...but an exe gone this fast may be restarting itself through Steam:
pub const GONE_SHORT_MS: i64 = 60 * 1000;
pub const LINGER_MS: i64 = 60 * 1000; // after "closed": a game that comes back gets a new timer
const SAVE_MS: i64 = 30 * 1000;

/// Processes that outlive the game and must not count as it.
static NOT_THE_GAME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(UnityCrashHandler(32|64)?|CrashReportClient|CrashReporter|crashpad_handler|EasyAntiCheat.*|BEService.*|BattlEye.*|steamerrorreporter(64)?)(\.exe)?$").unwrap()
});
static PROTON: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[A-Z]:/(common/[^/]+)/").unwrap());

/// Is this process the game (its exe, or anything inside its folder)?
pub fn matches(proc: &Proc, target: &Target, windows: bool) -> bool {
    if NOT_THE_GAME.is_match(&proc.name) {
        return false;
    }
    let norm = |s: &str| if windows { s.to_lowercase() } else { s.to_string() };
    // The system hid the path: the name of the bound exe is all there is.
    if proc.path.is_empty() {
        let sep: &[char] = if windows { &['/', '\\'] } else { &['/'] };
        return target.exe.as_deref().is_some_and(|exe| norm(&proc.name) == norm(exe.rsplit(sep).next().unwrap_or(exe)));
    }
    let file = norm(&proc.path);
    if target.exe.as_deref().is_some_and(|exe| file == norm(exe)) {
        return true;
    }
    let Some(dir) = target.dir.as_deref() else { return false };
    let dir_norm = norm(dir);
    let root = dir_norm.strip_suffix(['\\', '/']).unwrap_or(&dir_norm);
    if file.starts_with(&format!("{root}{}", if windows { '\\' } else { '/' })) {
        return true;
    }
    // Proton names a Steam library by a drive of its own ("S:/common/<Game>/..."): compare from "common".
    !windows && PROTON.captures(&proc.path).is_some_and(|c| dir.ends_with(&format!("/{}", &c[1])))
}

fn key(p: &Proc) -> String {
    format!("{}|{}", p.pid, if p.path.is_empty() { &p.name } else { &p.path })
}

pub trait Sys: Send {
    fn now(&self) -> i64;
    /// Milliseconds since boot.
    fn uptime(&self) -> i64;
    fn list(&self) -> Option<Vec<Proc>>;
    fn is_alive(&self, p: &Proc) -> bool;
    fn windows(&self) -> bool {
        cfg!(windows)
    }
}

pub struct System;
impl Sys for System {
    fn now(&self) -> i64 {
        data::now_ms()
    }
    fn uptime(&self) -> i64 {
        procs::uptime_ms()
    }
    fn list(&self) -> Option<Vec<Proc>> {
        procs::list()
    }
    fn is_alive(&self, p: &Proc) -> bool {
        procs::is_alive(p)
    }
}

/// The one timer of the launcher.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Timer {
    pub game_id: String,
    pub started_at: i64,
    /// Given at the start, so that writing the same session twice is harmless.
    pub session_id: String,
    /// The game as it was at the start: the session survives even if the library is replaced meanwhile.
    pub game: Value,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum Event {
    #[serde(rename_all = "camelCase")]
    Closed { game_id: String, started_at: i64, ended_at: i64 },
    #[serde(rename_all = "camelCase")]
    NotDetected { game_id: String, started_at: i64 },
    #[serde(rename_all = "camelCase")]
    Resumed { game_id: String, started_at: i64 },
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Watch {
    game_id: String,
    started_at: i64,
    target: Target,
    ignore: Vec<String>,
    alive: Vec<String>,
    first_seen_at: Option<i64>,
    seen_at: Option<i64>,
    #[serde(default)]
    handover: bool,
}

struct Prepared {
    game_id: String,
    target: Target,
    ignore: Vec<String>,
}

/// The game just closed: still looking at its folder.
struct After {
    game_id: String,
    started_at: i64,
    target: Target,
    ignore: Vec<String>,
    until: i64,
    since: Option<i64>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    timer: Option<Timer>,
    watch: Option<Watch>,
    events: Vec<Event>,
}

pub struct Watcher {
    file: PathBuf,
    sys: Box<dyn Sys>,
    pub timer: Option<Timer>,
    prepared: Option<Prepared>,
    watch: Option<Watch>,
    events: Vec<Event>,
    after: Option<After>,
    /// Processes of the game in the last full list.
    known: Vec<Proc>,
    scanned_at: i64,
    saved_at: i64,
}

impl Watcher {
    pub fn load(file: PathBuf, sys: Box<dyn Sys>) -> std::io::Result<Self> {
        let saved: Saved = data::read_json(&file)?.unwrap_or_default();
        Ok(Watcher {
            file,
            sys,
            timer: saved.timer,
            prepared: None,
            watch: saved.watch,
            events: saved.events,
            after: None,
            known: Vec::new(),
            scanned_at: 0,
            saved_at: 0,
        })
    }

    pub fn now(&self) -> i64 {
        self.sys.now()
    }

    pub fn save(&mut self) {
        self.saved_at = self.sys.now();
        let saved = serde_json::json!({ "timer": self.timer, "watch": self.watch, "events": self.events });
        // Disk full: keep watching.
        let _ = data::write_json(&self.file, &saved);
    }

    /// Is the running timer stopped by the watcher when its game closes?
    pub fn watching(&self) -> bool {
        matches!((&self.watch, &self.timer), (Some(w), Some(t)) if w.started_at == t.started_at)
    }

    /// Watching, but no process of the game has appeared yet.
    pub fn waiting(&self) -> bool {
        self.watching() && self.watch.as_ref().is_some_and(|w| w.first_seen_at.is_none())
    }

    pub fn lingering(&self) -> bool {
        self.after.is_some()
    }

    pub fn events(&self) -> Vec<Event> {
        self.events.clone()
    }

    pub fn clear_events(&mut self) {
        self.events.clear();
        self.save();
    }

    /// Right before the launch: remember what already runs in the game's folder.
    pub fn prepare(&mut self, game_id: &str, target: Option<Target>) {
        self.prepared = None;
        self.after = None;
        let Some(target) = target else { return };
        // The game's own exe running already means the game is open: that one is watched.
        let exe = target.exe.clone().map(|exe| Target { exe: Some(exe), ..Target::default() });
        let win = self.sys.windows();
        let ignore = self
            .sys
            .list()
            .unwrap_or_default()
            .iter()
            .filter(|p| matches(p, &target, win) && !exe.as_ref().is_some_and(|e| matches(p, e, win)))
            .map(key)
            .collect();
        self.prepared = Some(Prepared { game_id: game_id.to_string(), target, ignore });
    }

    /// The timer started: watch until the game closes.
    pub fn track(&mut self, game_id: &str, started_at: i64) -> bool {
        let Some(p) = self.prepared.take_if(|p| p.game_id == game_id) else { return false };
        self.watch = Some(Watch {
            game_id: p.game_id,
            started_at,
            target: p.target,
            ignore: p.ignore,
            alive: Vec::new(),
            first_seen_at: None,
            seen_at: None,
            handover: false,
        });
        self.known.clear();
        self.scanned_at = 0;
        self.save();
        true
    }

    /// The timer is now this one (None: none). Anything else is no longer watched.
    pub fn sync(&mut self, started_at: Option<i64>) {
        // A timer started meanwhile: the user has moved on, the closed game is not looked for.
        if started_at.is_some() && self.after.as_ref().is_some_and(|a| Some(a.started_at) != started_at) {
            self.after = None;
        }
        if self.watch.as_ref().is_some_and(|w| Some(w.started_at) != started_at) {
            self.watch = None;
        }
        self.save();
    }

    fn emit(&mut self, event: Event) {
        self.events.push(event);
        self.save();
    }

    /// The processes that are the game, from a full list.
    fn scan(&mut self, target: &Target, ignore: &[String]) -> Option<Vec<Proc>> {
        self.scanned_at = self.sys.now();
        let skip: HashSet<&String> = ignore.iter().collect();
        let win = self.sys.windows();
        Some(self.sys.list()?.into_iter().filter(|p| matches(p, target, win) && !skip.contains(&key(p))).collect())
    }

    /// A slow loader or a game restarting itself: it is back shortly after being reported closed.
    fn look_again(&mut self) {
        let Some(after) = self.after.take() else { return };
        if self.sys.now() - self.scanned_at < FULL_MS {
            self.after = Some(after);
            return;
        }
        let found = self.scan(&after.target, &after.ignore).unwrap_or_default();
        let t = self.sys.now();
        match after.since {
            // Seen twice: not a helper flashing by.
            Some(since) if !found.is_empty() => {
                let mut alive: Vec<String> = found.iter().map(key).collect();
                alive.sort();
                self.watch = Some(Watch {
                    game_id: after.game_id.clone(),
                    started_at: since,
                    target: after.target,
                    ignore: after.ignore,
                    alive,
                    first_seen_at: Some(since),
                    seen_at: Some(t),
                    handover: false,
                });
                self.known = found;
                self.emit(Event::Resumed { game_id: after.game_id, started_at: since });
            }
            _ if found.is_empty() && t >= after.until => {}
            _ => self.after = Some(After { since: (!found.is_empty()).then_some(t), ..after }),
        }
    }

    pub fn tick(&mut self) {
        let Some(mut w) = self.watch.clone() else { return self.look_again() };
        let t = self.sys.now();
        // Mostly only the processes already known are asked about; the full list is for when they are
        // gone, and now and then for new ones.
        let found = if t - self.scanned_at < FULL_MS && self.known.iter().any(|p| self.sys.is_alive(p)) {
            self.known.clone()
        } else {
            let found = match self.scan(&w.target, &w.ignore) {
                Some(found) => found,
                None if w.seen_at.is_some() => return, // one bad poll must not end a session
                None => Vec::new(), // never worked: ends as "not detected" instead of watching forever
            };
            self.known = found.clone();
            found
        };
        if !found.is_empty() {
            // Which processes are the game is what a restart goes by: write it as soon as it changes.
            let mut alive: Vec<String> = found.iter().map(key).collect();
            alive.sort();
            let changed = alive != w.alive;
            let first = w.first_seen_at.is_none();
            w.alive = alive;
            w.seen_at = Some(t);
            w.handover = false;
            w.first_seen_at.get_or_insert(t);
            self.watch = Some(w);
            if first || changed || t - self.saved_at >= SAVE_MS {
                self.save();
            }
        } else if let Some(seen) = w.seen_at {
            // A launch through a store (no exe of our own) is started by the store itself: no restart to wait for.
            let restarting = w.handover
                || (w.target.exe.is_some() && !w.target.store && seen - w.first_seen_at.unwrap_or(seen) < HANDOVER_RUN_MS);
            if t - seen >= if restarting { GONE_SHORT_MS } else { GONE_MS } {
                self.end(Event::Closed { game_id: w.game_id, started_at: w.started_at, ended_at: seen }, true);
            }
        } else if t - w.started_at >= APPEAR_MS {
            self.end(Event::NotDetected { game_id: w.game_id, started_at: w.started_at }, false);
        }
    }

    fn end(&mut self, event: Event, linger: bool) {
        if let Some(w) = self.watch.take() {
            if linger {
                self.after = Some(After {
                    game_id: w.game_id,
                    started_at: w.started_at,
                    target: w.target,
                    ignore: w.ignore,
                    until: self.sys.now() + LINGER_MS,
                    since: None,
                });
            }
        }
        self.known.clear();
        self.emit(event);
    }

    /// After a restart of the launcher the watch goes on only if it is still the same run of the game: one
    /// of the processes seen last is alive, or they were seen so recently that a loader may be handing over.
    /// Otherwise a copy opened by hand hours later would stretch yesterday's session over the night.
    pub fn resume(&mut self) {
        let Some(w) = self.watch.clone() else { return };
        let Some(seen) = w.seen_at else {
            if self.sys.now() - w.started_at >= APPEAR_MS {
                self.end(Event::NotDetected { game_id: w.game_id, started_at: w.started_at }, false);
            }
            return self.tick();
        };
        let age = self.sys.now() - seen;
        let rebooted = self.sys.uptime() < age; // process ids start over: a match would mean nothing
        let known: HashSet<&String> = w.alive.iter().collect();
        let win = self.sys.windows();
        let same = self.sys.list().unwrap_or_default().iter().any(|p| known.contains(&key(p)) && matches(p, &w.target, win));
        if rebooted || (!same && age >= GONE_SHORT_MS) {
            self.end(Event::Closed { game_id: w.game_id, started_at: w.started_at, ended_at: seen }, true);
        } else if !same {
            if let Some(watch) = &mut self.watch {
                watch.handover = true; // give the next process the longer wait
            }
        }
        self.tick();
    }
}
