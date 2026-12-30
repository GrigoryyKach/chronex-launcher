import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanName, cropRect, limitName } from '../src/profileRules.ts';

test('a nickname is one line of 24 characters as seen', () => {
  assert.equal(cleanName('  Ada\r\n\tLovelace\u2028 '), 'AdaLovelace');
  assert.equal(cleanName('   '), '');
  assert.equal(cleanName('👨‍👩‍👧'.repeat(30)), '👨‍👩‍👧'.repeat(24));
  assert.equal(cleanName(`${'ы'.repeat(23)} tail`), 'ы'.repeat(23));
  assert.equal(limitName('Ada '), 'Ada ');
});

test('the crop never shows an empty edge', () => {
  assert.deepEqual(cropRect(800, 400, 1, 1, 400, 200), { sx: 200, sy: 0, sw: 400, sh: 400 });
  assert.deepEqual(cropRect(800, 400, 4, 1, 400, 200), { sx: 0, sy: 100, sw: 800, sh: 200 });
  assert.deepEqual(cropRect(800, 400, 1, 4, -50, 9999), { sx: 0, sy: 300, sw: 100, sh: 100 });
});
