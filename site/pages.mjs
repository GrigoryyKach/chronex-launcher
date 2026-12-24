// The two pages as HTML, for one language. Called by build.mjs.
import { readFileSync } from 'node:fs';
import { AUTHOR, FILES, REPO, WEBSITE } from './config.mjs';
import { TEXTS } from './texts.mjs';

export const LANGS = { en: '', ru: 'ru/', uk: 'uk/' };
const NAMES = { en: 'English', ru: 'Русский', uk: 'Українська' };
const RELEASES = `https://github.com/${REPO}/releases`;
const file = name => `${RELEASES}/latest/download/${name}`;

const icon = name => readFileSync(new URL(`../node_modules/lucide-static/icons/${name}.svg`, import.meta.url), 'utf8')
  .replace(/<!--.*?-->/s, '').replace(/\s+class="[^"]*"/, '').replace('<svg', '<svg class="icon" aria-hidden="true"').trim();

// The mark and the name, taken from the launcher's own source.
const bits = readFileSync(new URL('../src/ui/bits.ts', import.meta.url), 'utf8');
const LOGO = [...bits.slice(bits.indexOf('export const LOGO')).split('\n];')[0].matchAll(/\['(mark|ink|name)', '([^']+)'\]/g)].map(m => [m[1], m[2]]);
const logo = () => `<svg class="logo" viewBox="0 0 101 24" role="img" aria-label="Chronex">${LOGO.map(([kind, d]) => `<path class="logo-${kind}" d="${d}"/>`).join('')}</svg>`;
const MARK = LOGO.find(([kind]) => kind === 'mark')[1];
const favicon = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 2 20 20"><path fill="#4f8ef7" d="${MARK}"/></svg>`)}`;

/** Width and height of a webp, so that pictures keep their place while loading. */
function size(path) {
  const b = readFileSync(new URL(`./public/${path}`, import.meta.url));
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  const n = b.readUInt32LE(21);
  return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1];
}
const shot = (name, lang, alt, cls = '') => {
  const path = `shots/${name}-${lang}.webp`, [w, h] = size(path);
  return `<img class="shot ${cls}" src="/${path}" width="${w}" height="${h}" alt="${alt}" loading="lazy" decoding="async">`;
};

// Quiet motion behind a section, from the same pieces: days, the clock's arc, the pad of the mark.
let seed = 11;
const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
function motif(kind) {
  const bit = () => `style="--x:${rnd(96)};--y:${rnd(92)};--d:-${rnd(120) / 10}s;--h:${1 + rnd(4)}"`;
  if (kind === 'days') return `<div class="motif days" aria-hidden="true">${Array.from({ length: 34 }, () => `<i ${bit()}></i>`).join('')}</div>`;
  if (kind === 'arc') return '<div class="motif arcs" aria-hidden="true"><i></i><i></i></div>';
  return `<div class="motif pads" aria-hidden="true">${Array.from({ length: 6 }, () => `<svg ${bit()} viewBox="0 0 24 24"><path d="${MARK}"/></svg>`).join('')}</div>`;
}

/** The map of days that stands in the first screen before the game draws it, and without scripts. */
function map() {
  let cells = '';
  for (let x = 0; x < 48; x++) for (let y = 0; y < 27; y++) cells += `<rect x="${x * 20}" y="${y * 20}" width="16" height="16" rx="4" class="h${[0, 0, 0, 0, 0, 1, 1, 2][rnd(8)]}"/>`;
  return `<svg class="hero-map" viewBox="0 0 956 536" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${cells}</svg>`;
}

const langs = (lang, page, t) => `<ul class="langs" aria-label="${t.nav.lang}">${Object.entries(LANGS).map(([code, dir]) =>
  `<li><a data-k="lang-${code}" lang="${code}" hreflang="${code}" title="${NAMES[code]}" href="${lang === 'en' ? '' : '../'}${dir}${page}"${code === lang ? ' aria-current="true"' : ''}>${code.toUpperCase()}</a></li>`).join('')}</ul>`;

const page = (lang, t, title, body) => `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${title}</title>
<meta name="description" content="${t.description}">
<link rel="icon" href="${favicon}">
<script type="module" src="${lang === 'en' ? '' : '../'}../src/main.js"></script>
</head>
<body>
${body}
</body>
</html>
`;

const footer = (lang, t) => `<footer class="foot" id="support">
<div class="wrap foot-in">
  <div>
    <h2>${t.footer.support}</h2>
    <p>${t.footer.text}</p>
    <a class="btn primary" data-k="donate" href="${AUTHOR}" rel="noopener">${icon('heart')}<span>${t.footer.button}</span></a>
    <ul class="foot-links">
      <li><a data-k="source" href="https://github.com/${REPO}">${t.footer.source}</a></li>
      <li><a data-k="licences" href="${lang === 'en' ? '' : '../'}licenses.txt">${t.footer.icons}</a></li>
    </ul>
  </div>
  <figure class="qr"><img src="/support-qr.png" width="168" height="168" alt="${t.footer.qr}" loading="lazy"><figcaption>donatello.to/MicsGame</figcaption></figure>
</div>
</footer>`;

export function home(lang) {
  const t = TEXTS[lang];
  const downloads = 'downloads.html';
  const card = (r, i) => `<li class="tilt" style="--i:${i}">${shot(`card-${r}`, lang, t.ach.card[i])}</li>`;
  const themes = ['chronex', 'onyx', 'ember', 'aurora', 'sakura', 'synthwave'];
  return page(lang, t, t.title, `<main>
<section class="hero" id="top">
  ${map()}
  <div class="hero-head" id="hero-head">
    <div class="hero-nav">${logo()}<a data-k="hero-downloads" href="${downloads}">${t.nav.downloads}</a>${langs(lang, '', t)}</div>
    <h1>${t.hero.title}</h1>
    <p>${t.hero.text}</p>
    <div class="hero-act">
      <a class="btn primary big" data-k="hero-get" data-get href="${file(FILES.win)}" data-linux="${file(FILES.appimage)}" data-linux-label="${t.hero.linux}">${icon('download')}<span>${t.hero.win}</span></a>
      <a class="plain" data-k="hero-other" href="#download">${t.hero.other}</a>
    </div>
  </div>
  <a class="hero-more" data-k="hero-more" href="#play"><span>${t.hero.more}</span>${icon('chevron-down')}</a>
</section>

<header class="bar">
  <div class="wrap bar-in">
    <a class="bar-logo" data-k="bar-top" href="#top" aria-label="${t.nav.home}">${logo()}</a>
    <nav>
      <a data-k="bar-features" class="wide" href="#play">${t.nav.play}</a>
      <a data-k="bar-downloads" href="${downloads}">${t.nav.downloads}</a>
      <a data-k="bar-support" class="wide" href="#support">${t.nav.support}</a>
    </nav>
    ${langs(lang, '', t).replaceAll('data-k="lang-', 'data-k="bar-lang-')}
    <a class="btn primary" data-k="bar-get" href="#download">${t.nav.get}</a>
  </div>
</header>

<section class="sec" id="play">${motif('arc')}
  <div class="wrap">
    <h2>${t.play.title}</h2>
    <ol class="steps">${t.play.steps.map(([head, text], i) => `<li>${icon(['link', 'play', 'square'][i])}<h3>${head}</h3><p>${text}</p></li>`).join('')}</ol>
    <figure class="wide-shot rise">${shot('timer', lang, t.play.alt)}</figure>
  </div>
</section>

<section class="sec" id="folders">${motif('pads')}
  <div class="wrap split">
    <div><h2>${t.folders.title}</h2><p class="lead">${t.folders.text}</p></div>
    <figure class="rise">${shot('folders', lang, t.folders.alt)}</figure>
  </div>
</section>

<section class="sec band" id="sync">
  <div class="wrap center">
    <h2>${t.library.title}</h2>
    <p class="lead">${t.library.text}</p>
    <ol class="flow">
      <li>${icon('globe')}<span>${t.library.site}</span></li>
      <li class="wire" aria-hidden="true"><i></i><i></i><i></i></li>
      <li class="hub">${icon('cloud')}<span>${t.library.drive}</span></li>
      <li class="wire back" aria-hidden="true"><i></i><i></i><i></i></li>
      <li>${icon('monitor')}<span>${t.library.app}</span></li>
    </ol>
    <p class="note">${t.library.note} <a data-k="website" href="${WEBSITE}" rel="noopener">${t.library.link}</a></p>
  </div>
</section>

<section class="sec" id="overview">${motif('days')}
  <div class="wrap">
    <div class="head-row"><h2>${t.overview.title}</h2><p class="lead">${t.overview.text}</p></div>
    <figure class="wide-shot rise">${shot('dashboard', lang, t.overview.alt)}</figure>
  </div>
</section>

<section class="sec" id="filters">
  <div class="wrap">
    <div class="head-row"><h2>${t.filters.title}</h2><p class="lead">${t.filters.text}</p></div>
    <div class="duo">
      <figure class="rise">${shot('library', lang, t.filters.alt)}</figure>
      <figure class="roll tilt">${shot('roll', lang, t.filters.roll)}</figure>
    </div>
  </div>
</section>

<section class="sec" id="achievements">${motif('pads')}
  <div class="wrap center">
    <h2>${t.ach.title}</h2>
    <p class="lead">${t.ach.text}</p>
    <ul class="cards">${['common', 'uncommon', 'rare', 'epic', 'legendary'].map(card).join('')}</ul>
    <figure class="wide-shot rise">${shot('achievements', lang, t.ach.alt)}</figure>
  </div>
</section>

<section class="sec year" id="year">${motif('arc')}
  <div class="wrap split flip">
    <div><h2>${t.year.title}</h2><p class="lead">${t.year.text}</p></div>
    <figure class="rise">${shot('recap', lang, t.year.alt)}</figure>
  </div>
</section>

<section class="sec themes" id="themes" data-theme="chronex">${motif('days')}
  <div class="wrap center">
    <h2>${t.themes.title}</h2>
    <p class="lead">${t.themes.text}</p>
    <fieldset class="swatches"><legend class="sr">${t.themes.pick}</legend>${themes.map((id, i) =>
    `<label data-theme="${id}"><input type="radio" name="theme" value="${id}" data-k="theme-${id}"${i ? '' : ' checked'}><i></i><span>${id[0].toUpperCase()}${id.slice(1)}</span></label>`).join('')}</fieldset>
    <figure class="wide-shot">${themes.map(id => shot(`theme-${id}`, lang, t.themes.alt, `is-${id}`)).join('')}</figure>
  </div>
</section>

<section class="sec" id="more">
  <div class="wrap split">
    <h2>${t.extras.title}</h2>
    <dl class="list">${t.extras.list.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
  </div>
</section>

<section class="sec band" id="light">
  <div class="wrap center">
    <h2>${t.light.title}</h2>
    <ul class="facts">${t.light.facts.map(([n, what]) => `<li><b>${n}</b><span>${what}</span></li>`).join('')}</ul>
    <p class="note">${t.light.note}</p>
  </div>
</section>

<section class="sec" id="data">${motif('days')}
  <div class="wrap split">
    <div><h2>${t.data.title}</h2><p class="lead">${t.data.text}</p></div>
    <table><thead><tr><th scope="col">${t.data.head[0]}</th><th scope="col">${t.data.head[1]}</th></tr></thead>
    <tbody>${t.data.rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('')}</tbody></table>
  </div>
</section>

<section class="sec get" id="download">${motif('arc')}
  <div class="wrap">
    <h2>${t.download.title}</h2>
    <div class="systems">
      <div>
        <h3>${t.download.win.name}</h3>
        <p>${t.download.win.needs}</p>
        <a class="btn primary big" data-k="get-win" href="${file(FILES.win)}">${icon('download')}<span>${t.download.win.button}</span></a>
      </div>
      <div>
        <h3>${t.download.linux.name}</h3>
        <p>${t.download.linux.needs}</p>
        <a class="btn big" data-k="get-appimage" href="${file(FILES.appimage)}">${icon('download')}<span>${t.download.linux.appimage}</span></a>
        <a class="btn big" data-k="get-deb" href="${file(FILES.deb)}">${icon('package')}<span>${t.download.linux.deb}</span></a>
      </div>
    </div>
    <aside class="smart">${icon('shield-alert')}<div><h3>${t.download.smart.title}</h3><p>${t.download.smart.text}</p></div></aside>
    <p class="note">${t.download.stage} <a data-k="releases" href="${RELEASES}">${t.download.releases}</a></p>
  </div>
</section>
</main>
${footer(lang, t)}
<script type="application/json" id="game-texts">${JSON.stringify(t.game)}</script>`);
}

export function counts(lang) {
  const t = TEXTS[lang], d = t.downloads;
  const words = JSON.stringify({ ...d, stats: `https://raw.githubusercontent.com/${REPO}/stats/downloads.json` });
  return page(lang, t, d.title, `<header class="bar">
  <div class="wrap bar-in">
    <a class="bar-logo" data-k="bar-top" href="./" aria-label="${d.back}">${logo()}</a>
    <nav><a data-k="bar-home" href="./">${d.back}</a></nav>
    ${langs(lang, 'downloads.html', t)}
    <a class="btn primary" data-k="bar-get" href="./#download">${t.nav.get}</a>
  </div>
</header>
<main class="stats">${motif('days')}
  <div class="wrap">
    <h1>${d.h1}</h1>
    <p class="lead">${d.note}</p>
    <p class="demo" id="demo" hidden>${icon('info')}<span>${d.demo}</span></p>
    <p class="status" id="status" role="status">${d.loading}</p>
    <noscript><style>#status { display: none; }</style><p class="status">${d.noscript} <a data-k="noscript-releases" href="${RELEASES}">${t.download.releases}</a></p></noscript>
    <button type="button" class="btn" id="retry" data-k="retry" hidden>${d.retry}</button>
    <div id="numbers" hidden>
      <dl class="big-two">
        <div><dt>${d.total}</dt><dd id="total"></dd><dd class="when" id="updated"></dd></div>
        <div><dt>${d.month}</dt><dd id="month"></dd><dd class="when" id="since"></dd></div>
      </dl>
      <section><h2>${d.chart}</h2><div class="chart" id="chart"></div></section>
      <section class="split">
        <div><h2>${d.systems}</h2><dl class="os"><div><dt>Windows</dt><dd id="win"></dd></div><div><dt>Linux</dt><dd id="linux"></dd></div></dl></div>
        <div><h2>${d.versions}</h2><table><thead><tr><th scope="col">${d.version}</th><th scope="col">${d.released}</th><th scope="col">${d.count}</th></tr></thead><tbody id="versions"></tbody></table></div>
      </section>
    </div>
    <p class="note"><a data-k="releases" href="${RELEASES}">${t.download.releases}</a></p>
  </div>
</main>
${footer(lang, t)}
<script type="application/json" id="stats-texts">${words}</script>`);
}
