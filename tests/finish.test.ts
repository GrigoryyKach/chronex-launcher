import assert from 'node:assert/strict';
import test from 'node:test';
import { finishStats } from '../src/finish.ts';

const now = new Date(2026, 11, 23, 21, 0).getTime();
const HOUR = 3_600_000;
const game = { id: 'g1', hours: 30, firstLaunchAt: new Date(2026, 2, 1, 23, 30).getTime() };
const sessions = [{ hours: 2 }, { hours: 4 }];

test('manual hours count in the total, not in the average', () => {
  assert.deepEqual(finishStats(game, sessions, null, now), { first: game.firstLaunchAt, hours: 30, sessions: 2, average: 3, days: 297 });
});

test('the running session of this game is part of hours, count and average', () => {
  const timer = { gameId: 'g1', startedAt: now - 3 * HOUR, watching: true, phase: 'running' as const };
  const s = finishStats(game, sessions, timer, now);
  assert.deepEqual([s.hours, s.sessions, s.average], [33, 3, 3]);
  // another game's timer, or one still waiting for the game, adds nothing
  assert.equal(finishStats(game, sessions, { ...timer, gameId: 'g2' }, now).sessions, 2);
  assert.equal(finishStats(game, sessions, { ...timer, phase: 'waiting' }, now).hours, 30);
});

test('what is not known is left out', () => {
  assert.deepEqual(finishStats({ id: 'g1', hours: 12, firstLaunchAt: undefined }, [], null, now), { hours: 12 });
  assert.deepEqual(finishStats({ id: 'g1', hours: 0, firstLaunchAt: undefined }, [], null, now), {});
  assert.deepEqual(finishStats({ id: 'g1', hours: 0, firstLaunchAt: now + 48 * HOUR }, [], null, now), {});
});

test('finished on the day it was first started', () => {
  assert.equal(finishStats({ ...game, firstLaunchAt: now - HOUR }, [], null, now).days, 0);
  // across midnight it is one day, even a few minutes apart
  assert.equal(finishStats({ ...game, firstLaunchAt: new Date(2026, 11, 22, 23, 50).getTime() }, [], null, now).days, 1);
});
