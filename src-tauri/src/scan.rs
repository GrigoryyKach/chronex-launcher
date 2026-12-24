//! Finding games in the user's folders: a walk over names and paths (no file is opened or started) and what
//! the results are called, grouped and ordered by. No engine and no window: it runs on its own thread.

use crate::folder::{self, Env};
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::LazyLock;

/// The most files one answer holds; hidden ones are dropped first.
pub const LIMIT: usize = 2000;
/// Skipped where they sit in the root of a drive only: games have folders of these names too.
const SYSTEM_DIRS: [&str; 4] = ["windows", "programdata", "$recycle.bin", "system volume information"];
/// Folders that hold games and are not one: the game's folder is below.
const SHELVES: [&str; 10] = ["games", "steamlibrary", "steamapps", "common", "program files", "program files (x86)", "epic games", "gog games", "xboxgames", "игры"];
/// Folders of a game's own build, not names of games.
const BUILD_DIRS: [&str; 13] = ["bin", "binaries", "win64", "win32", "x64", "x86", "build", "release", "retail", "system", "game", "app", "exe"];
const EXTRA_DIRS: [&str; 5] = ["_commonredist", "redist", "directx", "__installer", "support"];

static STEAM_GAME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^(.*[\\/]steamapps[\\/]common[\\/][^\\/]+)[\\/]").unwrap());
/// Versions and build marks at the end of a name.
static TAIL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)(\s*\(\s*(x64|x86|64[- ]?bit|32[- ]?bit)\s*\)|[\s._-]+(x64|x86_64|x86|win64|win32|shipping|v\d+(\.\d+)*[a-z]?))\s*$").unwrap());

pub struct Entry {
    pub path: PathBuf,
    pub title: String,
    pub steam_app_id: Option<String>,
    pub group: String,
    /// Where the file is inside the chosen folder, without its name.
    pub folder: String,
    pub extra: bool,
}

#[derive(Default)]
pub struct Outcome {
    pub entries: Vec<Entry>,
    /// Found files that are bound to a game already.
    pub bound: usize,
    pub missing: Vec<String>,
}

struct Hit {
    path: PathBuf,
    size: u64,
    root: usize,
}

/// One spelling of a path for comparing: the case and the kind of separator do not matter on Windows.
pub fn key(path: &Path) -> String {
    let s = path.to_string_lossy();
    let mut s = if cfg!(windows) { s.replace('/', "\\").to_lowercase() } else { s.into_owned() };
    while s.len() > 1 && s.ends_with(std::path::MAIN_SEPARATOR) && !s.ends_with(":\\") {
        s.pop();
    }
    s
}

/// Is `path` the folder `dir` or inside it? Both as `key` writes them.
pub fn inside(path: &str, dir: &str) -> bool {
    path.strip_prefix(dir).is_some_and(|rest| rest.is_empty() || dir.ends_with(std::path::MAIN_SEPARATOR) || rest.starts_with(std::path::MAIN_SEPARATOR))
}

#[cfg(windows)]
fn launchable(path: &Path, _meta: &dyn Fn() -> Option<std::fs::Metadata>) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"))
}

#[cfg(not(windows))]
fn launchable(path: &Path, meta: &dyn Fn() -> Option<std::fs::Metadata>) -> bool {
    use std::os::unix::fs::PermissionsExt;
    match path.extension() {
        Some(e) => ["x86_64", "x86", "sh", "appimage"].iter().any(|x| e.eq_ignore_ascii_case(x)),
        None => meta().is_some_and(|m| m.permissions().mode() & 0o111 != 0),
    }
}

/// Every launchable file of the roots, once. Links and junctions are not followed, folders that cannot be
/// read are passed over. None: stopped.
fn walk(roots: &[PathBuf], own: &str, stop: &AtomicBool, missing: &mut Vec<String>) -> Option<Vec<Hit>> {
    // The widest first: a folder inside another is then already walked.
    let mut order: Vec<usize> = (0..roots.len()).collect();
    order.sort_by_key(|&i| key(&roots[i]).len());
    let (mut hits, mut seen) = (Vec::new(), HashSet::new());
    for root in order {
        if !roots[root].is_dir() {
            missing.push(roots[root].to_string_lossy().into_owned());
            continue;
        }
        let mut stack = vec![roots[root].clone()];
        while let Some(dir) = stack.pop() {
            if stop.load(Ordering::Relaxed) {
                return None;
            }
            if !seen.insert(key(&dir)) {
                continue;
            }
            let drive_root = dir.parent().is_none();
            let Ok(entries) = std::fs::read_dir(&dir) else { continue };
            for entry in entries.flatten() {
                if stop.load(Ordering::Relaxed) {
                    return None;
                }
                let Ok(kind) = entry.file_type() else { continue };
                if kind.is_symlink() {
                    continue;
                }
                let path = entry.path();
                if kind.is_dir() {
                    let name = entry.file_name().to_string_lossy().to_lowercase();
                    if !(drive_root && SYSTEM_DIRS.contains(&name.as_str())) {
                        stack.push(path);
                    }
                } else if launchable(&path, &|| entry.metadata().ok()) && key(&path) != own {
                    hits.push(Hit { size: entry.metadata().map_or(0, |m| m.len()), path, root });
                }
            }
        }
    }
    Some(hits)
}

/// `name` without versions and build marks at its end.
fn untailed(name: &str) -> &str {
    let mut name = name.trim();
    while let Some(m) = TAIL.find(name) {
        name = name[..m.start()].trim_end();
    }
    name
}

/// A folder or file name as a title of a game. Never empty.
pub fn clean_title(name: &str) -> String {
    let base: Vec<char> = untailed(name).chars().collect();
    let spaced: String = base
        .iter()
        .enumerate()
        .map(|(i, &c)| {
            let at = |j: usize| base.get(j).copied().unwrap_or(' ');
            let (before, after) = (at(i.wrapping_sub(1)), at(i + 1));
            // a dot between words, not the one of "2.5"
            let dot = c == '.' && before.is_alphanumeric() && after.is_alphanumeric() && !(before.is_numeric() && after.is_numeric());
            if c == '_' || dot { ' ' } else { c }
        })
        .collect();
    let title = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let title = title.trim_matches([' ', '-']);
    if title.is_empty() { name.trim().to_string() } else { title.to_string() }
}

/// Uninstallers, redistributables, crash reporters and the like, by the name of the file.
pub fn is_tool(stem: &str) -> bool {
    let low = stem.to_lowercase();
    let name = untailed(&low).trim_end_matches(|c: char| c.is_ascii_digit() || " ._-".contains(c));
    ["unins", "uepreqsetup", "ueprereqsetup", "dotnet", "easyanticheat", "beservice", "cefsharp", "7z", "ffmpeg", "ffprobe", "dxsetup", "vc_redist"].iter().any(|p| low.starts_with(p))
        || ["redist", "crashhandler", "crashreport", "webhelper"].iter().any(|p| low.contains(p))
        // by the last word, so that "Setup Wizard Simulator" stays a game
        || ["setup", "install", "installer", "helper", "updater"].iter().any(|p| name.ends_with(p))
        || ["setup_", "setup-", "install_", "install-"].iter().any(|p| low.starts_with(p))
}

/// The game's folder of a file inside `root`: its path, or None for a file that has no folder of its own.
/// `steam` is true when Steam's own layout names it.
fn game_folder(path: &Path, root: &Path) -> (Option<PathBuf>, bool) {
    if let Some(c) = STEAM_GAME.captures(&path.to_string_lossy()) {
        return (Some(PathBuf::from(&c[1])), true);
    }
    let Some(rel) = path.parent().and_then(|p| p.strip_prefix(root).ok()) else { return (None, false) };
    let low = |name: &std::ffi::OsStr| name.to_string_lossy().to_lowercase();
    // The chosen folder is one game's own when a build folder is right under it.
    let own = root.file_name().is_some_and(|n| !SHELVES.contains(&low(n).as_str()));
    if own && rel.components().next().is_some_and(|c| BUILD_DIRS.contains(&low(c.as_os_str()).as_str())) {
        return (Some(root.to_path_buf()), false);
    }
    let mut dir = root.to_path_buf();
    for part in rel.components() {
        dir.push(part);
        if !SHELVES.contains(&low(part.as_os_str()).as_str()) {
            return (Some(dir), false);
        }
    }
    (None, false)
}

/// The files bound to games, and the folders of those games.
fn bound_of(bindings: &[PathBuf], roots: &[PathBuf], env: &Env) -> (HashSet<String>, Vec<String>) {
    let roots: Vec<String> = roots.iter().map(|r| key(r)).collect();
    let (mut files, mut dirs) = (HashSet::new(), Vec::new());
    for file in bindings {
        files.insert(key(file));
        let ext = file.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        let behind = match ext.as_str() {
            "lnk" => (env.read_lnk)(file).map(|(target, _)| target),
            "desktop" => std::fs::read_to_string(file).ok().and_then(|t| folder::desktop_exec(&t)).map(|w| w[0].clone()),
            _ => None,
        };
        files.extend(behind.map(|t| key(Path::new(&t))));
        // A chosen folder, or one above it, holds many games.
        let dir = folder::resolve_target(file, env).and_then(|t| t.dir).map(|d| key(Path::new(&d)));
        dirs.extend(dir.filter(|d| !roots.iter().any(|r| inside(r, d))));
    }
    (files, dirs)
}

/// Walks `roots` and describes what is new. `bindings` is asked for after the walk, so that what was bound
/// meanwhile is left out; `own` is this program. None: stopped.
pub fn run(roots: &[PathBuf], bindings: impl FnOnce() -> Vec<PathBuf>, own: Option<&Path>, env: &Env, stop: &AtomicBool) -> Option<Outcome> {
    let mut out = Outcome::default();
    let hits = walk(roots, &own.map(key).unwrap_or_default(), stop, &mut out.missing)?;
    let (files, dirs) = bound_of(&bindings(), roots, env);
    let mut ids: HashMap<String, Option<String>> = HashMap::new(); // by Steam game folder: manifests are read once
    let mut found = Vec::new();
    for hit in hits {
        if stop.load(Ordering::Relaxed) {
            return None;
        }
        let at = key(&hit.path);
        if files.contains(&at) {
            out.bound += 1;
            continue;
        }
        let root = &roots[hit.root];
        let stem = hit.path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let (game, steam) = game_folder(&hit.path, root);
        let name = game.as_ref().and_then(|d| d.file_name()).map(|n| n.to_string_lossy().into_owned());
        let steam_app_id = match (&game, steam) {
            (Some(dir), true) => ids.entry(key(dir)).or_insert_with(|| folder::steam_id_of(&hit.path.to_string_lossy())).clone(),
            _ => None,
        };
        let title = match &name {
            Some(n) if steam_app_id.is_some() => n.clone(),
            Some(n) => clean_title(n),
            None => clean_title(&stem),
        };
        let parent = hit.path.parent().unwrap_or(root);
        let inner = parent.strip_prefix(root).unwrap_or(Path::new(""));
        let extra = is_tool(&stem)
            || inner.components().any(|c| EXTRA_DIRS.contains(&c.as_os_str().to_string_lossy().to_lowercase().as_str()))
            || dirs.iter().any(|d| inside(&at, d));
        let depth = game.as_ref().and_then(|g| parent.strip_prefix(g).ok()).map_or(0, |p| p.components().count());
        let group = name.unwrap_or_else(|| title.clone());
        let order = (group.to_lowercase(), game.map(|g| key(&g)).unwrap_or_default(), extra, depth, std::cmp::Reverse(hit.size), at);
        found.push((order, Entry { folder: inner.to_string_lossy().into_owned(), path: hit.path, title, steam_app_id, group, extra }));
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));
    out.entries = found.into_iter().map(|(_, e)| e).collect();
    if out.entries.len() > LIMIT {
        let games = out.entries.iter().filter(|e| !e.extra).count();
        let (mut games, mut extras) = (games.min(LIMIT), LIMIT.saturating_sub(games));
        out.entries.retain(|e| {
            let left = if e.extra { &mut extras } else { &mut games };
            let keep = *left > 0;
            *left = left.saturating_sub(1);
            keep
        });
    }
    Some(out)
}
