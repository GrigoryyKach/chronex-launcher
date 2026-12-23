import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayOf, midnight } from '../src/day.ts';

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const session = (id: string, from: number, to: number) =>
  ({ id, gameId: 'g', hours: (to - from) / 3_600_000, day: midnight(to), startedAt: from, endedAt: to, pending: false });

test('a session over midnight shows in both days, each with its own part', () => {
  const week = [session('a', at(22, 23), at(23, 1, 30))];
  assert.equal(dayOf(at(22, 0), week, null, at(23, 12)).hours, 1);
  assert.equal(dayOf(at(23, 0), week, null, at(23, 12)).hours, 1.5);
});

test('untimed hours count but are not drawn', () => {
  const week = [{ id: 'u', gameId: 'g', hours: 1.5, day: at(23, 0), pending: false }];
  const day = dayOf(at(23, 0), week, null, at(23, 12));
  assert.deepEqual([day.segments.length, day.hours, day.untimed], [0, 1.5, 1.5]);
  assert.equal(dayOf(at(22, 0), week, null, at(23, 12)).hours, 0);
});

test('the running timer grows until now', () => {
  const day = dayOf(at(23, 0), [], { gameId: 'g', startedAt: at(23, 10), watching: true, phase: 'running' }, at(23, 12));
  assert.equal(day.hours, 2);
  assert.equal(day.segments[0].live, true);
});
