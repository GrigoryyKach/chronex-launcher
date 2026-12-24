// node site/tools/count.mjs <old downloads.json> <new downloads.json>   (GH_TOKEN optional)
// Run once a day by .github/workflows/downloads.yml.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { REPO } from '../config.mjs';
import { merge } from '../src/stats.js';

const [from, to] = process.argv.slice(2);
const releases = [];
for (let page = 1; ; page++) {
  const response = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'download-counter', ...(process.env.GH_TOKEN && { authorization: `Bearer ${process.env.GH_TOKEN}` }) },
  });
  if (!response.ok) throw new Error(`GitHub: ${response.status}`); // never write over the record with nothing
  const list = await response.json();
  releases.push(...list);
  if (list.length < 100) break;
}
const previous = existsSync(from) ? JSON.parse(readFileSync(from, 'utf8')) : {};
const next = merge(previous, releases, new Date().toISOString().slice(0, 10));
writeFileSync(to, `${JSON.stringify(next, null, 1)}\n`);
console.log(`Releases: ${releases.length}, total: ${next.history.at(-1)?.total ?? 0}`);
