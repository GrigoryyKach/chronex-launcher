// Which achievements are nearest to being earned.

export interface Progress { id: string; theme: string; value: number; need: number; earned: boolean }

/** The share of the way there, at most 1. */
export const shareOf = (a: Progress) => Math.max(0, Math.min(1, a.value / a.need));

/** What the card says: rounded down, and never 100 for one that is not earned yet. */
export const percentOf = (a: Progress) => Math.min(99, Math.floor(shareOf(a) * 100));

/** Up to `n` unearned ones with the most done, only the nearest step of each theme; untouched ones are left out. */
export function closest<T extends Progress>(list: T[], n = 5): T[] {
  const best = new Map<string, T>();
  for (const a of list) {
    if (a.earned || !(a.value > 0)) continue;
    const had = best.get(a.theme);
    if (!had || shareOf(a) > shareOf(had) || (shareOf(a) === shareOf(had) && a.need < had.need)) best.set(a.theme, a);
  }
  return [...best.values()].sort((a, b) => shareOf(b) - shareOf(a)).slice(0, n);
}
