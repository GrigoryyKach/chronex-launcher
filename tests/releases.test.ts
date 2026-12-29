// The releases page's rules: the window, the blocks, the platforms, what is already in the library.
import assert from 'node:assert/strict';
import test from 'node:test';

import { blocks, inFamily, owned } from '../src/releases.ts';
import type { Release } from '../src/api.ts';

const game = (name: string, date: string, platforms: string[] = ['PC'], steamAppId?: string): Release => ({ id: 1, name, date, cover: 'co1', platforms, steamAppId });
const now = new Date(2027, 1, 3, 15).getTime(); // 3 February

test('a week behind to three months ahead, by month, the undated after the dated, the out ones apart', () => {
  const games = [
    game('long ago', '2027-01-26'), game('a week ago', '2027-01-27'), game('yesterday', '2027-02-02'), game('today', '2027-02-03'),
    game('some day in February', '2027-02'), game('end of February', '2027-02-28'), game('last of the window', '2027-05-06'), game('past it', '2027-05-07'),
    game('January, no day', '2027-01'), game('May, no day', '2027-05'), game('June', '2027-06'), game('December', '2026-12'),
  ];
  const { months, out } = blocks(games, now);
  assert.deepEqual(months.map(m => [m.month, m.games.map(g => g.name)]), [
    ['2027-02', ['today', 'end of February', 'some day in February']], ['2027-05', ['last of the window', 'May, no day']],
  ]);
  // January is not over for a week, but its day is unknown: it counts as out.
  assert.deepEqual(out.map(g => g.name), ['yesterday', 'January, no day', 'a week ago']);
});

test('platforms by family', () => {
  const g = game('x', '2027-02-14', ['PS5', 'Series X|S', 'Switch 2', 'iOS']);
  assert.deepEqual((['PC', 'PlayStation', 'Xbox', 'Nintendo', 'mobile'] as const).map(f => inFamily(g, f)), [false, true, true, true, true]);
  assert.ok(inFamily(game('y', '2027-02-14', ['Mac']), 'PC'));
});

test('in the library by title or Steam number, as the core refuses a second one', () => {
  const library = [{ title: 'Vellum ', steamAppId: '1' }, { title: 'Other', steamAppId: '730' }];
  assert.equal(owned(game('vellum', '2027-02-14'), library), library[0]);
  assert.equal(owned(game('New name', '2027-02-14', [], '730'), library), library[1]);
  assert.equal(owned(game('New name', '2027-02-14'), library), undefined);
});
