// Dev-server stand-in for the core's `recap_years` and `recap`, with the site's rules
// (components/year-in-review). ?recap=one (a single year) | big (1000 sessions of 100 games) | fail |
// months, half, long (last year month by month on several platforms: whole, to June, long names).
import type { GameView, Recap, RecapYear, SessionView, Status } from './api.ts';
import { midnight } from './days.ts';

export interface MockActivity { gameId: string; year: number; month: number; status: Status; platforms: string[]; hasPlatinum: boolean }

const HOUR = 3_600_000;
const sum = <T>(list: T[], of: (x: T) => number) => list.reduce((n, x) => n + of(x), 0);
/** The first of the biggest, as the site picks: a later equal one does not take over. */
const best = <T>(list: T[], of: (x: T) => number, then: (x: T) => number = () => 0): T | null =>
  list.reduce<T | null>((top, x) => (!top || of(x) > of(top) || (of(x) === of(top) && then(x) > then(top)) ? x : top), null);

function group<K, T>(list: T[], key: (x: T) => K): [K, T[]][] {
  const by = new Map<K, T[]>();
  for (const x of list) by.set(key(x), [...(by.get(key(x)) ?? []), x]);
  return [...by];
}

function clockOf(list: SessionView[]): Recap['clock'] {
  const spent = [0, 0, 0, 0];
  for (const s of list) {
    if (!s.endedAt || !(s.hours > 0)) continue;
    const end = s.endedAt, start = end - s.hours * HOUR;
    for (let day = midnight(start); day <= end; day = midnight(day, -1)) {
      const d = new Date(day);
      for (let i = 0; i < 4; i++) {
        const from = new Date(d.getFullYear(), d.getMonth(), d.getDate(), i * 6).getTime();
        const to = new Date(d.getFullYear(), d.getMonth(), d.getDate(), i * 6 + 6).getTime();
        spent[i] += Math.max(0, Math.min(end, to) - Math.max(start, from));
      }
    }
  }
  const total = sum(spent, x => x);
  if (!total) return { hours: [0, 0, 0, 0], percents: [0, 0, 0, 0], top: null };
  const exact = spent.map(x => (x / total) * 100);
  const percents = exact.map(Math.floor);
  const order = exact.map((v, i) => ({ i, rest: v - Math.floor(v) })).sort((a, b) => b.rest - a.rest);
  for (let k = 100 - sum(percents, x => x); k > 0; k--) percents[order[k - 1].i]++;
  return { hours: spent.map(x => x / HOUR), percents, top: spent.indexOf(Math.max(...spent)) };
}

/** Which seven of days from 1 January a moment falls in. */
const weekOf = (ms: number) => Math.floor(Math.round((midnight(ms) - new Date(new Date(ms).getFullYear(), 0, 1).getTime()) / (24 * HOUR)) / 7);

/** As the core counts it: by hours where the month has sessions, else by the games of its records. */
function platformMonths(year: number, list: SessionView[], activities: MockActivity[], now: number): Recap['platformMonths'] {
  const latest = (gameId: string) => activities.filter(a => a.gameId === gameId && a.platforms.length).sort((a, b) => b.year - a.year || b.month - a.month)[0]?.platforms ?? ['PC'];
  return Array.from({ length: 12 }, (_, i) => {
    if (new Date(year, i) > new Date(now)) return null;
    const records = activities.filter(a => a.year === year && a.month === i + 1);
    let found = list.filter(s => s.hours > 0 && new Date(s.day).getMonth() === i).flatMap(s => {
      const own = records.find(a => a.gameId === s.gameId)?.platforms;
      const on = own?.length ? own : latest(s.gameId);
      return on.map(name => ({ name, gameId: s.gameId, hours: s.hours / on.length }));
    });
    if (!found.length) found = records.filter(a => a.status !== 'PLANS').flatMap(a => a.platforms.map(name => ({ name, gameId: a.gameId, hours: 0 })));
    const totals = group(found, f => f.name).map(([name, l]) => ({ name, hours: sum(l, f => f.hours), games: new Set(l.map(f => f.gameId)).size }));
    return best(totals, p => Math.round(p.hours * 1e6), p => p.games);
  });
}

/** Last year for the screen of the months: April has records only, June nothing at all. */
function monthsYear(mode: string, games: GameView[], now: number): { sessions: SessionView[]; activities: MockActivity[] } {
  const year = new Date(now).getFullYear() - 1;
  const names = mode === 'long' ? ['Xbox Series X/S', 'Nintendo Switch 2', 'Nintendo Switch', 'Steam Machine'] : ['PC', 'PS5', 'Nintendo Switch', 'Steam Deck'];
  const plan = [0, 0, 1, 2, 0, null, 0, 1, 3, 0, 1, 0].slice(0, mode === 'half' ? 6 : 12);
  const sessions: SessionView[] = [], activities: MockActivity[] = [];
  plan.forEach((p, i) => {
    if (p === null) return;
    const gameId = games[p]?.id ?? `x${p}`;
    activities.push({ gameId, year, month: i + 1, status: 'PLAYING', platforms: [names[p]], hasPlatinum: false });
    const day = new Date(year, i, 12).getTime();
    if (i !== 3) sessions.push({ id: `m${i}`, gameId, day, hours: 3 + ((i * 7) % 11) * 2.5, endedAt: day + 20 * HOUR } as SessionView);
  });
  return { sessions, activities };
}

export function recapOf(year: number, sessions: SessionView[], activities: MockActivity[], now = Date.now()): Recap {
  const list = sessions.filter(s => new Date(s.day).getFullYear() === year);
  const games = group(list, s => s.gameId).map(([gameId, own]) => ({ gameId, sessions: own.length, hours: sum(own, s => s.hours), longest: Math.max(...own.map(s => s.hours)) }));
  const days = group(list, s => s.day).map(([day, own]) => ({ day, sessions: own.length, hours: sum(own, s => s.hours) }));
  const months = Array<number>(12).fill(0);
  for (const s of list) months[new Date(s.day).getMonth()] += s.hours;
  const last = year === new Date(now).getFullYear() ? now : new Date(year, 11, 31).getTime();
  const weeks = Array<number>(weekOf(last) + 1).fill(0);
  for (const s of list) if (weekOf(s.day) < weeks.length) weeks[weekOf(s.day)]++;
  const month = best(group(list, s => new Date(s.day).getMonth()), x => sum(x[1], s => s.hours));
  const longest = best(list, s => s.hours);
  const frequent = best(games, g => g.sessions);
  const played = best(games, g => g.hours);
  const own = activities.filter(a => a.year === year);
  const done = group(activities, a => a.gameId).filter(([, acts]) => acts.some(a => a.year === year && a.status === 'DONE'));
  const again = done.filter(([, acts]) => acts.some(a => a.year < year && a.status === 'DONE')).length;
  const top = month && best(group(month[1], s => s.gameId).map(([gameId, l]) => ({ gameId, hours: sum(l, s => s.hours) })), g => g.hours);
  return {
    year, sessions: list.length, hours: sum(list, s => s.hours), daysPlayed: days.length,
    longestSession: longest && { gameId: longest.gameId, hours: longest.hours, day: longest.day },
    mostFrequent: frequent && { gameId: frequent.gameId, sessions: frequent.sessions },
    mostPlayed: played && { gameId: played.gameId, hours: played.hours, longest: played.longest },
    topGames: [...games].sort((a, b) => b.hours - a.hours).slice(0, 5).map(({ gameId, hours }) => ({ gameId, hours })),
    topPlatforms: group(own.flatMap(a => a.platforms.map(name => ({ name, gameId: a.gameId }))), p => p.name)
      .map(([name, l]) => ({ name, games: new Set(l.map(p => p.gameId)).size })).sort((a, b) => b.games - a.games).slice(0, 5),
    platformMonths: platformMonths(year, list, activities, now),
    games: new Set(own.filter(a => a.status !== 'PLANS').map(a => a.gameId)).size,
    firstDone: done.length - again, replayed: again, platinums: own.filter(a => a.hasPlatinum).length,
    bestMonth: month ? { month: month[0] + 1, hours: sum(month[1], s => s.hours), sessions: month[1].length, top } : null,
    months, weeks,
    mostSessionsDay: best(days, d => d.sessions, d => d.hours),
    mostHoursDay: best(days, d => d.hours, d => d.sessions),
    clock: clockOf(list),
  };
}

/** A heavy year for measuring: the first games are real ones, so the screens have covers. */
function bigYear(games: GameView[], now: number): SessionView[] {
  const first = new Date(new Date(now).getFullYear(), 0, 1).getTime();
  return Array.from({ length: 1000 }, (_, i) => {
    const day = midnight(first + ((i * 7919) % 1000) / 1000 * (now - first));
    const n = i % 3 ? i % 5 : i % 100, hours = 0.3 + (i % 17) / 6;
    return { id: `big${i}`, gameId: games[n]?.id ?? `x${n}`, day, hours, endedAt: day + 20 * HOUR } as SessionView;
  });
}

/** ?huge: the longest figures and names a screen may have to hold. */
function huge(r: Recap): Recap {
  const day = (m: number, d: number) => new Date(r.year, m - 1, d).getTime();
  const long = [3016 + 29 / 60, 2999 + 59 / 60, 1234.5, 999 + 59 / 60, 100 + 1 / 60];
  const names = ['Xbox Series X/S', 'Nintendo Switch 2', 'Nintendo Switch', 'Steam Machine', 'PlayStation Vita'];
  return {
    ...r, sessions: 12_345, hours: 12_345 + 59 / 60, daysPlayed: 365, games: 567, firstDone: 234, replayed: 123, platinums: 567,
    longestSession: r.longestSession && { ...r.longestSession, hours: 9 + 53 / 60, day: day(9, 30) },
    mostFrequent: r.mostFrequent && { ...r.mostFrequent, sessions: 1234 },
    topGames: r.topGames.map((g, i) => ({ ...g, hours: long[i] })),
    topPlatforms: names.map((name, i) => ({ name, games: 567 - i * 111 })),
    platformMonths: Array.from({ length: 12 }, (_, i) => ({ name: names[i % 5], hours: long[i % 5] / 4, games: 567 })),
    bestMonth: r.bestMonth && { ...r.bestMonth, month: 9, hours: 719 + 59 / 60, sessions: 1234, top: r.bestMonth.top && { ...r.bestMonth.top, hours: 699 + 59 / 60 } },
    mostSessionsDay: { day: day(9, 30), sessions: 123, hours: 23 + 59 / 60 },
    mostHoursDay: { day: day(11, 29), sessions: 111, hours: 23 + 53 / 60 },
    clock: { hours: [3016.49, 4999.98, 2222.5, 2107], percents: [24, 41, 18, 17], top: 1 },
  };
}

export function recapCommands(sessions: () => SessionView[], games: () => GameView[], now: () => number): Record<string, (a: any) => unknown> {
  const mode = new URLSearchParams(location.search).get('recap');
  if (mode === 'big') {
    let made: SessionView[] | undefined;
    sessions = () => (made ??= bigYear(games(), now()));
  }
  const byMonth = mode === 'months' || mode === 'half' || mode === 'long' ? () => monthsYear(mode, games(), now()) : null;
  if (byMonth) sessions = () => byMonth().sessions;
  // The mock has no month entries of its own: one for each month played, and one year filled in by hand.
  const activities = (): MockActivity[] => {
    if (byMonth) return byMonth().activities;
    const known = new Map(games().map(g => [g.id, g]));
    const made = group(sessions(), s => `${s.gameId} ${new Date(s.day).getFullYear()} ${new Date(s.day).getMonth()}`).flatMap(([, own]) => {
      const g = known.get(own[0].gameId), d = new Date(own[0].day);
      if (!g) return [];
      const done = !!g.finishedAt && new Date(g.finishedAt).getFullYear() === d.getFullYear() && new Date(g.finishedAt).getMonth() === d.getMonth();
      return [{ gameId: g.id, year: d.getFullYear(), month: d.getMonth() + 1, status: (done ? 'DONE' : 'PLAYING') as Status, platforms: g.platforms, hasPlatinum: done && g.hasPlatinum }];
    });
    const year = new Date(now()).getFullYear() - 3;
    const hand: MockActivity[] = made.length ? [['g3', 'DONE', 'PS4'], ['g5', 'DONE', 'Nintendo Switch'], ['g8', 'PLAYING', 'PC']]
      .filter(([id]) => known.has(id)).map(([gameId, status, platform], i) => ({ gameId, year, month: 3 + i, status: status as Status, platforms: [platform], hasPlatinum: i === 0 })) : [];
    return [...made, ...hand];
  };
  const years = () => {
    const all = activities(), list = sessions();
    const found = [...new Set([...list.map(s => new Date(s.day).getFullYear()), ...all.map(a => a.year)])].sort((a, b) => b - a);
    return mode === 'one' ? found.slice(0, 1) : found;
  };
  return {
    recap_years: (): RecapYear[] => years().map(year => {
      const r = recapOf(year, sessions(), activities(), now());
      return { year, hours: r.hours, games: r.games };
    }),
    recap: ({ year }: { year: number }) => {
      const q = new URLSearchParams(location.search), own = recapOf(year, sessions(), activities(), now());
      const r = q.has('huge') ? huge(own) : own;
      return q.has('hours') ? { ...r, hours: Number(q.get('hours')) } : r;
    },
    save_recap: ({ year, png }: { year: number; png: string }) => {
      Object.assign(window, { __recapPng: png });
      return `chronex-year-${year}.png`;
    },
    cover_image: ({ gameId }: { gameId: string }) => games().find(g => g.id === gameId)?.coverUrl || null,
  };
}
