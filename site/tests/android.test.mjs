import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ANDROID, FILES } from '../config.mjs';
import { counts, home, LANGS } from '../pages.mjs';
import { merge, summarize } from '../src/stats.js';

test('the file is the one the release publishes', () => {
  for (const file of ['../../.github/workflows/release.yml', '../../scripts/release-files.mjs']) assert.ok(readFileSync(new URL(file, import.meta.url), 'utf8').includes(ANDROID), file);
  assert.equal(FILES.android, ANDROID);
});

// the words of the site speak of the phone app now; with the switch off nothing offers it
test('without a phone app there is no button, link or row for it', () => {
  for (const lang of Object.keys(LANGS)) assert.doesNotMatch(home(lang, null) + counts(lang, null), /get-android|data-phone|id="android"|\.apk/, lang);
});

test('with one there is a button, the link names it and the counter has its row', () => {
  for (const lang of Object.keys(LANGS)) {
    const page = home(lang, 'app.apk');
    assert.match(page, /data-k="get-android" href="[^"]+\/app\.apk"/);
    assert.match(page, /data-phone="[^"]+\/app\.apk" data-phone-label="[^"]*Android/);
    assert.match(page, /data-k="hero-other" href="#download"[^>]*>[^<]*Android/);
    assert.match(counts(lang, 'app.apk'), /id="android"/);
  }
});

test('phones update from a copy of the APK, which is not counted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chronex-apk-'));
  writeFileSync(join(dir, ANDROID), 'apk');
  execFileSync(process.execPath, ['scripts/release-files.mjs', 'android', dir, 'https://host/v1'], { cwd: new URL('../../', import.meta.url) });
  const feed = JSON.parse(readFileSync(join(dir, 'android.json'), 'utf8'));
  const update = feed.url.split('/').pop();
  assert.equal(update, ANDROID.replace('.apk', '-update.apk'));
  assert.deepEqual(readFileSync(join(dir, update)), readFileSync(join(dir, ANDROID)));
  assert.deepEqual([feed.size, feed.sha256], [3, createHash('sha256').update('apk').digest('hex')]);
  assert.ok(!Object.values(FILES).includes(update));
  rmSync(dir, { recursive: true });
});

test('its downloads are counted as a system of their own', () => {
  const files = { ...FILES, android: 'app.apk' };
  const release = { tag_name: 'v1', published_at: '2027-01-01T00:00:00Z', draft: false, assets: [{ name: 'app.apk', download_count: 4 }, { name: FILES.win, download_count: 6 }] };
  const s = summarize(merge({}, [release], '2027-01-01', files), files);
  assert.deepEqual([s.total, s.win, s.linux, s.android, s.versions[0].total], [10, 6, 0, 4, 10]);
  const { android, ...desktop } = FILES;
  assert.equal(summarize(merge({}, [release], '2027-01-01', desktop), desktop).android, undefined);
});
