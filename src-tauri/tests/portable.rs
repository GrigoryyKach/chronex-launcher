//! A copy that replaces its own program: the choice of the way, the swap and its way back, the signature.

mod common;

use chronex_launcher_lib::nimvoro;
use chronex_launcher_lib::portable::{self, Way};
use common::Tmp;
use std::fs;

#[test]
fn each_kind_of_copy_has_its_way() {
    // marked by NIMVORO, NIMVORO found, installed by setup, folder writable
    assert_eq!(portable::way(false, false, true, true), Way::Setup);
    assert_eq!(portable::way(false, false, true, false), Way::Setup); // a deb in /usr
    assert_eq!(portable::way(false, false, false, true), Way::InPlace); // unpacked by hand
    assert_eq!(portable::way(true, true, false, true), Way::Nimvoro);
    assert_eq!(portable::way(true, false, false, true), Way::InPlace); // NIMVORO is gone
    assert_eq!(portable::way(false, false, false, false), Way::Page);
    assert_eq!(portable::way(true, false, false, false), Way::Page);
}

#[test]
fn only_a_folder_that_takes_files_is_writable() {
    let t = Tmp::new();
    assert!(portable::writable(t.path()));
    assert_eq!(fs::read_dir(t.path()).unwrap().count(), 0);
    assert!(!portable::writable(&t.path().join("missing")));
}

#[test]
fn the_program_is_replaced_and_the_old_one_removed_later() {
    let t = Tmp::new();
    let exe = t.path().join("chronex-launcher.exe");
    fs::write(&exe, "old").unwrap();
    fs::write(t.path().join("keep.txt"), "mine").unwrap();
    portable::replace(&exe, b"new").unwrap();
    assert_eq!(fs::read_to_string(&exe).unwrap(), "new");
    assert_eq!(fs::read_to_string(t.path().join("chronex-launcher.exe.old")).unwrap(), "old");
    // a second update before the first .old was removed
    portable::replace(&exe, b"newer").unwrap();
    portable::clean_up(&exe);
    let mut names: Vec<_> = fs::read_dir(t.path()).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    names.sort();
    assert_eq!(names, ["chronex-launcher.exe", "keep.txt"]);
}

#[cfg(unix)]
#[test]
fn the_new_program_can_be_started() {
    use std::os::unix::fs::PermissionsExt;
    let t = Tmp::new();
    let exe = t.path().join("chronex-launcher");
    fs::write(&exe, "old").unwrap();
    portable::replace(&exe, b"new").unwrap();
    assert_eq!(fs::metadata(&exe).unwrap().permissions().mode() & 0o777, 0o755);
}

#[test]
fn a_failure_leaves_the_old_program() {
    let t = Tmp::new();
    let exe = t.path().join("chronex-launcher.exe");
    fs::write(&exe, "old").unwrap();
    // the second rename fails: the first one is undone
    assert!(portable::swap(&exe, &t.path().join("missing")).is_err());
    assert_eq!(fs::read_to_string(&exe).unwrap(), "old");
    // the new file cannot even be written
    fs::create_dir(t.path().join("chronex-launcher.exe.new")).unwrap();
    assert!(portable::replace(&exe, b"new").is_err());
    assert_eq!(fs::read_to_string(&exe).unwrap(), "old");
}

#[test]
fn the_marker_takes_the_new_version_and_keeps_the_rest() {
    let t = Tmp::new();
    nimvoro::set_version(Some(t.path()), "1.2.3"); // no marker, none is made
    assert!(!t.path().join(".nimvoro.json").exists());
    fs::write(t.path().join(".nimvoro.json"), r#"{"id":"chronex-launcher","version":"0.9.14","language":"uk","repo":"o/r"}"#).unwrap();
    nimvoro::set_version(Some(t.path()), "0.9.15");
    let marker = nimvoro::marker(t.path()).unwrap();
    assert_eq!((marker["version"].as_str(), marker["language"].as_str(), marker["repo"].as_str()), (Some("0.9.15"), Some("uk"), Some("o/r")));
}

/// A throwaway key made for this test; it signed `PROGRAM`.
#[cfg(desktop)]
mod signature {
    use std::io::{Read, Write};
    use tauri_plugin_updater::{Error, UpdaterExt};

    const PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDQxN0EwREJFM0YwRDhBRkMKUldUOGlnMC92ZzE2UWE2c0tLb2xlRk1VYVV0R3Jlbk1WaXpmbFZMWEQ2MldlTGNtNXpvRlJZRUYK";
    const SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUOGlnMC92ZzE2UVhKWlZKbXBqWEZEUEgwM3IzeGs5T1htRG1jYzNpbzl2Q3ZLQ3ZEbU5Ha2NUbEtVMk13WVdmbVpIYlZmN2FEWUtOV0x0YU8zVVgyN2FDc21yQTVBSmdrPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MjMzODU4CWZpbGU6cHJvZ3JhbQo4a1U0OVZBdjlsSnJhUFpRWmJ1M1g5R1JoWkRGdjlXZ1dISTR0VGx1ZEpDZ3R1STRFV2x3TXFxS1pDeTRma2FqZS8ydmJSWU9WWndyNXYvV3pndzhDUT09Cg==";
    const PROGRAM: &[u8] = b"chronex test program\n";

    /// Serves `latest.json` with the portable entry of this system, then `program`.
    fn release(program: &'static [u8]) -> String {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", server.local_addr().unwrap());
        let target = format!("{}-portable", tauri_plugin_updater::target().unwrap());
        let mut platforms = serde_json::Map::new();
        platforms.insert(target, serde_json::json!({ "signature": SIGNATURE, "url": format!("{base}/program") }));
        let json = serde_json::json!({ "version": "99.0.0", "platforms": platforms }).to_string();
        std::thread::spawn(move || {
            for stream in server.incoming() {
                let mut stream = stream.unwrap();
                let mut request = [0; 4096];
                let read = stream.read(&mut request).unwrap_or(0);
                let body = if request[..read].starts_with(b"GET /program") { program } else { json.as_bytes() };
                let _ = write!(stream, "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len());
                let _ = stream.write_all(body);
            }
        });
        format!("{base}/latest.json")
    }

    async fn download(program: &'static [u8]) -> Result<Vec<u8>, Error> {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": PUBKEY }));
        let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).unwrap();
        let target = format!("{}-portable", tauri_plugin_updater::target().unwrap());
        let updater = app.updater_builder().pubkey(PUBKEY).endpoints(vec![release(program).parse().unwrap()]).unwrap().target(target).build().unwrap();
        updater.check().await.unwrap().unwrap().download(|_, _| {}, || {}).await
    }

    #[tokio::test]
    async fn a_signed_program_is_taken_and_a_changed_one_is_not() {
        assert_eq!(download(PROGRAM).await.unwrap(), PROGRAM);
        assert!(matches!(download(b"chronex test programme\n").await, Err(Error::Minisign(_))));
    }
}
