//! "Start with the system": the `Run` value of Windows, a desktop file on Linux. What is written there is
//! the setting. A copy with its own data folder (`CHRONEX_LAUNCHER_DATA_DIR`) keeps to a private key or
//! folder and never touches the user's real one.

use std::io;
use std::path::{Path, PathBuf};

/// Start in the tray, with no window.
pub const TRAY_FLAG: &str = "--tray";

pub fn in_tray<S: AsRef<str>>(args: impl IntoIterator<Item = S>) -> bool {
    args.into_iter().skip(1).any(|a| a.as_ref() == TRAY_FLAG)
}

fn is_test() -> bool {
    std::env::var_os("CHRONEX_LAUNCHER_DATA_DIR").is_some_and(|v| !v.is_empty())
}

/// The program to start: an AppImage is named by its file, not by where it is mounted.
fn exe() -> io::Result<PathBuf> {
    match std::env::var_os("APPIMAGE").filter(|v| cfg!(not(windows)) && !v.is_empty()) {
        Some(path) => Ok(path.into()),
        None => std::env::current_exe(),
    }
}

/// What is written for the system to run at sign-in.
#[cfg(windows)]
pub fn entry(exe: &Path) -> String {
    format!("\"{}\" {TRAY_FLAG}", exe.display())
}

#[cfg(not(windows))]
pub fn entry(exe: &Path) -> String {
    // Quoting of the desktop entry format; `%` starts a field code.
    let mut path = String::new();
    for c in exe.to_string_lossy().chars() {
        match c {
            '"' | '`' | '$' | '\\' => path.extend(['\\', c]),
            '%' => path.push_str("%%"),
            c => path.push(c),
        }
    }
    format!("[Desktop Entry]\nType=Application\nName=Chronex Launcher\nExec=\"{path}\" {TRAY_FLAG}\nX-GNOME-Autostart-enabled=true\n")
}

pub fn enabled() -> bool {
    system::read().is_some()
}

pub fn set(on: bool) -> io::Result<()> {
    if on {
        system::write(&entry(&exe()?))
    } else {
        system::remove()
    }
}

/// At start: the program may have been moved since the user turned it on.
pub fn refresh() {
    let (Some(stored), Ok(exe)) = (system::read(), exe()) else { return };
    let now = entry(&exe);
    if stored != now {
        let _ = system::write(&now);
    }
}

#[cfg(windows)]
mod system {
    use super::is_test;
    use std::io;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR};
    use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ};

    const NAME: PCWSTR = w!("ChronexLauncher");

    fn key() -> PCWSTR {
        if is_test() {
            w!("Software\\ChronexLauncher\\Test\\Run")
        } else {
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run")
        }
    }

    fn check(result: WIN32_ERROR) -> io::Result<()> {
        if result == ERROR_SUCCESS {
            Ok(())
        } else {
            Err(io::Error::from_raw_os_error(result.0 as i32))
        }
    }

    pub fn read() -> Option<String> {
        let mut buf = [0u16; 2048];
        let mut size = std::mem::size_of_val(&buf) as u32;
        // SAFETY: the buffer is as long as `size` says; the names are constants ending in a zero.
        let result = unsafe { RegGetValueW(HKEY_CURRENT_USER, key(), NAME, RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut size)) };
        let text = String::from_utf16_lossy(&buf[..(size as usize / 2).min(buf.len())]);
        (result == ERROR_SUCCESS).then(|| text.trim_end_matches('\0').to_string()).filter(|t| !t.is_empty())
    }

    pub fn write(value: &str) -> io::Result<()> {
        let data: Vec<u16> = value.encode_utf16().chain([0]).collect();
        // SAFETY: `data` lives through the call and its size in bytes is given. The key is made if absent.
        check(unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key(), NAME, REG_SZ.0, Some(data.as_ptr().cast()), (data.len() * 2) as u32) })
    }

    pub fn remove() -> io::Result<()> {
        // SAFETY: constant names.
        let result = unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, key(), NAME) };
        if result == ERROR_FILE_NOT_FOUND {
            return Ok(());
        }
        check(result)
    }
}

#[cfg(not(windows))]
mod system {
    use super::is_test;
    use std::io;
    use std::path::PathBuf;

    fn file() -> io::Result<PathBuf> {
        let base = if is_test() { Some(crate::data::data_dir()) } else { dirs::config_dir() };
        Ok(base.ok_or(io::ErrorKind::NotFound)?.join("autostart").join("chronex-launcher.desktop"))
    }

    pub fn read() -> Option<String> {
        std::fs::read_to_string(file().ok()?).ok()
    }

    pub fn write(value: &str) -> io::Result<()> {
        let file = file()?;
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(file, value)
    }

    pub fn remove() -> io::Result<()> {
        match std::fs::remove_file(file()?) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }
}
