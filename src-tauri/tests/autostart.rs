//! "Start with the system". One test: it sets the data folder, which keeps it away from the real `Run`.

mod common;

use chronex_launcher_lib::autostart::{enabled, entry, in_tray, refresh, set};
use std::path::Path;

#[test]
fn the_tray_flag_and_the_entry_of_a_test_copy() {
    assert!(in_tray(["app.exe", "--tray"]));
    assert!(!in_tray(["app.exe"]) && !in_tray(["--tray"]) && !in_tray(["app.exe", "--trayx"]));
    #[cfg(windows)]
    assert_eq!(entry(Path::new(r"C:\Program Files\Chronex\chronex-launcher.exe")), "\"C:\\Program Files\\Chronex\\chronex-launcher.exe\" --tray");
    #[cfg(not(windows))]
    assert!(entry(Path::new("/opt/My Apps/100%")).contains("\nExec=\"/opt/My Apps/100%%\" --tray\n"));

    let tmp = common::Tmp::new();
    std::env::set_var("CHRONEX_LAUNCHER_DATA_DIR", tmp.path());
    set(false).unwrap();
    refresh(); // off stays off
    assert!(!enabled());
    set(true).unwrap();
    assert!(enabled());
    refresh();
    set(false).unwrap();
    assert!(!enabled());
    set(false).unwrap();
    // The private key goes with the test.
    #[cfg(windows)]
    for key in ["Software\\ChronexLauncher\\Test\\Run", "Software\\ChronexLauncher\\Test", "Software\\ChronexLauncher"] {
        let _ = std::process::Command::new("reg").args(["delete", &format!("HKCU\\{key}"), "/f"]).output();
    }
}
