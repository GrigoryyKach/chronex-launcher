//! What to watch for a bound launch file (port of `desktop/src/game-folder.js`): an exe and/or a folder, or
//! nothing when the game's folder cannot be known reliably (other stores, `.bat`): then the game starts,
//! but the timer is stopped by hand.

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

pub const WIN_EXTENSIONS: [&str; 5] = ["exe", "lnk", "url", "bat", "cmd"];
/// Game store schemes a `.url` shortcut may open; anything else is refused.
const STORE_SCHEMES: [&str; 6] = ["steam:", "com.epicgames.launcher:", "goggalaxy:", "uplay:", "origin2:", "battlenet:"];

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Target {
    pub exe: Option<String>,
    pub dir: Option<String>,
    /// Started by asking the store: it is not restarted through the store afterwards.
    #[serde(default)]
    pub store: bool,
}

macro_rules! re {
    ($name:ident, $pattern:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pattern).unwrap());
    };
}
re!(URL_LINE, r"(?im)^\s*URL\s*=\s*(\S+)");
re!(STEAM_URL, r"(?i)^steam://(?:rungameid|run)/(\d+)");
re!(VDF_PATH, r#""path"\s+"((?:[^"\\]|\\.)*)""#);
re!(INSTALL_DIR, r#""installdir"\s+"((?:[^"\\]|\\.)*)""#);
re!(STEAM_GAME_ROOT, r"(?i)^(.*[\\/]steamapps[\\/]common[\\/][^\\/]+)[\\/]");
re!(STEAM_LIBRARY, r"(?i)^(.*[\\/]steamapps)[\\/]common[\\/]([^\\/]+)[\\/]");
re!(ACF_NAME, r"(?i)^appmanifest_(\d+)\.acf$");
re!(STEAMAPPS_DIR, r"(?i)[\\/]steamapps([\\/]common)?$");
// A shortcut to one of these starts a store, not the game.
re!(STORE_CLIENTS, r"(?i)^(steam|epicgameslauncher|galaxyclient|battle\.net( launcher)?|upc|uplay|ubisoftconnect|eadesktop|origin|explorer|cmd|powershell)\.exe$");
re!(APPLAUNCH, r"(?i)-applaunch\s+(\d+)");
re!(ARG_URL, r"(?i)steam://(?:rungameid|run)/(\d+)");
re!(EXEC_LINE, r"(?m)^\s*Exec\s*=\s*(.+)$");
re!(EXEC_WORD, r#""((?:[^"\\]|\\.)*)"|(\S+)"#);
re!(FIELD_CODE, r"^%[a-zA-Z]$");
re!(UNESCAPE, r"\\(.)");
re!(NOT_A_PROGRAM, r"/(flatpak|env|sh|bash|wine)$");

fn extension(file: &Path) -> String {
    file.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

fn name_of(file: &str) -> &str {
    file.rsplit(['/', '\\']).next().unwrap_or(file)
}

/// Is the file's type launchable on this system? Linux takes any file (the binary often has no extension).
pub fn is_allowed_file(file: &Path, windows: bool) -> bool {
    !windows || WIN_EXTENSIONS.contains(&extension(file).as_str())
}

pub fn url_from_shortcut(text: &str) -> Option<String> {
    URL_LINE.captures(text).map(|c| c[1].to_string())
}

pub fn is_store_url(url: &str) -> bool {
    let low = url.to_ascii_lowercase();
    STORE_SCHEMES.iter().any(|s| low.starts_with(s))
}

pub fn steam_app_id(url: &str) -> Option<String> {
    STEAM_URL.captures(url).map(|c| c[1].to_string())
}

fn unescape_vdf(s: &str) -> String {
    s.replace("\\\\", "\\")
}

pub fn library_paths(vdf: &str) -> Vec<String> {
    VDF_PATH.captures_iter(vdf).map(|c| unescape_vdf(&c[1])).collect()
}

pub fn install_dir(acf: &str) -> Option<String> {
    INSTALL_DIR.captures(acf).map(|c| unescape_vdf(&c[1]))
}

fn read(file: &Path) -> String {
    std::fs::read_to_string(file).unwrap_or_default()
}

/// The install folder of a Steam game, from the libraries of the given Steam folders.
pub fn steam_game_dir(app_id: &str, roots: &[PathBuf]) -> Option<PathBuf> {
    for root in roots {
        let mut libs = vec![root.clone()];
        libs.extend(library_paths(&read(&root.join("steamapps").join("libraryfolders.vdf"))).into_iter().map(PathBuf::from));
        for lib in libs {
            let apps = lib.join("steamapps");
            let Some(name) = install_dir(&read(&apps.join(format!("appmanifest_{app_id}.acf")))) else { continue };
            // Never outside "common".
            if name.is_empty() || name.contains(['\\', '/']) || name == "." || name == ".." {
                continue;
            }
            let dir = apps.join("common").join(name);
            if dir.exists() {
                return Some(dir);
            }
        }
    }
    None
}

/// The app id of the Steam game this program belongs to, or None: not in a library, no manifest.
pub fn steam_id_of(exe: &str) -> Option<String> {
    let m = STEAM_LIBRARY.captures(exe)?;
    let same = |s: &str| if cfg!(windows) { s.to_lowercase() } else { s.to_string() };
    let apps = Path::new(&m[1]);
    for entry in std::fs::read_dir(apps).ok()?.flatten() {
        let file = entry.file_name().to_string_lossy().into_owned();
        let Some(id) = ACF_NAME.captures(&file) else { continue };
        if install_dir(&read(&entry.path())).is_some_and(|n| same(&n) == same(&m[2])) {
            return Some(id[1].to_string());
        }
    }
    None
}

pub fn default_steam_roots() -> Vec<PathBuf> {
    if !cfg!(windows) {
        let home = dirs::home_dir().unwrap_or_default();
        return vec![home.join(".steam").join("steam"), home.join(".local").join("share").join("Steam")];
    }
    let mut roots = Vec::new();
    #[cfg(windows)]
    if let Some(path) = crate::procs::registry_steam_path() {
        roots.push(PathBuf::from(path.replace('/', "\\")));
    }
    let pf = std::env::var("ProgramFiles(x86)").unwrap_or_else(|_| "C:\\Program Files (x86)".into());
    roots.push(Path::new(&pf).join("Steam"));
    roots
}

/// Lower case on Windows, one kind of separator, no trailing one (except for a drive root).
fn norm_dir(dir: &str) -> String {
    let mut s = if cfg!(windows) { dir.replace('/', "\\").to_lowercase() } else { dir.to_string() };
    while s.len() > 1 && s.ends_with(std::path::MAIN_SEPARATOR) && !s.ends_with(":\\") {
        s.pop();
    }
    s
}

/// Folders that hold much more than one game: watching them would count unrelated programs.
pub fn is_wide_dir(dir: &str, home: &Path) -> bool {
    let d = norm_dir(dir);
    // A drive or filesystem root (with or without its separator).
    if Path::new(&d).parent().is_none() || (cfg!(windows) && d.len() <= 3 && d.as_bytes().get(1) == Some(&b':')) {
        return true;
    }
    let h = norm_dir(&home.to_string_lossy());
    if h == d || h.starts_with(&format!("{}{}", d, std::path::MAIN_SEPARATOR)) {
        return true; // the profile and everything above it
    }
    let in_home = ["Desktop", "Downloads", "Documents", "OneDrive", "OneDrive/Desktop", "OneDrive/Documents", "Games",
        "AppData/Local", "AppData/Roaming", "AppData/Local/Programs", "AppData/Local/Temp", ".local/bin", ".local/share", "Applications"];
    let mut wide: Vec<String> = in_home.iter().map(|x| home.join(x).to_string_lossy().into_owned()).collect();
    if cfg!(windows) {
        let var = |name: &str, default: &str| std::env::var(name).unwrap_or_else(|_| default.into());
        let sys = var("SystemRoot", "C:\\Windows");
        wide.push(format!("{sys}\\System32"));
        wide.push(sys);
        wide.push(var("ProgramData", "C:\\ProgramData"));
        wide.push(var("ProgramFiles", "C:\\Program Files"));
        wide.push(var("ProgramFiles(x86)", "C:\\Program Files (x86)"));
    } else {
        wide.extend(["/usr", "/usr/bin", "/usr/games", "/usr/local", "/usr/local/bin", "/bin", "/opt", "/tmp"].map(String::from));
    }
    wide.iter().any(|x| norm_dir(x) == d) || STEAMAPPS_DIR.is_match(&d)
}

/// The folder of a program; inside a Steam library it is the game's root (not `...\Binaries\Win64`).
pub fn game_dir(exe: &str, home: &Path) -> Option<String> {
    let dir = match STEAM_GAME_ROOT.captures(exe) {
        Some(c) => c[1].to_string(),
        None => Path::new(exe).parent()?.to_string_lossy().into_owned(),
    };
    (!is_wide_dir(&dir, home)).then_some(dir)
}

/// First word of a `.desktop` Exec line and its arguments (quotes honoured, field codes dropped).
pub fn desktop_exec(text: &str) -> Option<Vec<String>> {
    let line = EXEC_LINE.captures(text)?.get(1)?.as_str();
    let words: Vec<String> = EXEC_WORD
        .captures_iter(line)
        .map(|w| match w.get(1) {
            Some(q) => UNESCAPE.replace_all(q.as_str(), "$1").into_owned(),
            None => w[2].to_string(),
        })
        .filter(|w| !FIELD_CODE.is_match(w))
        .collect();
    (!words.is_empty()).then_some(words)
}

/// What the system would answer, replaceable in tests.
pub struct Env<'a> {
    pub home: PathBuf,
    /// `(target, arguments)` of a `.lnk`.
    pub read_lnk: &'a dyn Fn(&Path) -> Option<(String, String)>,
    pub steam_roots: &'a dyn Fn() -> Vec<PathBuf>,
}

impl Env<'_> {
    pub fn system() -> Env<'static> {
        Env { home: dirs::home_dir().unwrap_or_default(), read_lnk: &crate::launch::read_lnk, steam_roots: &default_steam_roots }
    }
}

fn program(exe: &str, env: &Env) -> Option<Target> {
    Some(Target { exe: Some(exe.to_string()), dir: game_dir(exe, &env.home), store: false })
}

fn steam_target(id: Option<String>, roots: &[PathBuf]) -> Option<Target> {
    let dir = steam_game_dir(&id?, roots)?;
    Some(Target { exe: None, dir: Some(dir.to_string_lossy().into_owned()), store: false })
}

pub fn resolve_target(file: &Path, env: &Env) -> Option<Target> {
    let ext = extension(file);
    let path = file.to_string_lossy();
    if cfg!(windows) {
        return match ext.as_str() {
            "exe" => program(&path, env),
            "url" => steam_target(steam_app_id(&url_from_shortcut(&std::fs::read_to_string(file).ok()?)?), &(env.steam_roots)()),
            "lnk" => {
                let (target, args) = (env.read_lnk)(file)?;
                let name = name_of(&target);
                if name.eq_ignore_ascii_case("steam.exe") {
                    let id = APPLAUNCH.captures(&args).or_else(|| ARG_URL.captures(&args)).map(|c| c[1].to_string());
                    let mut roots: Vec<PathBuf> = Path::new(&target).parent().map(Path::to_path_buf).into_iter().collect();
                    roots.extend((env.steam_roots)());
                    return steam_target(id, &roots);
                }
                if STORE_CLIENTS.is_match(name) || !name.to_ascii_lowercase().ends_with(".exe") {
                    return None;
                }
                program(&target, env)
            }
            _ => None,
        };
    }
    if ext == "desktop" {
        let words = desktop_exec(&std::fs::read_to_string(file).ok()?)?;
        if name_of(&words[0]) == "steam" {
            let id = words.iter().find(|w| w.starts_with("steam://")).and_then(|u| steam_app_id(u));
            return steam_target(id, &(env.steam_roots)());
        }
        let ours = words[0].starts_with('/') && !NOT_A_PROGRAM.is_match(&words[0]);
        return if ours { program(&words[0], env) } else { None };
    }
    program(&path, env)
}
