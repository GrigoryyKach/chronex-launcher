// What the user chose for the games Steam answered with. Pure, so it is tested in tests/steam.test.ts.
import type { Blocked, SteamChoice, SteamItem, Status } from './api.ts';

export interface Pick { excluded: boolean; status: Status; resolution: 'replace' | 'add' }

/** A new game starts as planned; a known one keeps the status it has. */
export const start = (items: SteamItem[]) => new Map<number, Pick>(items.map(i => [i.appid, { excluded: false, status: i.local?.status ?? 'PLANS', resolution: 'replace' }]));

export const included = (items: SteamItem[], picks: Map<number, Pick>) => items.filter(i => !picks.get(i.appid)!.excluded);

export const result = (i: SteamItem, p: Pick) => (p.resolution === 'add' ? (i.local?.hours ?? 0) + i.hours : i.hours);

/** Changes the picks of the items that match. */
export function change(items: SteamItem[], picks: Map<number, Pick>, patch: Partial<Pick>, which: (i: SteamItem, p: Pick) => boolean = () => true): void {
  for (const i of items) if (which(i, picks.get(i.appid)!)) picks.set(i.appid, { ...picks.get(i.appid)!, ...patch });
}

export const allIncluded = (items: SteamItem[], picks: Map<number, Pick>) => items.length > 0 && items.every(i => !picks.get(i.appid)!.excluded);

export const unplayedSkipped = (items: SteamItem[], picks: Map<number, Pick>) => {
  const zero = items.filter(i => i.hours === 0);
  return zero.length > 0 && zero.every(i => picks.get(i.appid)!.excluded);
};

/** The status every chosen game has, if they share one. */
export function shared(items: SteamItem[], picks: Map<number, Pick>): Status | null {
  const chosen = included(items, picks);
  const first = chosen.length ? picks.get(chosen[0].appid)!.status : null;
  return chosen.every(i => picks.get(i.appid)!.status === first) ? first : null;
}

export const choices = (items: SteamItem[], picks: Map<number, Pick>): SteamChoice[] =>
  included(items, picks).map(i => ({ appid: i.appid, status: picks.get(i.appid)!.status, resolution: picks.get(i.appid)!.resolution }));

export const named = <T extends Blocked>(list: T[], query: string): T[] => {
  const q = query.trim().toLocaleLowerCase();
  return q ? list.filter(i => i.name.toLocaleLowerCase().includes(q)) : list;
};
