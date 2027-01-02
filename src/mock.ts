// Dev-server stand-in for the Rust core: an invented library behind the same contract.
// URL: ?scene=running|waiting|first|empty|missing|offline|error|expired|nokeys|off|loading|loadfail|one|many|long|linux
//      ?platform=android: the phone's library has no launch files, folders or self-update.
//      (many = 564 games with long titles, blank = signed in with no games)
//      Level: ?seen=none (counted window) or ?seen=N (levels gained since N); `first` fills up on import.
//      Achievements: ?ach=none|few|many|all (how far the collection is, default many), ?got=N (N of them new),
//      &cur=UAH. __mock.unlock(...ids) earns more.
//      Steam: ?steam=saved (a key is kept) | same (nothing differs) | 1000, &slow. Keys that fail: bad, private,
//      limit, offline, fail, busy.
//      Time to beat: ?beat=nokeys | busy. Secret "bad" is refused; a search for "zzz", "fail", "offline", "limit".
//      Folders: ?folders=none|new|tools|many|missing, ?scanslow. Default: three games' files in two watched folders.
//      Filters: ?dual (Kestrel Nine dropped on PC, done on PS5), ?lib=300 (that many games).
//      Notes: ?ask (a note is asked for at start), ?notes=none, ?many=1000 (sessions of the first game).
//      Pictures: ?covers=mix (some games have none, some have one that does not open).
//      Discord: ?discord=off|waiting|on|refused (default off); none: a build without the application id.
//      Look: ?theme=onyx. Streak: ?streak=cold (today not yet) | zero. Cards: ?prev=none, ?big, ?spent=0
//      Widths: ?huge (years of heavy play, long names), &hours=591.1666 (the recap's total).
//      &lang=ru|uk  &now=21:40  &fail=set_status:locked,edit_game:cover. Sent commands are listed in window.__calls.
import type { Theme } from './achievements.ts';
import { TABLE } from './mockAchievements.ts';
import type { Profile, ProfileStats, Achievement, Found, Scan, GamePatch, AppState, Backend, Beat, BeatFound, Blocked, IgdbAccount, SteamAccount, SteamChoice, SteamItem, SteamReview, Releases, Currency, TimeFormat, Dashboard, GameHours, GameView, Notice, SessionView, Status, StreakDay, Yearly, Update } from './api.ts';
import { midnight } from './days.ts';
import { recapCommands } from './mockRecap.ts';

const params = new URLSearchParams(location.search);
const scene = params.get('scene') ?? 'default';
const fails = new Map((params.get('fail') ?? '').split(',').filter(Boolean).map(f => [f.split(':')[0], f.split(':')[1]] as const));
const [hh, mm] = (params.get('now') ?? '21:40').split(':').map(Number);
const offset = new Date().setHours(hh, mm, 0, 0) - Date.now();
const now = () => Date.now() + offset;
const phone = params.get('platform') === 'android';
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
    createdAt: at(800 - i, 12), price: i % 4 === 0 ? 0 : i === 5 ? 12.99 : (i * 17) % 40 + 8, activities: [], launch: null, doneBefore: false, doneCount: status === 'DONE' ? 1 : 0, current: status, replaying: false, ...extra,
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

for (let i = 0; i < Number(params.get('many') ?? 0); i++) add('g1', 800 + Math.floor(i / 2), 10 + (i % 2) * 8, 0, 30 + (i % 90), { id: `old${i}` });

const lib = Number(params.get('lib') ?? 0);
if (lib) games = Array.from({ length: lib }, (_, i) => i < 12 ? games[i] : game(i + 1, `${games[i % 12].title} ${i + 1}`, games[i % 12].status, { platforms: [['PC'], ['PS5'], ['PC', 'Steam Deck'], ['Nintendo Switch']][i % 4] }));
// ?otd=N: N games have an anniversary today.
for (let i = games.length; i < Number(params.get('otd') ?? 0); i++) games.push(game(i + 1, `${games[i % 12].title} ${i + 1}`, games[i % 12].status));
if (scene === 'one') games = games.slice(0, 1);
if (scene === 'many') games = Array.from({ length: 564 }, (_, i) => i < 12 ? games[i] : game(i + 1, `${games[i % 12].title}: ${['Definitive Edition', 'The Long Way Back to the Lighthouse', 'Remastered'][i % 3]} ${Math.floor(i / 12) + 1}`, games[i % 12].status));
if (scene === 'long') games[0].title = 'The Extraordinarily Long Chronicle of the Lighthouse Keeper Who Forgot the Sea: Definitive Edition';
if (scene === 'first' || scene === 'blank') games = [];
if (scene === 'empty') games = games.map(g => ({ ...g, status: 'PLANS', hasPlatinum: false, finishedAt: undefined, doneBefore: false, doneCount: 0, current: 'PLANS', replaying: false, rating: undefined }));
let history = scene === 'first' || scene === 'blank' || scene === 'empty' ? [] : sessions.filter(s => games.some(g => g.id === s.gameId));

const newest = (a: SessionView, b: SessionView) => b.day - a.day || (b.endedAt ?? 0) - (a.endedAt ?? 0);
// ?sess=N: a history of exactly N sessions; past the demo's own, a few a day going back.
if (params.has('sess')) history = history.sort(newest).slice(0, Number(params.get('sess')));
for (let i = history.length; i < Number(params.get('sess') ?? 0); i++) {
  const startedAt = at(2 + Math.floor(i / 3), 9 + (i % 3) * 4, 10), endedAt = startedAt + (20 + (i % 7) * 15) * 60_000;
  history.push({ id: `x${i}`, gameId: games[i % games.length].id, hours: (endedAt - startedAt) / 3_600_000, day: midnight(endedAt), startedAt, endedAt, pending: false });
}
// ?huge: for the widths. The first game 3016 h 29 min, all 11 456 h, in sessions of 9 h 53 min within this year.
if (params.has('huge')) {
  games[0].title = 'The Extraordinarily Long Chronicle of the Lighthouse Keeper Who Forgot the Sea: Definitive Edition';
  Object.assign(games[0], { platforms: ['Xbox Series X/S', 'Nintendo Switch 2', 'Steam Deck'], price: 123_456 });
  let n = 0;
  const spent = (keep: (id: string) => boolean) => sessions.filter(s => keep(s.gameId)).reduce((a, s) => a + s.hours, 0);
  const fill = (gameId: string, hours: number) => {
    for (let left = Math.round((hours - spent(id => id === gameId)) * 60); left > 0; left -= 593, n++) add(gameId, 1 + n % 360, 1 + n % 9, 7, Math.min(593, left), { id: `huge${n}` });
  };
  fill('g1', 3016 + 29 / 60);
  fill('g2', 2999);
  fill('g3', 2500);
  fill('g5', 1800);
  fill('g8', 11456 - spent(id => id !== 'g8'));
  history = sessions.filter(s => games.some(g => g.id === s.gameId));
}
function recount(): void {
  for (const g of games) {
    const own = history.filter(s => s.gameId === g.id);
    g.hours = own.reduce((n, s) => n + s.hours, 0);
    g.firstLaunchAt = own.length ? Math.min(...own.map(s => s.startedAt ?? s.day)) : undefined;
    g.lastPlayedAt = own.length ? Math.max(...own.map(s => s.endedAt ?? s.day)) : undefined;
  }
}
recount();

// Notes: on every fifth session of the first games, one of them long.
if (params.get('notes') !== 'none') history.filter(s => s.gameId === 'g1' || s.gameId === 'g2').sort((a, b) => b.day - a.day).forEach((s, i) => {
  if (i % 5 === 1) s.note = i === 1 ? 'Reached the lighthouse. The boss on the stairs wants patience: wait for the third swing, then go. The key is under the second floor, behind the crates.' : 'A short evening, two side quests.';
});

// Months of play by hand, as the site keeps them.

// The months: this one, and two of last year; one game has none.
for (const g of games) {
  const year = new Date(now()).getFullYear();
  g.activities = g.id === 'g4' ? [] : [
    { id: `${g.id}-a`, year, month: new Date(now()).getMonth() + 1, status: g.current, platforms: g.platforms, hasPlatinum: false },
    { id: `${g.id}-b`, year: year - 1, month: 11, status: 'PLAYING', platforms: ['PC', 'Steam Deck'], hasPlatinum: g.hasPlatinum },
    { id: `${g.id}-c`, year: year - 1, month: 3, status: 'PLANS', platforms: ['My Handheld'], hasPlatinum: false },
  ];
}
if (params.has('lib')) for (const g of games) if (Number(g.id.slice(1)) % 8 < 3 && g.activities.length) g.activities.push({ ...g.activities[2], id: `${g.id}-d`, month: 2, platforms: ['PS4'] });
if (params.has('dual')) {
  const g = games.find(x => x.id === 'g6')!, year = new Date(now()).getFullYear();
  Object.assign(g, { status: 'DONE', current: 'DROPPED', doneBefore: true, doneCount: 1, platforms: ['PC'], activities: [
    { id: 'g6-pc', year, month: new Date(now()).getMonth() + 1, status: 'DROPPED', platforms: ['PC'], hasPlatinum: false },
    { id: 'g6-ps5', year: year - 1, month: 6, status: 'DONE', platforms: ['PS5'], hasPlatinum: false },
  ] });
}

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
  const year = new Date(now()).getFullYear(), january = new Date(year, 0, 1).getTime(), before = new Date(year - 1, 0, 1).getTime();
  const big = params.has('big');
  const yearly = (list: { at: number; n: number }[], extra: [number, number, number]): Yearly => {
    const sum = (from: number, to = Infinity) => list.filter(x => x.at >= from && x.at < to).reduce((a, x) => a + x.n, 0);
    const of: Yearly = { total: sum(-Infinity), year: sum(january), lastYear: sum(before, january) };
    if (big) { of.total += extra[0]; of.year += extra[1]; of.lastYear += extra[2]; }
    if (params.get('prev') === 'none') of.lastYear = 0;
    return of;
  };
  const count = (keep: (g: GameView) => boolean) => yearly(games.filter(keep).map(g => ({ at: g.finishedAt ?? g.lastPlayedAt ?? g.createdAt, n: 1 })), [1204, 112, 96]);
  const hours = yearly(sorted.map(d => ({ at: d.day, n: d.hours })), [11000, 940, 1210]);
  const spent = !games.length || params.get('spent') === '0' ? 0 : games.reduce((n, _, i) => n + (i * 17) % 40 + 8, 0) + (big ? 1_234_000 : 0);
  return {
    days: sorted,
    played: games.filter(g => g.lastPlayedAt || g.current !== 'PLANS').length + (big ? 1310 : 0),
    active: games.filter(g => g.status === 'PLAYING').length,
    hours, spent, perHour: hours.total >= 1 && spent > 0 ? spent / hours.total : null,
    done: count(g => g.doneCount > 0), dropped: count(g => g.status === 'DROPPED'), platinum: count(g => g.hasPlatinum),
    mostPlayed: { all: sumBy(history).slice(0, 5), year: sumBy(history.filter(s => s.day >= january)).slice(0, 5) },
    recent: [...history].sort(newest).slice(0, 6),
    hoursOfDay,
    onThisDay: anniversaries(year),
  };
}

/** As the core gives them: one entry a game, the latest year first, then by title. */
function anniversaries(year: number): Dashboard['onThisDay'] {
  const asked = params.get('otd');
  if (asked === null) return history.length && games.length > 8
    ? [{ gameId: 'g5', events: [{ event: 'firstFinish', year: year - 1 }, { event: 'lastPlayed', year: year - 1 }] }, { gameId: 'g8', events: [{ event: 'firstLaunch', year: year - 2 }] }] : [];
  return games.slice(0, Number(asked)).map((g, i): Dashboard['onThisDay'][number] => ({ gameId: g.id, events: i % 3 === 0 ? [{ event: 'firstLaunch', year: year - 1 }, { event: 'lastPlayed', year: year - 1 }]
    : i % 3 === 1 ? [{ event: 'firstLaunch', year: year - 3 }, { event: 'firstFinish', year: year - 2 }, { event: 'lastPlayed', year: year - 1 }] : [{ event: 'lastPlayed', year: year - 2 }] }))
    .sort((a, b) => Math.max(...b.events.map(e => e.year)) - Math.max(...a.events.map(e => e.year)) || titleOf(a.gameId).localeCompare(titleOf(b.gameId)));
}
const titleOf = (id: string) => games.find(g => g.id === id)!.title;

// The site's streak rules. Half a year of invented days on top of the history, so the calendar has its freezes.
function streak(): { days: StreakDay[]; summary: AppState['streak'] } {
  const mode = params.get('streak');
  const hours = new Map<number, number>();
  for (const x of history) hours.set(x.day, (hours.get(x.day) ?? 0) + x.hours);
  if (hours.size) {
    for (let back = 180; back > 0; back--) {
      const gap = back === 4 || back === 17 || back === 33 || back === 34 || (back > 88 && back < 112);
      if (gap) hours.delete(midnight(now(), back)); else hours.set(midnight(now(), back), 1);
    }
  }
  if (mode === 'cold') hours.delete(midnight(now()));
  if (mode === 'zero') for (let back = 0; back < 60; back++) hours.delete(midnight(now(), back));
  const days: StreakDay[] = [];
  const summary = { current: 0, longest: 0, freezes: 0, today: false };
  const today = midnight(now());
  for (let day = hours.size ? Math.min(...hours.keys()) : Infinity; day <= today; day = midnight(day, -1)) {
    const active = (hours.get(day) ?? 0) >= 0.5;
    if (day === today && !active) { days.push({ day, state: 'pending' }); break; }
    let state: StreakDay['state'] = 'missed';
    if (active) { state = 'active'; if (++summary.current % 7 === 0) summary.freezes++; }
    else if (summary.freezes) { state = 'frozen'; summary.freezes--; }
    else summary.current = 0;
    summary.today = day === today;
    summary.longest = Math.max(summary.longest, summary.current);
    days.push({ day, state });
  }
  return { days, summary };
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
  many: [262, 5, 7240, 6.5, 1327.4, 318, 12, 57, 6, 18, 7, 120, 3, 9, 21, 27, 34, 4, 5, 212, 3, 7, 19, 2, 5],
  all: Array<number>(25).fill(1_000_000),
};
const amounts = AMOUNTS[params.get('ach') ?? (scene === 'first' || scene === 'blank' || scene === 'empty' ? 'none' : 'many')] ?? [];
const KINDS = { C: 'common', U: 'uncommon', R: 'rare', E: 'epic', L: 'legendary' } as const;
const achievements: Achievement[] = (Object.keys(TABLE) as Theme[]).flatMap((theme, t) => TABLE[theme].map((step, i) => {
  const need = parseInt(step), value = amounts[t] ?? 0;
  return { id: `${theme}:${i + 1}`, theme, need, value, rarity: KINDS[step.slice(-1) as keyof typeof KINDS], earned: value >= need, at: value >= need ? at(t + i * 19, 20) : undefined };
}));
const summary = (fresh: Achievement[]): AppState['achievements'] =>
  ({ earned: achievements.filter(a => a.earned).length, total: achievements.length, fresh });
/** Earns these (or keeps them earned) and reports them as not told yet. */
function unlock(...ids: string[]): void {
  const list = achievements.filter(a => ids.includes(a.id));
  for (const a of list) Object.assign(a, { earned: true, value: Math.max(a.value, a.need), at: now() });
  state.achievements = summary([...state.achievements.fresh, ...list]);
}

// ?update=ready|page|downloading|installing|error|playing|updated|off (a build without a key)
function newer(): Update | null {
  const how = params.get('update');
  if (!how || how === 'updated' || how === 'off') return null;
  const u: Update = { version: '0.9.12', mode: how === 'page' ? 'page' : 'install', phase: 'ready', received: 0, total: 6_400_000, hidden: false };
  if (how === 'downloading') Object.assign(u, { phase: how, received: 3_355_443 });
  if (how === 'installing') Object.assign(u, { phase: how, received: u.total });
  if (how === 'error') u.error = 'update_network';
  return u;
}

const state: AppState = {
  beat: { ready: true, busy: false, done: 0, total: 0, found: 0 },
  achievements: summary(achievements.filter(a => a.earned).slice(0, Number(params.get('got') ?? 0))),
  level: level(),
  streak: streak().summary,
  currency: (params.get('cur') as Currency) || 'USD',
  profile: { name: '', rev: 0, ask: false },
  timeFormat: (params.get('tf') as TimeFormat) || 'decimal',
  version: '0.9.12', update: newer(), updatedFrom: params.get('update') === 'updated' ? '0.9.6' : undefined, platform: phone ? 'android' : scene === 'linux' ? 'linux' : 'windows', games,
  timer: scene === 'running' || scene === 'waiting' || params.get('update') === 'playing' ? { gameId: games[0].id, startedAt: now() - (scene === 'waiting' ? 8_000 : 4_472_000), watching: true, phase: scene === 'waiting' ? 'waiting' : 'running' } : null,
  sync: {
    configured: scene !== 'nokeys',
    account: ['nokeys', 'off', 'first'].includes(scene) ? null : { email: 'player@example.com', name: 'Demo Player' },
    phase: ['nokeys', 'off', 'first'].includes(scene) ? 'off' : scene === 'offline' || scene === 'error' || scene === 'expired' ? scene : 'idle',
    lastSyncAt: ['nokeys', 'off', 'first'].includes(scene) ? undefined : at(0, 19, 58),
    pending: Number(params.get('pending') ?? (scene === 'offline' ? 2 : 0)),
    error: scene === 'error' ? params.get('code') ?? 'http' : undefined,
    missing: scene === 'missing' ? [{ kind: 'session', sessionId: 's4', title: games[0].title, hours: 1.58, endedAt: at(0, 19, 55) }, { kind: 'game', sessionId: 'g9', title: 'Northwind Relay', hours: 0, endedAt: at(0, 14, 15) }] : [],
  },
  settings: { scanFolders: params.get('folders') === 'none' ? [] : ['D:\\Games', 'E:\\SteamLibrary\\steamapps\\common'], notePrompt: false, playtime: params.get('playtime') === 'graph' ? 'graph' : 'map', autostart: false, autoBackup: params.get('auto') !== 'off', language: (params.get('lang') as 'en') || 'en', hideOnPlay: false, whenPlaying: 'tray', theme: params.get('theme') ?? 'chronex', closeToTray: true, discord: false },
};
// Discord: ?discord=off|waiting|on|refused; none: a build without the application id.
const discord = params.get('discord') ?? 'off';
if (!phone && discord !== 'none') {
  state.discord = discord as AppState['discord'];
  state.settings.discord = discord !== 'off';
}

if (phone) {
  for (const g of state.games) g.launch = null;
  state.settings.scanFolders = [];
  if (state.update) state.update.mode = 'page';
}

const listeners: Record<string, ((payload: any) => void)[]> = { state: [], notice: [], importing: [] };
const emit = () => { state.level = level(); state.streak = streak().summary; listeners.state.forEach(cb => cb(structuredClone(state))); };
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

// Steam: an invented library of games, a few of them already in this one.
const steamMode = params.get('steam');
let steamAccount: SteamAccount = steamMode === 'saved' ? { steamId: '76561198000000000', hasKey: true } : { steamId: '', hasKey: false };
const word = ['Harbor', 'Ember', 'Signal', 'Orchid', 'Granite', 'Comet', 'Lumen', 'Briar', 'Atlas', 'Quartz'];
const noun = ['Station', 'Tactics', 'Odyssey', 'Depths', 'Rally', 'Chronicle', 'Garden', 'Protocol', 'Frontier', 'Saga', 'Keep', 'Drift'];
let blocked: Blocked[] = Array.from({ length: 40 }, (_, i) => ({ appid: 9000 + i, name: `${word[i % 10]} Soundtrack ${i + 1}` }));
let review: SteamReview | null = null;
function steamGames(): SteamItem[] {
  const conflicts: SteamItem[] = [1, 2, 3, 5, 6, 7].map(n => {
    const g = state.games.find(x => x.id === `g${n}`);
    return g ? { appid: 100 + n, name: g.title, hours: g.hours + 3 + n, lastPlayedAt: at(n, 20), local: { gameId: g.id, title: g.title, hours: g.hours, status: g.status, byTitle: n === 7 } } : null;
  }).filter(x => x !== null);
  const total = steamMode === '1000' ? 1000 : 120;
  const fresh: SteamItem[] = Array.from({ length: total - conflicts.length }, (_, i) => ({
    appid: 1000 + i,
    name: i === 4 ? 'The Extraordinarily Long Chronicle of the Lighthouse Keeper Who Forgot the Sea: Definitive Edition' : `${word[i % 10]} ${noun[i % 12]}${i >= 60 ? ` ${Math.floor(i / 60) + 1}` : ''}`,
    hours: i % 5 === 3 ? 0 : (i * 7) % 90 + 0.5, lastPlayedAt: i % 5 === 3 ? undefined : at(3 + i % 400, 19),
  }));
  return [...conflicts, ...fresh];
}

// Time to beat: all three, one, searched in vain, not searched, played past the last mark; the rest as they come.
if (params.get('covers') === 'mix') for (const [i, g] of games.entries()) if (i % 3 !== 1) g.coverUrl = i % 3 ? 'data:image/png;base64,AAAA' : '';
const beatMode = params.get('beat');
const times = (igdbId: number, name: string, year: number, main?: number, extra?: number, full?: number): Beat =>
  ({ igdbId, name, year, main, extra, full, manual: false, updatedAt: 0 });
for (const [i, g] of games.entries()) {
  g.beat = i === 0 ? times(11, g.title, 2023, 41, 70, 118) : i === 1 ? times(12, g.title, 2021, 22.5) : i === 2 ? null : i === 3 ? undefined
    : i === 4 ? times(15, g.title, 2019, 3, 5, 8) : i % 3 ? times(10 + i, g.title, 2018, 8 + i, 14 + i, 30 + i) : undefined;
}
let igdb: IgdbAccount = beatMode === 'nokeys' ? { clientId: '', hasSecret: false } : { clientId: 'demo0client0id', hasSecret: true };
state.beat = { ready: igdb.hasSecret, busy: beatMode === 'busy', done: beatMode === 'busy' ? 37 : 0, total: beatMode === 'busy' ? 120 : 0, found: 0 };
let beatRun = 0;

if (params.has('ask')) state.askNote = { sessionId: history[0].id, gameId: history[0].gameId, day: history[0].day, hours: history[0].hours };

const commands: Record<string, (a: any) => unknown> = {
  ...recapCommands(() => history, () => state.games, now),
  igdb_account: () => ({ ...igdb }),
  igdb_save: async ({ clientId, secret }: { clientId: string; secret?: string }) => {
    await new Promise(ok => setTimeout(ok, params.has('slow') ? 2000 : 250));
    if (secret === 'bad') throw 'igdb_keys';
    igdb = { clientId, hasSecret: true };
    state.beat.ready = true;
  },
  igdb_forget: () => { igdb = { clientId: '', hasSecret: false }; state.beat = { ready: false, busy: false, done: 0, total: 0, found: 0 }; },
  beat_find: async ({ gameId }) => {
    await new Promise(ok => setTimeout(ok, params.has('slow') ? 2000 : 250));
    const g = find(gameId);
    g.beat = times(99, g.title, 2020, 10, 16, 25);
  },
  beat_find_all: () => {
    const left = state.games.filter(g => !g.beat);
    const n = ++beatRun;
    state.beat = { ready: true, busy: true, done: 0, total: left.length, found: 0 };
    const step = () => {
      if (n !== beatRun) return;
      const g = left[state.beat.done++];
      g.beat = times(200 + state.beat.done, g.title, 2022, 12, 20, 33);
      state.beat.found++;
      if (state.beat.done === left.length) state.beat.busy = false;
      else setTimeout(step, params.has('slow') ? 1500 : 250);
      emit();
    };
    setTimeout(step, params.has('slow') ? 1500 : 250);
  },
  beat_stop: () => { beatRun++; state.beat.busy = false; },
  beat_search: async ({ query }: { query: string }) => {
    await new Promise(ok => setTimeout(ok, 150));
    const code = ({ fail: 'igdb_failed', offline: 'offline', limit: 'igdb_limit' } as Record<string, string>)[query];
    if (code) throw code;
    const found: BeatFound[] = query === 'zzz' ? [] : [
      { igdbId: 501, name: query, year: 2020, main: 14, extra: 22, full: 40 },
      { igdbId: 502, name: `${query}: Definitive Edition With a Very Long Subtitle Nobody Reads`, year: 2022, main: 16 },
      { igdbId: 503, name: `${query} II` },
    ];
    return found;
  },
  beat_choose: ({ gameId, igdbId }) => {
    find(gameId).beat = igdbId === null ? null : { ...times(igdbId, `Chosen ${igdbId}`, 2020, 14, 22, 40), manual: true };
  },
  open_igdb_help: () => {}, open_igdb: () => {},
  steam_account: () => ({ ...steamAccount }),
  steam_fetch: async ({ steamId, key }: { steamId: string; key?: string }) => {
    await new Promise(ok => setTimeout(ok, params.has('slow') ? 2000 : 250));
    if (!/^(https:\/\/steamcommunity\.com\/profiles\/)?\d{17}\/?$/.test(steamId)) throw 'steam_id';
    if (!key && !steamAccount.hasKey) throw 'steam_key';
    const code = ({ bad: 'steam_key', private: 'steam_private', limit: 'steam_limit', offline: 'offline', fail: 'steam_failed', busy: 'busy' } as Record<string, string>)[key ?? ''];
    if (code) throw code;
    steamAccount = { steamId: steamId.replace(/\D/g, ''), hasKey: true };
    const all = steamMode === 'same' ? [] : steamGames();
    const items = all.filter(i => !blocked.some(b => b.appid === i.appid));
    review = { items, blocked: steamMode === 'same' ? 5 : 5 + all.length - items.length, same: 3 };
    return structuredClone(review);
  },
  steam_import: async ({ choices }: { choices: SteamChoice[] }) => {
    await new Promise(ok => setTimeout(ok, params.has('slow') ? 2000 : 250));
    let added = 0, updated = 0;
    for (const c of choices) {
      const item = review!.items.find(i => i.appid === c.appid)!;
      if (item.local) {
        const g = find(item.local.gameId);
        Object.assign(g, { hours: c.resolution === 'add' ? item.local.hours + item.hours : item.hours, status: c.status, current: c.status });
        updated++;
      } else {
        state.games.push(game(state.games.length + 1, item.name, c.status, { hours: item.hours, steamAppId: String(item.appid), coverUrl: '' }));
        added++;
      }
    }
    return { added, updated };
  },
  steam_forget: () => { steamAccount = { steamId: '', hasKey: false }; },
  open_steam_help: () => {},
  blocklist: () => blocked,
  steam_block: ({ appid, name }: Blocked) => { if (!blocked.some(b => b.appid === appid)) blocked = [...blocked, { appid, name }]; },
  steam_unblock: ({ appid }) => { blocked = blocked.filter(b => b.appid !== appid); },
  clear_blocklist: () => { blocked = []; },
  export_backup: () => params.has('cancel') ? '' : `chronex-backup-${new Date(now()).toISOString().slice(0, 10)}.json`,
  reveal_backup: () => {},
  share_recap: () => {},
  get_state: () => {
    if (scene === 'loading') return new Promise(() => {});
    if (scene === 'loadfail' && calls.length === 1) throw 'failed';
    const first = structuredClone(state);
    delete state.updatedFrom; // given once
    return first;
  },
  // Nothing newer unless ?update= says so; ?fail=check_update:update_network.
  check_update: async () => {
    await new Promise(ok => setTimeout(ok, params.has('slow') ? 2000 : 250));
    if (params.get('update') === 'off') throw 'update_off';
    if (state.update) state.update.hidden = false;
    emit();
    return !!state.update;
  },
  install_update: () => {
    const u = state.update!;
    if (state.timer) throw 'playing';
    Object.assign(u, { phase: 'downloading', received: 0, error: undefined, hidden: false });
    const step = () => {
      u.received = Math.min(u.total, u.received + u.total / 4);
      if (u.received === u.total) u.phase = 'installing';
      else setTimeout(step, params.has('slow') ? 1500 : 250);
      emit();
    };
    setTimeout(step, params.has('slow') ? 1500 : 250);
  },
  later_update: () => {
    state.update!.hidden = true;
    emit();
  },
  open_release: () => {},
  game_detail: ({ gameId }) => {
    const g = find(gameId);
    return structuredClone({ id: g.id, title: g.title, coverUrl: g.coverUrl, steamAppId: g.steamAppId ?? '', price: g.price, rating: g.rating, hours: g.hours, firstLaunchAt: g.firstLaunchAt, finishedAt: g.finishedAt, lastPlayedAt: g.lastPlayedAt,
      activities: [...g.activities].sort((a, b) => b.year - a.year || b.month - a.month) });
  },
  game_stats: ({ gameId }) => {
    const own = history.filter(s => s.gameId === gameId), today = midnight(now()), monday = at((new Date(now()).getDay() + 6) % 7, 0);
    const sum = (from: number, to = Infinity) => own.filter(s => s.day >= from && s.day < to).reduce((n, s) => n + s.hours, 0);
    return { today: sum(today), yesterday: sum(at(1, 0), today), week: sum(monday), lastWeek: sum(monday - 7 * 24 * HOUR, monday), average: own.length ? own.reduce((n, s) => n + s.hours, 0) / own.length : 0, sessions: own.length };
  },
  set_note: ({ sessionId, text }) => {
    if (text.length > 1000) throw 'note';
    const s = history.find(x => x.id === sessionId)!;
    s.note = text.trim() || undefined;
    delete state.askNote;
  },
  note_asked: () => { delete state.askNote; },
  all_sessions: () => [...history].sort(newest),
  game_sessions: ({ gameId }) => history.filter(s => s.gameId === gameId).sort(newest),
  dashboard,
  day_games: ({ day }) => sumBy(history.filter(s => s.day === day)),
  edit_game: ({ gameId, patch }: { gameId: string; patch: GamePatch }) => {
    const g = find(gameId);
    if (params.get('edit')) throw params.get('edit'); // ?edit=<code>: the core refuses with it
    if (patch.title !== undefined) {
      if (!patch.title) throw 'title';
      if (state.games.some(o => o !== g && o.title.toLowerCase() === patch.title!.toLowerCase())) throw 'duplicate';
      g.title = patch.title;
    }
    if (patch.steamAppId !== undefined && !/^\d{0,12}$/.test(patch.steamAppId)) throw 'app_id';
    if (patch.price !== undefined && patch.price < 0) throw 'price';
    if (patch.hours !== undefined && !(patch.hours >= 0 && patch.hours <= 100_000)) throw 'hours';
    if (patch.activities) {
      if (!patch.activitiesFrom) throw 'failed';
      if (new Set(patch.activities.map(a => `${a.year}-${a.month}`)).size !== patch.activities.length) throw 'month_twice';
      g.activities = structuredClone(patch.activities).sort((a, b) => b.year - a.year || b.month - a.month);
      g.hasPlatinum = patch.activities.some(a => a.hasPlatinum);
    }
    if (patch.coverUrl !== undefined) g.coverUrl = patch.coverUrl;
    if (patch.steamAppId !== undefined) g.steamAppId = patch.steamAppId || undefined;
    if (patch.price !== undefined) g.price = patch.price;
    if (patch.hours !== undefined) g.hours = patch.hours;
    if (patch.rating !== undefined) g.rating = patch.rating || undefined;
    if (patch.firstLaunchAt !== undefined) g.firstLaunchAt = patch.firstLaunchAt ?? undefined;
    if (patch.finishedAt !== undefined) g.finishedAt = patch.finishedAt ?? undefined;
    if (patch.lastPlayedAt !== undefined) g.lastPlayedAt = patch.lastPlayedAt ?? undefined;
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
  streak_days: () => streak().days,
  set_setting: ({ key, value }) => { Object.assign(state, { [key]: value }); },
  achievements_seen: ({ ids }) => { state.achievements = summary(state.achievements.fresh.filter(a => !ids.includes(a.id))); },
  level_seen: () => { seen = Math.max(seen ?? 1, level().level); },
  add_scan_folder: () => {
    const next = `F:\\More games ${state.settings.scanFolders.length + 1}`;
    state.settings.scanFolders = [...state.settings.scanFolders, next];
    return true;
  },
  remove_scan_folder: ({ path }) => { state.settings.scanFolders = state.settings.scanFolders.filter(p => p !== path); },
  scan: async () => {
    if (!state.settings.scanFolders.length) throw 'no_folders';
    scanStopped = false;
    for (let i = 0; i < (params.has('scanslow') ? 600 : 3) && !scanStopped; i++) await new Promise(ok => setTimeout(ok, 100));
    if (scanStopped) throw 'stopped';
    return found();
  },
  stop_scan: () => { scanStopped = true; },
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
    if (state.settings.notePrompt) state.askNote = { sessionId: history.at(-1)!.id, gameId: t.gameId, day: midnight(now()), hours };
    recount();
    notify({ code: 'session_saved', params: { title: find(t.gameId).title, hours, xp: Math.round(raw(hours) / (1 + 0.55 * (level().level - 1))) } });
  },
  discard_timer: () => { state.timer = null; },
  // Into an empty library: the games and their history arrive, and the levels are counted at once.
  import_file: async () => {
    if (params.has('cancel')) return null; // the system's picker, left without a choice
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
  set_settings: ({ settings }) => {
    state.settings = { ...settings, scanFolders: state.settings.scanFolders };
    if (state.discord) state.discord = !settings.discord ? 'off' : discord === 'waiting' || discord === 'refused' ? discord : 'on';
  },
  open_data_folder: () => {}, open_site: () => {}, open_support: () => {}, open_igdb_site: () => {},
  // The coming releases: ?rel=none|offline|loading|empty|pc|shrink (PC only from the second visit), by the mock's own clock.
  upcoming: () => {
    const kind = params.get('rel');
    if (kind === 'none' || kind === 'offline') throw kind === 'none' ? 'upcoming_none' : 'upcoming_network';
    if (kind === 'loading') return new Promise(() => {});
    return releases(kind === 'shrink' && calls.filter(c => c[0] === 'upcoming').length > 1 ? 'pc' : kind);
  },
};

let scanStopped = false;
function found(): Scan {
  const missing = params.get('folders') === 'missing' ? ['E:\\SteamLibrary\\steamapps\\common'] : [];
  if (params.get('folders') === 'new') return { found: [], bound: 4, missing };
  const file = (group: string, name: string, folder: string, extra = false, steam = false): Found => ({
    token: `f${++picks}`, group, folder, extra, suggestedTitle: group.replace(/ v[\d.]+$/, ''), ...(steam ? { steamAppId: '123' } : {}),
    launch: launch(name, { path: `D:\\Games\\${folder ? folder + '\\' : ''}${name}`, steam, viaSteam: true }),
  });
  // By group, the tools last in each, as the core orders them.
  const few = [file('Hollow Peak', 'HollowPeak.exe', 'Hollow Peak', false, true), file('Hollow Peak', 'HollowPeakEditor.exe', 'Hollow Peak\\tools'),
    file('Mothlight v1.2', 'mothlight.exe', 'Mothlight v1.2'), file('Mothlight v1.2', 'UnityCrashHandler64.exe', 'Mothlight v1.2', true),
    file('Vellum', 'Vellum-Win64-Shipping.exe', 'Vellum\\Binaries\\Win64'), file('Vellum', 'unins000.exe', 'Vellum', true)];
  if (params.get('folders') === 'tools') return { found: few.filter(f => f.extra), bound: 4, missing };
  if (params.get('folders') !== 'many') return { found: few, bound: 2, missing };
  const many = Array.from({ length: 500 }, (_, i) => file(`Game ${String(Math.floor(i / 2) + 1).padStart(3, '0')}`, i % 2 ? `tool${i}.exe` : `game${i}.exe`, `Game ${Math.floor(i / 2) + 1}`));
  return { found: many, bound: 0, missing };
}

/** Made up, but for two the demo library has, so that the mark can be seen. */
function releases(kind: string | null): Releases {
  const names = ['Vellum II', 'Hollow Peak: The Descent', 'Mothlight', 'A Very Long Name of a Game That Does Not Fit on One Line', 'Cinder Atlas', 'Tidewater', 'Nine Lanterns', 'Orbit Rush', 'Paper Kingdoms', 'Salt & Iron', 'Glass Harbor', 'Frostline'];
  const platforms = [['PC', 'PS5', 'Series X|S'], ['PC'], ['Switch 2', 'Switch'], ['PS5'], ['iOS', 'Android'], ['PC', 'Mac', 'Linux']];
  const count = kind === 'empty' ? 0 : Number(params.get('relmany')) || 30;
  const day = (i: number) => {
    const d = new Date(midnight(now(), 5 - Math.round(i * 95 / count)));
    const text = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return i % 7 === 6 ? text.slice(0, 7) : text;
  };
  const games = Array.from({ length: count }, (_, i) => ({
    id: i + 1, date: day(i), cover: `co${i}`, platforms: kind === 'pc' ? ['PC'] : platforms[i % platforms.length],
    name: i === 8 && state.games[0] ? state.games[0].title : i < names.length ? names[i] : `${names[i % names.length]} ${Math.floor(i / names.length) + 1}`,
  }));
  return { updated: now() - 5 * HOUR, games };
}

// The profile: `?profile=big` is a long-time player's page, `gone` has a longest session of a deleted game,
// `?profile=full` has a name and pictures, `?profile=name` a name alone, `?profile=long` the widest one.
const who = params.get('profile');
const big = who === 'big' || who === 'gone';
const paint = (w: number, h: number, hue: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><rect width="${w}" height="${h}" fill="hsl(${hue} 45% 30%)"/><circle cx="${w * 0.62}" cy="${h * 0.45}" r="${h * 0.3}" fill="hsl(${(hue + 40) % 360} 70% 62%)"/><path d="M0 ${h * 0.8} ${w * 0.3} ${h * 0.45} ${w * 0.5} ${h * 0.75} ${w * 0.75} ${h * 0.55} ${w} ${h * 0.82}V${h}H0Z" fill="hsl(${hue} 40% 16%)"/></svg>`)}`;
let profile: Profile = {
  name: who === 'long' ? 'WWWWWWWWWWWWWWWWWWWWWWWW' : who === 'full' || who === 'name' || big ? 'Nightkeeper' : '',
  avatar: who === 'full' || big ? paint(256, 256, 200) : '', banner: who === 'full' || big ? paint(1200, 300, 265) : '',
  updatedAt: who ? 1 : 0,
};
// `?profile=ask`: the nickname window is due.
state.profile = { name: profile.name, rev: profile.updatedAt, ask: who === 'ask' };
commands.profile_answer = ({ name }: { name: string | null }) => {
  if (name !== null) commands.profile_save!({ ...profile, name });
  state.profile = { ...state.profile, ask: false };
};
commands.profile_get = () => ({ ...profile });
commands.profile_save = ({ name, avatar, banner }: Profile) => {
  profile = { name, avatar, banner, updatedAt: profile.updatedAt + 1 };
  state.profile = { name, rev: profile.updatedAt, ask: false };
};
/** Roughly the rules of src-tauri/src/profile.rs, enough to look at. */
commands.profile_stats = (): ProfileStats => {
  const all = state.games;
  const longest = history.reduce<SessionView | null>((best, s) => (!best || s.hours > best.hours || (s.hours === best.hours && s.day < best.day) ? s : best), null);
  const rated = all.filter(g => g.rating);
  const best = [...rated].sort((a, b) => b.rating! - a.rating! || b.doneCount - a.doneCount || b.hours - a.hours || a.createdAt - b.createdAt)[0];
  const most = [...all].sort((a, b) => b.hours - a.hours)[0];
  const stats: ProfileStats = {
    games: all.length, played: all.filter(g => g.current !== 'PLANS').length, done: all.filter(g => g.status === 'DONE').length, dropped: all.filter(g => g.status === 'DROPPED').length,
    replayed: all.filter(g => g.doneCount > 1).length, platinum: all.filter(g => g.hasPlatinum).length,
    rating: rated.length ? Math.round(rated.reduce((n, g) => n + g.rating!, 0) / rated.length * 10) / 10 : null, rated: rated.length,
    hours: all.reduce((n, g) => n + g.hours, 0), sessions: history.length, days: new Set(history.map(s => s.day)).size,
    since: history.length ? Math.min(...history.map(s => s.day)) : null,
    longest: longest && { gameId: longest.gameId, hours: longest.hours, day: longest.day },
    most: most?.hours ? { gameId: most.id, hours: most.hours } : null,
    favorite: best ? { gameId: best.id, rating: best.rating!, runs: best.doneCount, hours: best.hours } : null,
    platform: all.length ? { name: 'PC', games: all.filter(g => g.platforms.includes('PC')).length } : null,
    timeOfDay: history.length ? 3 : null,
  };
  if (!big) return stats;
  const top = all[0]!.id;
  return { ...stats, games: 567, played: 431, done: 212, dropped: 38, replayed: 27, platinum: 19, hours: 11456, sessions: 2317, days: 178,
    platform: { name: 'PC', games: 259 }, longest: { gameId: who === 'gone' ? 'deleted' : top, hours: 11.4, day: stats.since! }, most: { gameId: top, hours: 612 } };
};

const READ_ONLY = ['profile_stats', 'profile_get', 'recap_years', 'recap', 'save_recap', 'cover_image', 'get_state', 'game_detail', 'game_stats', 'igdb_account', 'beat_search', 'open_igdb_help', 'open_igdb', 'steam_account', 'steam_fetch', 'blocklist', 'open_steam_help', 'export_backup', 'reveal_backup', 'share_recap', 'achievements', 'streak_days', 'game_sessions', 'all_sessions', 'dashboard', 'day_games', 'pick_file', 'scan', 'stop_scan', 'open_data_folder', 'open_site', 'open_support', 'check_update', 'open_release', 'upcoming', 'open_igdb_site'];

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
