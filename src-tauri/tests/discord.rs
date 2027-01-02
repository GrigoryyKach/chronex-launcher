//! Discord Rich Presence against a fake server on a channel of its own. The real Discord is never opened.
#![cfg(desktop)]

use chronex_launcher_lib::discord::*;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::time::{sleep, timeout};

const WAIT: Duration = Duration::from_secs(5);
const GAP: Duration = Duration::from_millis(300);

// ───────────────────────── what is shown ─────────────────────────

fn now<'a>(language: &'a str, streak: u32, playing: Option<Playing<'a>>) -> Now<'a> {
    Now { enabled: true, window: true, language, hm: true, streak, playing }
}

fn game<'a>(title: &'a str, cover: &'a str, hours: f64) -> Option<Playing<'a>> {
    Some(Playing { title, cover, hours, started_at_ms: 1_700_000_000_123 })
}

fn shown(now: Now) -> Value {
    match want(&now) {
        Want::Show(activity) => activity,
        other => panic!("{other:?}"),
    }
}

const COVER: &str = "https://example.com/cover.jpg";

#[test]
fn a_game_with_its_hours_and_the_streak() {
    let a = shown(now("en", 12, game("Hades", COVER, 3016.0 + 29.0 / 60.0)));
    assert_eq!(a["details"], "Hades");
    assert_eq!(a["state"], "3,016\u{a0}h 29\u{a0}min · 12-day streak");
    assert_eq!(a["timestamps"]["start"], 1_700_000_000_i64);
    assert_eq!(a["status_display_type"], 2);
    assert_eq!(a["assets"], json!({ "large_image": COVER, "large_text": "Hades", "small_image": ICON, "small_text": "Chronex Launcher" }));
    let ru = shown(Now { hm: false, ..now("ru", 2, game("Hades", COVER, 3016.46)) });
    assert_eq!(ru["state"], "3\u{a0}016,5\u{a0}ч · серия 2 дня");
    assert_eq!(shown(now("uk", 5, game("Hades", COVER, 2.0)))["state"], "2\u{a0}год · серія 5 днів");
    assert_eq!(shown(Now { hm: false, ..now("en", 0, game("Hades", COVER, 2.0)) })["state"], "2\u{a0}h");
    assert_eq!(shown(now("ru", 0, game("Hades", COVER, 0.75)))["state"], "45\u{a0}мин");
    assert_eq!(shown(now("en", 1, game("Hades", COVER, 0.0)))["state"], "1-day streak");
    assert!(shown(now("en", 0, game("Hades", COVER, 0.0))).get("state").is_none());
}

#[test]
fn forms_of_the_streak() {
    for (n, en, ru, uk) in [
        (1, "1-day streak", "серия 1 день", "серія 1 день"),
        (2, "2-day streak", "серия 2 дня", "серія 2 дні"),
        (5, "5-day streak", "серия 5 дней", "серія 5 днів"),
        (11, "11-day streak", "серия 11 дней", "серія 11 днів"),
        (21, "21-day streak", "серия 21 день", "серія 21 день"),
    ] {
        for (language, text) in [("en", en), ("ru", ru), ("uk", uk)] {
            assert_eq!(shown(now(language, n, None))["details"], text);
        }
    }
}

#[test]
fn without_a_game() {
    let idle = shown(now("en", 0, None));
    let button = json!([{ "label": "Get Chronex Launcher", "url": "https://grigoryykach.github.io/chronex/" }]);
    assert_eq!(idle, json!({ "details": "Choosing a game", "assets": { "large_image": ICON, "large_text": "Chronex Launcher" }, "buttons": button }));
    assert_eq!(shown(now("ru", 0, None))["details"], "Выбирает игру");
    assert_eq!(shown(now("uk", 0, None))["details"], "Обирає гру");
    // Only in the tray: nothing. Turned off: nothing at all.
    assert_eq!(want(&Now { window: false, ..now("en", 3, None) }), Want::Clear);
    assert_eq!(want(&Now { enabled: false, ..now("en", 3, game("Hades", COVER, 1.0)) }), Want::Off);
    // A game is shown even with no window.
    assert!(matches!(want(&Now { window: false, ..now("en", 3, game("Hades", COVER, 1.0)) }), Want::Show(_)));
}

#[test]
fn one_button_to_the_site_of_the_language() {
    for (language, label, url) in [
        ("en", "Get Chronex Launcher", "https://grigoryykach.github.io/chronex/"),
        ("ru", "Скачать лаунчер", "https://grigoryykach.github.io/chronex/ru/"),
        ("uk", "Отримати лаунчер", "https://grigoryykach.github.io/chronex/uk/"),
    ] {
        assert!((1..=32).contains(&label.len()), "{label}: {} bytes", label.len());
        for playing in [None, game("Hades", COVER, 1.0)] {
            assert_eq!(shown(now(language, 1, playing))["buttons"], json!([{ "label": label, "url": url }]));
        }
    }
}

#[test]
fn only_a_short_https_cover_is_sent() {
    let long = format!("https://example.com/{}", "a".repeat(250));
    for cover in ["", "data:image/png;base64,AAAA", "http://example.com/a.jpg", long.as_str()] {
        let a = shown(now("en", 1, game("Hades", cover, 1.0)));
        assert_eq!(a["assets"], json!({ "large_image": ICON, "large_text": "Hades" }), "{cover}");
        assert!(!a.to_string().contains("base64"));
    }
}

#[test]
fn titles_fit_what_discord_takes() {
    let units = |v: &Value| v.as_str().unwrap().encode_utf16().count();
    assert_eq!(shown(now("en", 0, game("Z", "", 0.0)))["details"], "Z\u{200b}");
    assert_eq!(shown(now("en", 0, game("Я", "", 0.0)))["details"], "Я\u{200b}");
    for title in ["я".repeat(200), "🎮".repeat(100), "👨‍👩‍👧‍👦".repeat(30), "x".repeat(129)] {
        let a = shown(now("en", 0, game(&title, "", 0.0)));
        for text in [&a["details"], &a["assets"]["large_text"]] {
            assert!((2..=128).contains(&units(text)), "{}", units(text));
            let cut = text.as_str().unwrap().strip_suffix('…').unwrap();
            assert!(title.starts_with(cut));
        }
    }
    // A family is one character: never cut in the middle.
    let a = shown(now("en", 0, game(&"👨‍👩‍👧‍👦".repeat(30), "", 0.0)));
    assert!(a["details"].as_str().unwrap().ends_with("👦…"));
    assert_eq!(shown(now("en", 0, game(&"x".repeat(128), "", 0.0)))["details"], "x".repeat(128));
}

#[test]
fn where_discord_is_looked_for() {
    assert!(target("", Some("pipe".into()), false).is_none());
    // A test copy opens nothing it was not given.
    assert!(target("1", None, true).unwrap().pipes.is_empty());
    assert_eq!(target("1", Some("mine".into()), true).unwrap().pipes, [PathBuf::from("mine")]);
    let paths = unix_paths(|name| match name {
        "XDG_RUNTIME_DIR" => Some("/run/user/1000/".into()),
        "TMPDIR" => Some("/tmp".into()),
        _ => None,
    });
    assert_eq!(paths.len(), 2 * 4 * 10);
    assert_eq!(paths[0], "/run/user/1000/discord-ipc-0");
    for path in [
        "/run/user/1000/app/com.discordapp.Discord/discord-ipc-0",
        "/run/user/1000/.flatpak/com.discordapp.Discord/xdg-run/discord-ipc-9",
        "/run/user/1000/snap.discord/discord-ipc-1",
        "/tmp/discord-ipc-0",
    ] {
        assert!(paths.iter().any(|p| p == path), "{path}");
    }
}

/// The one test that reads the environment of the process.
#[test]
fn a_test_copy_never_opens_the_real_discord() {
    assert!(!APP_ID.is_empty());
    std::env::set_var("CHRONEX_LAUNCHER_DATA_DIR", std::env::temp_dir().join("cxl-no-discord"));
    std::env::remove_var("CHRONEX_LAUNCHER_DISCORD_PIPE");
    let target = system_target().unwrap();
    assert!(target.pipes.is_empty(), "{:?}", target.pipes);
}

#[cfg(windows)]
#[test]
fn the_pipes_of_windows() {
    let pipes = target("1", None, false).unwrap().pipes;
    assert_eq!(pipes.len(), 10);
    assert_eq!(pipes[9], PathBuf::from(r"\\.\pipe\discord-ipc-9"));
}

// ───────────────────────── the fake Discord ─────────────────────────

trait Stream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Stream for T {}

struct Server {
    path: PathBuf,
    #[cfg(windows)]
    next: tokio::net::windows::named_pipe::NamedPipeServer,
    #[cfg(unix)]
    next: tokio::net::UnixListener,
}

impl Server {
    #[cfg(windows)]
    fn new() -> Server {
        let path = PathBuf::from(format!(r"\\.\pipe\cxl-test-{}", uuid::Uuid::new_v4()));
        let next = tokio::net::windows::named_pipe::ServerOptions::new().create(&path).unwrap();
        Server { path, next }
    }

    #[cfg(unix)]
    fn new() -> Server {
        // Short: a socket path has about a hundred bytes.
        let path = std::env::temp_dir().join(format!("cxl-{}", &uuid::Uuid::new_v4().simple().to_string()[..12]));
        let next = tokio::net::UnixListener::bind(&path).unwrap();
        Server { path, next }
    }

    #[cfg(windows)]
    async fn accept(&mut self) -> Peer {
        timeout(WAIT, self.next.connect()).await.expect("no connection").unwrap();
        let next = tokio::net::windows::named_pipe::ServerOptions::new().create(&self.path).unwrap();
        Peer(Box::new(std::mem::replace(&mut self.next, next)))
    }

    #[cfg(unix)]
    async fn accept(&mut self) -> Peer {
        Peer(Box::new(timeout(WAIT, self.next.accept()).await.expect("no connection").unwrap().0))
    }

    /// A client of this server, running.
    fn client(&self) -> Discord {
        let timing = Timing { gap: GAP, retry: Duration::from_millis(100), timeout: Duration::from_millis(800) };
        let (discord, task) = client(Target { client_id: "42".into(), pipes: vec![self.path.clone()] }, timing);
        tokio::spawn(task);
        discord
    }
}

#[cfg(unix)]
impl Drop for Server {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

struct Peer(Box<dyn Stream>);

impl Peer {
    /// None: the client has closed.
    async fn read(&mut self) -> Option<(u32, Vec<u8>)> {
        timeout(WAIT, async {
            let opcode = self.0.read_u32_le().await.ok()?;
            let mut body = vec![0; self.0.read_u32_le().await.ok()? as usize];
            self.0.read_exact(&mut body).await.ok()?;
            Some((opcode, body))
        })
        .await
        .expect("nothing was sent")
    }

    async fn write(&mut self, opcode: u32, body: &[u8]) {
        self.0.write_u32_le(opcode).await.unwrap();
        self.0.write_u32_le(body.len() as u32).await.unwrap();
        self.0.write_all(body).await.unwrap();
        self.0.flush().await.unwrap();
    }

    async fn handshake(&mut self) {
        let (opcode, body) = self.read().await.unwrap();
        assert_eq!(opcode, HANDSHAKE);
        assert_eq!(serde_json::from_slice::<Value>(&body).unwrap(), json!({ "v": 1, "client_id": "42" }));
        self.write(FRAME, br#"{"cmd":"DISPATCH","evt":"READY","data":{}}"#).await;
    }

    /// The nonce and the activity of the next SET_ACTIVITY.
    async fn activity(&mut self) -> (Value, Value) {
        let (opcode, body) = self.read().await.expect("closed");
        assert_eq!(opcode, FRAME);
        let m: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(m["cmd"], "SET_ACTIVITY");
        assert_eq!(m["args"]["pid"], std::process::id());
        (m["nonce"].clone(), m["args"]["activity"].clone())
    }

    async fn reply(&mut self, nonce: &Value, evt: Value) {
        self.write(FRAME, json!({ "cmd": "SET_ACTIVITY", "nonce": nonce, "evt": evt }).to_string().as_bytes()).await;
    }

    async fn accepted(&mut self) -> Value {
        let (nonce, activity) = self.activity().await;
        self.reply(&nonce, Value::Null).await;
        activity
    }
}

fn show(text: &str) -> Want {
    Want::Show(json!({ "details": text }))
}

async fn becomes(discord: &Discord, link: Link) {
    let mut links = discord.links();
    timeout(WAIT, links.wait_for(|l| *l == link)).await.unwrap_or_else(|_| panic!("not {link:?}")).unwrap();
}

#[tokio::test]
async fn a_game_the_idle_launcher_the_tray_and_off() {
    let mut server = Server::new();
    let discord = server.client();
    assert_eq!(discord.link(), Link::Off);
    discord.set(show("game"));
    let mut peer = server.accept().await;
    peer.handshake().await;
    assert_eq!(peer.accepted().await, json!({ "details": "game" }));
    becomes(&discord, Link::On).await;
    discord.set(show("idle"));
    assert_eq!(peer.accepted().await, json!({ "details": "idle" }));
    discord.set(Want::Clear); // in the tray
    assert_eq!(peer.accepted().await, Value::Null);
    discord.set(show("game"));
    peer.accepted().await;
    discord.set(Want::Off);
    assert_eq!(peer.activity().await.1, Value::Null);
    assert!(peer.read().await.is_none(), "the connection is closed");
    becomes(&discord, Link::Off).await;
}

#[tokio::test]
async fn turned_off_it_opens_nothing() {
    let mut server = Server::new();
    let discord = server.client();
    discord.set(Want::Off);
    assert!(timeout(Duration::from_millis(500), server.accept()).await.is_err());
    assert_eq!(discord.link(), Link::Off);
}

#[tokio::test]
async fn updates_are_spaced_and_the_last_one_arrives() {
    let mut server = Server::new();
    let discord = server.client();
    discord.set(show("first"));
    let mut peer = server.accept().await;
    peer.handshake().await;
    peer.accepted().await;
    let first = Instant::now();
    for text in ["second", "third", "last"] {
        discord.set(show(text));
        sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(peer.accepted().await, json!({ "details": "last" }));
    assert!(first.elapsed() >= GAP - Duration::from_millis(50), "{:?}", first.elapsed());
}

#[tokio::test]
async fn a_restarted_discord_is_told_again() {
    let mut server = Server::new();
    let discord = server.client();
    discord.set(show("game"));
    let mut peer = server.accept().await;
    peer.handshake().await;
    peer.accepted().await;
    becomes(&discord, Link::On).await;
    drop(peer);
    becomes(&discord, Link::Waiting).await;
    let mut peer = server.accept().await;
    peer.handshake().await;
    assert_eq!(peer.accepted().await, json!({ "details": "game" }));
    becomes(&discord, Link::On).await;
}

#[tokio::test]
async fn a_ping_is_answered_with_the_same_data() {
    let mut server = Server::new();
    let discord = server.client();
    discord.set(show("game"));
    let mut peer = server.accept().await;
    peer.handshake().await;
    peer.accepted().await;
    peer.write(PING, br#"{"n":7}"#).await;
    assert_eq!(peer.read().await.unwrap(), (PONG, br#"{"n":7}"#.to_vec()));
}

#[tokio::test]
async fn a_server_that_goes_silent_is_left() {
    let mut server = Server::new();
    let discord = server.client();
    discord.set(show("game"));
    // No answer to the handshake, then none to the activity.
    let mut silent = server.accept().await;
    silent.read().await.unwrap();
    assert!(silent.read().await.is_none());
    let mut mute = server.accept().await;
    mute.handshake().await;
    mute.activity().await;
    assert!(mute.read().await.is_none());
    assert_eq!(discord.link(), Link::Waiting);
    server.accept().await;
}

#[tokio::test]
async fn a_frame_too_long_ends_the_connection() {
    let mut server = Server::new();
    let discord = server.client();
    discord.set(show("game"));
    let mut peer = server.accept().await;
    peer.handshake().await;
    peer.activity().await;
    peer.0.write_u32_le(FRAME).await.unwrap();
    peer.0.write_u32_le(64 * 1024 + 1).await.unwrap();
    peer.0.flush().await.unwrap();
    let started = Instant::now();
    assert!(peer.read().await.is_none());
    assert!(started.elapsed() < Duration::from_millis(700), "closed at once, not by the timeout");
    server.accept().await;
}

#[tokio::test]
async fn a_refusal_keeps_the_connection_and_is_told_apart() {
    let mut server = Server::new();
    let discord = server.client();
    discord.set(show("game"));
    let mut peer = server.accept().await;
    peer.handshake().await;
    let (nonce, _) = peer.activity().await;
    peer.reply(&nonce, "ERROR".into()).await;
    becomes(&discord, Link::Refused).await;
    sleep(Duration::from_secs(1)).await; // longer than the timeout: the answer counted
    assert_eq!(discord.link(), Link::Refused);
    discord.set(show("other"));
    assert_eq!(peer.accepted().await, json!({ "details": "other" }));
    becomes(&discord, Link::On).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn leaving_clears_and_never_waits_long() {
    let mut server = Server::new();
    let discord = server.client();
    discord.set(show("game"));
    let mut peer = server.accept().await;
    peer.handshake().await;
    peer.accepted().await;
    let cleared = tokio::spawn(async move {
        let activity = peer.activity().await.1;
        (activity, peer)
    });
    let started = Instant::now();
    discord.close(Duration::from_millis(500));
    assert!(started.elapsed() < Duration::from_millis(500));
    assert_eq!(cleared.await.unwrap().0, Value::Null);

    // A server that never answers the handshake.
    discord.set(show("game"));
    let _silent = server.accept().await;
    let started = Instant::now();
    discord.close(Duration::from_millis(500));
    assert!(started.elapsed() < Duration::from_millis(600), "{:?}", started.elapsed());
}
