import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { duration, hoursShort, setLang } from '../src/i18n.ts';
import { cardHours } from '../src/phone/i18n.ts';

Object.assign(globalThis, { document: { documentElement: {} } });

test('hours keep a tenth where minutes are left out', () => {
  setLang('en');
  const at = [0.999, 9.99, 9.9999, 10, 55.67, 99.99, 107.46, 107.5, 107.96, 3016.04];
  assert.deepEqual(at.map(hoursShort), ['1 h', '9 h 59 min', '10 h', '10 h', '55.7 h', '100 h', '107.5 h', '107.5 h', '108 h', '3,016 h']);
  assert.deepEqual(at.map(duration), ['1 h', '9 h 59 min', '10 h', '10 h', '55 h 40 min', '99 h 59 min', '107.5 h', '107.5 h', '108 h', '3,016 h']);
  assert.deepEqual([0.5, 5.5, 55.67, 107.5].map(cardHours), ['30 min', '5.5 h', '55.7 h', '107.5 h']);
  setLang('ru');
  assert.equal(hoursShort(107.5), '107,5 ч');
});

test("the chart's and the map's plate, sum, tip and label word hours one way", () => {
  for (const file of ['graph', 'map']) {
    const code = readFileSync(new URL(`../src/ui/${file}.ts`, import.meta.url), 'utf8');
    assert.ok(code.includes('hoursShort(') && !/\bduration\b/.test(code), file);
  }
});
