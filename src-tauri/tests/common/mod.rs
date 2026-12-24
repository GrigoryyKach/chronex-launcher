//! Shared by the tests: temporary folders, a fake clock and process list, a tiny HTTP server.
#![allow(dead_code)]

use chronex_launcher_lib::engine::Engine;
use chronex_launcher_lib::folder::Env;
use chronex_launcher_lib::procs::Proc;
use chronex_launcher_lib::watch::Sys;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

pub struct Tmp(pub PathBuf);
impl Tmp {
    pub fn new() -> Tmp {
        let dir = std::env::temp_dir().join(format!("cxl-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        Tmp(dir)
    }
    pub fn path(&self) -> &Path {
        &self.0
    }
}
impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

pub struct World {
    pub now: i64,
    pub uptime: i64,
    pub procs: Vec<Proc>,
    pub scans: usize,
}

#[derive(Clone)]
pub struct Fake(pub Arc<Mutex<World>>);
impl Fake {
    pub fn at(now: i64) -> Fake {
        Fake(Arc::new(Mutex::new(World { now, uptime: 1_000_000_000_000, procs: Vec::new(), scans: 0 })))
    }
    pub fn advance(&self, ms: i64) {
        self.0.lock().unwrap().now += ms;
    }
    pub fn set(&self, procs: Vec<Proc>) {
        self.0.lock().unwrap().procs = procs;
    }
    pub fn now(&self) -> i64 {
        self.0.lock().unwrap().now
    }
}
impl Sys for Fake {
    fn now(&self) -> i64 {
        self.0.lock().unwrap().now
    }
    fn uptime(&self) -> i64 {
        self.0.lock().unwrap().uptime
    }
    fn list(&self) -> Option<Vec<Proc>> {
        let mut w = self.0.lock().unwrap();
        w.scans += 1;
        Some(w.procs.clone())
    }
    fn is_alive(&self, p: &Proc) -> bool {
        self.0.lock().unwrap().procs.iter().any(|q| q.pid == p.pid && q.path == p.path)
    }
    fn windows(&self) -> bool {
        true
    }
}

pub fn engine(dir: &Path, fake: &Fake) -> Engine {
    Engine::open(dir.to_path_buf(), Box::new(fake.clone())).unwrap()
}

pub fn no_lnk(_: &Path) -> Option<(String, String)> {
    None
}
pub fn no_roots() -> Vec<PathBuf> {
    Vec::new()
}
pub fn env() -> Env<'static> {
    Env { home: dirs::home_dir().unwrap(), read_lnk: &no_lnk, steam_roots: &no_roots }
}

pub struct Request {
    pub method: String,
    pub target: String,
    pub auth: String,
    /// `x-webapi-key` of Steam.
    pub key: String,
    pub body: String,
}

/// Answers every request with what `handler` returns; None drops the connection without an answer.
pub fn server(handler: impl Fn(&Request) -> Option<(u16, String)> + Send + 'static) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for socket in listener.incoming().flatten() {
            serve(socket, &handler);
        }
    });
    base
}

fn serve(socket: TcpStream, handler: &impl Fn(&Request) -> Option<(u16, String)>) -> Option<()> {
    let mut reader = BufReader::new(socket);
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut words = line.split_whitespace();
    let (method, target) = (words.next()?.to_string(), words.next()?.to_string());
    let (mut auth, mut key, mut length) = (String::new(), String::new(), 0);
    loop {
        let mut header = String::new();
        reader.read_line(&mut header).ok()?;
        let Some((name, value)) = header.trim_end().split_once(':') else { break };
        match name.to_ascii_lowercase().as_str() {
            "content-length" => length = value.trim().parse().ok()?,
            "authorization" => auth = value.trim().to_string(),
            "x-webapi-key" => key = value.trim().to_string(),
            _ => {}
        }
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).ok()?;
    let request = Request { method, target, auth, key, body: String::from_utf8_lossy(&body).into_owned() };
    let (status, text) = handler(&request)?;
    let response = format!("HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{text}", text.len());
    reader.into_inner().write_all(response.as_bytes()).ok()
}
