import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILES } from '../config.mjs';
import { demo, merge, summarize } from '../src/stats.js';

// GitHub's answer, cut to the fields that are read.
const release = (tag, published, counts, extra = {}) => ({
  tag_name: tag, published_at: `${published}T10:00:00Z`, draft: false,
  assets: [
    ...Object.entries(counts).map(([key, n]) => ({ name: FILES[key], download_count: n })),
    { name: 'Chronex-Launcher-win-x64-update.exe', download_count: 500 },
    { name: 'latest.json', download_count: 9000 },
  ],
  ...extra,
});

test('only first-install files count, drafts do not', () => {
  const data = merge({}, [release('v1', '2027-01-01', { win: 5, appimage: 2, deb: 1 }), release('v2', '2027-01-02', { win: 100 }, { draft: true })], '2027-01-02');
  assert.deepEqual(data.history, [{ date: '2027-01-02', total: 8 }]);
  const s = summarize(data);
  assert.deepEqual([s.total, s.month, s.since, s.win, s.linux], [8, 8, '2027-01-01', 5, 3]);
});

test('a deleted release keeps its downloads, the same day is written once', () => {
  let data = merge({}, [release('v1', '2027-01-01', { win: 5 })], '2027-01-01');
  data = merge(data, [release('v2', '2027-01-02', { win: 3 })], '2027-01-02');
  data = merge(data, [release('v2', '2027-01-02', { win: 4 })], '2027-01-02');
  assert.deepEqual(data.history.map(h => h.total), [5, 9]);
  assert.deepEqual(summarize(data).days, [{ date: '2027-01-02', n: 4 }]);
});

test('the month is the difference to 30 days ago', () => {
  let data = merge({}, [release('v1', '2027-01-01', { win: 10 })], '2027-01-01');
  data = merge(data, [release('v1', '2027-01-01', { win: 25 })], '2027-02-01');
  data = merge(data, [release('v1', '2027-01-01', { win: 40 })], '2027-03-03');
  assert.deepEqual([summarize(data).month, summarize(data).since], [15, null]);
});

test('counting that began late says since when', () => {
  let data = merge({}, [release('v1', '2027-01-01', { win: 10 })], '2027-03-01');
  data = merge(data, [release('v1', '2027-01-01', { win: 12 })], '2027-03-05');
  assert.deepEqual([summarize(data).month, summarize(data).since], [2, '2027-03-01']);
});

test('nothing released: nothing to show; the demo adds up', () => {
  assert.equal(summarize(merge({}, [], '2027-01-01')), null);
  assert.equal(summarize(undefined), null);
  const s = summarize(demo('2027-05-05'));
  assert.equal(s.total, s.win + s.linux);
  assert.ok(s.month > 0 && s.month < s.total);
});
