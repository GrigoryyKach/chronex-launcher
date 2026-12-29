import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { duration, setLang, setTimeFormat, wholeHours } from '../src/i18n.ts';

Object.assign(globalThis, { document: { documentElement: {} } });

const AT = [0.5, 0.999, 59.999 / 60, 1.6, 9.9999, 55.67, 99.99, 107.46, 107.5, 107.96, 3016.04];

const said = (hours: number, format?: 'decimal' | 'hm') => duration(hours, format).replace(/\u00a0(?=\D)/g, ' ');

test('one format of hours, as the settings say', () => {
  setLang('en');
  setTimeFormat('decimal');
  assert.deepEqual(AT.map(h => said(h)), ['30 min', '1 h', '1 h', '1.6 h', '10 h', '55.7 h', '100 h', '107.5 h', '107.5 h', '108 h', '3,016 h']);
  setTimeFormat('hm');
  assert.deepEqual(AT.map(h => said(h)), ['30 min', '1 h', '1 h', '1 h 36 min', '10 h', '55 h 40 min', '99 h 59 min', '107 h 28 min', '107 h 30 min', '107 h 58 min', '3,016 h 2 min']);
  assert.equal(said(59.4 / 60), '59 min');
  setLang('ru');
  assert.equal(said(1629.8), '1\u00a0629 ч 48 мин');
  assert.equal(said(107.5, 'decimal'), '107,5 ч');
  assert.equal(duration(39.7, 'hm'), '39\u00a0ч 42\u00a0мин');
  setLang('uk');
  assert.equal(said(39.7), '39 год 42 хв');
  assert.equal(said(39.7, 'decimal'), '39,7 год');
  setTimeFormat('decimal');
});

test('the total of the dashboard is in whole hours, rounded down, in either format', () => {
  setLang('en');
  for (const format of ['decimal', 'hm'] as const) {
    setTimeFormat(format);
    assert.deepEqual([0.5, 1, 1.99, 2.9999999, 11452 + 51 / 60].map(h => wholeHours(h).replace('\u00a0', ' ')), ['30 min', '1 h', '1 h', '3 h', '11,452 h']);
  }
  setTimeFormat('decimal');
});

test("the chart's and the map's plate, sum, tip and label word hours one way", () => {
  for (const file of ['graph', 'map']) {
    const code = readFileSync(new URL(`../src/ui/${file}.ts`, import.meta.url), 'utf8');
    assert.ok(code.includes('duration(') && !/toFixed|unit\.h/.test(code), file);
  }
});
