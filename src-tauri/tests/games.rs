//! Ported from `desktop/test/games.test.js` of the Electron app.

mod common;

use chronex_launcher_lib::engine::Plan;
use chronex_launcher_lib::folder::{self, Env, Target};
use chronex_launcher_lib::procs::{self, wine_path, Proc};
use chronex_launcher_lib::watch::{matches, Event, Watcher};
use common::{Fake, Tmp};
use std::path::{Path, PathBuf};

#[test]
fn url_store_schemes_only_and_steam_app_id() {
    let url = folder::url_from_shortcut("[InternetShortcut]\r\nIconIndex=0\r\nURL=steam://rungameid/440\r\n").unwrap();
    assert_eq!(url, "steam://rungameid/440");
    assert_eq!(folder::steam_app_id(&url).as_deref(), Some("440"));
    for ok in [url.as_str(), "com.epicgames.launcher://apps/x?action=launch", "goggalaxy://openGameView/1", "uplay://launch/1/0", "origin2://game/launch?offerIds=1", "battlenet://WTCG"] {
        assert!(folder::is_store_url(ok), "{ok}");
    }
    for bad in ["https://example.com", "file:///C:/x.exe", "ms-msdt:/id", "javascript:1", ""] {
        assert!(!folder::is_store_url(bad), "{bad}");
    }
}

#[test]
fn allowed_file_types() {
    for f in ["a.exe", "a.LNK", "a.url", "a.bat", "a.cmd"] {
        assert!(folder::is_allowed_file(Path::new(f), true), "{f}");
    }
    for f in ["a.ps1", "a.msi", "a.vbs", "a"] {
        assert!(!folder::is_allowed_file(Path::new(f), true), "{f}");
    }
    assert!(folder::is_allowed_file(Path::new("/games/run"), false));
}

#[cfg(windows)]
#[test]
fn wide_folders_are_not_watched_and_steam_games_use_their_root_folder() {
    let home = Path::new("C:\\Users\\me");
    for d in ["C:\\", "D:\\", "C:\\Users", "C:\\Users\\me", "c:\\users\\ME\\Desktop", "C:\\Users\\me\\Downloads\\", "C:\\Program Files", "C:\\Program Files (x86)", "D:\\SteamLibrary\\steamapps\\common", "C:\\Windows\\System32"] {
        assert!(folder::is_wide_dir(d, home), "{d}");
    }
    assert!(!folder::is_wide_dir("D:\\Games\\Hades", home));
    assert_eq!(folder::game_dir("D:\\Lib\\steamapps\\common\\Game\\Proj\\Binaries\\Win64\\g.exe", home).unwrap(), "D:\\Lib\\steamapps\\common\\Game");
    assert_eq!(folder::game_dir("D:\\Games\\Hades\\Hades.exe", home).unwrap(), "D:\\Games\\Hades");
    assert_eq!(folder::game_dir("C:\\Users\\me\\Desktop\\tool.exe", home), None);
}

/// A Steam root with a second library holding "My Game" (app 440).
fn fake_steam(tmp: &Tmp) -> (PathBuf, PathBuf) {
    let (root, lib) = (tmp.path().join("steam"), tmp.path().join("lib"));
    std::fs::create_dir_all(root.join("steamapps")).unwrap();
    let escaped = |p: &Path| p.to_string_lossy().replace('\\', "\\\\");
    let vdf = format!("\"libraryfolders\"\n{{\n \"0\" {{ \"path\" \"{}\" }}\n \"1\" {{ \"path\" \"{}\" }}\n}}\n", escaped(&root), escaped(&lib));
    std::fs::write(root.join("steamapps").join("libraryfolders.vdf"), vdf).unwrap();
    let dir = lib.join("steamapps").join("common").join("My Game");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(lib.join("steamapps").join("appmanifest_440.acf"), "\"AppState\"\n{\n \"appid\" \"440\"\n \"installdir\" \"My Game\"\n}\n").unwrap();
    std::fs::write(lib.join("steamapps").join("appmanifest_666.acf"), "\"AppState\" { \"installdir\" \"..\" }").unwrap();
    (root, dir)
}

#[test]
fn libraryfolders_and_appmanifest_give_the_game_folder() {
    let tmp = Tmp::new();
    let (root, dir) = fake_steam(&tmp);
    assert_eq!(folder::library_paths("\"path\"  \"D:\\\\Steam Library\""), ["D:\\Steam Library"]);
    assert_eq!(folder::install_dir("\"installdir\" \"Portal 2\"").as_deref(), Some("Portal 2"));
    assert_eq!(folder::steam_game_dir("440", std::slice::from_ref(&root)), Some(dir));
    assert_eq!(folder::steam_game_dir("1", std::slice::from_ref(&root)), None);
    assert_eq!(folder::steam_game_dir("666", &[root]), None); // never outside "common"
}

#[cfg(windows)]
#[test]
fn resolve_exe_url_lnk_with_arguments_stores_and_bat() {
    let tmp = Tmp::new();
    let (root, dir) = fake_steam(&tmp);
    let url = tmp.path().join("g.url");
    std::fs::write(&url, "[InternetShortcut]\r\nURL=steam://rungameid/440\r\n").unwrap();
    let steam_exe = root.join("steam.exe").to_string_lossy().into_owned();
    let read_lnk = move |f: &Path| {
        let (target, args): (String, &str) = match f.file_name()?.to_str()? {
            "game.lnk" => ("D:\\Games\\Hades\\Hades.exe".into(), "-windowed"),
            "steam.lnk" => (steam_exe.clone(), "-silent -applaunch 440"),
            "bare.lnk" => ("C:\\Program Files (x86)\\Steam\\steam.exe".into(), ""),
            "epic.lnk" => ("C:\\Epic\\EpicGamesLauncher.exe".into(), ""),
            "doc.lnk" => ("D:\\x\\readme.txt".into(), ""),
            _ => return None,
        };
        Some((target, args.to_string()))
    };
    let roots = move || vec![root.clone()];
    let env = Env { home: dirs::home_dir().unwrap(), read_lnk: &read_lnk, steam_roots: &roots };
    let r = |f: &str| folder::resolve_target(Path::new(f), &env);
    let hades = Some(Target { exe: Some("D:\\Games\\Hades\\Hades.exe".into()), dir: Some("D:\\Games\\Hades".into()), store: false });
    let steam = Some(Target { exe: None, dir: Some(dir.to_string_lossy().into_owned()), store: false });
    assert_eq!(r("D:\\Games\\Hades\\Hades.exe"), hades);
    assert_eq!(r(&url.to_string_lossy()), steam);
    assert_eq!(r("C:\\x\\game.lnk"), hades);
    assert_eq!(r("C:\\x\\steam.lnk"), steam);
    for f in ["C:\\x\\bare.lnk", "C:\\x\\epic.lnk", "C:\\x\\doc.lnk", "D:\\Games\\Hades\\run.bat", "C:\\x\\missing.url"] {
        assert_eq!(r(f), None, "{f}");
    }
}

fn proc(pid: u32, path: &str) -> Proc {
    Proc { pid, name: path.rsplit(['\\', '/']).next().unwrap().into(), path: path.into() }
}

#[test]
fn matching_folder_exe_hidden_path_and_leftovers() {
    let t = Target { exe: Some("D:\\G\\game.exe".into()), dir: Some("D:\\G".into()), store: false };
    let m = |p: &str| matches(&proc(1, p), &t, true);
    assert!(m("d:\\g\\bin\\real.exe"));
    assert!(matches(&Proc { pid: 1, name: "Game.exe".into(), path: String::new() }, &t, true));
    assert!(!m("D:\\Games2\\x.exe"));
    for left in ["UnityCrashHandler64.exe", "CrashReportClient.exe", "crashpad_handler.exe", "EasyAntiCheat_EOS.exe", "BEService_x64.exe"] {
        assert!(!m(&format!("D:\\G\\{left}")), "{left}");
    }
    // Proton
    assert_eq!(wine_path("Z:\\home\\me\\g\\g.exe"), "/home/me/g/g.exe");
    let proton = Proc { pid: 1, name: "g.exe".into(), path: wine_path("S:\\common\\My Game\\g.exe") };
    let target = Target { exe: None, dir: Some("/home/me/.steam/steam/steamapps/common/My Game".into()), store: false };
    assert!(matches(&proton, &target, false));
}

// ───────── watcher on a fake clock and process list ─────────

const START: i64 = 1_000_000;

fn p(pid: u32, name: &str) -> Proc {
    proc(pid, &format!("D:\\G\\{name}"))
}

fn target() -> Target {
    Target { exe: Some("D:\\G\\launcher.exe".into()), dir: Some("D:\\G".into()), store: false }
}

struct Rig {
    _tmp: Option<Tmp>,
    file: PathBuf,
    fake: Fake,
    watcher: Watcher,
    events: Vec<Event>,
}

impl Rig {
    fn new() -> Rig {
        let tmp = Tmp::new();
        let mut rig = Rig::on(tmp.path().join("watch.json"), Fake::at(START));
        rig._tmp = Some(tmp);
        rig
    }
    fn on(file: PathBuf, fake: Fake) -> Rig {
        let watcher = Watcher::load(file.clone(), Box::new(fake.clone())).unwrap();
        Rig { _tmp: None, file, fake, watcher, events: Vec::new() }
    }
    fn collect(&mut self) {
        self.events.extend(self.watcher.events());
        self.watcher.clear_events();
    }
    /// Advance time in polls of 1 s.
    fn run(&mut self, seconds: i64, procs: Option<Vec<Proc>>) {
        if let Some(procs) = procs {
            self.fake.set(procs);
        }
        for _ in 0..seconds {
            self.fake.advance(1000);
            self.watcher.tick();
            self.collect();
        }
    }
    fn start_with(&mut self, target: Target) {
        self.watcher.prepare("g1", Some(target));
        assert!(self.watcher.track("g1", START));
    }
    fn start(&mut self) {
        self.start_with(target());
    }
    fn kinds(&self) -> Vec<&'static str> {
        self.events
            .iter()
            .map(|e| match e {
                Event::Closed { .. } => "closed",
                Event::NotDetected { .. } => "not-detected",
                Event::Resumed { .. } => "resumed",
            })
            .collect()
    }
    fn ended_at(&self, i: usize) -> i64 {
        match self.events[i] {
            Event::Closed { ended_at, .. } => ended_at,
            _ => panic!("not closed"),
        }
    }
}

#[test]
fn a_normal_exit_ends_the_session_within_2s_at_the_last_time_seen() {
    let mut r = Rig::new();
    r.start();
    r.run(120, Some(vec![p(1, "launcher.exe")]));
    let scans = r.fake.0.lock().unwrap().scans;
    assert!(scans < 50, "{scans}"); // the full list is not read every second
    let last_seen = r.fake.now();
    r.run(1, Some(vec![]));
    assert!(r.events.is_empty());
    r.run(1, None);
    assert_eq!(r.kinds(), ["closed"]);
    assert_eq!(r.ended_at(0), last_seen);
    r.run(70, None);
    assert_eq!(r.kinds(), ["closed"]);
    assert!(!r.watcher.lingering()); // polling stops after the minute of looking again
}

#[test]
fn a_game_started_through_steam_and_left_after_40s_ends_at_once() {
    let mut r = Rig::new();
    r.start_with(Target { exe: None, dir: Some("D:\\G".into()), store: false });
    r.run(6, Some(vec![]));
    r.run(40, Some(vec![p(1, "real.exe")]));
    r.run(3, Some(vec![]));
    assert_eq!(r.kinds(), ["closed"]);
}

#[test]
fn a_loader_that_hands_over_without_a_gap_is_one_session() {
    let mut r = Rig::new();
    r.start();
    r.run(30, Some(vec![p(1, "launcher.exe")]));
    r.run(90, Some(vec![p(2, "real.exe")]));
    assert!(r.events.is_empty());
    r.run(3, Some(vec![]));
    assert_eq!(r.kinds(), ["closed"]);
}

#[test]
fn a_game_that_comes_back_20s_later_gets_a_new_timer_and_is_watched_again() {
    let mut r = Rig::new();
    r.start();
    r.run(30, Some(vec![p(1, "launcher.exe")]));
    r.run(20, Some(vec![]));
    assert_eq!(r.kinds(), ["closed"]);
    let back = r.fake.now();
    r.run(10, Some(vec![p(2, "real.exe")]));
    assert_eq!(r.kinds(), ["closed", "resumed"]);
    let Event::Resumed { started_at, .. } = r.events[1] else { panic!() };
    assert!(started_at > back && started_at <= back + 3000);
    r.watcher.sync(Some(started_at)); // the timer took it
    r.run(30, None);
    r.run(3, Some(vec![]));
    assert_eq!(r.kinds(), ["closed", "resumed", "closed"]);
    assert!(matches!(r.events[2], Event::Closed { started_at: s, .. } if s == started_at));
}

#[test]
fn a_restart_within_the_first_10s_is_one_session() {
    let mut r = Rig::new();
    r.start();
    r.run(6, Some(vec![p(1, "launcher.exe")]));
    r.run(45, Some(vec![]));
    r.run(60, Some(vec![p(3, "launcher.exe")]));
    assert!(r.events.is_empty());
    let last_seen = r.fake.now();
    r.run(3, Some(vec![]));
    assert_eq!(r.ended_at(0), last_seen);
}

#[test]
fn after_a_manual_stop_the_game_is_not_picked_up_again() {
    let mut r = Rig::new();
    r.start();
    r.run(30, Some(vec![p(1, "launcher.exe")]));
    r.watcher.sync(None);
    r.run(10, Some(vec![]));
    r.run(20, Some(vec![p(2, "launcher.exe")]));
    assert!(r.events.is_empty());
}

#[test]
fn a_timer_started_after_the_exit_ends_the_looking_and_a_flash_is_not_a_return() {
    let mut r = Rig::new();
    r.start();
    r.run(30, Some(vec![p(1, "launcher.exe")]));
    r.run(3, Some(vec![]));
    r.watcher.sync(None); // the session was written
    assert!(r.watcher.lingering());
    r.run(3, Some(vec![p(2, "helper.exe")]));
    r.run(10, Some(vec![]));
    assert_eq!(r.kinds(), ["closed"]);
    r.watcher.sync(Some(START + 1));
    assert!(!r.watcher.lingering());
    r.run(20, Some(vec![p(3, "launcher.exe")]));
    assert_eq!(r.kinds(), ["closed"]);
}

#[test]
fn a_game_that_never_appears_is_reported_once() {
    let mut r = Rig::new();
    r.start();
    r.run(177, Some(vec![]));
    assert!(r.events.is_empty());
    r.run(60, None);
    assert_eq!(r.kinds(), ["not-detected"]);
}

#[test]
fn anti_cheat_left_behind_and_helpers_running_before_the_launch_do_not_count() {
    let mut r = Rig::new();
    r.fake.set(vec![p(7, "updater.exe")]);
    r.start();
    r.run(90, Some(vec![p(7, "updater.exe"), p(1, "launcher.exe"), p(2, "EasyAntiCheat.exe")]));
    r.run(3, Some(vec![p(7, "updater.exe"), p(2, "EasyAntiCheat.exe")]));
    assert_eq!(r.kinds(), ["closed"]);
}

#[test]
fn a_game_already_running_is_followed() {
    let mut r = Rig::new();
    r.fake.set(vec![p(5, "launcher.exe")]);
    r.start();
    r.run(90, None);
    assert!(r.events.is_empty());
    r.run(3, Some(vec![]));
    assert_eq!(r.kinds(), ["closed"]);
}

#[test]
fn after_a_crash_it_goes_on_while_the_game_runs_else_ends_at_the_last_time_seen() {
    let mut a = Rig::new();
    a.start();
    a.run(90, Some(vec![p(1, "launcher.exe")]));
    let saved: serde_json::Value = serde_json::from_slice(&std::fs::read(&a.file).unwrap()).unwrap();
    assert!(a.fake.now() - saved["watch"]["seen_at"].as_i64().or(saved["watch"]["seenAt"].as_i64()).unwrap() <= 30_000);

    let fake = Fake::at(a.fake.now() + 3_600_000);
    fake.set(vec![p(1, "launcher.exe")]);
    let mut running = Rig::on(a.file.clone(), fake);
    running.watcher.resume();
    running.collect();
    assert!(running.events.is_empty());
    running.watcher.save();

    let mut gone = Rig::on(a.file.clone(), Fake::at(running.fake.now() + 3_600_000));
    gone.watcher.resume();
    assert_eq!(gone.watcher.events().len(), 1);
    gone.collect();
    assert_eq!(gone.ended_at(0), running.fake.now());
}

#[test]
fn events_survive_restarts_until_cleared() {
    let mut a = Rig::new();
    a.start();
    a.run(90, Some(vec![p(1, "launcher.exe")]));
    a.fake.set(vec![]);
    for _ in 0..3 {
        a.fake.advance(1000);
        a.watcher.tick();
    }
    let mut again = Rig::on(a.file.clone(), Fake::at(a.fake.now()));
    assert_eq!(again.watcher.events().len(), 1);
    again.watcher.clear_events();
    assert!(Rig::on(a.file.clone(), Fake::at(START)).watcher.events().is_empty());
}

/// A watched game, saved to disk; then the launcher goes away and comes back.
fn restarted(after_ms: i64, procs: Vec<Proc>, uptime: Option<i64>) -> (Rig, Rig, i64) {
    let mut before = Rig::new();
    before.start();
    before.run(90, Some(vec![p(1, "launcher.exe")]));
    before.watcher.save();
    let seen_at = before.fake.now();
    let fake = Fake::at(seen_at + after_ms);
    fake.set(procs);
    if let Some(uptime) = uptime {
        fake.0.lock().unwrap().uptime = uptime;
    }
    let mut r = Rig::on(before.file.clone(), fake);
    r.watcher.resume();
    r.collect();
    (before, r, seen_at)
}

#[test]
fn an_update_during_the_game_keeps_watching_the_same_process() {
    let (_b, r, _) = restarted(20_000, vec![p(1, "launcher.exe")], None);
    assert!(r.events.is_empty());
}

#[test]
fn a_new_copy_opened_8_hours_later_is_not_the_same_session() {
    let (_b, r, seen_at) = restarted(8 * 3_600_000, vec![p(99, "launcher.exe")], None);
    assert_eq!(r.ended_at(0), seen_at);
}

#[test]
fn after_a_reboot_even_a_matching_process_id_ends_the_session() {
    let (_b, r, seen_at) = restarted(8 * 3_600_000, vec![p(1, "launcher.exe")], Some(600_000));
    assert_eq!(r.ended_at(0), seen_at);
}

#[test]
fn a_loader_handing_over_at_that_moment_is_waited_for() {
    let (_b, mut r, _) = restarted(20_000, vec![], None);
    assert!(r.events.is_empty());
    r.run(9, Some(vec![p(2, "real.exe")]));
    assert!(r.events.is_empty());
}

#[test]
fn the_process_list_on_disk_follows_the_game_at_once() {
    let mut r = Rig::new();
    r.start();
    r.run(9, Some(vec![p(1, "launcher.exe")]));
    r.run(3, Some(vec![p(2, "real.exe")]));
    let saved: serde_json::Value = serde_json::from_slice(&std::fs::read(&r.file).unwrap()).unwrap();
    assert_eq!(saved["watch"]["alive"], serde_json::json!(["2|D:\\G\\real.exe"]));
}

#[test]
fn a_game_never_seen_is_not_picked_up_after_the_wait() {
    let mut a = Rig::new();
    a.start();
    let fake = Fake::at(START + 8 * 3_600_000);
    fake.set(vec![p(5, "launcher.exe")]);
    let mut b = Rig::on(a.file.clone(), fake);
    b.watcher.resume();
    b.collect();
    assert_eq!(b.kinds(), ["not-detected"]);
}

#[test]
fn nothing_to_watch_tracks_nothing_and_a_broken_file_is_set_aside() {
    let tmp = Tmp::new();
    let file = tmp.path().join("watch.json");
    std::fs::write(&file, "{broken").unwrap();
    let mut r = Rig::on(file, Fake::at(START));
    r.watcher.prepare("g1", None);
    assert!(!r.watcher.track("g1", START));
    assert!(std::fs::read_dir(tmp.path()).unwrap().any(|e| e.unwrap().file_name().to_string_lossy().contains(".broken-")));
}

#[test]
fn a_game_asked_from_steam_gets_no_long_wait_even_after_a_short_run() {
    let mut r = Rig::new();
    r.start_with(Target { store: true, ..target() });
    r.run(6, Some(vec![p(1, "launcher.exe")]));
    r.run(3, Some(vec![]));
    assert_eq!(r.kinds(), ["closed"]);
}

// ───────── bound files and launching (through the engine) ─────────

struct LaunchRig {
    tmp: Tmp,
    fake: Fake,
    engine: chronex_launcher_lib::engine::Engine,
}

impl LaunchRig {
    fn new() -> LaunchRig {
        let tmp = Tmp::new();
        let fake = Fake::at(1_800_000_000_000);
        let engine = common::engine(&tmp.path().join("data"), &fake);
        LaunchRig { tmp, fake, engine }
    }
    fn file(&self, name: &str, text: &str) -> PathBuf {
        let file = self.tmp.path().join(name);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, text).unwrap();
        file
    }
    fn game(&mut self, title: &str, file: &Path) -> String {
        let token = self.engine.pick(file.to_path_buf(), &common::env()).unwrap().token;
        self.engine.add_game(title, Some(&token), true, None, None).unwrap()
    }
}

#[test]
fn only_a_picked_file_can_be_bound() {
    let mut r = LaunchRig::new();
    let game = r.file("game.exe", "x");
    let id = r.engine.add_game("Game", None, true, None, None).unwrap();
    assert_eq!(r.engine.bind_file(&id, "not-a-token", true), Err("failed"));
    assert_eq!(r.engine.bind_file(&id, &game.to_string_lossy(), true), Err("failed"));
    let token = r.engine.pick(game, &common::env()).unwrap().token;
    assert_eq!(r.engine.bind_file("__proto__", &token, true), Err("failed"));
    assert_eq!(r.engine.bind_file(&id, &token, true), Ok(()));
    let merged = r.engine.merged();
    assert_eq!(r.engine.games(&merged, &common::env())[0].launch.as_ref().unwrap().name, "game.exe");
    if cfg!(windows) {
        let script = r.file("x.ps1", "x");
        assert_eq!(r.engine.pick(script, &common::env()).err(), Some("unsupported"));
    }
}

#[test]
fn play_starts_only_the_stored_file_and_refusals_leave_no_timer() {
    let mut r = LaunchRig::new();
    assert_eq!(r.engine.prepare_play("nothing", &common::env()), Err("missing"));
    let game = r.file("game/game.exe", "x");
    let id = r.game("Game", &game);
    assert_eq!(r.engine.prepare_play(&id, &common::env()), Ok(Plan::File(game.clone())));
    // A second click while the first one is starting.
    assert_eq!(r.engine.prepare_play(&id, &common::env()), Err("busy"));
    assert_eq!(r.engine.start_timer(&id), Err("busy"));
    // "No" in the administrator prompt.
    assert_eq!(r.engine.finish_play(&id, Err("failed")), Err("failed"));
    assert!(r.engine.timer().is_none());

    assert!(r.engine.prepare_play(&id, &common::env()).is_ok());
    assert_eq!(r.engine.finish_play(&id, Ok(())), Ok(()));
    let timer = r.engine.timer().unwrap();
    // Watched on Linux too: the game may be a native program or an .exe under Wine.
    assert_eq!((timer.watching, timer.phase), (true, "waiting"));
    assert_eq!(r.engine.prepare_play(&id, &common::env()), Err("busy"));
    r.engine.discard_timer();
    assert!(r.engine.timer().is_none());

    std::fs::remove_file(&game).unwrap();
    assert_eq!(r.engine.prepare_play(&id, &common::env()), Err("missing"));
}

#[cfg(windows)]
#[test]
fn a_web_link_in_a_url_file_is_refused() {
    let mut r = LaunchRig::new();
    let bad = r.file("web.url", "[InternetShortcut]\nURL=https://example.com\n");
    assert_eq!(chronex_launcher_lib::launch::run(&Plan::File(bad)), Err("unsupported"));
    let _ = &mut r;
}

#[cfg(windows)]
#[test]
fn a_steam_game_starts_through_steam_unless_switched_off() {
    let mut r = LaunchRig::new();
    let exe = r.file("lib/steamapps/common/My Game/bin/game.exe", "x");
    r.file("lib/steamapps/appmanifest_10.acf", "\"AppState\" { \"installdir\" \"Other\" }");
    r.file("lib/steamapps/appmanifest_440.acf", "\"AppState\" { \"appid\" \"999\" \"installdir\" \"my game\" }");
    assert_eq!(folder::steam_id_of(&exe.to_string_lossy().to_uppercase()).as_deref(), Some("440"));
    assert_eq!(folder::steam_id_of("D:\\Games\\Hades\\Hades.exe"), None);

    let picked = r.engine.pick(exe.clone(), &common::env()).unwrap();
    assert_eq!(picked.steam_app_id.as_deref(), Some("440"));
    assert_eq!(picked.suggested_title, "My Game");
    assert!(picked.launch.steam && picked.launch.via_steam && picked.launch.watchable);
    let id = r.engine.add_game("My Game", Some(&picked.token), true, picked.steam_app_id.as_deref(), None).unwrap();
    assert!(r.engine.merged()["games"][0]["coverUrl"].as_str().unwrap().contains("/440/library_600x900.jpg"));

    assert_eq!(r.engine.prepare_play(&id, &common::env()), Ok(Plan::Url("steam://rungameid/440".into())));
    assert_eq!(r.engine.finish_play(&id, Ok(())), Ok(()));
    r.engine.discard_timer();

    r.engine.set_via_steam(&id, false).unwrap();
    assert_eq!(r.engine.prepare_play(&id, &common::env()), Ok(Plan::File(exe)));
    let _ = &r.fake;
}

#[test]
fn a_binding_and_a_broken_launch_file() {
    let mut r = LaunchRig::new();
    let game = r.file("game.exe", "x");
    let id = r.game("Game", &game);
    r.engine.unbind_file(&id).unwrap();
    assert_eq!(r.engine.prepare_play(&id, &common::env()), Err("missing"));
    let data = r.tmp.path().join("data");
    std::fs::write(data.join("launch.json"), "{nope").unwrap();
    let mut engine = common::engine(&data, &r.fake);
    assert_eq!(engine.prepare_play(&id, &common::env()), Err("missing"));
}

#[test]
fn quick_check_of_one_process_alive_gone_or_another_program_under_the_same_id() {
    if !cfg!(any(windows, target_os = "linux")) {
        return;
    }
    let mut child = if cfg!(windows) {
        std::process::Command::new("ping").args(["-n", "60", "127.0.0.1"]).stdout(std::process::Stdio::null()).spawn().unwrap()
    } else {
        std::process::Command::new("sleep").arg("60").spawn().unwrap()
    };
    let mut found = None;
    for _ in 0..50 {
        found = procs::list().unwrap().into_iter().find(|p| p.pid == child.id() && !p.path.is_empty());
        if found.is_some() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let proc = found.expect("the child is in the list");
    assert!(procs::is_alive(&proc));
    assert!(!procs::is_alive(&Proc { path: proc.path.clone() + "x", ..proc.clone() }));
    assert!(!procs::is_alive(&Proc { path: String::new(), ..proc.clone() }));
    child.kill().unwrap();
    child.wait().unwrap();
    assert!(!procs::is_alive(&proc));
}

#[cfg(windows)]
#[test]
fn a_real_shortcut_gives_its_target_and_arguments() {
    let tmp = Tmp::new();
    let lnk = tmp.path().join("game.lnk");
    let target = std::env::current_exe().unwrap();
    let script = "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath = $env:TARGET; $s.Arguments = '-applaunch 440'; $s.Save()";
    let ok = std::process::Command::new("powershell").args(["-NoProfile", "-Command", script]).env("LNK", &lnk).env("TARGET", &target).status().unwrap();
    assert!(ok.success());
    let (to, args) = chronex_launcher_lib::launch::read_lnk(&lnk).unwrap();
    assert_eq!((to.to_lowercase(), args.as_str()), (target.to_string_lossy().to_lowercase(), "-applaunch 440"));
}
