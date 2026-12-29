// The releases collector: its choice, its dates, and a whole run against a stand-in for IGDB.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

import { choose, dateOf, entry, idsOf } from '../tools/upcoming.mjs';

const at = day => Date.parse(`${day}T00:00:00Z`) / 1000;
const formats = { day: 1, month: 2, cancelled: 9 };

test('a date is a day or a month, never a guess', () => {
  const of = (...dates) => dateOf({ first_release_date: at('2027-02-28'), release_dates: dates }, formats);
  const on = (day, date_format, status) => ({ date: at(day), date_format, status });
  assert.equal(of(on('2027-02-28', 1)), '2027-02-28');
  assert.equal(of(on('2027-02-28', 2)), '2027-02');
  assert.equal(of(on('2027-02-28', 2), on('2027-02-28', 1), on('2027-05-01', 1)), '2027-02-28');
  assert.equal(of(on('2027-02-28', 5)), null); // a quarter
  assert.equal(of(on('2027-02-28', 1, 9), on('2027-03-03', 1)), '2027-03-03'); // that platform was cancelled
  assert.equal(of(), null);
});

test('the best place in any sign of waiting counts, and a game with none is left out', () => {
  const games = [{ id: 1, hypes: 50 }, { id: 2, hypes: 5 }, { id: 3 }, { id: 4 }, { id: 5, hypes: 1 }];
  const wishlisted = new Map([[3, 0.9], [2, 0.1]]);
  assert.deepEqual(choose(games, [wishlisted]).map(g => g.id), [1, 3, 2, 5]);
  assert.deepEqual(choose(games, [wishlisted], 2).map(g => g.id), [1, 3]);
});

test('an entry has these fields and nothing else', () => {
  const game = { id: 7, name: ' Vellum ', summary: 'no', first_release_date: at('2027-02-14'), release_dates: [{ date: at('2027-02-14'), date_format: 1 }],
    cover: { image_id: 'co1' }, platforms: [{ abbreviation: 'PC', name: 'PC (Microsoft Windows)' }, { name: 'Arcade' }] };
  assert.deepEqual(entry(game, formats, new Map([[7, '730']])), { id: 7, name: 'Vellum', date: '2027-02-14', cover: 'co1', platforms: ['PC', 'Arcade'], steamAppId: '730' });
  assert.equal(entry({ ...game, cover: { image_id: '../x' } }, formats, new Map()), null);
  assert.equal(entry({ ...game, cover: undefined }, formats, new Map()), null);
  assert.throws(() => idsOf([{ id: 1, name: 'Horror' }], 'name', [/^erotic$/], 'themes'), /themes/);
});

test('platforms come in a fixed order, the rest after them as they were', () => {
  const names = ['Mac', 'Switch', 'XONE', 'Linux', 'Switch 2', 'PS4', 'Series X|S', 'PS5', 'PC'];
  const game = { id: 1, name: 'A', first_release_date: at('2027-02-14'), release_dates: [{ date: at('2027-02-14'), date_format: 1 }],
    cover: { image_id: 'co1' }, platforms: names.map(abbreviation => ({ abbreviation })) };
  assert.deepEqual(entry(game, formats, new Map()).platforms, ['PC', 'PS5', 'PS4', 'Series X|S', 'XONE', 'Switch 2', 'Switch', 'Mac', 'Linux']);
});

/** IGDB and Twitch in one: `count` games, and the reference tables. */
function standIn(count, seen) {
  const day = Math.floor(Date.now() / 86_400_000) * 86_400 + 30 * 86_400;
  const tables = {
    game_types: ['Main Game', 'DLC', 'Remake', 'Remaster', 'Standalone Expansion'].map((type, i) => ({ id: i + 1, type })),
    date_formats: ['YYYYMMMMDD', 'YYYYMMMM', 'YYYY'].map((format, i) => ({ id: i + 1, format })),
    game_statuses: [{ id: 6, status: 'Cancelled' }],
    themes: [{ id: 42, name: 'Erotic' }],
    external_game_sources: [{ id: 1, name: 'Steam' }],
    release_date_statuses: [{ id: 5, name: 'Cancelled' }],
    popularity_types: [{ id: 2, name: 'Want to Play' }, { id: 10, name: 'Most Wishlisted Upcoming' }, { id: 1, name: 'Visits' }],
    games: Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `Game ${i + 1}`, hypes: i + 1, first_release_date: day,
      cover: { image_id: `co${i + 1}` }, platforms: [{ abbreviation: 'PC' }], release_dates: [{ date: day, date_format: 1 }],
      ...(i === 0 ? { themes: [42] } : i === 1 ? { game_status: 6 } : {}) })),
    popularity_primitives: [{ game_id: 3, value: 0.5 }],
    external_games: [{ game: 4, uid: '730' }, { game: 5, uid: 'not-a-number' }],
  };
  return createServer((request, response) => {
    let body = '';
    request.on('data', part => { body += part; });
    request.on('end', () => {
      const name = request.url.split('/').pop();
      seen.push({ name, body, auth: request.headers.authorization });
      response.end(JSON.stringify(name === 'token' ? { access_token: 'the-token' } : tables[name]));
    });
  });
}

test('a whole run writes the file, and fails without one on a short answer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cxl-upcoming-'));
  const run = async (count, keys = true) => {
    const seen = [], server = standIn(count, seen);
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    const out = join(dir, `${count}-${keys}.json`);
    const env = { ...process.env, CHRONEX_UPCOMING_IGDB_URL: `http://127.0.0.1:${server.address().port}`, TWITCH_CLIENT_ID: keys ? 'an-id' : '', TWITCH_CLIENT_SECRET: keys ? 'a-secret' : '' };
    const done = await promisify(execFile)(process.execPath, ['tools/upcoming.mjs', out], { env }).then(r => ({ code: 0, ...r }), e => e);
    server.close();
    return { ...done, seen, file: existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null };
  };

  const good = await run(30);
  assert.equal(good.code, 0, good.stderr);
  assert.equal(good.file.version, 1);
  assert.equal(good.file.games.length, 28); // without the erotic one and the cancelled one
  assert.deepEqual(Object.keys(good.file.games.find(g => g.id === 4)), ['id', 'name', 'date', 'cover', 'platforms', 'steamAppId']);
  assert.ok(!good.file.games.find(g => g.id === 5).steamAppId);
  assert.match(good.seen.find(s => s.name === 'games').body, /game_type = \(1,3,4,5\) & version_parent = null/);
  assert.equal(good.seen.filter(s => s.name === 'popularity_primitives').length, 2);

  assert.match(good.stdout, /^28 games passed the filters$/m);
  assert.match(good.stdout, /^hypes: 28 games above 0\n top 15:\n  Game 30=30$/m);
  assert.match(good.stdout, /^ 5 smallest:\n  Game 7=7$/m);
  assert.match(good.stdout, /^popularity "Want to Play": 1 games above 0\n top 15:\n  Game 3=0\.5$/m);
  assert.match(good.stdout, /^popularity "Most Wishlisted Upcoming": 1 games/m);

  const short = await run(10);
  assert.equal(short.code, 1);
  assert.equal(short.file, null);
  for (const text of [good.stdout, short.stderr, JSON.stringify(good.file)]) assert.doesNotMatch(text, /a-secret|the-token|an-id/);

  const without = await run(31, false);
  assert.equal(without.code, 0);
  assert.equal(without.file, null);
  assert.equal(without.seen.length, 0);
  rmSync(dir, { recursive: true, force: true });
});
