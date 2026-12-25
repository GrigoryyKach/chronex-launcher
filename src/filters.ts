// The library's filters, as on the site (useLibraryFilters.ts). No DOM: tests/filters.test.ts.
import type { ActivityView, GameView, Status } from './api.ts';

// As on the site; a name of the user's own already in a game is kept and offered too.
export const PLATFORMS = ['PC', 'PS5', 'PS4', 'PS3', 'PS2', 'PS1', 'PSP', 'PS Vita', 'Xbox Series X/S', 'Xbox One', 'Xbox 360', 'Nintendo Switch 2', 'Nintendo Switch', 'Nintendo Wii', 'GameCube', 'Nintendo 64', 'Steam Deck', 'Steam Machine', 'Mobile', 'VR'];

export type Tab = 'all' | 'ready' | Status;
export type Price = '' | 'free' | 'paid';
export interface Narrow { platforms: string[]; price: Price; platinum: boolean; year: number | null } // year null: all of them

export const match: Record<Tab, (g: GameView) => boolean> = {
  all: () => true, ready: g => !!g.launch?.exists,
  PLAYING: g => g.status === 'PLAYING' || g.replaying, PLANS: g => g.status === 'PLANS', DONE: g => g.status === 'DONE', DROPPED: g => g.status === 'DROPPED',
};

/**
 * The game as the chosen year and platforms have it: status, replay and platinum from their months alone.
 * Null: the filters leave it out. With neither chosen it is the game itself.
 * In a past year `lastPlayedAt` is the date within that year, so that sorting by it follows the year.
 */
function scope(g: GameView, n: Narrow, at: Date): GameView | null {
  if (n.price && (n.price === 'paid') !== g.price > 0) return null;
  let seen = g;
  if (n.platforms.length || n.year !== null) {
    const acts = g.activities.filter(a => (n.year === null || a.year === n.year) && (!n.platforms.length || a.platforms.some(p => n.platforms.includes(p)))); // newest first
    if (!acts.length) return null;
    const done = acts.filter(a => a.status === 'DONE');
    const newest = acts[0].status;
    const doneBefore = done.some(a => a.year !== at.getFullYear() || a.month !== at.getMonth() + 1);
    const current: Status = newest === 'PLANS' && doneBefore ? 'DONE' : newest;
    seen = {
      ...g, status: done.length ? 'DONE' : newest, doneBefore, current, replaying: doneBefore && current === 'PLAYING',
      doneCount: new Set(done.map(a => `${a.year}-${a.month}`)).size, hasPlatinum: acts.some(a => a.hasPlatinum),
    };
    if (n.year !== null && n.year < at.getFullYear()) seen.lastPlayedAt = playedIn(g, acts);
  }
  return !n.platinum || seen.hasPlatinum ? seen : null;
}

/** The date one month counts as (yearSortKey.ts of the site); undefined: only planned. */
function monthDate(g: GameView, a: ActivityView): number | undefined {
  if (a.lastPlayedAt && new Date(a.lastPlayedAt).getFullYear() === a.year) return a.lastPlayedAt;
  if (a.status === 'PLANS') return undefined;
  const last = g.lastPlayedAt ? new Date(g.lastPlayedAt) : null;
  return last && last.getFullYear() === a.year && last.getMonth() + 1 === a.month ? g.lastPlayedAt : new Date(a.year, a.month - 1, 1).getTime();
}

const playedIn = (g: GameView, acts: ActivityView[]): number | undefined => {
  const dates = acts.flatMap(a => monthDate(g, a) ?? []);
  return dates.length ? Math.max(...dates) : undefined;
};

/** The years the library has months in, newest first. */
export const yearsOf = (games: GameView[]): number[] => [...new Set(games.flatMap(g => g.activities.map(a => a.year)))].sort((a, b) => b - a);

export const narrow = (games: GameView[], n: Narrow, at = new Date()): GameView[] => games.flatMap(g => scope(g, n, at) ?? []);

/** The platforms the library has, in the editor's order, names of the user's own after. */
export function platformsOf(games: GameView[]): string[] {
  const had = new Set(games.flatMap(g => g.activities.flatMap(a => a.platforms)));
  return [...PLATFORMS.filter(p => had.has(p)), ...[...had].filter(p => !PLATFORMS.includes(p)).sort()];
}
