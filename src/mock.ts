// Dev-server stand-in for the Rust core: an invented library behind the same contract.
// URL: ?scene=running|waiting|first|missing|offline|error|expired|nokeys|off|loading|loadfail|one|many|long|linux
//      &lang=ru|uk  &now=21:40. Sent commands are listed in window.__calls.
import type { AppState, Backend, GameView, Notice, SessionView, Status } from './api.ts';
import { midnight } from './day.ts';

const params = new URLSearchParams(location.search);
const scene = params.get('scene') ?? 'default';
const [hh, mm] = (params.get('now') ?? '21:40').split(':').map(Number);
const offset = new Date().setHours(hh, mm, 0, 0) - Date.now();
const now = () => Date.now() + offset;
const HOUR = 3_600_000, DAY = 24 * HOUR;
const at = (back: number, h: number, m = 0) => new Date(midnight(now(), back)).setHours(h, m);

function art(title: string, hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="hsl(${hue} 32% 24%)"/><circle cx="290" cy="170" r="130" fill="hsl(${hue} 42% 40%)"/><path d="M0 420 130 290 250 410 330 340 400 400V600H0Z" fill="hsl(${hue} 38% 14%)"/><text x="30" y="555" font-family="sans-serif" font-size="34" font-weight="700" fill="hsl(${hue} 30% 90%)">${title.slice(0, 18)}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const launch = (file: string, extra: Partial<NonNullable<GameView['launch']>> = {}) =>
  ({ path: `D:\\Games\\${file.replace(/\.\w+$/, '')}\\${file}`, name: file, exists: true, watchable: true, steam: false, viaSteam: false, ...extra });

function game(i: number, title: string, status: Status, hours: number, back: number | null, extra: Partial<GameView> = {}): GameView {
  return {
    id: `g${i}`, title, coverUrl: art(title, (i * 47 + 12) % 360), status, hours, hasPlatinum: false, platforms: ['PC'],
    lastPlayedAt: back === null ? undefined : at(back, 20), createdAt: at(100 + i, 12), launch: null, ...extra,
  };
}

let games: GameView[] = [
  game(1, 'Lantern Deep', 'PLAYING', 46.5, 0, { launch: launch('LanternDeep.exe', { steam: true, viaSteam: true }), rating: 9 }),
  game(2, 'Salt Road Courier', 'PLAYING', 12.2, 1, { launch: launch('courier.exe') }),
  game(3, 'Northwind Relay', 'DONE', 81, 3, { launch: launch('relay.lnk', { watchable: false }), hasPlatinum: true, rating: 8 }),
  game(4, 'Paper Citadel', 'PLANS', 0, null, { launch: launch('citadel.exe', { exists: false }) }),
  game(5, 'Orchard of Glass', 'DONE', 23.7, 6, { rating: 7 }),
  game(6, 'Kestrel Nine', 'DROPPED', 3.4, 40),
  game(7, 'Mothlight', 'PLANS', 0, null),
  game(8, 'Ferro & Ash', 'DONE', 55.1, 90, { hasPlatinum: true }),
  game(9, 'Tidewater Keep', 'PLAYING', 8.6, 9),
  game(10, 'Small Hours', 'PLANS', 0, null),
  game(11, 'Cinder Parish', 'DONE', 31, 120),
  game(12, 'Vellum', 'PLANS', 0, null),
];
if (scene === 'one') games = games.slice(0, 1);
if (scene === 'many') games = Array.from({ length: 300 }, (_, i) => game(i + 1, `${games[i % 12].title} ${Math.floor(i / 12) + 1}`, games[i % 12].status, games[i % 12].hours, i % 9 ? i % 200 : null, { launch: i < 12 ? games[i].launch : null }));
if (scene === 'long') games[0].title = 'The Extraordinarily Long Chronicle of the Lighthouse Keeper Who Forgot the Sea: Definitive Edition';
if (scene === 'first') games = [];

const session = (id: string, gameId: string, back: number, h: number, m: number, minutes: number, pending = false): SessionView => {
  const startedAt = at(back, h, m), endedAt = startedAt + minutes * 60_000;
  return { id, gameId, hours: minutes / 60, day: midnight(endedAt), startedAt, endedAt, pending };
};
let week: SessionView[] = scene === 'first' ? [] : [
  session('s1', 'g1', 1, 23, 10, 105),
  session('s2', 'g2', 0, 8, 15, 40),
  session('s3', 'g3', 0, 13, 5, 70),
  session('s4', 'g1', 0, 18, 20, 95, true),
  { id: 's5', gameId: 'g2', hours: 1.5, day: at(0, 0), pending: false },
  session('s6', 'g2', 1, 19, 0, 60),
  session('s7', 'g3', 3, 16, 30, 180),
  session('s8', 'g5', 6, 21, 0, 45),
].filter(s => games.some(g => g.id === s.gameId));

const state: AppState = {
  version: '0.1.0', platform: scene === 'linux' ? 'linux' : 'windows', games, week,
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

const listeners: Record<string, ((payload: any) => void)[]> = { state: [], notice: [] };
const emit = () => listeners.state.forEach(cb => cb(structuredClone(state)));
const notify = (n: Notice) => listeners.notice.forEach(cb => cb(n));
const find = (id: unknown) => state.games.find(g => g.id === id)!;
const calls: [string, unknown?][] = [];
let picks = 0;

const commands: Record<string, (a: any) => unknown> = {
  get_state: () => {
    if (scene === 'loading') return new Promise(() => {});
    if (scene === 'loadfail' && calls.length === 1) throw 'failed';
    return structuredClone(state);
  },
  game_sessions: ({ gameId }) => state.week.filter(s => s.gameId === gameId).sort((a, b) => b.day - a.day || (b.endedAt ?? 0) - (a.endedAt ?? 0)),
  pick_file: () => ({ token: `t${++picks}`, launch: launch('HollowPeak.exe', { steam: true, viaSteam: true }), suggestedTitle: 'Hollow Peak', steamAppId: '0' }),
  bind_file: ({ gameId, viaSteam }) => { find(gameId).launch = launch('HollowPeak.exe', { steam: true, viaSteam }); },
  set_via_steam: ({ gameId, viaSteam }) => { find(gameId).launch!.viaSteam = viaSteam; },
  unbind_file: ({ gameId }) => { find(gameId).launch = null; },
  add_game: ({ title, token, viaSteam }) => {
    if (state.games.some(g => g.title.toLowerCase() === title.toLowerCase())) throw 'duplicate';
    const g = game(state.games.length + 1, title, 'PLANS', 0, null, { launch: token ? launch('HollowPeak.exe', { steam: true, viaSteam }) : null });
    state.games.push(g);
    return g.id;
  },
  play: ({ gameId }) => { if (state.timer) throw 'busy'; state.timer = { gameId, startedAt: now(), watching: find(gameId).launch!.watchable, phase: 'waiting' }; setTimeout(() => { if (state.timer) { state.timer.phase = 'running'; emit(); } }, 4000); },
  start_timer: ({ gameId }) => { if (state.timer) throw 'busy'; state.timer = { gameId, startedAt: now(), watching: false, phase: 'running' }; },
  stop_timer: () => {
    const t = state.timer!;
    const s: SessionView = { id: `n${now()}`, gameId: t.gameId, hours: (now() - t.startedAt) / HOUR, day: midnight(now()), startedAt: t.startedAt, endedAt: now(), pending: true };
    state.week.push(s);
    state.timer = null;
    notify({ code: 'session_saved', params: { title: find(t.gameId).title, hours: s.hours } });
  },
  discard_timer: () => { state.timer = null; },
  import_file: () => 12,
  sign_in: () => { state.sync.account = { email: 'player@example.com', name: 'Demo Player' }; state.sync.phase = 'idle'; },
  sign_out: () => { state.sync.account = null; state.sync.phase = 'off'; },
  sync_now: () => { state.sync.lastSyncAt = now(); state.sync.phase = 'idle'; },
  resolve_missing: () => { state.sync.missing = []; },
  set_settings: ({ settings }) => { state.settings = settings; },
  open_data_folder: () => {}, open_site: () => {}, open_support: () => {},
};

const READ_ONLY = ['get_state', 'game_sessions', 'pick_file', 'import_file', 'open_data_folder', 'open_site', 'open_support'];

export const mock: Backend = {
  async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    calls.push([cmd, args]);
    const result = await commands[cmd](args ?? {});
    if (!READ_ONLY.includes(cmd)) emit();
    return result as T;
  },
  on: async (event, cb) => void listeners[event].push(cb),
  window: action => void calls.push([`window.${action}`]),
  now,
};

Object.assign(window, { __calls: calls, __mock: { state, emit, notify, DAY } });
