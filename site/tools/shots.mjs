// Screenshots of the launcher on its mock library, for the site. Invented games only.
//   npx vite --port 5317 --strictPort      (in the repository root)
//   node site/tools/shots.mjs [name...]    (EDGE=<path> for another Chromium)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:5317/';
const EDGE = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = new URL('../public/shots/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const click = k => `document.querySelector('[data-k="${k}"]').click()`;
const next = `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`;
const clip = selector => `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height }; })()`;

// name, address, then steps: a string is run in the page, a number waits.
const SHOTS = [
  ['timer', '?scene=running#game?game=g1'],
  ['dashboard', '#dashboard'],
  ['library', '#library?filter=all'],
  ['folders', '#dashboard', click('scan'), 2500],
  ['achievements', '#achievements'],
  ['roll', '#dashboard', click('roll'), 800, click('roll-go'), 2500, click('roll-pack'), 7000],
  ['recap', '#dashboard', click('recap-open'), 3000, next, 900, next, 6000],
  // one achievement card of each rarity, cut out, for the cards that lean after the pointer
  ...['common', 'uncommon', 'rare', 'epic', 'legendary'].map(r => [`card-${r}`, '?ach=all#achievements', { cut: `li.ach.r-${r}` }]),
  ...['chronex', 'onyx', 'ember', 'aurora', 'sakura', 'synthwave'].map(t => [`theme-${t}`, `?theme=${t}#dashboard`]),
];

const profile = mkdtempSync(join(tmpdir(), 'chronex-shots-'));
const edge = spawn(EDGE, ['--headless=new', '--mute-audio', '--remote-debugging-port=9417', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', 'about:blank']);
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  target = await fetch('http://127.0.0.1:9417/json').then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(ok => ws.addEventListener('open', ok));
let id = 0;
const waiting = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); });
const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, m => m.error ? no(new Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id, method, params })); });
const run = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;

await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1.25, mobile: false });
const only = process.argv.slice(2);
for (const lang of ['en', 'ru', 'uk']) {
  for (const [name, address, ...steps] of SHOTS) {
    if (only.length && !only.includes(name)) continue;
    const [query, hash = ''] = address.split('#');
    await send('Page.navigate', { url: 'about:blank' });
    await send('Page.navigate', { url: `${BASE}${query || '?'}&lang=${lang}&now=21:40#${hash}` });
    await sleep(2500);
    let cut;
    for (const step of steps) {
      if (typeof step === 'number') await sleep(step);
      else if (step.cut) cut = { ...await run(clip(step.cut)), scale: 1 };
      else await run(step), await sleep(600);
    }
    const { data } = await send('Page.captureScreenshot', { format: 'webp', quality: 78, ...(cut && { clip: cut, captureBeyondViewport: true }) });
    writeFileSync(new URL(`${name}-${lang}.webp`, OUT), Buffer.from(data, 'base64'));
    console.log(`${name}-${lang}`);
  }
}
ws.close();
edge.kill();
await sleep(1000);
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
