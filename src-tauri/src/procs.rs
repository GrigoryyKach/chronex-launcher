//! Running processes (port of `desktop/src/processes.js`). Windows: Toolhelp and `QueryFullProcessImageNameW`
//! with limited-information access, which also works on games running as administrator (no PowerShell or WMI:
//! they load the game and alarm antivirus). Linux: `/proc`, with the Windows path for Wine and Proton.

use std::path::Path;

#[derive(Clone, Debug, PartialEq)]
pub struct Proc {
    pub pid: u32,
    pub name: String,
    /// Empty when the system does not give it away.
    pub path: String,
}

/// `Z:\home\x\game.exe` -> `/home/x/game.exe`; other Wine drives keep the letter (`S:/common/...`).
pub fn wine_path(arg: &str) -> String {
    let b = arg.as_bytes();
    if b.len() < 3 || !b[0].is_ascii_alphabetic() || b[1] != b':' || !(b[2] == b'\\' || b[2] == b'/') {
        return arg.to_string();
    }
    let rest = arg[3..].replace('\\', "/");
    let drive = b[0].to_ascii_uppercase() as char;
    if drive == 'Z' { format!("/{rest}") } else { format!("{drive}:/{rest}") }
}

/// One `/proc` entry, or None: gone, not ours, or a kernel thread.
pub fn read_linux(pid: u32, root: &Path) -> Option<Proc> {
    let dir = root.join(pid.to_string());
    let exe = std::fs::read_link(dir.join("exe")).ok()?.to_string_lossy().into_owned();
    let mut file = exe.strip_suffix(" (deleted)").unwrap_or(&exe).to_string();
    let base = |p: &str| p.rsplit('/').next().unwrap_or(p).to_string();
    if ["wine", "wine64", "wine-preloader", "wine64-preloader"].contains(&base(&file).as_str()) {
        let cmd = std::fs::read(dir.join("cmdline")).unwrap_or_default();
        let arg = String::from_utf8_lossy(&cmd).split('\0').find(|a| a.to_ascii_lowercase().ends_with(".exe")).map(String::from);
        if let Some(arg) = arg {
            file = wine_path(&arg);
        }
    }
    Some(Proc { pid, name: base(&file), path: file })
}

fn list_linux() -> Option<Vec<Proc>> {
    let root = Path::new("/proc");
    let dir = std::fs::read_dir(root).ok()?;
    Some(dir.flatten().filter_map(|e| e.file_name().to_string_lossy().parse().ok()).filter_map(|pid| read_linux(pid, root)).collect())
}

#[cfg(windows)]
mod win {
    use super::Proc;
    use windows::core::{w, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, ERROR_SUCCESS, HANDLE};
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
    use windows::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};

    fn image_of(h: HANDLE) -> String {
        let mut buf = [0u16; 1024];
        let mut size = buf.len() as u32;
        match unsafe { QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut size) } {
            Ok(()) => String::from_utf16_lossy(&buf[..size as usize]),
            Err(_) => String::new(),
        }
    }

    fn open(pid: u32) -> Option<HANDLE> {
        unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()
    }

    pub fn list() -> Option<Vec<Proc>> {
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }.ok()?;
        let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut out = Vec::new();
        let mut more = unsafe { Process32FirstW(snap, &mut entry) };
        while more.is_ok() {
            let pid = entry.th32ProcessID;
            let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
            let path = match (pid != 0).then(|| open(pid)).flatten() {
                Some(h) => {
                    let path = image_of(h);
                    let _ = unsafe { CloseHandle(h) };
                    path
                }
                None => String::new(),
            };
            out.push(Proc { pid, name, path });
            more = unsafe { Process32NextW(snap, &mut entry) };
        }
        let _ = unsafe { CloseHandle(snap) };
        Some(out)
    }

    pub fn alive(p: &Proc) -> bool {
        let Some(h) = open(p.pid) else { return false };
        let mut code = 0;
        // Same path: the id was not handed to another program in the meantime. 259 = STILL_ACTIVE.
        let ok = unsafe { GetExitCodeProcess(h, &mut code) }.is_ok() && code == 259 && image_of(h) == p.path;
        let _ = unsafe { CloseHandle(h) };
        ok
    }

    pub fn registry_steam_path() -> Option<String> {
        let mut buf = [0u16; 1024];
        let mut size = size_of_val(&buf) as u32;
        let status = unsafe {
            RegGetValueW(HKEY_CURRENT_USER, w!("Software\\Valve\\Steam"), w!("SteamPath"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut size))
        };
        let len = buf.iter().position(|&c| c == 0)?;
        (status == ERROR_SUCCESS && len > 0).then(|| String::from_utf16_lossy(&buf[..len]))
    }

    pub fn uptime_ms() -> i64 {
        unsafe { windows::Win32::System::SystemInformation::GetTickCount64() as i64 }
    }
}

#[cfg(windows)]
pub use win::registry_steam_path;

pub fn list() -> Option<Vec<Proc>> {
    #[cfg(windows)]
    return win::list();
    #[cfg(not(windows))]
    list_linux()
}

/// Cheap check of one process seen before; false also when only a full list can tell.
pub fn is_alive(p: &Proc) -> bool {
    if p.path.is_empty() {
        return false;
    }
    #[cfg(windows)]
    return win::alive(p);
    #[cfg(not(windows))]
    read_linux(p.pid, Path::new("/proc")).is_some_and(|now| now.path == p.path)
}

/// Milliseconds since boot.
pub fn uptime_ms() -> i64 {
    #[cfg(windows)]
    return win::uptime_ms();
    #[cfg(not(windows))]
    {
        let text = std::fs::read_to_string("/proc/uptime").unwrap_or_default();
        text.split_whitespace().next().and_then(|s| s.parse::<f64>().ok()).map_or(i64::MAX, |s| (s * 1000.0) as i64)
    }
}

/// Keeps the Linux reader type-checked and testable on every system.
pub fn list_from_proc() -> Option<Vec<Proc>> {
    list_linux()
}
