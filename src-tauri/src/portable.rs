//! A copy that no setup made (unpacked from the zip or tar.gz, or installed by a NIMVORO that is gone) replaces
//! its own program: the bare executable of the release, `<os>-<arch>-portable` in `latest.json`, which the
//! updater has downloaded and checked. Nothing else in the folder changes, so shortcuts and autostart stay.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// How this copy gets a new version.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Way {
    /// NIMVORO installed it and is still there: it does the update.
    Nimvoro,
    /// Our setup, AppImage or deb: the updater plugin installs the bundle.
    Setup,
    /// The program file is replaced where it is.
    InPlace,
    /// The folder cannot be written to: only the release page is left.
    Page,
}

pub fn way(marked_by_nimvoro: bool, nimvoro_found: bool, setup: bool, writable: bool) -> Way {
    match () {
        _ if marked_by_nimvoro && nimvoro_found => Way::Nimvoro,
        _ if setup && !marked_by_nimvoro => Way::Setup,
        _ if writable => Way::InPlace,
        _ => Way::Page,
    }
}

pub fn writable(dir: &Path) -> bool {
    let probe = dir.join(".update-probe");
    let made = fs::File::create(&probe).is_ok();
    let _ = fs::remove_file(probe);
    made
}

fn beside(exe: &Path, ending: &str) -> PathBuf {
    let mut name = exe.file_name().unwrap_or_default().to_os_string();
    name.push(ending);
    exe.with_file_name(name)
}

/// Puts `program` where `exe` is. On a failure the old program is where it was.
pub fn replace(exe: &Path, program: &[u8]) -> io::Result<()> {
    let new = beside(exe, ".new");
    let written = fs::write(&new, program).and_then(|_| executable(&new)).and_then(|_| swap(exe, &new));
    if written.is_err() {
        let _ = fs::remove_file(new);
    }
    written
}

/// A running program cannot be overwritten on Windows, but it can be renamed.
pub fn swap(exe: &Path, new: &Path) -> io::Result<()> {
    let old = beside(exe, ".old");
    let _ = fs::remove_file(&old);
    fs::rename(exe, &old)?;
    let moved = fs::rename(new, exe);
    if moved.is_err() {
        fs::rename(&old, exe)?;
    }
    moved
}

/// The program before the last update, once it has quit.
pub fn clean_up(exe: &Path) {
    let _ = fs::remove_file(beside(exe, ".old"));
}

#[cfg(unix)]
fn executable(file: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(file, fs::Permissions::from_mode(0o755))
}

#[cfg(not(unix))]
fn executable(_: &Path) -> io::Result<()> {
    Ok(())
}
