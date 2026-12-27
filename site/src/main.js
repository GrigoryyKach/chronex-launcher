// Both pages: without this script everything is still readable and every link works.
import '../../src/fonts.css';
import '../../src/tokens.css';
import './site.css';
import { background } from './background.js';
import { mountGame } from './game/index.ts';
import { demo, summarize } from './stats.js';

const json = id => JSON.parse(document.getElementById(id)?.textContent ?? 'null');
const byId = id => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const gameTexts = json('game-texts');
if (gameTexts) {
  const hero = document.querySelector('.hero');
  mountGame(hero, { texts: gameTexts, clear: byId('hero-head') });
  hero.classList.add('playing-field');
}

// the first button offers the visitor's own system
const get = document.querySelector('[data-get]');
// (a phone says "Linux" too, but not "X11")
const system = /Linux/.test(navigator.userAgent) && (/X11/.test(navigator.userAgent) ? 'linux' : 'phone');
if (get && system && get.dataset[system]) {
  get.href = get.dataset[system];
  get.querySelector('span').textContent = get.dataset[`${system}Label`];
  // the link below names the other systems
  const other = document.querySelector('[data-k=hero-other]');
  if (other.dataset[`${system}Label`]) other.textContent = other.dataset[`${system}Label`];
}

// one blue button at a time: the bar's "Download" is filled only while no other one is on screen
const barGet = document.querySelector('[data-k=bar-get]');
if (barGet) {
  const others = document.querySelectorAll('.btn.primary'), shown = new Set();
  const watch = new IntersectionObserver(list => {
    for (const e of list) shown[e.isIntersecting ? 'add' : 'delete'](e.target);
    barGet.classList.toggle('primary', !shown.size);
  });
  others.forEach(b => watch.observe(b));
  if (!others.length) barGet.classList.add('primary');
}

background();

// the slides of Year in review step only where they can be seen
const seen = new IntersectionObserver(list => list.forEach(e => e.target.classList.toggle('off', !e.isIntersecting)));
document.querySelectorAll('.year').forEach(e => seen.observe(e));

// Year in review steps through its slides; the filling segment is the clock (see site.css)
const year = document.querySelector('.year');
if (year) {
  const slides = year.querySelectorAll('.shot'), segs = [...year.querySelectorAll('.seg')], stop = year.querySelector('.seg-stop');
  let at = 0;
  const show = n => {
    at = n;
    slides.forEach((s, i) => s.classList.toggle('on', i === n));
    segs.forEach((s, i) => (i === n ? s.setAttribute('aria-current', 'true') : s.removeAttribute('aria-current')));
  };
  year.querySelector('.segs').hidden = false;
  segs.forEach((seg, i) => { seg.onclick = () => show(i); });
  year.addEventListener('animationend', () => show((at + 1) % slides.length));
  stop.onclick = () => stop.setAttribute('aria-pressed', String(year.classList.toggle('stopped')));
}

// cards lean after the pointer, as in the launcher
if (!still) {
  for (const card of document.querySelectorAll('.tilt')) {
    card.addEventListener('pointermove', e => {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 18}deg`);
      card.style.setProperty('--rx', `${(0.5 - (e.clientY - r.top) / r.height) * 18}deg`);
    });
    card.addEventListener('pointerleave', () => { card.style.removeProperty('--rx'); card.style.removeProperty('--ry'); });
  }
}

const themes = byId('themes');
themes?.addEventListener('change', e => { themes.dataset.theme = e.target.value; });

const words = json('stats-texts');
if (words) void counts(words);

async function counts(t) {
  const lang = document.documentElement.lang;
  const number = n => n.toLocaleString(lang);
  const date = day => new Date(`${day}T00:00:00Z`).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const status = byId('status'), retry = byId('retry'), numbers = byId('numbers');
  const sample = new URLSearchParams(location.search).has('demo');
  byId('demo').hidden = !sample;
  retry.onclick = () => void load();

  async function load() {
    status.hidden = false;
    status.textContent = t.loading;
    retry.hidden = true;
    let data;
    try {
      if (sample) data = demo();
      else {
        const response = await fetch(t.stats, { cache: 'no-cache', signal: AbortSignal.timeout(15_000) });
        // no file yet: nothing has been released
        if (response.status !== 404) {
          if (!response.ok) throw new Error(response.status);
          data = await response.json();
        }
      }
      data = summarize(data);
    } catch {
      status.textContent = t.error;
      retry.hidden = false;
      return;
    }
    if (!data) { status.textContent = t.none; return; }
    show(data);
  }

  function show(s) {
    status.hidden = true;
    numbers.hidden = false;
    for (const key of ['total', 'month']) byId(key).textContent = number(s[key]);
    for (const row of document.querySelectorAll('.os dd')) {
      row.textContent = number(s[row.id]);
      row.parentElement.style.setProperty('--part', s.total ? s[row.id] / s.total : 0);
    }
    byId('updated').textContent = t.updated.replace('{date}', date(s.updated));
    byId('since').textContent = s.since ? t.since.replace('{date}', date(s.since)) : '';
    byId('versions').replaceChildren(...s.versions.map(v => {
      const row = document.createElement('tr');
      for (const [i, text] of [v.tag.replace(/^v/, ''), date(v.published), number(v.total)].entries()) {
        const cell = document.createElement(i ? 'td' : 'th');
        cell.textContent = text;
        row.append(cell);
      }
      return row;
    }));
    chart(s.days);
  }

  // one bar a day; the value of a bar is read by pointing at it or stepping to it
  function chart(days) {
    const box = byId('chart');
    if (!days.length) { box.textContent = t.first; return; }
    const top = Math.max(1, ...days.map(d => d.n));
    const bars = document.createElement('ol');
    const read = document.createElement('p');
    read.className = 'read';
    const tell = d => `${date(d.date)}: ${number(d.n)}`;
    const last = days.at(-1);
    read.textContent = tell(last);
    bars.setAttribute('aria-label', t.chartLabel.replace('{from}', date(days[0].date)).replace('{to}', date(last.date)));
    bars.replaceChildren(...days.map((d, i) => {
      const li = document.createElement('li');
      li.style.setProperty('--v', d.n / top);
      li.tabIndex = i === days.length - 1 ? 0 : -1;
      li.setAttribute('aria-label', tell(d));
      li.onpointerenter = li.onfocus = () => { read.textContent = tell(d); };
      return li;
    }));
    bars.onkeydown = e => {
      const to = e.key === 'ArrowLeft' ? document.activeElement.previousElementSibling : e.key === 'ArrowRight' ? document.activeElement.nextElementSibling : null;
      if (to) { e.preventDefault(); document.activeElement.tabIndex = -1; to.tabIndex = 0; to.focus(); }
    };
    const scale = document.createElement('p');
    scale.className = 'scale';
    scale.append(...[date(days[0].date), date(last.date)].map(text => Object.assign(document.createElement('span'), { textContent: text })));
    box.replaceChildren(read, bars, scale);
  }

  await load();
}
