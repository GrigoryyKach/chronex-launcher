// The only place that talks to Rust. Outside Tauri the dev server uses src/mock.ts (never in a build).
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { readText } from '@tauri-apps/plugin-clipboard-manager';

export type Status = 'PLANS' | 'PLAYING' | 'DROPPED' | 'DONE';

export interface LaunchView {
  path: string; name: string;
  exists: boolean;
  watchable: boolean;
  steam: boolean; viaSteam: boolean;
}
/** A coming release, as src-tauri/src/upcoming.rs passes it on. `date`: a day, or a month alone. */
export interface Release { id: number; name: string; date: string; cover: string; platforms: string[]; steamAppId?: string }
export interface Releases { updated: number; games: Release[] }

export interface GameView {
  id: string; title: string; coverUrl: string; steamAppId?: string;
  status: Status;
  beat?: Beat | null; // absent: not searched yet; null: searched, nothing found
  hours: number; rating?: number; hasPlatinum: boolean; platforms: string[];
  firstLaunchAt?: number; lastPlayedAt?: number; createdAt: number;
  launch: LaunchView | null;
  finishedAt?: number;
  // `status` is the site's overall one: Done if any month is Done.
  doneBefore: boolean; // Done in an earlier month
  doneCount: number;   // months with Done
  current: Status;     // the newest month's status
  replaying: boolean;  // doneBefore and current is PLAYING
  price: number;       // 0: free
  activities: ActivityView[]; // newest first
}
export interface SessionView {
  id: string; gameId: string; hours: number;
  day: number;
  startedAt?: number; endedAt?: number;
  pending: boolean;
  note?: string;
}
export interface ActivityView { id: string; year: number; month: number; status: Status; platforms: string[]; lastPlayedAt?: number; hasPlatinum: boolean }
export interface GameDetail { // what GameView does not have
  id: string; title: string; coverUrl: string; steamAppId: string;
  price: number; rating?: number; hours: number;
  firstLaunchAt?: number; finishedAt?: number; lastPlayedAt?: number;
  activities: ActivityView[]; // newest first
}
export interface GameStats { today: number; yesterday: number; week: number; lastWeek: number; average: number; sessions: number }
export interface AskNote { sessionId: string; gameId: string; day: number; hours: number }
export interface TimerView { gameId: string; startedAt: number; watching: boolean; phase: 'waiting' | 'running' }
export interface SyncView {
  configured: boolean;
  account: { email: string; name: string } | null;
  phase: 'off' | 'idle' | 'syncing' | 'offline' | 'error' | 'expired';
  lastSyncAt?: number; pending: number; error?: string;
  missing: { kind: 'session' | 'game'; sessionId: string; title: string; hours: number; endedAt: number }[];
}
export interface Settings {
  language: 'en' | 'ru' | 'uk'; closeToTray: boolean;
  hideOnPlay: boolean; whenPlaying: 'tray' | 'minimize'; // where to, when hideOnPlay
  theme: string; // one of THEMES
  notePrompt: boolean; // ask for a note after a session
  playtime: 'map' | 'graph'; // how the dashboard shows the playtime
  autostart: boolean; // start with the system, in the tray; says what the system really has
  autoBackup: boolean; // send changes to Drive by itself; off: only "Sync now" sends
  scanFolders: string[]; // where games are looked for; changed by its own commands only
  discord: boolean; // show the game and the streak in the Discord status; computer only
}
export interface Scan { found: Found[]; bound: number; missing: string[] } // bound: found files already bound, not listed
export interface Found {
  token: string; // as from pickFile: for bindFile and addGame
  launch: LaunchView;
  suggestedTitle: string;
  steamAppId?: string;
  group: string;  // the game's folder
  folder: string; // where in the watched folder, without the file's name
  extra: boolean; // a tool or a spare file, hidden until asked for
}
export const THEMES = ['chronex', 'onyx', 'ember', 'aurora', 'sakura', 'synthwave'] as const;
export type Currency = 'USD' | 'UAH' | 'EUR';
/** `settings.timeFormat` of the site. */
export type TimeFormat = 'decimal' | 'hm';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export interface Achievement {
  id: string; // 'collector:1' — theme and step, as on the site
  theme: string;
  need: number; value: number; // the step's threshold and the theme's value now, unrounded
  rarity: Rarity;
  earned: boolean;
  at?: number; // when; absent: earned before, date unknown
}
/** A newer release. `page`: this copy cannot replace itself, so the button opens the release's page. */
export interface Update {
  version: string;
  mode: 'install' | 'page';
  phase: 'ready' | 'downloading' | 'installing';
  received: number;
  total: number; // bytes; 0: not known
  error?: string; // 'update_network' | 'update_signature' | 'update_failed'
  hidden: boolean; // "Later": the notice stays away until the next start or a newer version
  cancel?: boolean; // the phone: it installs itself, and the download can be stopped
  permission?: boolean; // the phone: Android is about to ask for "install unknown apps"
}

export interface AppState {
  version: string; platform: 'windows' | 'linux' | 'android';
  games: GameView[];
  timer: TimerView | null; sync: SyncView; settings: Settings;
  update: Update | null;
  /** Set on the first run after an update: the version before it. Given once. */
  updatedFrom?: string;
  beat: BeatState;
  discord?: 'off' | 'waiting' | 'on' | 'refused'; // absent: no such feature (the phone, a build without the id)
  askNote?: AskNote; // a session just written whose note is to be asked for
  level: LevelView;
  achievements: { earned: number; total: number; fresh: Achievement[] };
  streak: { current: number; longest: number; freezes: number; today: boolean }; // today: already counted
  currency: Currency;
  timeFormat: TimeFormat;
  profile: { name: string; rev: number; ask: boolean }; // the pictures are asked for when `rev` changes; `ask`: the nickname window is due
}
export interface Profile { name: string; avatar: string; banner: string; updatedAt: number } // pictures: data URLs, '' = none
/** The numbers of all time (src-tauri/src/profile.rs). */
export interface ProfileStats {
  games: number; played: number; done: number; dropped: number; replayed: number; platinum: number;
  rating: number | null; rated: number;
  hours: number; sessions: number; days: number; since: number | null;
  longest: { gameId: string; hours: number; day: number } | null;
  most: GameHours | null;
  favorite: { gameId: string; rating: number; runs: number; hours: number } | null;
  platform: { name: string; games: number } | null;
  timeOfDay: number | null; // night, morning, day, evening
}
export interface LevelView {
  level: number; xp: number; need: number; sessions: number;
  celebrate: { from: number; to: number; counted: boolean } | null; // until `level_seen`
}
export interface SteamAccount { steamId: string; hasKey: boolean } // the key itself never comes back
export interface SteamItem {
  appid: number; name: string; hours: number; lastPlayedAt?: number;
  local?: { gameId: string; title: string; hours: number; status: Status; byTitle: boolean }; // hours differ; absent: a new game
}
export interface SteamReview { items: SteamItem[]; blocked: number; same: number }
export interface SteamChoice { appid: number; status: Status; resolution: 'replace' | 'add' }
export interface Blocked { appid: number; name: string }
export interface Beat { main?: number; extra?: number; full?: number; igdbId: number; name: string; year?: number; manual: boolean; updatedAt: number } // hours
export interface BeatState { ready: boolean; busy: boolean; done: number; total: number; found: number; error?: string } // ready: the keys are there
export interface BeatFound { igdbId: number; name: string; year?: number; main?: number; extra?: number; full?: number }
export interface IgdbAccount { clientId: string; hasSecret: boolean }
/** A game's anniversaries today, in the order they happen to a game. */
export interface OnThisDay { gameId: string; events: { event: 'firstLaunch' | 'firstFinish' | 'lastPlayed'; year: number }[] }

export interface Dashboard {
  days: { day: number; hours: number }[];
  played: number; active: number;
  hours: Yearly; done: Yearly; dropped: Yearly; platinum: Yearly;
  spent: number; perHour: number | null;
  mostPlayed: { all: GameHours[]; year: GameHours[] };
  recent: SessionView[];
  hoursOfDay: number[];
  onThisDay: OnThisDay[];
}
export interface Yearly { total: number; year: number; lastYear: number }
export interface StreakDay { day: number; state: 'active' | 'frozen' | 'missed' | 'pending' }
export interface GameHours { gameId: string; hours: number }
// Year in Review. Hours are exact, rounded only when shown; `month` is 1-12, `day` a midnight.
export interface RecapYear { year: number; hours: number; games: number }
export interface DayTotal { day: number; sessions: number; hours: number }
export interface Recap {
  year: number;
  sessions: number; hours: number; daysPlayed: number;
  longestSession: { gameId: string; hours: number; day: number } | null;
  mostFrequent: { gameId: string; sessions: number } | null;
  mostPlayed: { gameId: string; hours: number; longest: number } | null;
  topGames: GameHours[];
  topPlatforms: { name: string; games: number }[];
  platformMonths: ({ name: string; hours: number; games: number } | null)[]; // from January
  games: number; firstDone: number; replayed: number; platinums: number;
  bestMonth: { month: number; hours: number; sessions: number; top: GameHours | null } | null;
  months: number[];
  weeks: number[]; // sessions by sevens of days from 1 January; this year's end at the current one
  mostSessionsDay: DayTotal | null;
  mostHoursDay: DayTotal | null;
  clock: { hours: number[]; percents: number[]; top: number | null }; // night, morning, day, evening
}
export interface GamePatch { // only what changed; null clears
  title?: string; coverUrl?: string; rating?: number | null;
  steamAppId?: string; price?: number; hours?: number;
  firstLaunchAt?: number | null; finishedAt?: number | null; lastPlayedAt?: number | null;
  activities?: ActivityView[]; // the whole list wanted; a new row gets a new id
  activitiesFrom?: ActivityView[]; // the list the editor opened with, sent along with `activities`
}
export interface Picked { token: string; launch: LaunchView; suggestedTitle: string; steamAppId?: string }
export interface Notice { code: string; params?: Record<string, string | number> }

export interface Backend {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  on(event: 'state' | 'notice' | 'importing', cb: (payload: any) => void): Promise<unknown>;
  window(action: 'minimize' | 'toggleMaximize' | 'close'): void;
  now(): number;
  /** Copy and cut act on the selection; reading happens on "Paste" only and is not kept. */
  clipboard: { read(): Promise<string>; write(command: 'copy' | 'cut'): void };
}

const tauri: Backend = {
  invoke,
  on: (event, cb) => listen(event, e => cb(e.payload)),
  window: action => void getCurrentWindow()[action](),
  now: Date.now,
  clipboard: { read: readText, write: command => void document.execCommand(command) },
};

const backend: Backend = import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)
  ? (await import('./mock.ts')).mock
  : tauri;

const call = <T = void>(cmd: string, args?: Record<string, unknown>) => backend.invoke<T>(cmd, args);

export const onState = (cb: (s: AppState) => void) => backend.on('state', cb);
export const onImporting = (cb: () => void) => backend.on('importing', cb);
export const onNotice = (cb: (n: Notice) => void) => backend.on('notice', cb);
export const windowAction = backend.window;
export const now = () => backend.now();
export const clipboard = backend.clipboard;

export const api = {
  getState: () => call<AppState>('get_state'),
  checkUpdate: () => call<boolean>('check_update'),
  installUpdate: () => call('install_update'),
  laterUpdate: () => call('later_update'),
  openRelease: () => call('open_release'),
  allSessions: () => call<SessionView[]>('all_sessions'),
  gameSessions: (gameId: string) => call<SessionView[]>('game_sessions', { gameId }),
  pickFile: () => call<Picked | null>('pick_file'),
  addScanFolder: () => call<boolean>('add_scan_folder'),
  removeScanFolder: (path: string) => call('remove_scan_folder', { path }),
  scan: () => call<Scan>('scan'),
  stopScan: () => call('stop_scan'),
  bindFile: (gameId: string, token: string, viaSteam: boolean) => call('bind_file', { gameId, token, viaSteam }),
  setViaSteam: (gameId: string, viaSteam: boolean) => call('set_via_steam', { gameId, viaSteam }),
  unbindFile: (gameId: string) => call('unbind_file', { gameId }),
  addGame: (title: string, token: string | undefined, viaSteam: boolean, steamAppId: string | undefined, coverUrl: string | undefined) =>
    call<string>('add_game', { title, token, viaSteam, steamAppId, coverUrl }),
  clearLibrary: () => call('clear_library'),
  levelSeen: () => call('level_seen'),
  streakDays: () => call<StreakDay[]>('streak_days'),
  setSetting: (key: 'currency' | 'timeFormat', value: Currency | TimeFormat) => call('set_setting', { key, value }),
  achievements: () => call<Achievement[]>('achievements'),
  achievementsSeen: (ids: string[]) => call('achievements_seen', { ids }),
  deleteSession: (sessionId: string) => call('delete_session', { sessionId }),
  deleteGame: (gameId: string) => call('delete_game', { gameId }),
  dashboard: () => call<Dashboard>('dashboard'),
  profileStats: () => call<ProfileStats>('profile_stats'),
  profileGet: () => call<Profile>('profile_get'),
  profileSave: (name: string, avatar: string, banner: string) => call('profile_save', { name, avatar, banner }),
  /** The nickname window: a name, or null for "Later". */
  profileAnswer: (name: string | null) => call('profile_answer', { name }),
  dayGames: (day: number) => call<GameHours[]>('day_games', { day }),
  editGame: (gameId: string, patch: GamePatch) => call('edit_game', { gameId, patch }),
  setStatus: (gameId: string, status: Status) => call('set_status', { gameId, status }),
  play: (gameId: string) => call('play', { gameId }),
  startTimer: (gameId: string) => call('start_timer', { gameId }),
  stopTimer: () => call('stop_timer'),
  discardTimer: () => call('discard_timer'),
  importFile: () => call<number | null>('import_file'),
  signIn: () => call('sign_in'),
  signOut: () => call('sign_out'),
  syncNow: () => call('sync_now'),
  resolveMissing: (addBack: boolean) => call('resolve_missing', { addBack }),
  setSettings: (settings: Settings) => call('set_settings', { settings }),
  openDataFolder: () => call('open_data_folder'),
  openSite: () => call('open_site'),
  openSupport: () => call('open_support'),
  upcoming: () => call<Releases>('upcoming'),
  openIgdbSite: () => call('open_igdb_site'),
  steamAccount: () => call<SteamAccount>('steam_account'),
  steamFetch: (steamId: string, key?: string) => call<SteamReview>('steam_fetch', { steamId, key }),
  steamImport: (choices: SteamChoice[]) => call<{ added: number; updated: number }>('steam_import', { choices }),
  steamForget: () => call('steam_forget'),
  openSteamHelp: (which: 'id' | 'key') => call('open_steam_help', { which }),
  blocklist: () => call<Blocked[]>('blocklist'),
  steamBlock: (appid: number, name: string) => call('steam_block', { appid, name }),
  steamUnblock: (appid: number) => call('steam_unblock', { appid }),
  clearBlocklist: () => call('clear_blocklist'),
  exportBackup: () => call<string>('export_backup'),
  revealBackup: () => call('reveal_backup'),
  igdbAccount: () => call<IgdbAccount>('igdb_account'),
  igdbSave: (clientId: string, secret?: string) => call('igdb_save', { clientId, secret }),
  igdbForget: () => call('igdb_forget'),
  beatFind: (gameId: string) => call('beat_find', { gameId }),
  beatFindAll: () => call('beat_find_all'),
  beatStop: () => call('beat_stop'),
  beatSearch: (query: string) => call<BeatFound[]>('beat_search', { query }),
  beatChoose: (gameId: string, igdbId: number | null) => call('beat_choose', { gameId, igdbId }),
  openIgdbHelp: () => call('open_igdb_help'),
  openIgdb: (gameId: string) => call('open_igdb', { gameId }),
  recapYears: () => call<RecapYear[]>('recap_years'),
  recap: (year: number) => call<Recap>('recap', { year }),
  saveRecap: (year: number, png: string) => call<string>('save_recap', { year, png }),
  shareRecap: (year: number, png: string) => call('share_recap', { year, png }), // the phone's share sheet
  coverImage: (gameId: string) => call<string | null>('cover_image', { gameId }),
  gameDetail: (gameId: string) => call<GameDetail>('game_detail', { gameId }),
  gameStats: (gameId: string) => call<GameStats>('game_stats', { gameId }),
  setNote: (sessionId: string, text: string) => call('set_note', { sessionId, text }),
  noteAsked: () => call('note_asked'),
};
