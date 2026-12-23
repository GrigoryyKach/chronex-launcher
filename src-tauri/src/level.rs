//! The level of the player: counted from the sessions of the library alone, written nowhere in it. The same
//! library gives the same level on every computer, and deleting a session takes its experience back.

use crate::library as lib;
use serde::Serialize;
use serde_json::Value;

/// Experience of one level.
pub const NEED: u64 = 1000;
/// A forgotten timer must not be worth dozens of levels.
const MAX_HOURS: f64 = 12.0;

/// Points of a session: an hour in a long session is worth more (up to half as much again from 4 hours).
pub fn raw(hours: f64) -> u64 {
    // `max` also turns NaN into nothing.
    let h = hours.max(0.0).min(MAX_HOURS);
    (800.0 * h * (1.0 + 0.5 * h.min(4.0) / 4.0)).round() as u64
}

/// Points that level `level` costs: each level more than the one before, and by more each time (thousands of
/// hours stay near level 150). At level L a point gives `NEED / cost(L)` of experience.
fn cost(level: u64) -> u64 {
    let n = level - 1;
    NEED + 550 * n + 15 * n * n / 2
}

/// The level and the points already in it. Depends on the sum of the points only, whatever their order.
fn place(mut points: u64) -> (u64, u64) {
    let mut level = 1;
    while points >= cost(level) {
        points -= cost(level);
        level += 1;
    }
    (level, points)
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Level {
    pub level: u64,
    /// Experience inside the level, below `NEED`.
    pub xp: u64,
}

pub fn of(points: u64) -> Level {
    let (level, rest) = place(points);
    Level { level, xp: rest * NEED / cost(level) }
}

/// Experience that `added` points give on top of `before`, across as many levels as they reach.
pub fn gain(before: u64, added: u64) -> u64 {
    let total = |points| {
        let (level, rest) = place(points);
        (level - 1) as f64 * NEED as f64 + rest as f64 * NEED as f64 / cost(level) as f64
    };
    (total(before + added) - total(before)).round() as u64
}

/// Points and number of the sessions of a library.
pub fn sessions(library: &Value) -> (u64, usize) {
    let list = lib::list(library, "sessions");
    (list.iter().map(|s| raw(lib::num_of(s, "durationDecimal").unwrap_or(0.0))).sum(), list.len())
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Celebrate {
    pub from: u64,
    pub to: u64,
    /// No level had been shown yet: the sessions were there already.
    pub counted: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct LevelView {
    pub level: u64,
    pub xp: u64,
    pub need: u64,
    pub sessions: usize,
    pub celebrate: Option<Celebrate>,
}
