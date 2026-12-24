// The library's filters, as on the site (useLibraryFilters.ts). No DOM: tests/filters.test.ts.
import type { GameView, Status } from './api.ts';

// As on the site; a name of the user's own already in a game is kept and offered too.
export const PLATFORMS = ['PC', 'PS5', 'PS4', 'PS3', 'PS2', 'PS1', 'PSP', 'PS Vita', 'Xbox Series X/S', 'Xbox One', 'Xbox 360', 'Nintendo Switch 2', 'Nintendo Switch', 'Nintendo Wii', 'GameCube', 'Nintendo 64', 'Steam Deck', 'Steam Machine', 'Mobile', 'VR'];

export type Tab = 'all' | 'ready' | Status;
export type Price = '' | 'free' | 'paid';
export interface Narrow { platforms: string[]; price: Price; platinum: boolean }

export const match: Record<Tab, (g: GameView) => boolean> = {
  all: () => true, ready: g => !!g.launch?.exists,
  PLAYING: g => g.status === 'PLAYING' || g.replaying, PLANS: g => g.status === 'PLANS', DONE: g => g.status === 'DONE', DROPPED: g => g.status === 'DROPPED',
};

/**
 * The game as the chosen platforms have it: status, replay and platinum from their months alone.
 * Null: the filters leave it out. With no platform chosen it is the game itself.
 */
function scope(g: GameView, n: Narrow, at: Date): GameView | null {
  if (n.price && (n.price === 'paid') !== g.price > 0) return null;
  let seen = g;
  if (n.platforms.length) {
    const acts = g.activities.filter(a => a.platforms.some(p => n.platforms.includes(p))); // newest first
    if (!acts.length) return null;
    const done = acts.filter(a => a.status === 'DONE');
    const newest = acts[0].status;
    const doneBefore = done.some(a => a.year !== at.getFullYear() || a.month !== at.getMonth() + 1);
    const current: Status = newest === 'PLANS' && doneBefore ? 'DONE' : newest;
    seen = {
      ...g, status: done.length ? 'DONE' : newest, doneBefore, current, replaying: doneBefore && current === 'PLAYING',
      doneCount: new Set(done.map(a => `${a.year}-${a.month}`)).size, hasPlatinum: acts.some(a => a.hasPlatinum),
    };
  }
  return !n.platinum || seen.hasPlatinum ? seen : null;
}

export const narrow = (games: GameView[], n: Narrow, at = new Date()): GameView[] => games.flatMap(g => scope(g, n, at) ?? []);

/** The platforms the library has, in the editor's order, names of the user's own after. */
export function platformsOf(games: GameView[]): string[] {
  const had = new Set(games.flatMap(g => g.activities.flatMap(a => a.platforms)));
  return [...PLATFORMS.filter(p => had.has(p)), ...[...had].filter(p => !PLATFORMS.includes(p)).sort()];
}
