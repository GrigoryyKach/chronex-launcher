//! Before the first release is published GitHub answers 404: the phone and the PC both call that
//! "no release", and the check made by itself drops the error without a word.

use std::io::{Read, Write};
use tauri_plugin_updater::UpdaterExt;

fn not_found() -> String {
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/latest.json", server.local_addr().unwrap());
    std::thread::spawn(move || {
        for stream in server.incoming() {
            let mut stream = stream.unwrap();
            let _ = stream.read(&mut [0; 4096]);
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 9\r\nconnection: close\r\n\r\nNot Found");
        }
    });
    url
}

#[tokio::test]
async fn the_phone_reads_no_release() {
    let http = chronex_launcher_lib::sync::builder().build().unwrap();
    assert_eq!(chronex_launcher_lib::release::fetch(&http, &not_found()).await, Err("update_none"));
}

#[cfg(desktop)]
#[tokio::test]
async fn the_updater_of_the_pc_reports_no_release() {
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    context.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "pubkey": "" }));
    let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).unwrap();
    let updater = app.updater_builder().pubkey("test").endpoints(vec![not_found().parse().unwrap()]).unwrap().build().unwrap();
    assert!(matches!(updater.check().await, Err(tauri_plugin_updater::Error::ReleaseNotFound)));
}
