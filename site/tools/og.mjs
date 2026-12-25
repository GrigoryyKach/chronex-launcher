// The pictures shown when a page is shared, 1200x630, one a language: the name and a real screen of the launcher.
//   node site/tools/og.mjs            (EDGE=<path> for another Chromium); run after shots.mjs, needs no server
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EDGE = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TEXT = {
  en: ['Game launcher and playtime tracker', 'Windows · Linux · Android'],
  ru: ['Игровой лаунчер с учётом времени в играх', 'Windows · Linux · Android'],
  uk: ['Ігровий лаунчер з обліком часу в іграх', 'Windows · Linux · Android'],
};
const root = new URL('../../', import.meta.url);
const url = path => new URL(path, root).href;
const out = new URL('../public/og/', import.meta.url);
mkdirSync(out, { recursive: true });
const font = (name, file) => `@font-face { font-family: ${name}; font-weight: 400 900; src: url('${url(`node_modules/@fontsource-variable/${file}`)}'); }`;
const card = (lang, [line, systems]) => `<!doctype html><meta charset="utf-8"><style>
${['latin', 'cyrillic'].flatMap(set => [font('Tektur', `tektur/files/tektur-${set}-wght-normal.woff2`), font('Onest', `onest/files/onest-${set}-wght-normal.woff2`)]).join('\n')}
body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #111217; color: #f2f2f5; font-family: Onest; }
h1 { font: 700 76px/1.05 Tektur; margin: 56px 64px 0; }
p { margin: 16px 64px 0; font-size: 34px; color: #c9a8ff; }
small { display: block; margin: 8px 64px 0; font-size: 24px; color: #9a9ba8; }
img { position: absolute; left: 64px; top: 292px; width: 1072px; border: 1px solid #2c2e38; border-radius: 14px; }
</style><h1>Chronex Launcher</h1><p>${line}</p><small>${systems}</small><img src="${url(`site/public/shots/dashboard-${lang}.webp`)}">`;

const work = mkdtempSync(join(tmpdir(), 'chronex-og-'));
for (const [lang, text] of Object.entries(TEXT)) {
  const page = join(work, `${lang}.html`), picture = join(work, `${lang}.png`);
  writeFileSync(page, card(lang, text));
  await new Promise((ok, no) => spawn(EDGE, ['--headless=new', '--mute-audio', '--hide-scrollbars', `--user-data-dir=${join(work, lang)}`, '--allow-file-access-from-files',
    '--window-size=1200,630', '--virtual-time-budget=3000', `--screenshot=${picture}`, pathToFileURL(page).href]).on('exit', code => (code ? no(new Error(`${lang}: ${code}`)) : ok())));
  await new Promise((ok, no) => spawn('ffmpeg', ['-v', 'error', '-y', '-i', picture, '-q:v', '3', join(fileURLToPath(out), `${lang}.jpg`)], { stdio: 'inherit' }).on('exit', code => (code ? no(new Error(`ffmpeg ${code}`)) : ok())));
  console.log(lang, Math.round(readFileSync(new URL(`${lang}.jpg`, out)).length / 1024), 'KB');
}
rmSync(work, { recursive: true, force: true, maxRetries: 5 });
