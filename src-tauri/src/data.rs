//! Where the data lives and how files are written: atomically, and a broken file is set aside, never overwritten.

use serde::de::DeserializeOwned;
use serde::Serialize;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// Android has no config folder of the user: the app says where its own is.
static APP_DIR: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

pub fn set_data_dir(dir: PathBuf) {
    let _ = APP_DIR.set(dir);
}

/// `CHRONEX_LAUNCHER_DATA_DIR`, else `%APPDATA%\ChronexLauncher` / `~/.config/ChronexLauncher`.
pub fn data_dir() -> PathBuf {
    if let Some(dir) = APP_DIR.get() {
        return dir.clone();
    }
    match std::env::var_os("CHRONEX_LAUNCHER_DATA_DIR").filter(|v| !v.is_empty()) {
        Some(dir) => PathBuf::from(dir),
        None => dirs::config_dir().unwrap_or_else(|| PathBuf::from(".")).join("ChronexLauncher"),
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// A crash leaves either the old file or the new one.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let mut file = std::fs::File::create(&tmp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    std::fs::rename(&tmp, path)
}

pub fn write_json<T: Serialize + ?Sized>(path: &Path, value: &T) -> io::Result<()> {
    write_atomic(path, &serde_json::to_vec(value)?)
}

/// `Ok(None)`: no file, or a broken one that was renamed to `*.broken-<time>`.
/// An error means the file is there but cannot be read: the caller must not write over it.
pub fn read_json<T: DeserializeOwned>(path: &Path) -> io::Result<Option<T>> {
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    match serde_json::from_slice(&bytes) {
        Ok(v) => Ok(Some(v)),
        Err(_) => {
            let mut aside = path.as_os_str().to_owned();
            aside.push(format!(".broken-{}", now_ms()));
            std::fs::rename(path, aside)?;
            Ok(None)
        }
    }
}

/// Keeps a copy of a backup text in `snapshots/<time>.json` (the last 20). The same text is not kept twice in a row.
pub fn snapshot(dir: &Path, text: &[u8]) -> io::Result<()> {
    let folder = dir.join("snapshots");
    std::fs::create_dir_all(&folder)?;
    let mut names: Vec<PathBuf> = std::fs::read_dir(&folder)?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    names.sort();
    if names.last().is_some_and(|last| std::fs::read(last).is_ok_and(|old| old == text)) {
        return Ok(());
    }
    // Fixed width, so the names sort by time; two snapshots within a millisecond must not collide.
    let mut stamp = now_ms();
    let file = loop {
        let file = folder.join(format!("{stamp:015}.json"));
        if !file.exists() && names.last().is_none_or(|last| file > *last) {
            break file;
        }
        stamp += 1;
    };
    write_atomic(&file, text)?;
    names.push(file);
    for old in &names[..names.len().saturating_sub(20)] {
        let _ = std::fs::remove_file(old);
    }
    Ok(())
}
