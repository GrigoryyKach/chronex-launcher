// The coming releases, from IGDB into one file the launcher reads (src-tauri/src/upcoming.rs).
// Run once a day by .github/workflows/upcoming.yml:  node tools/upcoming.mjs <file to write>
// The Twitch keys come from TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET and are never printed or written.
// Without them nothing is written and the run succeeds. CHRONEX_UPCOMING_IGDB_URL: a test server.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DAYS_BACK = 7, DAYS_AHEAD = 92;
const KEEP = 120;
const LEAST = 20; // fewer is a broken answer, not a quiet quarter
const PAGE = 500; // IGDB's largest answer
const PACE = 260; // ms; IGDB allows four requests a second
const DAY = 86_400;

const PLATFORMS = ['PC', 'PS5', 'PS4', 'Series X|S', 'XONE', 'Switch 2', 'Switch']; // first, in this order
const SIGNS = ['Want to Play', 'Most Wishlisted Upcoming']; // IGDB's popularity kinds

const plain = text => String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** The ids of a reference table's rows, found by name. A renamed row stops the run instead of thinning the list. */
export function idsOf(rows, field, patterns, table) {
  return patterns.map(pattern => {
    const row = rows.find(r => pattern.test(plain(r[field])));
    if (!row) throw new Error(`IGDB ${table}: nothing called ${pattern}`);
    return row.id;
  });
}

/** `2027-02-14`, `2027-02`, or null when only a quarter or a year is known. UTC, as IGDB stores it. */
export function dateOf(game, formats) {
  const dated = (game.release_dates ?? []).filter(r => r.date !== undefined && r.status !== formats.cancelled);
  const first = dated.some(r => r.date === game.first_release_date) ? game.first_release_date : Math.min(...dated.map(r => r.date));
  const same = dated.filter(r => r.date === first);
  const release = same.find(r => r.date_format === formats.day) ?? same.find(r => r.date_format === formats.month);
  if (!release) return null;
  const text = new Date(release.date * 1000).toISOString();
  return release.date_format === formats.day ? text.slice(0, 10) : text.slice(0, 7);
}

/**
 * The most awaited, `limit` at most. There are three signs of waiting, on scales that do not compare: IGDB's
 * `hypes`, and its popularity kinds "Want to Play" and "Most Wishlisted Upcoming". So a game is placed in each
 * sign's own order, and its best place counts; more hypes break a tie. A game with no sign is left out.
 */
export function choose(games, signs, limit = KEEP) {
  const best = new Map();
  for (const sign of [new Map(games.map(g => [g.id, g.hypes ?? 0])), ...signs]) {
    games.filter(g => sign.get(g.id) > 0)
      .sort((a, b) => sign.get(b.id) - sign.get(a.id))
      .forEach((g, place) => best.set(g.id, Math.min(best.get(g.id) ?? Infinity, place)));
  }
  return games.filter(g => best.has(g.id))
    .sort((a, b) => best.get(a.id) - best.get(b.id) || (b.hypes ?? 0) - (a.hypes ?? 0) || a.id - b.id)
    .slice(0, limit);
}

/** For the run's log, to judge the choice: how many games have this sign, the strongest and the weakest of them. */
function report(sign, games, values) {
  const rows = games.map(g => [String(g.name).trim().replace(/\s+/g, ' '), values.get(g.id) ?? 0]).filter(r => r[1] > 0).sort((a, b) => b[1] - a[1]);
  const lines = list => list.map(([name, value]) => `  ${name}=${value}`);
  console.log([`${sign}: ${rows.length} games above 0`, ' top 15:', ...lines(rows.slice(0, 15)), ' 5 smallest:', ...lines(rows.slice(-5))].join('\n'));
}

/** One game as the file has it; null without a name, a usable cover or a date. */
export function entry(game, formats, steam) {
  const date = dateOf(game, formats);
  const cover = game.cover?.image_id;
  const name = String(game.name ?? '').trim();
  if (!date || !name || !/^[a-z0-9_]{1,40}$/.test(cover ?? '')) return null;
  const platforms = [...new Set((game.platforms ?? []).map(p => String(p.abbreviation || p.name || '').trim()).filter(Boolean))];
  const rank = p => (PLATFORMS.indexOf(p) + 1) || PLATFORMS.length + 1;
  platforms.sort((a, b) => rank(a) - rank(b)); // stable: the rest keep their order
  const steamAppId = steam.get(game.id);
  return { id: game.id, name, date, cover, platforms, ...(steamAppId ? { steamAppId } : {}) };
}

/** Asks IGDB. An error names the request and the status, never a key or the token. */
async function connect(id, secret, test) {
  const form = new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' });
  const send = async (what, url, options) => {
    const answer = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!answer?.ok) throw new Error(`${what}: ${answer ? `status ${answer.status}` : 'no answer'}`);
    return answer.json().catch(() => { throw new Error(`${what}: not JSON`); });
  };
  const token = (await send('Twitch token', test ? `${test}/token` : 'https://id.twitch.tv/oauth2/token', { method: 'POST', body: form })).access_token;
  if (typeof token !== 'string' || !token) throw new Error('Twitch token: none in the answer');
  const headers = { 'Client-ID': id, Authorization: `Bearer ${token}`, Accept: 'application/json' };
  let last = 0;
  return async (endpoint, query) => {
    await new Promise(ok => setTimeout(ok, Math.max(0, last + PACE - Date.now())));
    last = Date.now();
    const rows = await send(endpoint, `${test ? `${test}/v4` : 'https://api.igdb.com/v4'}/${endpoint}`, { method: 'POST', headers, body: query });
    if (!Array.isArray(rows)) throw new Error(`${endpoint}: not a list`);
    return rows;
  };
}

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export async function collect(ask, now = Date.now()) {
  const table = (name, field = 'name') => ask(name, `fields ${field}; limit ${PAGE};`);
  const types = idsOf(await table('game_types', 'type'), 'type', [/^maingame$/, /^remake$/, /^remaster$/, /^standaloneexpansion$/], 'game_types');
  const dateFormats = idsOf(await table('date_formats', 'format'), 'format', [/^y{4}m{2,4}d{2}$/, /^y{4}m{2,4}$/], 'date_formats');
  const [cancelledGame] = idsOf(await table('game_statuses', 'status'), 'status', [/^cancell?ed$/], 'game_statuses');
  const [erotic] = idsOf(await table('themes'), 'name', [/^erotic$/], 'themes');
  const [steamSource] = idsOf(await table('external_game_sources'), 'name', [/^steam$/], 'external_game_sources');
  // A platform's own release may be cancelled too; the list need not have such a status.
  const cancelled = (await table('release_date_statuses')).find(r => /^cancell?ed$/.test(plain(r.name)))?.id ?? -1;
  const formats = { day: dateFormats[0], month: dateFormats[1], cancelled };
  const popularity = await table('popularity_types');
  const signTypes = SIGNS.flatMap(name => {
    const type = popularity.find(r => plain(r.name) === plain(name));
    if (!type) console.log(`popularity "${name}": not found in IGDB`);
    return type ? [type] : [];
  });

  const today = Math.floor(now / 1000 / DAY) * DAY;
  const where = [`first_release_date >= ${today - DAYS_BACK * DAY}`, `first_release_date < ${today + (DAYS_AHEAD + 1) * DAY}`,
    `game_type = (${types.join(',')})`, 'version_parent = null', 'cover != null'].join(' & ');
  const fields = ['name', 'hypes', 'first_release_date', 'game_status', 'themes', 'cover.image_id', 'platforms.name', 'platforms.abbreviation',
    'release_dates.date', 'release_dates.date_format', 'release_dates.status'].join(',');
  const games = [];
  for (let offset = 0; offset < 40 * PAGE; offset += PAGE) {
    const page = await ask('games', `fields ${fields}; where ${where}; sort id asc; limit ${PAGE}; offset ${offset};`);
    games.push(...page);
    if (page.length < PAGE) break;
  }
  const wanted = games.filter(g => g.game_status !== cancelledGame && !(g.themes ?? []).includes(erotic) && entry(g, formats, new Map()));
  console.log(`${wanted.length} games passed the filters`);
  report('hypes', wanted, new Map(wanted.map(g => [g.id, g.hypes ?? 0])));

  const signs = [];
  for (const type of signTypes) {
    const values = new Map();
    for (const ids of chunks(wanted.map(g => g.id), PAGE)) {
      const rows = await ask('popularity_primitives', `fields game_id,value; where popularity_type = ${type.id} & game_id = (${ids.join(',')}); limit ${PAGE};`);
      for (const r of rows) values.set(r.game_id, Math.max(Number(r.value) || 0, values.get(r.game_id) ?? 0));
    }
    signs.push(values);
    report(`popularity "${type.name}"`, wanted, values);
  }
  const chosen = choose(wanted, signs);

  const steam = new Map();
  for (const ids of chunks(chosen.map(g => g.id), 100)) { // a game may have several entries
    const rows = await ask('external_games', `fields game,uid; where external_game_source = ${steamSource} & game = (${ids.join(',')}); limit ${PAGE};`);
    for (const r of rows) if (/^\d{1,12}$/.test(r.uid ?? '') && !steam.has(r.game)) steam.set(r.game, r.uid);
  }

  const list = chosen.map(g => entry(g, formats, steam)).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  if (list.length < LEAST) throw new Error(`only ${list.length} games: not published`);
  return { version: 1, updated: now, games: list };
}

async function main(out = 'upcoming.json') {
  const { TWITCH_CLIENT_ID: id, TWITCH_CLIENT_SECRET: secret, CHRONEX_UPCOMING_IGDB_URL: test } = process.env;
  if (!id || !secret) return console.log('No Twitch keys (repository secrets TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET): nothing collected.');
  const file = await collect(await connect(id, secret, test));
  writeFileSync(out, JSON.stringify(file));
  console.log(`${file.games.length} games written to ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv[2]).catch(e => { console.error(e.message); process.exitCode = 1; });
}
