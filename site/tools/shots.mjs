// Screenshots of the launcher on its mock library, for the site: real games and covers (games.mjs) over the
// mock's invented history. Covers are loaded from their addresses, so this needs the network.
//   npx vite --port 5317 --strictPort      (in the repository root)
//   node site/tools/shots.mjs [name...]    (EDGE=<path> for another Chromium)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GAMES } from './games.mjs';

const BASE = process.env.BASE ?? 'http://localhost:5317/';
const EDGE = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = new URL('../public/shots/', import.meta.url);
mkdirSync(OUT, { recursive: true });
// Runs in the page before the launcher: the mock hands itself to `window`, and its games get other names.
function dress(games) {
  Object.defineProperty(window, '__mock', {
    configurable: true,
    set(mock) {
      const list = mock.state.games, plans = list.find(g => g.id === 'g7');
      for (const [i, [title, steamAppId, coverUrl, file]] of games.entries()) {
        const game = list[i] ?? (list.push({ ...structuredClone(plans), id: `g${i + 1}`, activities: [], beat: undefined, price: (i * 7) % 50 + 10 }), list.at(-1));
        Object.assign(game, { title, steamAppId, coverUrl });
        if (game.beat) game.beat.name = title;
        if (file) game.launch = { ...game.launch, name: file, path: `D:\\Games\\${title.replace(/[^\w ]/g, '')}\\${file}` };
      }
      Object.defineProperty(window, '__mock', { value: mock });
    },
  });
  // what the folder search finds: files of games of this library that are not linked yet
  const found = [
    ["Baldur's Gate III", 'bg3.exe'], ['Control', 'Control_DX12.exe'], ['Control', 'CrashReporter.exe', true],
    ['Cyberpunk 2077', 'Cyberpunk2077.exe'], ['Devil May Cry 5', 'DevilMayCry5.exe'], ['Devil May Cry 5', 'unins000.exe', true],
  ].map(([group, name, extra = false], i) => ({
    token: `f${i}`, group, folder: group.replace(/[^\w ]/g, ''), extra, suggestedTitle: group,
    launch: { path: `D:\\Games\\${group.replace(/[^\w ]/g, '')}\\${name}`, name, exists: true, watchable: true, steam: false, viaSteam: false },
  }));
  // the session notes, in the language of the shot and about the game on it
  const note = {
    en: 'Stopped at camp after a long hunt. Next: sell the pelts in Valentine and upgrade the satchel.',
    ru: 'Остановился в лагере после долгой охоты. Дальше: продать шкуры в Валентайне и улучшить сумку.',
    uk: 'Зупинився в таборі після довгого полювання. Далі: продати шкури у Валентайні та покращити сумку.',
  }[new URLSearchParams(location.search).get('lang') ?? 'en'];
  const annotate = value => {
    if (value && typeof value === 'object') for (const [key, v] of Object.entries(value)) {
      if (key === 'note' && typeof v === 'string' && v) value[key] = note;
      else annotate(v);
    }
    return value;
  };
  const clone = window.structuredClone.bind(window);
  window.structuredClone = value => annotate(clone(value?.found && value.missing ? { ...value, found } : value));
}
// every picture in the page, then those of backgrounds; the list of those that did not come
const pictures = `(async () => {
  const list = () => [
    ...[...document.images].map(i => (i.loading = 'eager', i.src)),
    ...[...document.querySelectorAll('*')].flatMap(e => [...getComputedStyle(e).backgroundImage.matchAll(/url\\("(http[^"]+)"\\)/g)].map(m => m[1])),
  ];
  const tried = new Map();
  const load = src => tried.get(src) ?? tried.set(src, new Promise(ok => {
    const image = new Image();
    image.onload = () => ok(null);
    image.onerror = () => ok(src);
    setTimeout(ok, 20000, src);
    image.src = src;
  })).get(src);
  return (await Promise.all(list().filter(Boolean).map(load))).filter(Boolean);
})()`;

const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const click = k => `document.querySelector('[data-k="${k}"]').click()`;
const next = click('rc-next');
const clip = selector => `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height }; })()`;

// name, address, then steps: a string is run in the page, a number waits.
const SHOTS = [
  ['timer', '?scene=running#game?game=g1'],
  ['dashboard', '#dashboard'],
  ['library', '#library?filter=all'],
  ['folders', '#dashboard', click('scan'), 2500],
  ['achievements', '#achievements'],
  ['roll', '#dashboard', click('roll'), 800, click('roll-go'), 2500, click('roll-pack'), 7000],
  // five slides of Year in review: the title, the hours, the sessions, the best month, the time of day
  ...[0, 2, 1, 6, 8].map((at, i) => [`recap-${i + 1}`, '#dashboard', click('recap-open'), 3000, ...Array(at).fill([next, 900]).flat(), 5000]),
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

await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${dress})(${JSON.stringify(GAMES)})` });
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1.25, mobile: false });
const only = process.argv.slice(2);
for (const lang of ['en', 'ru', 'uk']) {
  for (const [name, address, ...steps] of SHOTS) {
    if (only.length && !only.some(o => name === o || name.startsWith(`${o}-`))) continue;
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
    const broken = await run(pictures);
    if (broken.length) console.log(`NOT LOADED in ${name}-${lang}:`, broken);
    await sleep(1200);
    const { data } = await send('Page.captureScreenshot', { format: 'webp', quality: 78, ...(cut && { clip: cut, captureBeyondViewport: true }) });
    writeFileSync(new URL(`${name}-${lang}.webp`, OUT), Buffer.from(data, 'base64'));
    console.log(`${name}-${lang}`);
  }
}
ws.close();
edge.kill();
await sleep(1000);
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
