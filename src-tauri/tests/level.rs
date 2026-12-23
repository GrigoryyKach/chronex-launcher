//! The level: the formula and what there is to congratulate on.

mod common;

use chronex_launcher_lib::engine::Engine;
use chronex_launcher_lib::level::{self, Celebrate, Level};
use common::{Fake, Tmp};
use serde_json::{json, Value};

const HOUR: i64 = 3_600_000;
const NOW: i64 = 1_794_312_000_000;

#[test]
fn an_hour_in_a_long_session_is_worth_more_and_a_forgotten_timer_is_capped() {
    assert_eq!([1.0, 2.0, 4.0, 12.0, 100.0].map(level::raw), [900, 2000, 4800, 14400, 14400]);
    assert_eq!([0.0, -3.0, f64::NAN].map(level::raw), [0, 0, 0]);
}

#[test]
fn levels_cost_more_as_they_grow() {
    assert_eq!(level::of(0), Level { level: 1, xp: 0 });
    assert_eq!(level::of(999), Level { level: 1, xp: 999 });
    assert_eq!(level::of(1000), Level { level: 2, xp: 0 });
    assert_eq!(level::of(1000 + 779), Level { level: 2, xp: 500 });
    // With 2-hour sessions: how many hours each of these levels takes.
    let hours = |target| (1..).find(|n| level::of(n * level::raw(2.0)).level >= target).unwrap() * 2;
    assert_eq!([10, 25, 50, 100, 150].map(hours), [32, 210, 982, 5158, 14402]);
    // Each level costs more than the one before, and the step itself grows.
    let points_to = |target| {
        let (mut low, mut high) = (0u64, 1 << 40);
        while low < high {
            let mid = (low + high) / 2;
            if level::of(mid).level >= target { high = mid } else { low = mid + 1 }
        }
        low
    };
    let costs: Vec<u64> = (1..300).map(|l| points_to(l + 1) - points_to(l)).collect();
    assert!(costs.windows(3).all(|c| c[1] > c[0] && c[2] - c[1] > c[1] - c[0]));
}

#[test]
fn eleven_thousand_hours_stay_within_level_150() {
    for total in [11_000u64, 11_999] {
        for length in [1u64, 2, 4, 12] {
            let points = total / length * level::raw(length as f64) + level::raw((total % length) as f64);
            let reached = level::of(points).level;
            assert!((129..=149).contains(&reached), "{total} h by {length} h: level {reached}");
        }
    }
}

#[test]
fn a_session_gives_the_experience_of_the_levels_it_passes() {
    assert_eq!(level::gain(0, 900), 900);
    assert_eq!(level::gain(0, 1000 + 1557), 2000); // the whole of levels 1 and 2
    assert_eq!(level::gain(1000, 1557), 1000);
    assert!(level::gain(981_000, 900) < 25);
    assert_eq!(level::gain(500, 0), 0);
}

fn library(hours: &[f64]) -> Value {
    let sessions: Vec<Value> = hours.iter().enumerate().map(|(i, h)| json!({ "id": format!("s{i}"), "gameId": "g1", "date": 0, "durationDecimal": h })).collect();
    json!({ "games": [{ "id": "g1", "title": "Hades", "totalPlaytimeDecimal": 0, "createdAt": 1, "updatedAt": 1 }], "activities": [], "sessions": sessions, "version": 3 })
}

#[test]
fn the_order_of_the_sessions_does_not_matter() {
    let mut hours: Vec<f64> = (0..200).map(|i| 0.1 + f64::from(i % 37) / 7.0).collect();
    let forward = level::sessions(&library(&hours));
    hours.reverse();
    assert_eq!(level::sessions(&library(&hours)), forward);
    assert_eq!(forward.1, 200);
}

struct Rig {
    tmp: Tmp,
    fake: Fake,
    engine: Engine,
}

impl Rig {
    fn new() -> Rig {
        let (tmp, fake) = (Tmp::new(), Fake::at(NOW));
        let engine = common::engine(tmp.path(), &fake);
        Rig { tmp, fake, engine }
    }
    fn level(&mut self) -> level::LevelView {
        let merged = self.engine.merged();
        self.engine.level(&merged)
    }
    fn celebrate(&mut self) -> Option<Celebrate> {
        self.level().celebrate
    }
    fn restart(&mut self) {
        self.engine = common::engine(self.tmp.path(), &self.fake);
    }
    fn play(&mut self, hours: i64) -> u64 {
        self.engine.start_timer("g1").unwrap();
        self.fake.advance(hours * HOUR);
        self.engine.stop_timer().unwrap().unwrap().params["xp"].as_u64().unwrap()
    }
    fn stored(&self) -> bool {
        self.tmp.path().join("level.json").exists()
    }
}

#[test]
fn an_empty_library_has_nothing_to_show_or_remember() {
    let mut rig = Rig::new();
    let view = rig.level();
    assert_eq!((view.level, view.xp, view.need, view.sessions, view.celebrate), (1, 0, 1000, 0, None));
    rig.engine.import(&library(&[]).to_string()).unwrap();
    assert_eq!(rig.celebrate(), None);
    assert!(!rig.stored());
}

#[test]
fn sessions_found_in_a_library_are_counted_once_and_later_levels_are_level_ups() {
    let mut rig = Rig::new();
    rig.engine.import(&library(&[4.0; 20]).to_string()).unwrap();
    let found = rig.level();
    assert_eq!(found.sessions, 20);
    let to = found.level;
    assert!(to > 5);
    assert_eq!(found.celebrate, Some(Celebrate { from: 1, to, counted: true }));
    rig.restart(); // closed before the window was
    assert_eq!(rig.celebrate(), Some(Celebrate { from: 1, to, counted: true }));
    rig.engine.level_seen();
    assert_eq!(rig.celebrate(), None);
    rig.restart();
    assert_eq!(rig.celebrate(), None);

    // Many levels at once are one event.
    for _ in 0..8 {
        rig.play(12);
    }
    let up = rig.level();
    assert!(up.level > to + 1);
    assert_eq!(up.celebrate, Some(Celebrate { from: to, to: up.level, counted: false }));
    rig.engine.level_seen();

    // Deleted sessions lower the level; winning it back is not news.
    let top = up.level;
    let ids: Vec<String> = rig.engine.game_sessions("g1").iter().filter(|s| s.hours > 11.0).map(|s| s.id.clone()).collect();
    for id in ids {
        rig.engine.delete_session(&id).unwrap();
    }
    assert_eq!((rig.level().level, rig.celebrate()), (to, None));
    rig.engine.level_seen();
    for _ in 0..8 {
        rig.play(12);
    }
    assert_eq!((rig.level().level, rig.celebrate()), (top, None));

    // A cleared launcher starts over.
    rig.engine.clear().unwrap();
    assert!(!rig.stored());
    assert_eq!(rig.celebrate(), None);
    rig.engine.import(&library(&[4.0; 20]).to_string()).unwrap();
    assert_eq!(rig.celebrate(), Some(Celebrate { from: 1, to, counted: true }));
}

#[test]
fn the_first_sessions_of_a_new_player_are_level_ups() {
    // Straight to level 2 with the very first one.
    let mut rig = Rig::new();
    rig.engine.import(&library(&[]).to_string()).unwrap();
    assert_eq!(rig.play(2), 1642);
    assert_eq!(rig.celebrate(), Some(Celebrate { from: 1, to: 2, counted: false }));

    // Level 1 first, the window never opened in between.
    let mut rig = Rig::new();
    rig.engine.import(&library(&[]).to_string()).unwrap();
    assert_eq!(rig.play(1), 900);
    assert_eq!(rig.celebrate(), None);
    rig.restart();
    rig.play(1);
    assert_eq!(rig.celebrate(), Some(Celebrate { from: 1, to: 2, counted: false }));

    // A little history of level 1 from a file is remembered quietly.
    let mut rig = Rig::new();
    rig.engine.import(&library(&[1.0]).to_string()).unwrap();
    assert_eq!(rig.celebrate(), None);
    rig.play(1);
    assert_eq!(rig.celebrate(), Some(Celebrate { from: 1, to: 2, counted: false }));
}

#[test]
fn only_timed_sessions_count_not_hours_entered_by_hand() {
    let by_hand = |total: u64, hours: &[f64]| {
        let mut file = library(hours);
        file["games"][0]["totalPlaytimeDecimal"] = json!(total);
        file.to_string()
    };
    let mut rig = Rig::new();
    rig.engine.import(&by_hand(11_000, &[])).unwrap();
    let view = rig.level();
    assert_eq!((view.level, view.xp, view.sessions, view.celebrate), (1, 0, 0, None));

    // The same hours plus a few sessions: the experience of the sessions and nothing else.
    rig.engine.import(&by_hand(11_006, &[2.0, 2.0, 2.0])).unwrap();
    let with = rig.level();
    assert_eq!((with.sessions, with.level, with.xp), (3, level::of(6000).level, level::of(6000).xp));

    // The hours of the game changed by hand (on the site): the level stays.
    rig.engine.import(&by_hand(99_000, &[2.0, 2.0, 2.0])).unwrap();
    let after = rig.level();
    assert_eq!((after.level, after.xp, after.sessions), (with.level, with.xp, 3));
}
