// What search engines are told, checked on a real build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SITE } from '../config.mjs';
import { address, LANGS, PAGES } from '../pages.mjs';

const out = mkdtempSync(join(tmpdir(), 'chronex-site-'));
execFileSync(process.execPath, [fileURLToPath(new URL('../build.mjs', import.meta.url))], { env: { ...process.env, OUT: out } });
after(() => rmSync(out, { recursive: true, force: true }));

const file = url => {
  const path = url.pathname.slice(new URL(SITE).pathname.length);
  return join(out, path === '' || path.endsWith('/') ? `${path}index.html` : path);
};
const all = Object.keys(LANGS).flatMap(lang => PAGES.map(rel => ({ lang, rel, url: address(lang, rel) })));
const html = new Map(all.map(p => [p.url, readFileSync(file(new URL(p.url)), 'utf8')]));
const links = (text, rel) => [...text.matchAll(new RegExp(`<link rel="${rel}"(?: hreflang="([^"]+)")? href="([^"]+)">`, 'g'))].map(m => [m[1], m[2]]);

test('one canonical, one h1, the same alternates on every version of a page', () => {
  for (const { lang, rel, url } of all) {
    const text = html.get(url);
    assert.deepEqual(links(text, 'canonical'), [[undefined, url]], url);
    assert.equal(text.match(/<h1[\s>]/g).length, 1, url);
    assert.deepEqual(links(text, 'alternate'), [...Object.keys(LANGS).map(code => [code, address(code, rel)]), ['x-default', address('en', rel)]], url);
    assert.match(text, new RegExp(`<html lang="${lang}">`), url);
  }
});

test('titles and descriptions are there and differ', () => {
  for (const tag of [/<title>([^<]+)<\/title>/, /name="description" content="([^"]+)"/]) {
    const seen = all.map(p => html.get(p.url).match(tag)[1]);
    assert.equal(new Set(seen).size, seen.length);
  }
});

test('the structured data parses, without ratings or reviews', () => {
  for (const { url, rel } of all) {
    const data = [...html.get(url).matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(m => JSON.parse(m[1]));
    assert.deepEqual(data.map(d => d['@type']), rel ? ['BreadcrumbList'] : ['WebSite', 'SoftwareApplication'], url);
    assert.doesNotMatch(JSON.stringify(data), /aggregateRating|ratingValue|"Review"/);
  }
});

test('the preview picture, the sitemap and every link of the site exist', () => {
  const map = readFileSync(join(out, 'sitemap.xml'), 'utf8');
  assert.deepEqual([...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).sort(), all.map(p => p.url).sort());
  for (const { url } of all) {
    const text = html.get(url), image = text.match(/property="og:image" content="([^"]+)"/)[1];
    assert.ok(existsSync(file(new URL(image))), image);
    for (const [, target] of text.matchAll(/(?:href|src)="([^"#]+)(?:#[^"]*)?"/g)) {
      const to = new URL(target, url);
      if (to.href.startsWith(SITE)) assert.ok(existsSync(file(to)), `${url} -> ${target}`);
    }
    assert.doesNotMatch(text, /mychronex|\{\{/, url);
  }
});

test('the only filled buttons of the markup are downloads', () => {
  for (const [url, text] of html) {
    for (const [, key] of text.matchAll(/class="btn primary[^"]*" data-k="([^"]+)"/g)) assert.match(key, /^(hero-get|get-win|guide-get)$/, url);
  }
});
