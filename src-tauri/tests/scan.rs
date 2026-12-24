//! Finding games in folders: what is listed, what is hidden, what it is called.

mod common;

use chronex_launcher_lib::engine::Scan;
use chronex_launcher_lib::folder::Env;
use chronex_launcher_lib::scan;
use common::{engine, no_lnk, no_roots, Fake, Tmp};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

fn env<'a>(home: &Path, lnk: &'a dyn Fn(&Path) -> Option<(String, String)>) -> Env<'a> {
    Env { home: home.to_path_buf(), read_lnk: lnk, steam_roots: &no_roots }
}

/// An empty file that the system calls a program; `rel` uses `/`.
fn file(root: &Path, rel: &str, bytes: usize) -> PathBuf {
    let path = rel.split('/').fold(root.to_path_buf(), |p, s| p.join(s));
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, vec![0u8; bytes]).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    path
}

fn run(roots: &[PathBuf], bound: Vec<PathBuf>) -> scan::Outcome {
    let tmp = Path::new("/nowhere");
    scan::run(roots, || bound, None, &env(tmp, &no_lnk), &AtomicBool::new(false)).unwrap()
}

fn names(out: &scan::Outcome) -> Vec<(String, bool)> {
    out.entries.iter().map(|e| (e.path.file_name().unwrap().to_string_lossy().into_owned(), e.extra)).collect()
}

#[cfg(windows)]
#[test]
fn nested_folders_order_groups_and_titles() {
    let t = Tmp::new();
    let root = t.path();
    file(root, "loose_game.v1.2.3.exe", 1);
    file(root, "Games/Dead_Cells v1.5/bin/deeper.exe", 9);
    file(root, "Games/Dead_Cells v1.5/small.exe", 1);
    file(root, "Games/Dead_Cells v1.5/big.exe", 5);
    file(root, "Games/Dead_Cells v1.5/unins000.exe", 50);
    file(root, "Games/shelfless.exe", 1);
    file(root, "Alpha.Protocol (64-bit)/a.exe", 1);
    file(root, "Alpha.Protocol (64-bit)/readme.txt", 1);
    file(root, "SteamLibrary/steamapps/common/Hades II/x64/Hades2.exe", 1);
    std::fs::write(root.join("SteamLibrary/steamapps/appmanifest_42.acf"), "\"installdir\" \"Hades II\"").unwrap();
    let out = run(&[root.to_path_buf()], Vec::new());
    let got: Vec<_> = out.entries.iter().map(|e| (e.group.as_str(), e.title.as_str(), e.path.file_name().unwrap().to_str().unwrap(), e.extra)).collect();
    assert_eq!(got, [
        ("Alpha.Protocol (64-bit)", "Alpha Protocol", "a.exe", false),
        ("Dead_Cells v1.5", "Dead Cells", "big.exe", false),
        ("Dead_Cells v1.5", "Dead Cells", "small.exe", false),
        ("Dead_Cells v1.5", "Dead Cells", "deeper.exe", false),
        ("Dead_Cells v1.5", "Dead Cells", "unins000.exe", true),
        ("Hades II", "Hades II", "Hades2.exe", false),
        ("loose game", "loose game", "loose_game.v1.2.3.exe", false),
        ("shelfless", "shelfless", "shelfless.exe", false),
    ]);
    let hades = out.entries.iter().find(|e| e.group == "Hades II").unwrap();
    assert_eq!(hades.steam_app_id.as_deref(), Some("42"));
    assert_eq!(hades.folder, "SteamLibrary\\steamapps\\common\\Hades II\\x64");
    assert_eq!(out.entries[0].folder, "Alpha.Protocol (64-bit)");
}

#[test]
fn titles_are_cleaned_and_never_empty() {
    for (from, to) in [("Game-Win64-Shipping", "Game"), ("My_Game.Name x64", "My Game Name"), ("Portal 2.5 v1.0", "Portal 2.5"), ("Mr. Nutz", "Mr. Nutz"), ("x64", "x64"), ("_", "_")] {
        assert_eq!(scan::clean_title(from), to, "{from}");
    }
}

#[test]
fn tools_are_hidden_and_games_are_not() {
    for t in ["unins000", "Uninstall", "vc_redist.x64", "vcredist_x86", "DXSETUP", "dotNetFx40", "UnityCrashHandler64", "CrashReportClient", "UEPrereqSetup_x64", "setup", "Setup_v2", "setup_witcher_3", "GameInstaller",
        "EasyAntiCheat_Setup", "BEService_x64", "QtWebEngineHelper", "steamwebhelper", "AutoUpdater", "CefSharp.BrowserSubprocess", "7z", "ffmpeg"] {
        assert!(scan::is_tool(t), "{t}");
    }
    for g in ["Setup Wizard Simulator", "SetupWizard", "Hades", "Unstoppable", "Install Wizard Story", "Helpers of Magic"] {
        assert!(!scan::is_tool(g), "{g}");
    }
}

#[test]
fn redistributable_folders_are_hidden() {
    let t = Tmp::new();
    let ext = if cfg!(windows) { "a.exe" } else { "a.sh" };
    for dir in ["_CommonRedist", "Redist", "DirectX", "__Installer", "Support"] {
        file(t.path(), &format!("Game/{dir}/{ext}"), 1);
    }
    let out = run(&[t.path().to_path_buf()], Vec::new());
    assert_eq!((out.entries.len(), out.entries.iter().filter(|e| e.extra).count()), (5, 5));
}

#[cfg(windows)]
#[test]
fn bound_files_are_left_out_however_they_are_written_and_their_neighbours_are_hidden() {
    let t = Tmp::new();
    let root = t.path();
    let a = file(root, "A/a.exe", 1);
    file(root, "A/launcher.exe", 1);
    let b = file(root, "B/b.exe", 1);
    file(root, "C/c.exe", 1);
    // a file bound in the chosen folder itself does not hide the folder's other games
    let loose = file(root, "loose.exe", 1);
    file(root, "other.exe", 1);
    let lnk = t.path().join("to-b.lnk");
    let target = b.to_string_lossy().into_owned();
    let read = move |_: &Path| Some((target.clone(), String::new()));
    let bound = vec![PathBuf::from(a.to_string_lossy().to_uppercase().replace('\\', "/")), lnk, loose];
    let out = scan::run(&[root.to_path_buf()], || bound, None, &env(Path::new("/nowhere"), &read), &AtomicBool::new(false)).unwrap();
    assert_eq!(out.bound, 3);
    assert_eq!(names(&out), [("launcher.exe".into(), true), ("c.exe".into(), false), ("other.exe".into(), false)]);
}

#[cfg(windows)]
#[test]
fn overlapping_folders_links_missing_folders_and_stopping() {
    let t = Tmp::new();
    let root = t.path().join("root");
    file(&root, "A/a.exe", 1);
    let junction = root.join("A").join("again");
    assert!(std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&junction).arg(&root).output().unwrap().status.success());
    let gone = t.path().join("gone");
    let out = run(&[root.join("A"), root.clone(), gone.clone()], Vec::new());
    assert_eq!(out.entries.len(), 1);
    assert_eq!(out.entries[0].group, "A"); // told from the widest folder
    assert_eq!(out.missing, [gone.to_string_lossy().into_owned()]);
    std::fs::remove_dir(&junction).unwrap(); // the link only, before the folder is cleared
    assert!(scan::run(&[root], Vec::new, None, &env(t.path(), &no_lnk), &AtomicBool::new(true)).is_none());
}

#[test]
fn folders_are_kept_once_and_settings_cannot_change_them() {
    let t = Tmp::new();
    let fake = Fake::at(1_000_000);
    let mut e = engine(t.path(), &fake);
    let dir = t.path().join("Games");
    e.add_scan_folder(dir.clone()).unwrap();
    assert_eq!(e.add_scan_folder(dir.clone()), Err("folder_known"));
    assert_eq!(e.add_scan_folder(dir.join("sub")), Err("folder_known"));
    e.add_scan_folder(t.path().to_path_buf()).unwrap(); // a wider one
    let mut settings = e.settings.clone();
    settings.scan_folders = vec!["elsewhere".into()];
    e.set_settings(settings).unwrap();
    assert_eq!(e.settings.scan_folders.len(), 2);
    e.remove_scan_folder(&dir.to_string_lossy()).unwrap();
    assert_eq!(engine(t.path(), &fake).settings.scan_folders, [t.path().to_string_lossy().into_owned()]);
}

#[test]
fn tokens_of_a_search_work_like_picked_ones_until_the_next() {
    let t = Tmp::new();
    let fake = Fake::at(1_000_000);
    let mut e = engine(&t.path().join("data"), &fake);
    let games = t.path().join("games");
    let exe = file(&games, if cfg!(windows) { "A/a.exe" } else { "A/a.sh" }, 1);
    let search = |e: &mut chronex_launcher_lib::engine::Engine| -> Scan {
        let out = run(std::slice::from_ref(&games), e.bound_files());
        e.keep_scan(out, &env(t.path(), &no_lnk))
    };
    let first = search(&mut e).found.remove(0);
    let second = search(&mut e).found.remove(0);
    assert!(second.launch.exists && second.launch.watchable);
    assert_eq!(second.launch.path, exe.to_string_lossy());
    assert!(e.add_game("A", Some(&first.token), true, None, None).is_err());
    e.add_game("A", Some(&second.token), true, None, None).unwrap();
    let after = search(&mut e);
    assert_eq!((after.found.len(), after.bound), (0, 1));
}

#[test]
fn more_than_the_limit_drops_hidden_files_first_and_twenty_thousand_are_quick() {
    let t = Tmp::new();
    let ext = if cfg!(windows) { "exe" } else { "sh" };
    for i in 0..20_000 {
        let name = if i % 100 == 0 { format!("game{i}") } else { format!("tool{i}_setup") };
        file(t.path(), &format!("g{:03}/s{}/{name}.{ext}", i / 40, i % 4), 0);
    }
    let start = std::time::Instant::now();
    let out = run(&[t.path().to_path_buf()], Vec::new());
    println!("20 000 files: {:?}", start.elapsed());
    assert_eq!(out.entries.len(), scan::LIMIT);
    assert_eq!(out.entries.iter().filter(|e| !e.extra).count(), 200);
}

#[test]
fn a_chosen_game_folder_names_the_files_of_its_build_folders() {
    let t = Tmp::new();
    let ext = if cfg!(windows) { "exe" } else { "sh" };
    let game = t.path().join("Hollow_Peak");
    file(&game, &format!("bin/x64/HollowPeak.{ext}"), 1);
    file(&game, &format!("Binaries/Win64/HollowPeak-Win64-Shipping.{ext}"), 1);
    file(&game, &format!("start.{ext}"), 1);
    let shelf = t.path().join("Games");
    file(&shelf, &format!("Other Game/bin/o.{ext}"), 1);
    file(&shelf, &format!("bin/loose.{ext}"), 1);
    let out = run(&[game, shelf], Vec::new());
    let got: Vec<_> = out.entries.iter().map(|e| (e.group.as_str(), e.title.as_str())).collect();
    // a shelf is never one game, and a file right in the chosen folder is named by itself
    assert_eq!(got, [("bin", "bin"), ("Hollow_Peak", "Hollow Peak"), ("Hollow_Peak", "Hollow Peak"), ("Other Game", "Other Game"), ("start", "start")]);
}
