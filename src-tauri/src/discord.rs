//! Discord Rich Presence over Discord's local RPC channel (a named pipe, a unix socket on Linux).
//! One task owns the connection; the rest of the program only says what should be shown.

use serde_json::{json, Value};
use std::future::Future;
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::sync::watch;
use tokio::time::{sleep_until, timeout, Instant};
use unicode_segmentation::UnicodeSegmentation;

/// The id of the application in Discord's developer portal; public, not a secret.
/// A build with an empty one has no such feature.
pub const APP_ID: &str = "1588871952897151059";
/// The launcher's picture on the card: Discord takes a public link.
pub const ICON: &str = "https://raw.githubusercontent.com/GrigoryyKach/chronex-launcher/main/assets/icon.png";

const NAME: &str = "Chronex Launcher";
const SITE: &str = "https://grigoryykach.github.io/chronex/";
const MAX_FRAME: usize = 64 * 1024;
const MAX_TEXT: usize = 128;
const MAX_IMAGE: usize = 256;

pub const HANDSHAKE: u32 = 0;
pub const FRAME: u32 = 1;
pub const CLOSE: u32 = 2;
pub const PING: u32 = 3;
pub const PONG: u32 = 4;

// ───────────────────────── what is shown ─────────────────────────

pub struct Playing<'a> {
    pub title: &'a str,
    pub cover: &'a str,
    /// The hours of the game without the running session.
    pub hours: f64,
    pub started_at_ms: i64,
}

pub struct Now<'a> {
    pub enabled: bool,
    /// The launcher has a window, minimized or not.
    pub window: bool,
    pub language: &'a str,
    /// The time format of the site is hours and minutes.
    pub hm: bool,
    pub streak: u32,
    pub playing: Option<Playing<'a>>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Want {
    /// Turned off, or the program is leaving: clear and close.
    Off,
    /// Connected, with nothing to show.
    Clear,
    Show(Value),
}

pub fn want(now: &Now) -> Want {
    if !now.enabled {
        return Want::Off;
    }
    let streak = (now.streak > 0).then(|| streak_text(now.language, now.streak));
    let Some(game) = &now.playing else {
        if !now.window {
            return Want::Clear;
        }
        let details = streak.unwrap_or_else(|| {
            match now.language {
                "ru" => "Выбирает игру",
                "uk" => "Обирає гру",
                _ => "Choosing a game",
            }
            .into()
        });
        let assets = json!({ "large_image": ICON, "large_text": NAME });
        return Want::Show(json!({ "details": details, "assets": assets, "buttons": buttons(now.language) }));
    };
    let title = fit(game.title);
    let cover = Some(game.cover).filter(|c| c.starts_with("https://") && c.len() <= MAX_IMAGE);
    let mut assets = json!({ "large_image": cover.unwrap_or(ICON) });
    if cover.is_some() {
        assets["small_image"] = ICON.into();
        assets["small_text"] = NAME.into();
    }
    let mut activity = json!({
        "timestamps": { "start": game.started_at_ms / 1000 },
        // The member list names the game (`details`), not the launcher.
        "status_display_type": 2,
        "buttons": buttons(now.language),
    });
    if let Some(title) = title {
        assets["large_text"] = title.clone().into();
        activity["details"] = title.into();
    }
    activity["assets"] = assets;
    let state: Vec<String> = hours_text(now.language, now.hm, game.hours).into_iter().chain(streak).collect();
    if let Some(state) = fit(&state.join(" · ")) {
        activity["state"] = state.into();
    }
    Want::Show(activity)
}

/// The one button of the card, to the site in the user's language; a label is at most 32 bytes.
/// Discord shows it to others only, not to the user.
fn buttons(language: &str) -> Value {
    let (label, page) = match language {
        "ru" => ("Скачать лаунчер", "ru/"),
        "uk" => ("Отримати лаунчер", "uk/"),
        _ => ("Get Chronex Launcher", ""),
    };
    json!([{ "label": label, "url": format!("{SITE}{page}") }])
}

/// Discord takes 2 to 128 characters; counted in UTF-16 units, the strictest reading.
fn fit(text: &str) -> Option<String> {
    let text = text.trim();
    if text.is_empty() {
        return None;
    }
    let units = |s: &str| s.encode_utf16().count();
    let mut out = if units(text) <= MAX_TEXT {
        text.to_string()
    } else {
        let mut used = 0;
        let mut cut: String = text.graphemes(true).take_while(|g| {
            used += units(g);
            used < MAX_TEXT
        }).collect();
        cut.push('…');
        cut
    };
    if out.chars().count() < 2 {
        out.push('\u{200b}');
    }
    Some(out)
}

fn streak_text(language: &str, n: u32) -> String {
    let form = |one, few, many| match (n % 10, n % 100) {
        (1, h) if h != 11 => one,
        (2..=4, h) if !(12..=14).contains(&h) => few,
        _ => many,
    };
    match language {
        "ru" => format!("серия {n} {}", form("день", "дня", "дней")),
        "uk" => format!("серія {n} {}", form("день", "дні", "днів")),
        _ => format!("{n}-day streak"),
    }
}

/// The hours of a game as its page writes them (`duration` of `i18n.ts`); None: nothing played.
fn hours_text(language: &str, hm: bool, hours: f64) -> Option<String> {
    let total = (hours * 60.0).round() as u64;
    let (h, min, point, group) = match language {
        "ru" => ("ч", "мин", ",", "\u{a0}"),
        "uk" => ("год", "хв", ",", "\u{a0}"),
        _ => ("h", "min", ".", ","),
    };
    let grouped = |n: u64| {
        let digits = n.to_string();
        let mut out = String::new();
        for (i, c) in digits.chars().enumerate() {
            if i > 0 && (digits.len() - i) % 3 == 0 {
                out.push_str(group);
            }
            out.push(c);
        }
        out
    };
    Some(match total {
        0 => return None,
        1..=59 => format!("{total}\u{a0}{min}"),
        _ if hm && total % 60 == 0 => format!("{}\u{a0}{h}", grouped(total / 60)),
        _ if hm => format!("{}\u{a0}{h} {}\u{a0}{min}", grouped(total / 60), total % 60),
        _ => {
            let tenths = (hours * 10.0).round() as u64;
            let fraction = if tenths % 10 == 0 { String::new() } else { format!("{point}{}", tenths % 10) };
            format!("{}{fraction}\u{a0}{h}", grouped(tenths / 10))
        }
    })
}

// ───────────────────────── where Discord listens ─────────────────────────

pub struct Target {
    pub client_id: String,
    pub pipes: Vec<PathBuf>,
}

/// None: no application id, so there is no such feature. A copy with its own data folder (a test copy)
/// opens only the channel it was given.
pub fn target(app_id: &str, pipe: Option<String>, own_data: bool) -> Option<Target> {
    if app_id.is_empty() {
        return None;
    }
    let pipes = match pipe {
        Some(pipe) => vec![pipe.into()],
        None if own_data => Vec::new(),
        None if cfg!(windows) => (0..10).map(|i| PathBuf::from(format!(r"\\.\pipe\discord-ipc-{i}"))).collect(),
        None => unix_paths(|name| std::env::var(name).ok()).into_iter().map(PathBuf::from).collect(),
    };
    Some(Target { client_id: app_id.into(), pipes })
}

/// `target` of this run; the two variables work in debug builds only.
pub fn system_target() -> Option<Target> {
    let debug = |name| std::env::var(name).ok().filter(|v| cfg!(debug_assertions) && !v.is_empty());
    let own_data = std::env::var_os("CHRONEX_LAUNCHER_DATA_DIR").is_some_and(|v| !v.is_empty());
    let id = debug("CHRONEX_LAUNCHER_DISCORD_ID").unwrap_or_else(|| APP_ID.into());
    target(&id, debug("CHRONEX_LAUNCHER_DISCORD_PIPE"), own_data)
}

/// The sockets of Discord on Linux: as installed, as a Flatpak and as a Snap.
pub fn unix_paths(env: impl Fn(&str) -> Option<String>) -> Vec<String> {
    let mut dirs: Vec<String> = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
        .iter()
        .filter_map(|name| env(name))
        .chain(["/tmp".to_string()])
        .map(|d| d.trim_end_matches('/').to_string())
        .filter(|d| !d.is_empty())
        .collect();
    let mut seen = std::collections::HashSet::new();
    dirs.retain(|d| seen.insert(d.clone()));
    let apps = ["", "app/com.discordapp.Discord/", ".flatpak/com.discordapp.Discord/xdg-run/", "snap.discord/"];
    dirs.iter()
        .flat_map(|dir| apps.iter().flat_map(move |app| (0..10).map(move |i| format!("{dir}/{app}discord-ipc-{i}"))))
        .collect()
}

// ───────────────────────── the connection ─────────────────────────

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Link {
    Off,
    Waiting,
    /// Discord accepted what was sent last.
    On,
    /// Discord is there and answered the last update with an error.
    Refused,
}

#[derive(Clone, Copy)]
pub struct Timing {
    /// Between two updates: Discord allows 5 in 20 s.
    pub gap: Duration,
    /// Before looking for Discord again.
    pub retry: Duration,
    /// For any one operation.
    pub timeout: Duration,
}

impl Default for Timing {
    fn default() -> Self {
        Timing { gap: Duration::from_secs(4), retry: Duration::from_secs(15), timeout: Duration::from_secs(5) }
    }
}

pub struct Discord {
    want: watch::Sender<Want>,
    link: watch::Receiver<Link>,
}

/// The handle and the task to run on a tokio runtime; the task ends when the handle is dropped.
pub fn client(target: Target, timing: Timing) -> (Discord, impl Future<Output = ()> + Send + 'static) {
    let (want, wanted) = watch::channel(Want::Off);
    let (linked, link) = watch::channel(Link::Off);
    (Discord { want, link }, run(target, timing, wanted, linked))
}

impl Discord {
    pub fn set(&self, want: Want) {
        self.want.send_if_modified(|old| {
            let new = *old != want;
            *old = want;
            new
        });
    }

    pub fn link(&self) -> Link {
        *self.link.borrow()
    }

    pub fn links(&self) -> watch::Receiver<Link> {
        self.link.clone()
    }

    /// Before the program leaves: clear the activity, but never wait longer than `limit`.
    pub fn close(&self, limit: Duration) {
        self.set(Want::Off);
        let until = std::time::Instant::now() + limit;
        while self.link() != Link::Off && std::time::Instant::now() < until {
            std::thread::sleep(Duration::from_millis(10));
        }
    }
}

/// What Discord said, for a check by hand: debug builds only.
fn complain(what: &str, said: &impl std::fmt::Display) {
    if cfg!(debug_assertions) {
        eprintln!("Discord {what}: {said}");
    }
}

fn set_link(link: &watch::Sender<Link>, to: Link) {
    link.send_if_modified(|old| std::mem::replace(old, to) != to);
}

async fn run(target: Target, timing: Timing, mut want: watch::Receiver<Want>, link: watch::Sender<Link>) {
    let mut last_send = None;
    let mut retry_at = Instant::now();
    loop {
        if *want.borrow_and_update() == Want::Off {
            set_link(&link, Link::Off);
            if want.changed().await.is_err() {
                return;
            }
            retry_at = Instant::now();
            continue;
        }
        set_link(&link, Link::Waiting);
        tokio::select! {
            _ = sleep_until(retry_at) => {}
            changed = want.changed() => match changed {
                Ok(()) => continue,
                Err(_) => return,
            }
        }
        if let Some(conn) = connect(&target, timing.timeout).await {
            // Lost or finished: either way the next look is decided above.
            let _ = session(conn, timing, &mut want, &link, &mut last_send).await;
        }
        retry_at = Instant::now() + timing.retry;
    }
}

trait Stream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Stream for T {}

#[cfg(windows)]
async fn open(path: &Path) -> io::Result<Box<dyn Stream>> {
    // Fails at once when there is no such pipe.
    Ok(Box::new(tokio::net::windows::named_pipe::ClientOptions::new().open(path)?))
}

#[cfg(unix)]
async fn open(path: &Path) -> io::Result<Box<dyn Stream>> {
    Ok(Box::new(tokio::net::UnixStream::connect(path).await?))
}

struct Conn {
    io: Box<dyn Stream>,
    buffer: Vec<u8>,
    limit: Duration,
}

impl Conn {
    async fn send(&mut self, opcode: u32, body: &[u8]) -> io::Result<()> {
        let mut frame = Vec::with_capacity(8 + body.len());
        frame.extend(opcode.to_le_bytes());
        frame.extend((body.len() as u32).to_le_bytes());
        frame.extend(body);
        timeout(self.limit, async {
            self.io.write_all(&frame).await?;
            self.io.flush().await
        })
        .await?
    }

    /// Safe to drop half way: what was read stays in the buffer.
    async fn frame(&mut self) -> io::Result<(u32, Vec<u8>)> {
        loop {
            if let Some(head) = self.buffer.get(..8) {
                let opcode = u32::from_le_bytes([head[0], head[1], head[2], head[3]]);
                let length = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
                if length > MAX_FRAME {
                    return Err(io::ErrorKind::InvalidData.into());
                }
                if self.buffer.len() >= 8 + length {
                    let body = self.buffer[8..8 + length].to_vec();
                    self.buffer.drain(..8 + length);
                    return Ok((opcode, body));
                }
            }
            let mut chunk = [0; 4096];
            let read = self.io.read(&mut chunk).await?;
            if read == 0 {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
            self.buffer.extend(&chunk[..read]);
        }
    }

    /// The next FRAME as JSON, answering pings on the way.
    async fn message(&mut self) -> io::Result<Value> {
        loop {
            let (opcode, body) = self.frame().await?;
            match opcode {
                FRAME => return Ok(serde_json::from_slice(&body)?),
                PING => self.send(PONG, &body).await?,
                CLOSE => {
                    complain("closed the connection", &String::from_utf8_lossy(&body));
                    return Err(io::ErrorKind::ConnectionAborted.into());
                }
                _ => {}
            }
        }
    }
}

async fn connect(target: &Target, limit: Duration) -> Option<Conn> {
    for path in &target.pipes {
        let Ok(Ok(io)) = timeout(limit, open(path)).await else { continue };
        let mut conn = Conn { io, buffer: Vec::new(), limit };
        let hello = json!({ "v": 1, "client_id": target.client_id }).to_string();
        let ready = timeout(limit, async {
            conn.send(HANDSHAKE, hello.as_bytes()).await?;
            conn.message().await
        })
        .await;
        if matches!(ready, Ok(Ok(ref m)) if m["evt"] == "READY") {
            return Some(conn);
        }
    }
    None
}

/// Keeps Discord showing what is wanted until it is turned off or the connection is lost.
async fn session(mut conn: Conn, timing: Timing, want: &mut watch::Receiver<Want>, link: &watch::Sender<Link>, last_send: &mut Option<Instant>) -> io::Result<()> {
    // What Discord has; None: nothing was sent on this connection.
    let mut sent: Option<Option<Value>> = None;
    let mut nonce = 0u64;
    let mut reply_by: Option<Instant> = None;
    loop {
        let wanted = want.borrow_and_update().clone(); // the lock is not held over a write
        let activity = match wanted {
            Want::Off => {
                if matches!(sent, Some(Some(_))) {
                    conn.send(FRAME, &command(nonce + 1, None)).await?;
                }
                return Ok(());
            }
            Want::Clear => None,
            Want::Show(activity) => Some(activity),
        };
        let now = Instant::now();
        // The latest wish is sent when its turn comes: nothing in between is queued, nothing last is lost.
        let due = (sent.as_ref() != Some(&activity)).then(|| last_send.map_or(now, |at| at + timing.gap));
        if due.is_some_and(|at| at <= now) {
            nonce += 1;
            conn.send(FRAME, &command(nonce, activity.as_ref())).await?;
            sent = Some(activity);
            *last_send = Some(now);
            reply_by.get_or_insert(now + timing.timeout);
            continue;
        }
        let message = tokio::select! {
            changed = want.changed() => match changed {
                Ok(()) => None,
                Err(_) => return Ok(()),
            },
            _ = sleep_until(due.unwrap_or(now)), if due.is_some() => None,
            _ = sleep_until(reply_by.unwrap_or(now)), if reply_by.is_some() => return Err(io::ErrorKind::TimedOut.into()),
            message = conn.message() => Some(message?),
        };
        if let Some(message) = message {
            if message["nonce"] == nonce.to_string() {
                reply_by = None;
                // A refusal (say, no rights) is not a lost connection, but nothing is shown either.
                if message["evt"] == "ERROR" {
                    complain("refused the status", &message["data"]);
                    set_link(link, Link::Refused);
                } else {
                    set_link(link, Link::On);
                }
            }
        }
    }
}

fn command(nonce: u64, activity: Option<&Value>) -> Vec<u8> {
    json!({ "cmd": "SET_ACTIVITY", "nonce": nonce.to_string(), "args": { "pid": std::process::id(), "activity": activity } }).to_string().into_bytes()
}
