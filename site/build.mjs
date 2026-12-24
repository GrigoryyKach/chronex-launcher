// npm run site            build into site/dist and serve it on http://localhost:4321/
// node site/build.mjs     build only. The output uses relative paths: any folder of any host will do.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { counts, home, LANGS } from './pages.mjs';

const path = p => fileURLToPath(new URL(p, import.meta.url));
// OUT=<folder> builds aside, so that a server already showing dist is left alone
const out = process.env.OUT ?? path('dist');
copyFileSync(path('../public/support-qr.png'), path('public/support-qr.png'));
copyFileSync(path('../public/licenses.txt'), path('public/licenses.txt'));

rmSync(path('.build'), { recursive: true, force: true });
const input = [];
for (const [lang, dir] of Object.entries(LANGS)) {
  mkdirSync(path(`.build/${dir}`), { recursive: true });
  for (const [name, render] of [['index.html', home], ['downloads.html', counts]]) {
    writeFileSync(path(`.build/${dir}${name}`), render(lang));
    input.push(path(`.build/${dir}${name}`));
  }
}

const config = {
  configFile: false, root: path('.build'), base: './', publicDir: path('public'), appType: 'mpa', logLevel: 'warn',
  build: { outDir: out, emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false }, rollupOptions: { input } },
};
await build(config);

if (process.argv.includes('--serve')) {
  const server = await preview({ ...config, preview: { port: Number(process.env.PORT ?? 4321), strictPort: true } });
  server.printUrls();
}
