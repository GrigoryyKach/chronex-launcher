//! The copy installed by NIMVORO: the marker, the first language and the update command. Nothing is started.

mod common;

use chronex_launcher_lib::nimvoro;
use common::{engine, Fake, Tmp};
use serde_json::json;

fn marker(dir: &std::path::Path, text: &str) {
    std::fs::write(dir.join(".nimvoro.json"), text).unwrap();
}

#[test]
fn only_the_marker_of_this_program_counts() {
    let t = Tmp::new();
    assert!(nimvoro::marker(t.path()).is_none());
    marker(t.path(), r#"{"id":"chronex","language":"ru"}"#);
    assert!(nimvoro::marker(t.path()).is_none());
    marker(t.path(), "\u{feff}{\"id\":\"chronex-launcher\",\"language\":\"ru\"}");
    assert_eq!(nimvoro::marker(t.path()).unwrap()["language"], "ru");
}

#[test]
fn the_language_of_nimvoro_is_only_the_first_one() {
    let t = Tmp::new();
    let fake = Fake::at(1_000_000);
    let mut e = engine(t.path(), &fake);
    nimvoro::adopt_language(&mut e, t.path(), &json!({ "language": "de" }));
    assert_eq!(e.settings.language, "en");
    nimvoro::adopt_language(&mut e, t.path(), &json!({ "language": "uk" }));
    assert_eq!(engine(t.path(), &fake).settings.language, "uk"); // saved
    nimvoro::adopt_language(&mut e, t.path(), &json!({ "language": "ru" }));
    assert_eq!(e.settings.language, "uk");
}

#[test]
fn the_update_is_asked_of_the_recorded_launcher() {
    let t = Tmp::new();
    assert_eq!(nimvoro::launcher(t.path()), None);
    let dir = t.path().join("NIMVORO");
    std::fs::create_dir_all(&dir).unwrap();
    let exe = t.path().join("NIMVORO.exe");
    std::fs::write(dir.join("launcher.json"), json!({ "path": exe }).to_string()).unwrap();
    assert_eq!(nimvoro::launcher(t.path()), None); // recorded, but gone
    std::fs::write(&exe, "x").unwrap();
    assert_eq!(nimvoro::launcher(t.path()), Some(exe.clone()));
    let command = nimvoro::update_command(&exe);
    assert_eq!(command.get_program(), exe.as_os_str());
    assert_eq!(command.get_args().collect::<Vec<_>>(), ["--update", "chronex-launcher"]);
}
