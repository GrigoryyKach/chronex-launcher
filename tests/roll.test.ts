import assert from 'node:assert/strict';
import test from 'node:test';
import { deck, randomBelow, shuffle } from '../src/roll.ts';

test('randomBelow stays in range and reaches every value', () => {
  const seen = new Set<number>();
  for (let i = 0; i < 600; i++) seen.add(randomBelow(5));
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
});

test('shuffle keeps the same items', () => {
  assert.deepEqual(shuffle([1, 2, 3, 4]).sort(), [1, 2, 3, 4]);
});

test('no card repeats until the pool is spent, nor across the reshuffle', () => {
  const draw = deck(['a', 'b', 'c', 'd']);
  let last = '';
  for (let round = 0; round < 200; round++) {
    const hand = [draw(), draw(), draw(), draw()];
    assert.equal(new Set(hand).size, 4);
    assert.notEqual(hand[0], last);
    last = hand[3];
  }
});
