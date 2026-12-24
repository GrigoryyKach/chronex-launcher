// Dev-server stand-in for the Rust core: an invented library behind the same contract.
// URL: ?scene=running|waiting|first|empty|missing|offline|error|expired|nokeys|off|loading|loadfail|one|many|long|linux
//      (many = 564 games with long titles, blank = signed in with no games)
//      Level: ?seen=none (counted window) or ?seen=N (levels gained since N); `first` fills up on import.
//      Achievements: ?ach=none|few|many|all (how far the collection is, default many), ?got=N (N of them new),
//      &cur=UAH. __mock.unlock(...ids) earns more.
//      &lang=ru|uk  &now=21:40  &fail=set_status:locked,edit_game:cover. Sent commands are listed in window.__calls.
import type { Theme } from './achievements.ts';
import { TABLE } from './mockAchievements.ts';
import type { Achievement, AppState, Backend, Dashboard, GameHours, GameView, Notice, SessionView, Status } from './api.ts';
import { midnight, weekStart } from './days.ts';

const params = new URLSearchParams(location.search);
const scene = params.get('scene') ?? 'default';
const fails = new Map((params.get('fail') ?? '').split(',').filter(Boolean).map(f => [f.split(':')[0], f.split(':')[1]] as const));
const [hh, mm] = (params.get('now') ?? '21:40').split(':').map(Number);
const offset = new Date().setHours(hh, mm, 0, 0) - Date.now();
const now = () => Date.now() + offset;
const HOUR = 3_600_000;
const at = (back: number, h: number, m = 0) => new Date(midnight(now(), back)).setHours(h, m);

function art(title: string, hue: number): string {
  const name = title.slice(0, 18).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="hsl(${hue} 32% 24%)"/><circle cx="290" cy="170" r="130" fill="hsl(${hue} 42% 40%)"/><path d="M0 420 130 290 250 410 330 340 400 400V600H0Z" fill="hsl(${hue} 38% 14%)"/><text x="30" y="555" font-family="sans-serif" font-size="34" font-weight="700" fill="hsl(${hue} 30% 90%)">${name}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const launch = (file: string, extra: Partial<NonNullable<GameView['launch']>> = {}) =>
  ({ path: `D:\\Games\\${file.replace(/\.\w+$/, '')}\\${file}`, name: file, exists: true, watchable: true, steam: false, viaSteam: false, ...extra });

function game(i: number, title: string, status: Status, extra: Partial<GameView> = {}): GameView {
  return {
    id: `g${i}`, title, coverUrl: art(title, (i * 47 + 12) % 360), status, hours: 0, hasPlatinum: false, platforms: ['PC'],
    createdAt: at(800 - i, 12), launch: null, doneBefore: false, doneCount: status === 'DONE' ? 1 : 0, current: status, replaying: false, ...extra,
  };
}

let games: GameView[] = [
  game(1, 'Lantern Deep', 'PLAYING', { launch: launch('LanternDeep.exe', { steam: true, viaSteam: true }), rating: 9 }),
  game(2, 'Salt Road Courier', 'PLAYING', { launch: launch('courier.exe') }),
  game(3, 'Northwind Relay', 'DONE', { launch: launch('relay.lnk', { watchable: false }), hasPlatinum: true, rating: 8.5, finishedAt: at(5, 22), doneCount: 2, platforms: ['PC', 'PS5'] }),
  game(4, 'Paper Citadel', 'PLANS', { launch: launch('citadel.exe', { exists: false }) }),
  game(5, 'Orchard of Glass', 'DONE', { rating: 7, finishedAt: at(70, 21) }),
  game(6, 'Kestrel Nine', 'DROPPED'),
  game(7, 'Mothlight', 'PLANS'),
  game(8, 'Ferro & Ash', 'DONE', { coverUrl: '', hasPlatinum: true, doneBefore: true, finishedAt: at(90, 20) }),
  game(9, 'Tidewater Keep', 'PLAYING'),
  game(10, 'Small Hours', 'PLANS'),
  game(11, 'Cinder Parish', 'DONE', { finishedAt: at(380, 20), doneBefore: true, current: 'PLAYING', replaying: true }),
  game(12, 'Vellum', 'PLANS', { coverUrl: '' }),
];

// Two years of play, the same on every load. Each game has a span of days (ago) when it was played.
let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const spans: [string, number, number, number][] = [ // game, from days ago, to, weight
  ['g1', 75, 0, 5], ['g2', 130, 1, 2], ['g3', 320, 4, 2], ['g5', 260, 70, 2], ['g6', 500, 420, 1], ['g8', 640, 90, 2], ['g9', 420, 8, 1], ['g11', 760, 380, 3],
];
const sessions: SessionView[] = [];
const add = (gameId: string, back: number, h: number, m: number, minutes: number, extra: Partial<SessionView> = {}) => {
  const startedAt = at(back, h, m), endedAt = startedAt + minutes * 60_000;
  sessions.push({ id: `s${sessions.length + 1}`, gameId, hours: minutes / 60, day: midnight(endedAt), startedAt, endedAt, pending: false, ...extra });
};
for (let back = 760; back > 0; back--) {
  const open = spans.filter(([, from, to]) => back <= from && back >= to);
  const weekend = [0, 6].includes(new Date(at(back, 12)).getDay());
  if (!open.length || (back > 12 && random() > (weekend ? 0.85 : 0.55))) continue;
  const pool = open.flatMap(([id, , , w]) => Array<string>(w).fill(id));
  const count = random() > 0.75 ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const long = weekend && random() > 0.7;
    add(pool[Math.floor(random() * pool.length)], back, i ? 9 + Math.floor(random() * 6) : 18 + Math.floor(random() * 4), Math.floor(random() * 60),
      25 + Math.floor(random() * (long ? 330 : 110)));
  }
}
add('g2', 0, 8, 15, 40);
add('g3', 0, 13, 5, 70);
add('g1', 0, 18, 20, 95, { pending: true });
sessions.push({ id: 'untimed', gameId: 'g2', hours: 1.5, day: at(0, 0), pending: false });

if (scene === 'one') games = games.slice(0, 1);
if (scene === 'many') games = Array.from({ length: 564 }, (_, i) => i < 12 ? games[i] : game(i + 1, `${games[i % 12].title}: ${['Definitive Edition', 'The Long Way Back to the Lighthouse', 'Remastered'][i % 3]} ${Math.floor(i / 12) + 1}`, games[i % 12].status));
if (scene === 'long') games[0].title = 'The Extraordinarily Long Chronicle of the Lighthouse Keeper Who Forgot the Sea: Definitive Edition';
if (scene === 'first' || scene === 'blank') games = [];
if (scene === 'empty') games = games.map(g => ({ ...g, status: 'PLANS', hasPlatinum: false, finishedAt: undefined, doneBefore: false, doneCount: 0, current: 'PLANS', replaying: false, rating: undefined }));
let history = scene === 'first' || scene === 'blank' || scene === 'empty' ? [] : sessions.filter(s => games.some(g => g.id === s.gameId));

const newest = (a: SessionView, b: SessionView) => b.day - a.day || (b.endedAt ?? 0) - (a.endedAt ?? 0);
function recount(): void {
  for (const g of games) {
    const own = history.filter(s => s.gameId === g.id);
    g.hours = own.reduce((n, s) => n + s.hours, 0);
    g.firstLaunchAt = own.length ? Math.min(...own.map(s => s.startedAt ?? s.day)) : undefined;
    g.lastPlayedAt = own.length ? Math.max(...own.map(s => s.endedAt ?? s.day)) : undefined;
  }
}
recount();

function sumBy(list: SessionView[]): GameHours[] {
  const by = new Map<string, number>();
  for (const s of list) by.set(s.gameId, (by.get(s.gameId) ?? 0) + s.hours);
  return [...by].map(([gameId, hours]) => ({ gameId, hours })).sort((a, b) => b.hours - a.hours);
}

function dashboard(): Dashboard {
  const days = new Map<number, number>();
  const hoursOfDay = Array<number>(24).fill(0);
  for (const s of history) {
    days.set(s.day, (days.get(s.day) ?? 0) + s.hours);
    for (let t = s.startedAt ?? 0; t < (s.endedAt ?? 0);) {
      const d = new Date(t), next = Math.min(s.endedAt!, t + (60 - d.getMinutes()) * 60_000);
      hoursOfDay[d.getHours()] += (next - t) / HOUR;
      t = next;
    }
  }
  const sorted = [...days].map(([day, hours]) => ({ day, hours })).sort((a, b) => a.day - b.day);
  const sum = (from: number, to = Infinity) => sorted.filter(d => d.day >= from && d.day < to).reduce((n, d) => n + d.hours, 0);
  const year = new Date(now()).getFullYear(), january = new Date(year, 0, 1).getTime(), monday = weekStart(now());
  let streak = 0, best = 0, run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run = i && midnight(sorted[i].day, 1) === sorted[i - 1].day ? run + 1 : 1;
    best = Math.max(best, run);
  }
  if (sorted.length && sorted[sorted.length - 1].day >= midnight(now(), 1)) streak = run;
  return {
    days: sorted, week: sum(monday), prevWeek: sum(midnight(monday, 7), monday), year: sum(january), total: sum(0),
    streak, bestStreak: best,
    doneThisYear: games.filter(g => g.finishedAt && g.finishedAt >= january).length,
    platinum: games.filter(g => g.hasPlatinum).length,
    mostPlayed: { all: sumBy(history).slice(0, 5), year: sumBy(history.filter(s => s.day >= january)).slice(0, 5) },
    recent: [...history].sort(newest).slice(0, 5),
    hoursOfDay,
    onThisDay: history.length && games.length > 8 ? [{ gameId: 'g8', event: 'firstLaunch', year: year - 2 }, { gameId: 'g5', event: 'firstFinish', year: year - 1 }] : [],
  };
}

// The core's formula: a session is worth more per hour when long, a level costs more the higher it is.
const raw = (hours: number) => { const h = Math.min(hours, 12); return 800 * h * (1 + 0.5 * Math.min(h, 4) / 4); };
let seen: number | null = 0;
function level(): AppState['level'] {
  let left = history.reduce((n, s) => n + raw(s.hours), 0), level = 1;
  while (left >= 1000 * (1 + 0.55 * (level - 1))) left -= 1000 * (1 + 0.55 * (level++ - 1));
  const celebrate = history.length && level > (seen ?? 1) ? { from: seen ?? 1, to: level, counted: seen === null } : null;
  return { level, xp: Math.floor(left / (1 + 0.55 * (level - 1))), need: 1000, sessions: history.length, celebrate };
}
const asked = params.get('seen');
seen = asked === 'none' ? null : asked ? Number(asked) : level().level;
if (scene === 'first' || scene === 'blank') seen = null;

// Each theme's value; what reaches a threshold is earned.
const AMOUNTS: Record<string, number[]> = { // in the order of TABLE
  none: [], few: [56, 2, 0, 0, 64, 12],
  many: [262, 5, 7240, 6.5, 1327.4, 318, 12, 57, 6, 18, 7, 120, 3, 9, 21, 27],
  all: Array<number>(16).fill(1_000_000),
};
const amounts = AMOUNTS[params.get('ach') ?? (scene === 'first' || scene === 'blank' || scene === 'empty' ? 'none' : 'many')] ?? [];
const KINDS = { C: 'common', U: 'uncommon', R: 'rare', E: 'epic', L: 'legendary' } as const;
const achievements: Achievement[] = (Object.keys(TABLE) as Theme[]).flatMap((theme, t) => TABLE[theme].map((step, i) => {
  const need = parseInt(step), value = amounts[t] ?? 0;
  return { id: `${theme}:${i + 1}`, theme, need, value, rarity: KINDS[step.slice(-1) as keyof typeof KINDS], earned: value >= need, at: value >= need ? at(t + i * 19, 20) : undefined };
}));
const summary = (fresh: Achievement[]): AppState['achievements'] =>
  ({ earned: achievements.filter(a => a.earned).length, total: achievements.length, fresh, currency: params.get('cur') ?? 'USD' });
/** Earns these (or keeps them earned) and reports them as not told yet. */
function unlock(...ids: string[]): void {
  const list = achievements.filter(a => ids.includes(a.id));
  for (const a of list) Object.assign(a, { earned: true, value: Math.max(a.value, a.need), at: now() });
  state.achievements = summary([...state.achievements.fresh, ...list]);
}

const state: AppState = {
  achievements: summary(achievements.filter(a => a.earned).slice(0, Number(params.get('got') ?? 0))),
  level: level(),
  version: '0.8.0', platform: scene === 'linux' ? 'linux' : 'windows', games,
  timer: scene === 'running' || scene === 'waiting' ? { gameId: games[0].id, startedAt: now() - (scene === 'waiting' ? 8_000 : 4_472_000), watching: true, phase: scene === 'waiting' ? 'waiting' : 'running' } : null,
  sync: {
    configured: scene !== 'nokeys',
    account: ['nokeys', 'off', 'first'].includes(scene) ? null : { email: 'player@example.com', name: 'Demo Player' },
    phase: ['nokeys', 'off', 'first'].includes(scene) ? 'off' : scene === 'offline' || scene === 'error' || scene === 'expired' ? scene : 'idle',
    lastSyncAt: ['nokeys', 'off', 'first'].includes(scene) ? undefined : at(0, 19, 58),
    pending: scene === 'offline' ? 2 : 0,
    error: scene === 'error' ? params.get('code') ?? 'http' : undefined,
    missing: scene === 'missing' ? [{ kind: 'session', sessionId: 's4', title: games[0].title, hours: 1.58, endedAt: at(0, 19, 55) }, { kind: 'game', sessionId: 'g9', title: 'Northwind Relay', hours: 0, endedAt: at(0, 14, 15) }] : [],
  },
  settings: { language: (params.get('lang') as 'en') || 'en', whenPlaying: 'tray', closeToTray: true },
};

const listeners: Record<string, ((payload: any) => void)[]> = { state: [], notice: [], importing: [] };
const emit = () => { state.level = level(); listeners.state.forEach(cb => cb(structuredClone(state))); };
const notify = (n: Notice) => listeners.notice.forEach(cb => cb(n));
const find = (id: unknown) => state.games.find(g => g.id === id)!;
const calls: [string, unknown?][] = [];
function fill(): void {
  state.games.push(game(1, 'Lantern Deep', 'PLAYING'), game(2, 'Salt Road Courier', 'PLANS'));
  history = sessions.filter(s => s.gameId === 'g1' || s.gameId === 'g2');
  recount();
}
let picks = 0;
let fake = 'Pasted title';

const commands: Record<string, (a: any) => unknown> = {
  get_state: () => {
    if (scene === 'loading') return new Promise(() => {});
    if (scene === 'loadfail' && calls.length === 1) throw 'failed';
    return structuredClone(state);
  },
  game_sessions: ({ gameId }) => history.filter(s => s.gameId === gameId).sort(newest),
  dashboard,
  day_games: ({ day }) => sumBy(history.filter(s => s.day === day)),
  edit_game: ({ gameId, patch }) => {
    const g = find(gameId);
    if (patch.title !== undefined) {
      if (state.games.some(o => o !== g && o.title.toLowerCase() === patch.title.toLowerCase())) throw 'duplicate';
      g.title = patch.title;
    }
    if (patch.coverUrl !== undefined) g.coverUrl = patch.coverUrl;
    if (patch.rating !== undefined) g.rating = patch.rating || undefined;
  },
  delete_session: ({ sessionId }) => {
    history = history.filter(s => s.id !== sessionId);
    recount();
  },
  delete_game: ({ gameId }) => {
    if (state.timer?.gameId === gameId) throw 'busy';
    state.games.splice(state.games.findIndex(g => g.id === gameId), 1);
    history = history.filter(s => s.gameId !== gameId);
  },
  set_status: ({ gameId, status }) => {
    const g = find(gameId);
    if (g.doneBefore && status === 'PLANS') throw 'locked';
    if (status === 'DONE') { g.doneCount += g.current === 'DONE' && !g.doneBefore ? 0 : 1; g.finishedAt ??= now(); }
    g.current = status;
    g.status = g.doneBefore || status === 'DONE' ? 'DONE' : status;
    g.replaying = g.doneBefore && status === 'PLAYING';
    if (!g.doneBefore && status !== 'DONE') { g.finishedAt = undefined; g.doneCount = 0; }
  },
  achievements: () => achievements,
  achievements_seen: ({ ids }) => { state.achievements = summary(state.achievements.fresh.filter(a => !ids.includes(a.id))); },
  level_seen: () => { seen = Math.max(seen ?? 1, level().level); },
  pick_file: () => ({ token: `t${++picks}`, launch: launch('HollowPeak.exe', { steam: true, viaSteam: true }), suggestedTitle: 'Hollow Peak', steamAppId: '0' }),
  bind_file: ({ gameId, viaSteam }) => { find(gameId).launch = launch('HollowPeak.exe', { steam: true, viaSteam }); },
  set_via_steam: ({ gameId, viaSteam }) => { find(gameId).launch!.viaSteam = viaSteam; },
  unbind_file: ({ gameId }) => { find(gameId).launch = null; },
  add_game: ({ title, token, viaSteam, coverUrl }) => {
    if (state.games.some(g => g.title.toLowerCase() === title.toLowerCase())) throw 'duplicate';
    const g = game(state.games.length + 1, title, 'PLANS', { coverUrl: coverUrl ?? '', createdAt: now(), launch: token ? launch('HollowPeak.exe', { steam: true, viaSteam }) : null });
    state.games.push(g);
    return g.id;
  },
  play: ({ gameId }) => { if (state.timer) throw 'busy'; state.timer = { gameId, startedAt: now(), watching: find(gameId).launch!.watchable, phase: 'waiting' }; setTimeout(() => { if (state.timer) { state.timer.phase = 'running'; emit(); } }, 4000); },
  start_timer: ({ gameId }) => { if (state.timer) throw 'busy'; state.timer = { gameId, startedAt: now(), watching: false, phase: 'running' }; },
  stop_timer: () => {
    const t = state.timer!;
    const hours = (now() - t.startedAt) / HOUR;
    history = [...history, { id: `n${now()}`, gameId: t.gameId, hours, day: midnight(now()), startedAt: t.startedAt, endedAt: now(), pending: true }];
    state.timer = null;
    recount();
    notify({ code: 'session_saved', params: { title: find(t.gameId).title, hours, xp: Math.round(raw(hours) / (1 + 0.55 * (level().level - 1))) } });
  },
  discard_timer: () => { state.timer = null; },
  // Into an empty library: the games and their history arrive, and the levels are counted at once.
  import_file: async () => {
    listeners.importing.forEach(cb => cb(undefined));
    await new Promise(ok => setTimeout(ok, 700));
    if (!state.games.length) { fill(); unlock(...achievements.filter(a => a.need <= 100 || a.theme === 'collector').slice(0, 15).map(a => a.id)); }
    return 12;
  },
  sign_in: () => { state.sync.account = { email: 'player@example.com', name: 'Demo Player' }; state.sync.phase = 'idle'; },
  sign_out: () => { state.sync.account = null; state.sync.phase = 'off'; },
  sync_now: () => {
    state.sync.lastSyncAt = now();
    state.sync.phase = scene === 'blank' ? 'syncing' : 'idle';
    if (scene === 'blank') { state.sync.lastSyncAt = undefined; setTimeout(() => { fill(); state.sync.phase = 'idle'; state.sync.lastSyncAt = now(); emit(); }, 1500); }
  },
  clear_library: () => {
    if (state.timer) throw 'busy';
    state.games.splice(0);
    history = [];
    seen = null;
    Object.assign(state.sync, { account: null, phase: 'off', pending: 0, missing: [], lastSyncAt: undefined, error: undefined });
  },
  resolve_missing: () => { state.sync.missing = []; },
  set_settings: ({ settings }) => { state.settings = settings; },
  open_data_folder: () => {}, open_site: () => {}, open_support: () => {},
};

const READ_ONLY = ['get_state', 'achievements', 'game_sessions', 'dashboard', 'day_games', 'pick_file', 'open_data_folder', 'open_site', 'open_support'];

export const mock: Backend = {
  async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    calls.push([cmd, args]);
    if (fails.has(cmd)) throw fails.get(cmd) ?? 'failed';
    const result = await commands[cmd](args ?? {});
    if (!READ_ONLY.includes(cmd)) emit();
    return structuredClone(result) as T;
  },
  on: async (event, cb) => void listeners[event].push(cb),
  window: action => void calls.push([`window.${action}`]),
  now,
  // A stand-in: the real clipboard is never read or written here.
  clipboard: {
    read: async () => { calls.push(['clipboard.read']); return fake; },
    write: command => {
      calls.push([`clipboard.${command}`]);
      const field = document.activeElement as HTMLInputElement | null;
      fake = field?.selectionStart != null ? field.value.slice(field.selectionStart, field.selectionEnd!) : String(getSelection());
      if (command === 'cut') document.execCommand('delete');
    },
  },
};

/** For the level window: hours played somewhere else arrive with the next state. */
const addHours = (n: number) => { for (; n > 0; n -= 4) history = [...history, { id: `x${history.length}`, gameId: state.games[0].id, hours: 4, day: midnight(now()), pending: false }]; };
Object.assign(window, { __calls: calls, __mock: { state, emit, notify, addHours, unlock } });
