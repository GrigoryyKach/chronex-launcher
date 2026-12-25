//! The system side of starting things: files, links, `.lnk` targets and the file dialogs.

use crate::engine::Plan;
use crate::folder;
use std::path::{Path, PathBuf};

/// Shows a file in its folder (Linux: the folder).
pub fn reveal(path: &Path) -> Result<(), &'static str> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Explorer reads its own command line: the path is quoted, not the whole argument.
        std::process::Command::new("explorer").raw_arg(format!("/select,\"{}\"", path.display())).spawn().map(drop).map_err(|_| "failed")
    }
    #[cfg(not(windows))]
    {
        open(&path.parent().ok_or("failed")?.to_string_lossy())
    }
}

#[cfg(windows)]
mod win {
    use std::path::{Path, PathBuf};
    use windows::core::{Interface, HSTRING, PCWSTR};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Storage::FileSystem::WIN32_FIND_DATAW;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, STGM_READ};
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, IShellLinkW, ShellExecuteW, ShellLink, FOS_FORCEFILESYSTEM, FOS_NODEREFERENCELINKS, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    fn com() {
        // Already initialised (in either mode) is fine.
        let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    }

    /// `ShellExecuteW`: shows the UAC prompt for programs that need it; a refusal is an error.
    pub fn execute(what: &std::ffi::OsStr, dir: Option<&Path>) -> Result<(), &'static str> {
        com();
        let what = HSTRING::from(what);
        let dir = dir.map(|d| HSTRING::from(d.as_os_str()));
        let dir = dir.as_ref().map_or(PCWSTR::null(), |d| PCWSTR(d.as_ptr()));
        let result = unsafe { ShellExecuteW(None, PCWSTR::null(), &what, PCWSTR::null(), dir, SW_SHOWNORMAL) };
        if result.0 as isize > 32 { Ok(()) } else { Err("failed") }
    }

    pub fn read_lnk(file: &Path) -> Option<(String, String)> {
        com();
        unsafe {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
            link.cast::<IPersistFile>().ok()?.Load(&HSTRING::from(file.as_os_str()), STGM_READ).ok()?;
            let text = |buf: &[u16]| String::from_utf16_lossy(&buf[..buf.iter().position(|&c| c == 0).unwrap_or(buf.len())]);
            let mut target = [0u16; 1024];
            let mut data = WIN32_FIND_DATAW::default();
            link.GetPath(&mut target, &mut data, 0).ok()?;
            let mut args = [0u16; 2048];
            link.GetArguments(&mut args).ok()?;
            let target = text(&target);
            (!target.is_empty()).then(|| (target, text(&args)))
        }
    }

    /// The system file dialog. A `.lnk` or `.url` is returned as itself, not as what it points to
    /// (its arguments matter), which the dialog plugin cannot do.
    pub fn pick_file(owner: isize, name: &str, pattern: &str) -> Option<PathBuf> {
        choose(owner, Some((name, pattern)))
    }

    pub fn pick_folder(owner: isize) -> Option<PathBuf> {
        choose(owner, None)
    }

    /// A file of the given kind, or without one a folder.
    fn choose(owner: isize, kind: Option<(&str, &str)>) -> Option<PathBuf> {
        com();
        unsafe {
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
            let options = dialog.GetOptions().ok()?;
            if let Some((name, pattern)) = kind {
                dialog.SetOptions(options | FOS_FORCEFILESYSTEM | FOS_NODEREFERENCELINKS).ok()?;
                let (name, pattern) = (HSTRING::from(name), HSTRING::from(pattern));
                let filters = [COMDLG_FILTERSPEC { pszName: PCWSTR(name.as_ptr()), pszSpec: PCWSTR(pattern.as_ptr()) }];
                dialog.SetFileTypes(&filters).ok()?;
            } else {
                dialog.SetOptions(options | FOS_FORCEFILESYSTEM | FOS_PICKFOLDERS).ok()?;
            }
            dialog.Show(Some(HWND(owner as *mut _))).ok()?;
            let item = dialog.GetResult().ok()?;
            let path = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
            let out = path.to_string().ok().map(PathBuf::from);
            CoTaskMemFree(Some(path.0 as *const _));
            out
        }
    }
}

#[cfg(windows)]
pub use win::{pick_file, pick_folder};

pub fn read_lnk(file: &Path) -> Option<(String, String)> {
    #[cfg(windows)]
    return win::read_lnk(file);
    #[cfg(not(windows))]
    {
        let _ = file;
        None
    }
}

/// Opens a link or a folder with whatever the system uses for it.
pub fn open(what: &str) -> Result<(), &'static str> {
    #[cfg(windows)]
    return win::execute(what.as_ref(), None);
    #[cfg(target_os = "android")]
    return crate::phone::open_url(what);
    #[cfg(not(any(windows, target_os = "android")))]
    spawn(Path::new("xdg-open"), &[what], None)
}

/// A detached child that is not left as a zombie.
#[cfg_attr(windows, allow(dead_code))]
fn spawn<S: AsRef<std::ffi::OsStr>>(program: &Path, args: &[S], dir: Option<&Path>) -> Result<(), &'static str> {
    let mut command = std::process::Command::new(program);
    command.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    if let Some(dir) = dir {
        command.current_dir(dir);
    }
    let mut child = command.spawn().map_err(|_| "failed")?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

fn executable(file: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(file).is_ok_and(|m| m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    {
        let _ = file;
        true
    }
}

/// Starts the file of a Linux game (port of `launch.js`).
fn run_linux(file: &Path) -> Result<(), &'static str> {
    let ext = file.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let cwd = file.parent();
    if ext == "desktop" {
        let text = std::fs::read_to_string(file).map_err(|_| "failed")?;
        let words = folder::desktop_exec(&text).ok_or("unsupported")?;
        let program = Path::new(&words[0]);
        let dir = if program.is_absolute() { program.parent() } else { cwd };
        spawn(program, &words[1..], dir)
    } else if ext == "sh" && !executable(file) {
        spawn(Path::new("bash"), &[file], cwd)
    } else {
        spawn(file, &[] as &[&str], cwd)
    }
}

/// Carries out a plan. May block (UAC prompt).
pub fn run(plan: &Plan) -> Result<(), &'static str> {
    match plan {
        Plan::Url(url) => open(url),
        Plan::File(file) => {
            if !cfg!(windows) {
                return run_linux(file);
            }
            if file.extension().is_some_and(|e| e.eq_ignore_ascii_case("url")) {
                let text = std::fs::read_to_string(file).map_err(|_| "failed")?;
                let url = folder::url_from_shortcut(&text).filter(|u| folder::is_store_url(u)).ok_or("unsupported")?;
                return open(&url);
            }
            execute_file(file.clone())
        }
    }
}

fn execute_file(file: PathBuf) -> Result<(), &'static str> {
    #[cfg(windows)]
    return win::execute(file.as_os_str(), file.parent());
    #[cfg(not(windows))]
    {
        let _ = file;
        Err("unsupported")
    }
}
