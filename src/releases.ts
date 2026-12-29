// The "Releases" page's own rules: which games are shown, in what blocks, and which are in the library.
import type { Release } from './api.ts';
import { midnight } from './days.ts';

/** The collector's window (tools/upcoming.mjs), applied again: the copy shown may be old. */
const DAYS_BACK = 7, DAYS_AHEAD = 92;

export const FAMILIES = ['PC', 'PlayStation', 'Xbox', 'Nintendo', 'mobile'] as const;
export type Family = (typeof FAMILIES)[number];
const NAMES: Record<Family, RegExp> = {
  PC: /^(pc|mac|linux|dos)\b/i, PlayStation: /^(ps|vita)/i, Xbox: /^(series x|xone|x360|xbox)/i,
  Nintendo: /^(switch|wii|3ds|new 3ds|nds)/i, mobile: /^(ios|android)/i,
};
export const inFamily = (game: Release, family: Family) => game.platforms.some(p => NAMES[family].test(p));

export const coverUrl = (game: Release) => `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${game.cover}.jpg`;

/** A local day as the file writes one. */
function iso(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface Blocks { months: { month: string; games: Release[] }[]; out: Release[] }

/**
 * By month, a month's games without a day after those with one; then those out in the last week.
 * A date is compared as text, cut to its own precision: "2027-02" is not over until February is.
 */
export function blocks(games: Release[], now: number): Blocks {
  const today = iso(midnight(now)), from = iso(midnight(now, DAYS_BACK)), to = iso(midnight(now, -DAYS_AHEAD));
  const key = (g: Release) => (g.date.length === 7 ? `${g.date}-99` : g.date);
  const shown = games.filter(g => g.date >= from.slice(0, g.date.length) && g.date <= to.slice(0, g.date.length))
    .sort((a, b) => key(a).localeCompare(key(b)) || a.name.localeCompare(b.name));
  const out = shown.filter(g => g.date < today.slice(0, g.date.length)).reverse();
  const months: Blocks['months'] = [];
  for (const g of shown.filter(g => g.date >= today.slice(0, g.date.length))) {
    const month = g.date.slice(0, 7);
    if (months.at(-1)?.month !== month) months.push({ month, games: [] });
    months.at(-1)!.games.push(g);
  }
  return { months, out };
}

/** The library's game of this release, by the same test as the core's `add_game` refuses a second one. */
export function owned<T extends { title: string; steamAppId?: string }>(game: Release, library: T[]): T | undefined {
  const name = game.name.toLowerCase();
  return library.find(g => g.title.trim().toLowerCase() === name || (!!game.steamAppId && g.steamAppId === game.steamAppId));
}
