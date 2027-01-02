// The two pages as HTML, for one language. Called by build.mjs.
import { readFileSync } from 'node:fs';
import { ANDROID, AUTHOR, FILES, GOOGLE_VERIFY, REPO, SITE } from './config.mjs';
import { CHECKED, GUIDES, UI } from './guides.mjs';
import { TEXTS } from './texts.mjs';

export const LANGS = { en: '', ru: 'ru/', uk: 'uk/' };
/** Every page of the site, the same names in each language. */
export const PAGES = ['', 'downloads.html', ...GUIDES.map(g => g.slug)];
export const address = (lang, rel) => SITE + LANGS[lang] + rel;
const LOCALES = { en: 'en_US', ru: 'ru_RU', uk: 'uk_UA' };
const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// for JSON inside <script>: a "<" in a text must not close the element
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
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
  return `<img class="shot ${cls}" src="/${path}" width="${w}" height="${h}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
};

let seed = 11;
const rnd = n => (seed = (seed * 48271) % 2147483647) % n;

/** The map of days that stands in the first screen before the game draws it, and without scripts. */
function map() {
  let cells = '';
  for (let x = 0; x < 48; x++) for (let y = 0; y < 27; y++) cells += `<rect x="${x * 20}" y="${y * 20}" width="16" height="16" rx="4" class="h${[0, 0, 0, 0, 0, 1, 1, 2][rnd(8)]}"/>`;
  return `<svg class="hero-map" viewBox="0 0 956 536" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${cells}</svg>`;
}

const langs = (lang, page, t) => `<ul class="langs" aria-label="${t.nav.lang}">${Object.entries(LANGS).map(([code, dir]) =>
  `<li><a data-k="lang-${code}" lang="${code}" hreflang="${code}" title="${NAMES[code]}" href="${lang === 'en' ? '' : '../'}${dir}${page}"${code === lang ? ' aria-current="true"' : ''}>${code.toUpperCase()}</a></li>`).join('')}</ul>`;

// `rel` is the page's name, the same in every language; `ld` is what search engines read besides the text
function page(lang, t, { rel, title, description }, body, ld = []) {
  const up = lang === 'en' ? '' : '../';
  const image = `${SITE}og/${lang}.jpg`;
  const meta = ([key, name, content]) => `<meta ${key}="${name}" content="${esc(content)}">`;
  const alternates = [...Object.keys(LANGS), 'x-default'].map(code =>
    `<link rel="alternate" hreflang="${code}" href="${address(code === 'x-default' ? 'en' : code, rel)}">`);
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${esc(title)}</title>
${meta(['name', 'description', description])}
<link rel="canonical" href="${address(lang, rel)}">
${alternates.join('\n')}
${[
    ['property', 'og:type', 'website'], ['property', 'og:site_name', 'Chronex Launcher'], ['property', 'og:locale', LOCALES[lang]],
    ['property', 'og:title', title], ['property', 'og:description', description], ['property', 'og:url', address(lang, rel)],
    ['property', 'og:image', image], ['property', 'og:image:width', 1200], ['property', 'og:image:height', 630], ['property', 'og:image:alt', t.title],
    ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', title], ['name', 'twitter:description', description], ['name', 'twitter:image', image],
    ...(GOOGLE_VERIFY ? [['name', 'google-site-verification', GOOGLE_VERIFY]] : []),
  ].map(meta).join('\n')}
<link rel="icon" href="${favicon}">
<script type="module" src="${up}../src/main.js"></script>
${ld.map(data => `<script type="application/ld+json">${json({ '@context': 'https://schema.org', ...data })}</script>`).join('\n')}
</head>
<body>
${body}
</body>
</html>
`;
}

const crumbs = (lang, rel, name) => ({
  '@type': 'BreadcrumbList',
  itemListElement: [['Chronex Launcher', address(lang, '')], [name, address(lang, rel)]]
    .map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
});

const footer = (lang, t) => `<footer class="foot" id="support">
<div class="wrap foot-in">
  <div>
    <h2>${t.footer.support}</h2>
    <p>${t.footer.text}</p>
    <a class="btn" data-k="donate" href="${AUTHOR}" rel="noopener">${icon('heart')}<span>${t.footer.button}</span></a>
    <ul class="foot-links">
      ${GUIDES.map(g => `<li><a data-k="foot-${g.slug.replace('.html', '')}" href="${g.slug}">${g[lang].h1}</a></li>`).join('')}
    </ul>
    <ul class="foot-links">
      <li><a data-k="foot-downloads" href="downloads.html">${t.nav.downloads}</a></li>
      <li><a data-k="source" href="https://github.com/${REPO}">${t.footer.source}</a></li>
      <li><a data-k="licences" href="${lang === 'en' ? '' : '../'}licenses.txt">${t.footer.icons}</a></li>
    </ul>
  </div>
  <figure class="qr"><img src="/support-qr.png" width="168" height="168" alt="${t.footer.qr}" loading="lazy"><figcaption>donatello.to/MicsGame</figcaption></figure>
</div>
</footer>`;

const guideList = (lang, key, except) => `<ul class="guides">${GUIDES.filter(g => g.slug !== except).map(g =>
  `<li><a data-k="${key}-${g.slug.replace('.html', '')}" href="${g.slug}">${g[lang].h1}</a><p>${g[lang].description}</p></li>`).join('')}</ul>`;

export function home(lang, android = ANDROID) {
  const t = TEXTS[lang];
  const downloads = 'downloads.html';
  const card = (r, i) => `<li class="tilt" style="--i:${i}">${shot(`card-${r}`, lang, t.ach.card[i])}</li>`;
  const themes = ['chronex', 'onyx', 'ember', 'aurora', 'sakura', 'synthwave'];
  const app = {
    '@type': 'SoftwareApplication', name: 'Chronex Launcher', description: t.description, url: address(lang, ''), inLanguage: lang,
    applicationCategory: 'UtilitiesApplication', operatingSystem: `Windows 10, Windows 11, Linux${android ? ', Android 8' : ''}`,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, downloadUrl: `${RELEASES}/latest`,
    image: `${SITE}og/${lang}.jpg`, screenshot: `${SITE}shots/dashboard-${lang}.webp`,
    author: { '@type': 'Person', name: 'GrigoryyKach', url: `https://github.com/${REPO.split('/')[0]}` },
  };
  const website = { '@type': 'WebSite', name: 'Chronex Launcher', url: SITE, inLanguage: Object.keys(LANGS) };
  return page(lang, t, { rel: '', title: t.title, description: t.description }, `<main>
<section class="hero" id="top">
  ${map()}
  <div class="hero-head" id="hero-head">
    <div class="hero-nav">${logo()}<a data-k="hero-downloads" href="${downloads}">${t.nav.downloads}</a>${langs(lang, '', t)}</div>
    <h1>${t.hero.title}</h1>
    <p>${t.hero.text}</p>
    <div class="hero-act">
      <a class="btn primary big" data-k="hero-get" data-get href="${file(FILES.win)}" data-linux="${file(FILES.appimage)}" data-linux-label="${t.hero.linux}"${android ? ` data-phone="${file(android)}" data-phone-label="${t.hero.android}"` : ''}>${icon('download')}<span>${t.hero.win}</span></a>
      <a class="plain" data-k="hero-other" href="#download"${android ? ` data-phone-label="${t.hero.otherPhone}" data-linux-label="${t.hero.otherLinux}"` : ''}>${android ? t.hero.otherAndroid : t.hero.other}</a>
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
    <a class="btn" data-k="bar-get" href="#download">${t.nav.get}</a>
  </div>
</header>

<section class="sec" id="play">
  <div class="wrap">
    <h2>${t.play.title}</h2>
    <ol class="steps">${t.play.steps.map(([head, text], i) => `<li>${icon(['link', 'play', 'square'][i])}<h3>${head}</h3><p>${text}</p></li>`).join('')}</ol>
    <figure class="wide-shot rise">${shot('timer', lang, t.play.alt)}</figure>
  </div>
</section>

<section class="sec" id="folders">
  <div class="wrap split">
    <div><h2>${t.folders.title}</h2><p class="lead">${t.folders.text}</p></div>
    <figure class="rise">${shot('folders', lang, t.folders.alt)}</figure>
  </div>
</section>

<section class="sec" id="overview">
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

<section class="sec" id="achievements">
  <div class="wrap center">
    <h2>${t.ach.title}</h2>
    <p class="lead">${t.ach.text}</p>
    <ul class="cards">${['common', 'uncommon', 'rare', 'epic', 'legendary'].map(card).join('')}</ul>
    <figure class="wide-shot rise">${shot('achievements', lang, t.ach.alt)}</figure>
  </div>
</section>

<section class="sec" id="year">
  <div class="wrap">
    <div class="head-row"><h2>${t.year.title}</h2><p class="lead">${t.year.text}</p></div>
    <div class="year wide-shot">
      <figure>${[1, 2, 3, 4, 5].map(n => shot(`recap-${n}`, lang, t.year.alt[n - 1], n === 1 ? 'on' : '')).join('')}</figure>
      <div class="segs" hidden>${[1, 2, 3, 4, 5].map(n => `<button type="button" class="seg" data-k="year-${n}" aria-label="${t.year.slide.replace('{n}', n)}"${n === 1 ? ' aria-current="true"' : ''}><i></i></button>`).join('')}
        <button type="button" class="seg-stop" data-k="year-stop" aria-pressed="false" aria-label="${t.year.stop}">${icon('pause')}${icon('play')}</button></div>
    </div>
  </div>
</section>

<section class="sec themes" id="themes" data-theme="chronex">
  <div class="wrap center">
    <h2>${t.themes.title}</h2>
    <p class="lead">${t.themes.text}</p>
    <fieldset class="swatches"><legend class="sr">${t.themes.pick}</legend>${themes.map((id, i) =>
    `<label data-theme="${id}"><input type="radio" name="theme" value="${id}" data-k="theme-${id}"${i ? '' : ' checked'}><i></i><span>${id[0].toUpperCase()}${id.slice(1)}</span></label>`).join('')}</fieldset>
    <figure class="wide-shot">${themes.map(id => shot(`theme-${id}`, lang, t.themes.alt, `is-${id}`)).join('')}</figure>
  </div>
</section>

<section class="sec" id="more">
  <div class="wrap">
    <h2>${t.extras.title}</h2>
    <dl class="list">${t.extras.list.map(([k, v], i) => `<div>${icon(['cloud-download', 'hourglass', 'message-circle', 'notebook-pen', 'flame', 'app-window', 'refresh-cw', 'languages'][i])}<dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
  </div>
</section>

<section class="sec band" id="light">
  <div class="wrap center">
    <h2>${t.light.title}</h2>
    <ul class="facts">${t.light.facts.map(([n, what]) => `<li><b>${n}</b><span>${what}</span></li>`).join('')}</ul>
    <p class="note">${t.light.note}</p>
  </div>
</section>

<section class="sec" id="data">
  <div class="wrap split">
    <div><h2>${t.data.title}</h2><p class="lead">${t.data.text}</p></div>
    <table><thead><tr><th scope="col">${t.data.head[0]}</th><th scope="col">${t.data.head[1]}</th></tr></thead>
    <tbody>${t.data.rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('')}</tbody></table>
  </div>
</section>

<section class="sec" id="guides">
  <div class="wrap">
    <h2>${UI[lang].guides}</h2>
    ${guideList(lang, 'guide')}
  </div>
</section>

<section class="sec get" id="download">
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
      </div>${android ? `
      <div>
        <h3>${t.download.android.name}</h3>
        <p>${t.download.android.needs}</p>
        <a class="btn big" data-k="get-android" href="${file(android)}">${icon('smartphone')}<span>${t.download.android.button}</span></a>
      </div>` : ''}
    </div>
    <aside class="smart">${icon('shield-alert')}<div><h3>${t.download.smart.title}</h3><p>${t.download.smart.text}</p></div></aside>
    <p class="note">${t.download.stage} <a data-k="releases" href="${RELEASES}">${t.download.releases}</a></p>
  </div>
</section>
</main>
${footer(lang, t)}
<script type="application/json" id="game-texts">${json(t.game)}</script>`, [website, app]);
}

export function counts(lang, android = ANDROID) {
  const t = TEXTS[lang], d = t.downloads;
  const words = json({ ...d, stats: `https://raw.githubusercontent.com/${REPO}/stats/downloads.json` });
  return page(lang, t, { rel: 'downloads.html', title: d.title, description: d.description }, `<header class="bar">
  <div class="wrap bar-in">
    <a class="bar-logo" data-k="bar-top" href="./" aria-label="${d.back}">${logo()}</a>
    <nav><a data-k="bar-home" href="./">${d.back}</a></nav>
    ${langs(lang, 'downloads.html', t)}
    <a class="btn" data-k="bar-get" href="./#download">${t.nav.get}</a>
  </div>
</header>
<main class="stats">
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
        <div><h2>${d.systems}</h2><dl class="os"><div><dt>Windows</dt><dd id="win"></dd></div><div><dt>Linux</dt><dd id="linux"></dd></div>${android ? '<div><dt>Android</dt><dd id="android"></dd></div>' : ''}</dl></div>
        <div><h2>${d.versions}</h2><table><thead><tr><th scope="col">${d.version}</th><th scope="col">${d.released}</th><th scope="col">${d.count}</th></tr></thead><tbody id="versions"></tbody></table></div>
      </section>
    </div>
    <p class="note"><a data-k="releases" href="${RELEASES}">${t.download.releases}</a></p>
  </div>
</main>
${footer(lang, t)}
<script type="application/json" id="stats-texts">${words}</script>`, [crumbs(lang, 'downloads.html', d.title)]);
}

export function guide(lang, slug) {
  const t = TEXTS[lang], ui = UI[lang], g = GUIDES.find(g => g.slug === slug)[lang];
  const date = new Date(`${CHECKED}T00:00:00Z`).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/\.$/, ''); // ru and uk end it with "г.", and the sentence has its own dot
  const text = g.body.replace('{date}', date).replace(/\{\{([\w-]+)\|([^}]+)\}\}/g, (_, name, alt) => `<figure class="wide-shot">${shot(name, lang, alt)}</figure>`);
  return page(lang, t, { rel: slug, title: g.title, description: g.description }, `<header class="bar">
  <div class="wrap bar-in">
    <a class="bar-logo" data-k="bar-top" href="./" aria-label="${ui.home}">${logo()}</a>
    <nav><a data-k="bar-home" href="./">${ui.home}</a><a data-k="bar-downloads" href="downloads.html">${t.nav.downloads}</a></nav>
    ${langs(lang, slug, t)}
    <a class="btn" data-k="bar-get" href="./#download">${t.nav.get}</a>
  </div>
</header>
<main class="guide">
  <article class="wrap">
    <h1>${g.h1}</h1>
    ${text}
    <aside class="try">
      <h2>${ui.get}</h2>
      <p>${ui.getText}</p>
      <a class="btn primary big" data-k="guide-get" href="./#download">${icon('download')}<span>${ui.button}</span></a>
    </aside>
    <h2>${ui.more}</h2>
    ${guideList(lang, 'more', slug)}
  </article>
</main>
${footer(lang, t)}`, [crumbs(lang, slug, g.h1)]);
}
