//! The releases file: what of it is believed, and when the network is asked.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use chronex_launcher_lib::upcoming::{parse, Upcoming};

fn game(id: u64, extra: &str) -> String {
    format!(r#"{{"id":{id},"name":"Game {id}","date":"2027-02-14","cover":"co_{id}","platforms":["PC"]{extra}}}"#)
}

fn file(games: &[String]) -> String {
    format!(r#"{{"version":1,"updated":1800000000000,"games":[{}]}}"#, games.join(","))
}

#[test]
fn a_bad_entry_is_left_out_and_the_rest_are_shown() {
    let bad = [
        game(1, "").replace("\"co_1\"", "\"../x\""),
        game(2, "").replace("2027-02-14", "2027-13"),
        game(3, "").replace("2027-02-14", "soon"),
        game(4, "").replace("Game 4", " "),
        game(5, r#","steamAppId":"12a""#),
        game(6, "").replace("\"id\":6", "\"id\":-6"),
        "17".to_string(),
    ];
    let good = [game(7, r#","steamAppId":"730""#), game(8, "").replace("2027-02-14", "2027-02"), game(8, "")];
    let releases = parse(file(&[&bad[..], &good[..]].concat()).as_bytes()).unwrap();
    assert_eq!(releases.games.iter().map(|g| g.id).collect::<Vec<_>>(), [7, 8]); // the second 8 is the same game
    assert_eq!(releases.games[0].steam_app_id.as_deref(), Some("730"));
    assert_eq!(releases.games[1].date, "2027-02");
    assert_eq!(releases.updated, 1_800_000_000_000);
    for other in ["", "[]", r#"{"version":2,"updated":1,"games":[]}"#, &file(&[]), &file(&bad)] {
        assert!(parse(other.as_bytes()).is_none(), "{other}");
    }
    assert!(parse(format!("{}{}", file(&good), " ".repeat(1 << 20)).as_bytes()).is_none());
}

/// Answers each request with what `answer` says then; counts them.
fn server(answer: impl Fn(usize) -> (u16, String) + Send + 'static) -> (String, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/upcoming.json", listener.local_addr().unwrap());
    let asked = Arc::new(AtomicUsize::new(0));
    let count = asked.clone();
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let _ = stream.read(&mut [0; 2048]);
            let (status, body) = answer(count.fetch_add(1, Ordering::SeqCst));
            let _ = write!(stream, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        }
    });
    (url, asked)
}

fn get(upcoming: &Upcoming) -> Result<Vec<u64>, &'static str> {
    let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    runtime.block_on(upcoming.get()).map(|r| r.games.iter().map(|g| g.id).collect())
}

fn temp() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("cxl-test-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn age(dir: &std::path::Path, hours: u64) {
    let file = std::fs::File::options().write(true).open(dir.join("upcoming.json")).unwrap();
    file.set_modified(SystemTime::now() - Duration::from_secs(hours * 3600)).unwrap();
}

#[test]
fn the_network_is_asked_once_in_six_hours_and_the_copy_outlives_it() {
    let (url, asked) = server(|n| match n {
        0 => (404, String::new()),
        1 => (200, file(&[game(1, "")])),
        2 => (200, file(&[game(2, "")])),
        _ => (200, "<html>".into()),
    });
    let dir = temp();
    let upcoming = Upcoming::new(url, dir.clone());
    assert_eq!(get(&upcoming), Err("upcoming_none")); // not published yet
    assert_eq!(get(&upcoming), Ok(vec![1]));
    age(&dir, 5);
    assert_eq!(get(&upcoming), Ok(vec![1]));
    assert_eq!(asked.load(Ordering::SeqCst), 2);
    age(&dir, 7);
    assert_eq!(get(&upcoming), Ok(vec![2]));
    age(&dir, 7);
    assert_eq!(get(&upcoming), Ok(vec![2])); // a broken answer leaves the copy
    assert_eq!(asked.load(Ordering::SeqCst), 4);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn no_network_and_no_copy_is_said() {
    let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    assert_eq!(get(&Upcoming::new(format!("http://127.0.0.1:{port}/x"), temp())), Err("upcoming_network"));
}
