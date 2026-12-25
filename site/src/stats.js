// Download numbers, without the DOM or the network: the daily workflow merges, the page reads.
import { FILES } from '../config.mjs';

const DAY = 86_400_000;
// the files of one system are one number
const SYSTEMS = { appimage: 'linux', deb: 'linux', tar: 'linux', zip: 'win' };
const sum = r => Object.values(r).reduce((n, v) => n + (typeof v === 'number' ? v : 0), 0);

/**
 * Adds what GitHub's releases say today to what was recorded before. A count never goes down and a deleted
 * release keeps its downloads, so the total never shrinks.
 */
export function merge(previous, releases, today, files = FILES) {
  const all = { ...previous.releases };
  for (const release of releases) {
    if (release.draft) continue;
    const old = all[release.tag_name] ?? {};
    const next = { published: old.published ?? release.published_at.slice(0, 10) };
    for (const [key, name] of Object.entries(files)) {
      next[key] = Math.max(old[key] ?? 0, release.assets.find(a => a.name === name)?.download_count ?? 0);
    }
    all[release.tag_name] = next;
  }
  const history = (previous.history ?? []).filter(h => h.date !== today);
  if (Object.keys(all).length) history.push({ date: today, total: Object.values(all).reduce((n, r) => n + sum(r), 0) });
  return { releases: all, history };
}

/** What the page shows; null while there is nothing to count. */
export function summarize(data, files = FILES) {
  const releases = Object.entries(data?.releases ?? {}).map(([tag, r]) => ({ tag, ...r, total: sum(r) }));
  const history = data?.history ?? [];
  if (!releases.length || !history.length) return null;
  const last = history.at(-1);
  const first = releases.map(r => r.published).sort()[0];
  const from = new Date(Date.parse(last.date) - 30 * DAY).toISOString().slice(0, 10);
  // Younger than 30 days: everything is this month. Otherwise the difference to the record of 30 days ago, or
  // to the oldest record there is when the counting began later than that.
  const base = history.findLast(h => h.date <= from);
  const young = first > from;
  const month = young ? last.total : last.total - (base ?? history[0]).total;
  return {
    total: last.total, month, since: young ? first : base ? null : history[0].date, updated: last.date,
    // one number for each system
    ...Object.keys(files).reduce((by, key) => {
      const system = SYSTEMS[key] ?? key;
      return { ...by, [system]: (by[system] ?? 0) + releases.reduce((n, r) => n + (r[key] ?? 0), 0) };
    }, {}),
    versions: releases.sort((a, b) => b.published.localeCompare(a.published) || b.tag.localeCompare(a.tag, 'en', { numeric: true })),
    days: history.slice(1).map((h, i) => ({ date: h.date, n: h.total - history[i].total })).slice(-90),
  };
}

/** Invented numbers for `?demo`; the page says so. */
export function demo(today = new Date().toISOString().slice(0, 10)) {
  const day = back => new Date(Date.parse(today) - back * DAY).toISOString().slice(0, 10);
  let total = 0;
  const history = Array.from({ length: 76 }, (_, i) => ({ date: day(75 - i), total: (total += 2 + ((i * 37) % 11) + (i % 25 === 0 ? 30 : 0)) }));
  const share = (part, rest) => ({ win: Math.round(total * part * 0.82), appimage: Math.round(total * part * 0.11), deb: Math.round(total * part * 0.07), ...rest });
  return {
    releases: { 'v0.9.7': share(0.2, { published: day(75) }), 'v0.9.8': share(0.3, { published: day(50) }), 'v0.9.9': share(0.5, { published: day(25) }) },
    // the shares are rounded: end the history on what they add up to
    history: [...history.slice(0, -1), { date: today, total: [0.2, 0.3, 0.5].reduce((n, p) => n + sum(share(p)), 0) }],
  };
}
