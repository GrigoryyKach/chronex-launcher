// npm run site            build into site/dist and serve it on http://localhost:4321/
// node site/build.mjs     build only. The output uses relative paths: any folder of any host will do.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { address, counts, guide, home, LANGS, PAGES } from './pages.mjs';

const path = p => fileURLToPath(new URL(p, import.meta.url));
// OUT=<folder> builds aside, so that a server already showing dist is left alone
const out = process.env.OUT ?? path('dist');
copyFileSync(path('../public/support-qr.png'), path('public/support-qr.png'));
copyFileSync(path('../public/licenses.txt'), path('public/licenses.txt'));

rmSync(path('.build'), { recursive: true, force: true });
const input = [];
for (const [lang, dir] of Object.entries(LANGS)) {
  mkdirSync(path(`.build/${dir}`), { recursive: true });
  for (const page of PAGES) {
    const name = page || 'index.html';
    writeFileSync(path(`.build/${dir}${name}`), page === '' ? home(lang) : page === 'downloads.html' ? counts(lang) : guide(lang, page));
    input.push(path(`.build/${dir}${name}`));
  }
}

const config = {
  configFile: false, root: path('.build'), base: './', publicDir: path('public'), appType: 'mpa', logLevel: 'warn',
  build: { outDir: out, emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false }, rollupOptions: { input } },
};
await build(config);

// no dates: there is none per page that would be true
const alternates = rel => [...Object.keys(LANGS), 'x-default'].map(code =>
  `<xhtml:link rel="alternate" hreflang="${code}" href="${address(code === 'x-default' ? 'en' : code, rel)}"/>`).join('');
writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${PAGES.flatMap(rel => Object.keys(LANGS).map(lang => `<url><loc>${address(lang, rel)}</loc>${alternates(rel)}</url>`)).join('\n')}
</urlset>
`);

if (process.argv.includes('--serve')) {
  const server = await preview({ ...config, preview: { port: Number(process.env.PORT ?? 4321), strictPort: true } });
  server.printUrls();
}
