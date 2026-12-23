import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageSlots } from '../src/pages.ts';

test('few pages are all listed', () => {
  assert.deepEqual(pageSlots(1, 1), [1]);
  assert.deepEqual(pageSlots(3, 7), [1, 2, 3, 4, 5, 6, 7]);
});

test('many pages keep seven slots with the current one among them', () => {
  assert.deepEqual(pageSlots(1, 12), [1, 2, 3, 4, 5, 0, 12]);
  assert.deepEqual(pageSlots(6, 12), [1, 0, 5, 6, 7, 0, 12]);
  assert.deepEqual(pageSlots(12, 12), [1, 0, 8, 9, 10, 11, 12]);
  for (let p = 1; p <= 40; p++) {
    const slots = pageSlots(p, 40);
    assert.equal(slots.length, 7);
    assert.ok(slots.includes(p));
  }
});
