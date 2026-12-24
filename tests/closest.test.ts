import assert from 'node:assert/strict';
import test from 'node:test';
import { closest, percentOf, type Progress } from '../src/closest.ts';

const a = (id: string, value: number, need: number, earned = false): Progress => ({ id, theme: id.split(':')[0], value, need, earned });

test('closest to the goal: one step a theme, the fullest first, nothing earned or untouched', () => {
  const list = [a('c:1', 42, 10, true), a('c:3', 42, 100), a('c:2', 42, 50), a('m:1', 0, 4), a('t:2', 90, 100), a('r:1', 1, 10), a('n:1', 3, 4)];
  assert.deepEqual(closest(list).map(x => x.id), ['t:2', 'c:2', 'n:1', 'r:1']);
  assert.deepEqual(closest([a('m:1', 0, 4), a('c:1', 9, 5, true)]), []);
  assert.equal(closest(Array.from({ length: 9 }, (_, i) => a(`x${i}:1`, i + 1, 10))).length, 5);
});

test('the percent is rounded down and stops at 99', () => {
  assert.equal(percentOf(a('c:2', 42, 50)), 84);
  assert.equal(percentOf(a('c:2', 999.6, 1000)), 99);
  assert.equal(percentOf(a('c:2', 1001, 1000)), 99);
});
