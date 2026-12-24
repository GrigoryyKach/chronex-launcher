import assert from 'node:assert/strict';
import test from 'node:test';
import type { SteamItem } from '../src/api.ts';
import { allIncluded, change, choices, included, named, result, shared, start, unplayedSkipped } from '../src/steam.ts';

const items: SteamItem[] = [
  { appid: 1, name: 'Known', hours: 15, local: { gameId: 'g1', title: 'Known', hours: 12, status: 'DONE', byTitle: false } },
  { appid: 2, name: 'Fresh', hours: 3 },
  { appid: 3, name: 'Unplayed', hours: 0 },
];

test('a new game starts as planned, a known one keeps its status', () => {
  const picks = start(items);
  assert.deepEqual(choices(items, picks).map(c => [c.status, c.resolution]), [['DONE', 'replace'], ['PLANS', 'replace'], ['PLANS', 'replace']]);
  assert.equal(shared(items, picks), null);
  assert.equal(result(items[0], picks.get(1)!), 15);
  assert.equal(result(items[0], { ...picks.get(1)!, resolution: 'add' }), 27);
});

test('unplayed can be skipped, and a status for all reaches the chosen ones only', () => {
  const picks = start(items);
  change(items, picks, { excluded: true }, i => i.hours === 0);
  assert.equal(unplayedSkipped(items, picks), true);
  assert.equal(allIncluded(items, picks), false);
  change(items, picks, { status: 'DROPPED' }, (_, p) => !p.excluded);
  assert.equal(shared(items, picks), 'DROPPED');
  assert.equal(picks.get(3)!.status, 'PLANS');
  assert.deepEqual(included(items, picks).map(i => i.appid), [1, 2]);
});

test('a name is found whatever its case', () => {
  assert.deepEqual(named(items, ' fre ').map(i => i.appid), [2]);
});
