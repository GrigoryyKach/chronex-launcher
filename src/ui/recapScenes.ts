// The screens of the Year in Review. Each builds its own content and starts its own animations and
// sounds up front, so leaving a screen ends all of it.
import { now, type Recap } from '../api.ts';
import { h, icon } from '../dom.ts';
import { dayOf, duration, lang, t, type Key } from '../i18n.ts';
import { icons } from '../icons.ts';
import { grid, lineWeeks, nonstop, squares, type Screen } from '../recap.ts';
import type { Sound } from '../sound.ts';
import { blankCover, button, picture } from './bits.ts';
import { animate, burst, calm, spread } from './fx.ts';

export interface Stage {
  r: Recap;
  game(id: string): { title: string; coverUrl: string };
  /** Sounds of this screen, `at` ms from now. */
  play(name: Sound, at?: number, rate?: number): void;
  /** The year's card, drawn once; null when it cannot be drawn. */
  card(): Promise<HTMLCanvasElement | null>;
  save(): Promise<string>;
  reveal(): void;
  done(): void;
}

const out = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
const spring = 'cubic-bezier(0.3, 1.4, 0.5, 1)';
/** Semitones above D, the scale the sounds are in. */
const SCALE = [0, 4, 7, 12, 16];

const figure = (n: number) => new Intl.NumberFormat(lang).format(n);
export const plural = (key: string, n: number) => t(`${key}.${new Intl.PluralRules(lang).select(n)}` as Key, { n: figure(n) });
export const monthName = (m: number) => new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(2024, m - 1, 1));
const capital = (s: string) => s.charAt(0).toLocaleUpperCase(lang) + s.slice(1);
export const PERIODS = ['night', 'morning', 'day', 'evening'] as const;
/** The site's colours for them: the same in every theme, so the four never run together. */
export const PERIOD_COLORS = ['#6366f1', '#f5c518', '#22c55e', '#f97316'];
const PERIOD_ICONS = [icons.moon, icons.sunrise, icons.sun, icons.sunset];
/** Everything else is a console or a handheld. */
const platformIcon = (name: string) => ({ PC: icons.monitor, Mobile: icons.smartphone, VR: icons.goggles } as Record<string, string>)[name] ?? icons.gamepad;

/** A sentence with its values picked out: `{game}` becomes a highlighted span. */
function rich(key: Key, values: Record<string, string>): HTMLElement {
  return h('p', { class: 'rc-text' }, ...t(key).split(/\{(\w+)\}/).map((part, i) => (i % 2 ? h('b', {}, values[part] ?? '') : part)));
}

/** With reduced motion nothing moves: the screen only fades in, as a whole. */
function enter(el: Element, delay: number, from = 'translateY(28px)', ms = 520, easing = out): void {
  if (!calm()) animate(el, [{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], { duration: ms, delay, easing });
}

/** A figure's units apart from its digits: the phone sets them smaller. */
const units = (text: string) => text.split(/(\u00a0\p{L}+)/u).map((part, i) => (i % 2 ? h('span', { class: 'rc-unit' }, part) : part));

/** Hours on their way to `total`, never written wider than it: whole hours run, the minutes (or the tenth) are the final ones. */
const rising = (n: number, total: number) => (n >= total || total < 1 ? n : Math.floor(n) + (total % 1));

/**
 * What a screen cannot hold shrinks to it: the whole screen when it is too tall, then a figure or the
 * row of months when it is too wide. Figures are measured by their final value (the ghost,
 * while they count), so nothing jumps. Sizes are set relative, so Android's font scale stays on top.
 */
export function fitScene(scene: HTMLElement): void {
  // the stage is watched, not the screen: shrinking the screen changes its own size
  new ResizeObserver((_, watch) => {
    if (!scene.isConnected) return watch.disconnect();
    scene.style.zoom = '';
    // offsets, not scrollHeight: what is still flying in does not count
    const tall = () => [...scene.children].some(c => c instanceof HTMLElement && !c.matches('.rc-sparks') && c.offsetTop + c.offsetHeight > scene.clientHeight + 1);
    for (let k = 0.95; k > 0.5 && tall(); k -= 0.05) scene.style.zoom = k.toFixed(2);
    const css = getComputedStyle(scene);

    const room = scene.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    for (const value of scene.querySelectorAll<HTMLElement>('.rc-big > *, .rc-month > *, .rc-year > b')) {
      value.style.fontSize = '';
      const wide = value.offsetWidth;
      if (wide > room && room > 0) value.style.fontSize = `${room / wide}em`;
    }
    // the months' names (under the charts, on the calendar's leaf) and the platforms': no word is broken
    for (const row of scene.querySelectorAll('.rc-axis, .rc-months, .rc-leaf, .rc-platforms')) {
      const names = [...row.querySelectorAll<HTMLElement>('small, .rc-leaf-month, .rc-name')];
      for (const name of names) name.style.fontSize = '';
      const fit = Math.min(...names.map(name => (name.scrollWidth > name.clientWidth ? name.clientWidth / name.scrollWidth : 1)));
      if (fit < 1) {
        const own = parseFloat(getComputedStyle(names[0]).fontSize) / parseFloat(getComputedStyle(names[0].parentElement!).fontSize);
        for (const name of names) name.style.fontSize = `${own * fit * 0.95}em`;
      }
    }
  }).observe(scene.parentElement!);
}

/** A number that counts up to its value. A screen reader hears the value alone. */
function count(value: number, text: (n: number) => string, delay: number, ms = 900): HTMLElement {
  const final = text(value);
  if (calm()) return h('span', { class: 'rc-counting' }, ...units(final));
  const shown = h('span', { class: 'rc-count', 'aria-hidden': 'true' }, ...units(text(0)));
  // The room of the final figure is taken at once, so nothing around it moves while it counts.
  const box = h('span', { class: 'rc-counting' }, h('span', { class: 'rc-ghost' }, ...units(final)), shown);
  // Counts on an animation's clock, so a paused timeline pauses it too.
  const clock = animate(shown, [{ opacity: 1 }, { opacity: 1 }], { duration: ms, delay });
  const tick = () => {
    const running = clock.playState !== 'finished';
    const p = running ? clock.effect!.getComputedTiming().progress ?? 0 : 1;
    shown.replaceChildren(...units(text(p === 1 ? value : value * (1 - (1 - p) ** 3))));
    if (running && box.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return box;
}

const whole = (n: number) => figure(Math.round(n));

/** A game's cover over the program's blank tile; `named` adds the title, for the places where it is not written beside. */
export function tile(game: { title: string; coverUrl: string }, cls = '', named = false): HTMLElement {
  const box = h('span', { class: `rc-cover ${cls}`, 'aria-hidden': 'true' }, blankCover(named ? game.title : undefined));
  const img = picture(game.coverUrl);
  if (img) box.append(img);
  return box;
}

const art = (st: Stage, id: string, cls = '') => tile(st.game(id), cls);

const title = (text: string) => h('span', { class: 'rc-name', title: text }, text);
const eyebrow = (key: Key) => {
  const el = h('h2', { class: 'rc-eyebrow' }, t(key));
  enter(el, 0, 'translateY(-14px)', 420);
  return el;
};

/** The main figure of a screen with its caption. */
function hero(st: Stage, value: HTMLElement, label: string): HTMLElement {
  const el = h('div', { class: 'rc-hero' }, h('p', { class: 'rc-big num' }, value), h('p', { class: 'rc-label' }, label));
  enter(el, 120, 'scale(0.6)', 620, spring);
  st.play('figure', 180);
  return el;
}

function intro(st: Stage): Node[] {
  // The year puts itself together digit by digit.
  const digits = [...String(st.r.year)].map((d, i) => {
    const el = h('span', { 'aria-hidden': 'true' }, d);
    enter(el, 250 + i * 130, `translate(${[-60, -20, 20, 60][i]}px, ${i % 2 ? 90 : -90}px) rotate(${[-24, 18, -14, 22][i]}deg) scale(1.5)`, 700, spring);
    return el;
  });
  const year = h('p', { class: 'rc-year' }, h('b', {}, ...digits), h('span', { class: 'sr' }, String(st.r.year)));
  const sub = h('p', { class: 'rc-text' }, t('recap.subtitle'));
  enter(sub, 1100);
  const covers = st.r.topGames.map((g, i) => {
    const el = tile(st.game(g.gameId), '', true);
    enter(el, 1200 + i * 110, 'translateY(70px) rotate(8deg)', 650, spring);
    return el;
  });
  const sparks = h('div', { class: 'rc-sparks', 'aria-hidden': 'true' });
  if (!calm()) burst(sparks, 920, spread(16, 140, 420));
  st.play('recap');
  const start = h('p', { class: 'rc-hint' }, t('recap.start'));
  enter(start, 1900);
  const nodes: Node[] = [eyebrow('recap.title'), h('div', { class: 'rc-yearbox' }, year, sparks), sub];
  if (covers.length) nodes.push(h('div', { class: 'rc-strip', 'aria-hidden': 'true' }, ...covers));
  return [...nodes, start];
}

/**
 * The year's pulse: sessions week by week as one drawn line, so a thousand sessions cost what ten do.
 * The axis is the whole year; this year's line stops at the last week worth drawing (`lineWeeks`).
 */
function pulse(r: Recap): HTMLElement {
  const weeks = r.weeks.length ? r.weeks : [0];
  const max = Math.max(...weeks, 1);
  const x = (i: number) => ((i + 0.5) / 53) * 100;
  // room above the highest week for its mark
  const y = (n: number) => 96 - (n / max) * 66;
  let line = `M0 ${y(weeks[0])} L${x(0)} ${y(weeks[0])}`;
  const drawn = lineWeeks(weeks, r.year, new Date(now()));
  // level at every week: smooth, and never past the values
  for (let i = 1; i < drawn.length; i++) {
    const mid = (x(i - 1) + x(i)) / 2;
    line += ` C${mid} ${y(weeks[i - 1])} ${mid} ${y(weeks[i])} ${x(i)} ${y(weeks[i])}`;
  }
  const end = x(drawn.length - 1);
  const draw = h('div', { class: 'rc-draw' });
  draw.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="rc-pulse-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0"/><stop offset="1"/></linearGradient></defs>`
    + `<path class="rc-area" d="${line} L${end} 100 L0 100Z"/><path class="rc-line" d="${line}"/></svg>`;
  if (!calm()) animate(draw, [{ clipPath: 'inset(-8px 100% -8px 0)' }, { clipPath: `inset(-8px ${100 - end}% -8px 0)` }], { duration: 1200, delay: 250, easing: 'ease-in-out' });
  const at = (el: HTMLElement, left: number, top: number) => {
    el.style.left = `${left}%`;
    el.style.top = `${top}%`;
    return el;
  };
  const dot = at(h('i', { class: 'rc-dot' }), end, y(drawn[drawn.length - 1]));
  enter(dot, 1400, 'scale(0)', 300, spring);
  const chart = h('div', { class: 'rc-chart' }, draw, dot);
  // No mark on a year without a week that stands out.
  if (weeks.some(n => n !== weeks[0])) {
    const top = weeks.indexOf(max);
    // The arrow stands on the week itself; only the plate gives way at the edges of the chart.
    const plate = at(h('span', { class: 'rc-peak num' }, t('recap.bestWeek', { sessions: plural('sessions', max) })), x(top), y(max));
    plate.style.setProperty('--f', String(x(top) / 100));
    const mark = h('div', { class: 'rc-mark' }, top < drawn.length - 1 && at(h('i', { class: 'rc-dot small' }), x(top), y(max)),
      plate, at(h('i', { class: 'rc-tip', 'aria-hidden': 'true' }), x(top), y(max)));
    enter(mark, 1200, 'translateY(8px)', 320);
    chart.append(mark);
  }
  const short = new Intl.DateTimeFormat(lang, { month: 'short' });
  const names = h('div', { class: 'rc-axis' }, ...Array.from({ length: 12 }, (_, i) => h('small', {}, short.format(new Date(2024, i, 1)).replace('.', ''))));
  // Days there were to play on: this year's so far.
  const today = new Date(now());
  const passed = r.year === today.getFullYear()
    ? Math.round((Date.UTC(r.year, today.getMonth(), today.getDate()) - Date.UTC(r.year, 0, 1)) / 86_400_000) + 1
    : new Date(r.year, 1, 29).getMonth() === 1 ? 366 : 365;
  const days = Math.max(passed, r.daysPlayed);
  const note = h('p', { class: 'rc-note' }, t(`recap.daysPlayed.${new Intl.PluralRules(lang).select(days)}` as Key, { n: figure(r.daysPlayed), total: figure(days) }));
  enter(note, 900);
  return h('div', { class: 'rc-pulse' }, chart, names, note);
}

function sessions(st: Stage): Node[] {
  const { r } = st;
  const cards: HTMLElement[] = [];
  if (r.mostFrequent) {
    const g = st.game(r.mostFrequent.gameId);
    cards.push(h('div', { class: 'rc-fact' }, art(st, r.mostFrequent.gameId), h('div', {},
      h('p', { class: 'rc-label' }, t('recap.frequent')), title(g.title), h('p', { class: 'rc-value num' }, plural('sessions', r.mostFrequent.sessions)))));
  }
  if (r.longestSession) {
    const g = st.game(r.longestSession.gameId);
    cards.push(h('div', { class: 'rc-fact' }, art(st, r.longestSession.gameId), h('div', {},
      h('p', { class: 'rc-label' }, t('recap.longest')), title(g.title),
      h('p', { class: 'rc-value num' }, duration(r.longestSession.hours)), h('p', { class: 'rc-note' }, dayOf(r.longestSession.day)))));
  }
  cards.forEach((c, i) => enter(c, 900 + i * 220, `translateX(${i ? 60 : -60}px)`));
  return [eyebrow('recap.grind'), hero(st, count(r.sessions, whole, 250, 1200), plural('recap.sessionsWord', r.sessions)), pulse(r), h('div', { class: 'rc-facts' }, ...cards)];
}

const FILL = 2000, FLASH = 280;

/**
 * The year's hours as days on end: a square for each 24 hours, filling like a liquid one after another,
 * in a wave when there are many. One canvas, and no frames once it is full. `tell` hears how far it is.
 */
function daySquares(total: number, delay: number, tell: (part: number) => void): HTMLElement {
  const { n, last } = squares(total);
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const box = h('div', { class: 'rc-squares' }, canvas);
  // how many squares are filling at once
  const wave = Math.max(1, n / 10);
  const full = new Float64Array(n).fill(Infinity); // when each got full
  let time = calm() ? Infinity : 0;

  const draw = () => {
    const w = box.clientWidth, high = box.clientHeight, ctx = canvas.getContext('2d');
    if (!ctx || !w || !high) return;
    const dpr = devicePixelRatio;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(high * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(high * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, high);
    const css = getComputedStyle(box), c = (name: string) => css.getPropertyValue(`--${name}`).trim();
    // a little room round the grid for the splash of the outer squares
    const { cols, rows, side, gap } = grid(n, w - 16, high - 16);
    const x0 = (w - cols * side - (cols - 1) * gap) / 2, y0 = (high - rows * side - (rows - 1) * gap) / 2;
    const liquid = ctx.createLinearGradient(x0, 0, w - x0, high);
    liquid.addColorStop(0, c('mark-a'));
    liquid.addColorStop(1, c('mark-b'));
    const p = Math.min(1, time / FILL);
    const g = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    tell(g);
    const shape = (x: number, y: number, grow = 0) => {
      ctx.beginPath();
      ctx.roundRect(x - grow, y - grow, side + grow * 2, side + grow * 2, side * 0.2);
    };
    for (let i = 0; i < n; i++) {
      const x = x0 + (i % cols) * (side + gap), y = y0 + Math.floor(i / cols) * (side + gap);
      const level = Math.max(0, Math.min(1, (g * (n + wave - 1) - i) / wave));
      const cap = i === n - 1 ? last : 1;
      shape(x, y);
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = c('ink');
      ctx.fill();
      ctx.globalAlpha = 1;
      if (!level) continue;
      if (level === 1 && full[i] === Infinity) full[i] = time;
      ctx.fillStyle = liquid;
      if (level === 1 && cap === 1) ctx.fill();
      else {
        ctx.save();
        ctx.clip();
        // the surface swells while it rises and lies flat at the top
        const top = y + side * (1 - level * cap), swell = Math.sin(Math.PI * level) * side * 0.14;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.bezierCurveTo(x + side / 3, top - swell, x + (side * 2) / 3, top + swell, x + side, top);
        ctx.lineTo(x + side, y + side);
        ctx.lineTo(x, y + side);
        ctx.fill();
        ctx.restore();
      }
      // a splash of light as a square gets full
      const since = (time - full[i]) / FLASH;
      if (since >= 0 && since < 1) {
        ctx.fillStyle = ctx.strokeStyle = c('ink');
        ctx.globalAlpha = 0.55 * (1 - since);
        shape(x, y);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.8 * (1 - since);
        shape(x, y, since * Math.min(gap * 1.4, 10));
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  };

  new ResizeObserver(draw).observe(box);
  if (!calm()) {
    // Runs on an animation's clock, so a paused show pauses it too.
    const clock = animate(canvas, [{ opacity: 1 }, { opacity: 1 }], { duration: FILL + FLASH, delay });
    const tick = () => {
      const running = clock.playState !== 'finished';
      time = running ? Math.max(0, Number(clock.currentTime ?? 0) - delay) : Infinity;
      draw();
      if (running && box.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  return box;
}

function hours(st: Stage): Node[] {
  const total = st.r.hours;
  const { days, hours: rest } = nonstop(total);
  const time = !days ? plural('recap.hourWord', rest)
    : rest ? t('recap.and', { a: plural('recap.days', days), b: plural('recap.hourWord', rest) }) : plural('recap.days', days);
  // The figure grows with the squares; the room of the final one is taken at once.
  const shown = h('span', { class: 'rc-count', 'aria-hidden': 'true' });
  const final = units(duration(total));
  const value = h('span', { class: 'rc-counting' }, ...(calm() ? final : [h('span', { class: 'rc-ghost' }, ...final), shown]));
  const fill = daySquares(total, 350, part => { shown.replaceChildren(...units(duration(rising(total * part, total)))); });
  const head = h('div', { class: 'rc-hero' }, h('p', { class: 'rc-big num' }, value), h('p', { class: 'rc-label' }, t(days ? 'recap.nonstop' : 'recap.outOfDay', { time })));
  enter(head, 120, 'scale(0.6)', 620, spring);
  enter(fill, 200);
  // Quiet clicks on the way, a few however many squares there are, then the figure lands.
  const clicks = Math.min(6, squares(total).n);
  for (let i = 0; i < clicks; i++) st.play('rank', 350 + FILL * (0.12 + (0.7 * i) / clicks), 2 ** (SCALE[i % SCALE.length] / 12));
  st.play('figure', 350 + FILL);
  return [eyebrow('recap.dedication'), head, fill];
}

function games(st: Stage): Node[] {
  const list = st.r.topGames;
  const max = Math.max(list[0].hours, 0.01);
  // From the last place up to the first, each a step higher on the scale.
  const at = (i: number) => 200 + (list.length - 1 - i) * 320;
  const rows = list.map((x, i) => {
    st.play('rank', at(i), 2 ** (SCALE[list.length - 1 - i] / 12));
    const g = st.game(x.gameId);
    const bar = h('i');
    bar.style.width = `${Math.max(3, (x.hours / max) * 100)}%`;
    if (!calm()) animate(bar, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 700, delay: at(i) + 150, easing: out });
    const first = i === 0;
    const row = h('li', { class: first ? 'rc-first' : '' },
      h('span', { class: 'rc-rank num' }, String(i + 1)), art(st, x.gameId), title(g.title),
      h('span', { class: 'rc-value num' }, duration(x.hours)), h('span', { class: 'rc-bar', 'aria-hidden': 'true' }, bar));
    enter(row, at(i), first ? 'translateY(60px) scale(0.5)' : 'translateY(60px)', first ? 800 : 480, spring);
    return row;
  });
  const sparks = h('div', { class: 'rc-sparks', 'aria-hidden': 'true' });
  rows[0].append(sparks);
  if (!calm()) burst(sparks, at(0) + 250, spread(14, 90, 260));
  return [eyebrow(list.length === 5 ? 'recap.top5Games' : 'recap.topGames'), h('ol', { class: `rc-top-games ${list.length === 1 ? 'single' : ''}` }, ...rows)];
}

function platforms(st: Stage): Node[] {
  const list = st.r.topPlatforms;
  const max = Math.max(list[0].games, 1);
  const rows = list.map((p, i) => {
    const at = 200 + i * 160;
    st.play('rank', at, 2 ** (SCALE[i] / 12));
    const bar = h('i');
    bar.style.width = `${(p.games / max) * 100}%`;
    if (!calm()) animate(bar, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 800, delay: at + 100, easing: out });
    const row = h('li', {}, h('span', { class: 'rc-rank num' }, String(i + 1)), icon(platformIcon(p.name), 'ico rc-platform'), title(p.name),
      h('span', { class: 'rc-value num' }, plural('recap.games', p.games)), h('span', { class: 'rc-bar', 'aria-hidden': 'true' }, bar));
    enter(row, at, 'translateX(-80px)');
    return row;
  });
  return [eyebrow(list.length === 5 ? 'recap.top5Platforms' : 'recap.topPlatforms'), h('ol', { class: `rc-platforms ${list.length < 3 ? 'few' : ''}` }, ...rows)];
}

function platformMonths(st: Stage): Node[] {
  const { r } = st;
  const short = new Intl.DateTimeFormat(lang, { month: 'short' });
  // A colour of its own for each place of the year's top; the rest are neutral.
  const places = r.topPlatforms.map(p => p.name);
  const cells = r.platformMonths.map((m, i) => {
    const at = 200 + i * 110;
    if (i % 3 === 0) st.play('rank', at, 2 ** (SCALE[i / 3] / 12));
    const place = m ? places.indexOf(m.name) : -1;
    const cell = h('li', { class: m ? `pm${place < 0 ? 'x' : place}` : 'none' },
      h('small', {}, capital(short.format(new Date(2024, i, 1)).replace('.', ''))),
      m && icon(platformIcon(m.name)), m && title(m.name),
      m && h('span', { class: 'rc-value num' }, m.hours > 0 ? duration(m.hours) : plural('recap.games', m.games)));
    enter(cell, at, 'translateY(24px) scale(0.9)');
    return cell;
  });
  const won = new Map<string, number>();
  for (const m of r.platformMonths) if (m) won.set(m.name, (won.get(m.name) ?? 0) + 1);
  const most = Math.max(...won.values());
  const leaders = [...won.keys()].filter(name => won.get(name) === most);
  const sum = rich(`recap.${leaders.length > 1 ? 'monthsEach' : 'monthsOf'}.${new Intl.PluralRules(lang).select(most)}` as Key, {
    name: leaders.length > 3 ? t('recap.tie') : new Intl.ListFormat(lang).format(leaders),
    n: figure(most),
    total: figure([...won.values()].reduce((a, b) => a + b, 0)),
  });
  enter(sum, 1700);
  return [eyebrow('recap.platformMonths'), h('ol', { class: 'rc-pm' }, ...cells), sum];
}

function milestones(st: Stage): Node[] {
  const { r } = st;
  const stamps: [keyof typeof icons, number, Key, string][] = [['sparkles', r.firstDone, 'recap.first', 'done'], ['repeat', r.replayed, 'recap.replayed', 'time'], ['trophy', r.platinums, 'recap.platinums', 'gold']];
  const list = stamps.filter(s => s[2] !== 'recap.platinums' || s[1] > 0).map(([glyph, n, label, tone], i) => {
    const at = 800 + i * 380;
    const seal = h('div', { class: 'rc-seal' }, icon(icons[glyph]), h('span', { class: 'rc-value num' }, figure(n)));
    // stamped on, one after another
    enter(seal, at, 'scale(2.4) rotate(-35deg)', 380, 'cubic-bezier(0.5, 0, 0.4, 1)');
    const ring = h('i', { class: 'rc-shock', 'aria-hidden': 'true' });
    if (!calm()) animate(ring, [{ opacity: 0, transform: 'scale(1)' }, { opacity: 0.8, offset: 0.1 }, { opacity: 0, transform: 'scale(1.7)' }], { duration: 700, delay: at + 330, easing: out });
    st.play('rank', at + 330, 2 ** (SCALE[i + 1] / 12));
    const word = h('p', { class: 'rc-label' }, t(label));
    enter(word, at + 300);
    return h('li', { class: tone }, h('div', { class: 'rc-seal-at' }, seal, ring), word);
  });
  const tail = rich('recap.conquered', { first: figure(r.firstDone), again: figure(r.replayed) });
  enter(tail, 2100);
  return [eyebrow('recap.milestones'), hero(st, count(r.games, whole, 250), t('recap.played')), h('ul', { class: 'rc-seals' }, ...list), tail];
}

function month(st: Stage): Node[] {
  const { r } = st;
  const best = r.bestMonth!;
  const max = Math.max(...r.months, 0.01);
  const short = new Intl.DateTimeFormat(lang, { month: 'short' });
  const bars = h('div', { class: 'rc-months', 'aria-hidden': 'true' }, ...r.months.map((v, i) => {
    const bar = h('i');
    bar.style.height = `${v ? Math.max(4, (v / max) * 100) : 1}%`;
    const top = i + 1 === best.month;
    // The rest rise together; the best one grows last and tallest.
    if (!calm()) animate(bar, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: top ? 900 : 600, delay: top ? 900 : 200 + i * 55, easing: top ? spring : out });
    return h('span', { class: top ? 'best' : '' }, h('span', { class: 'rc-column' }, bar), h('small', {}, short.format(new Date(2024, i, 1)).replace('.', '')));
  }));
  st.play('figure', 1350);
  const name = h('p', { class: 'rc-month' }, h('span', {}, capital(monthName(best.month))));
  enter(name, 1100, 'scale(0.7)', 600, spring);
  const total = h('p', { class: 'rc-value rc-total num' }, count(best.hours, n => duration(rising(n, best.hours)), 1100));
  enter(total, 1200);
  const lines: HTMLElement[] = [];
  if (best.top) lines.push(rich('recap.monthTop', { game: st.game(best.top.gameId).title, time: duration(best.top.hours) }));
  lines.push(h('p', { class: 'rc-text' }, plural('recap.monthSessions', best.sessions)));
  lines.forEach((l, i) => enter(l, 1500 + i * 200));
  const row = h('div', { class: 'rc-row' }, h('div', { class: 'rc-lines' }, ...lines));
  if (best.top) {
    const small = art(st, best.top.gameId, 'small');
    enter(small, 1500, 'scale(0.6)', 600, spring);
    row.prepend(small);
  }
  return [eyebrow('recap.bestMonth'), name, total, bars, row];
}

function day(st: Stage): Node[] {
  const { mostSessionsDay: a, mostHoursDay: b } = st.r;
  const same = !!a && !!b && a.day === b.day;
  const days = (same ? [a] : [a, b]).filter(d => d !== null);
  const leaf = (d: NonNullable<typeof a>, i: number) => {
    const date = new Date(d.day);
    const at = 250 + i * 450;
    const sheet = h('div', { class: 'rc-leaf', 'aria-label': dayOf(d.day), role: 'img' },
      h('span', { class: 'rc-leaf-month' }, capital(monthName(date.getMonth() + 1))),
      h('span', { class: 'rc-leaf-day num' }, String(date.getDate())),
      h('span', { class: 'rc-leaf-week' }, new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(date)));
    // A page of a tear-off calendar turns over into place.
    enter(sheet, at, 'perspective(700px) rotateX(-95deg) translateY(-20px)', 750, spring);
    st.play('figure', at + 250, i ? 2 ** (7 / 12) : 1);
    const values = { sessions: plural('sessions', d.sessions), time: duration(d.hours) };
    const words = h('div', {}, !same && h('p', { class: 'rc-label' }, t(i ? 'recap.mostHoursDay' : 'recap.mostSessionsDay')), rich(same ? 'recap.peak' : 'recap.dayLine', values));
    enter(words, at + 500);
    return h('div', { class: 'rc-day' }, sheet, words);
  };
  return [eyebrow(same || days.length < 2 ? 'recap.busiest' : 'recap.busiestDays'), h('div', { class: 'rc-days' }, ...days.map(leaf))];
}

function clock(st: Stage): Node[] {
  const { percents, hours: spent } = st.r.clock;
  const top = st.r.clock.top!;
  const max = Math.max(...percents, 1);
  const NS = 'http://www.w3.org/2000/svg';
  const dial = document.createElementNS(NS, 'svg');
  dial.setAttribute('viewBox', '-112 -112 224 224');
  dial.setAttribute('class', 'rc-dial');
  dial.setAttribute('aria-hidden', 'true');
  const wedge = (i: number, r: number) => {
    const p = (a: number) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
    const a0 = (i * Math.PI) / 2;
    return `M0 0 L${p(a0)} A${r} ${r} 0 0 1 ${p(a0 + Math.PI / 2)} Z`;
  };
  const path = (d: string, cls: string) => {
    const el = document.createElementNS(NS, 'path');
    el.setAttribute('d', d);
    el.setAttribute('class', cls);
    dial.append(el);
    return el;
  };
  percents.forEach((_, i) => path(wedge(i, 96), 'rc-track'));
  // The sectors fill one after another round the dial, midnight at the top.
  percents.forEach((p, i) => {
    if (p <= 0) return;
    const el = path(wedge(i, 96 * Math.max(0.1, p / max)), `rc-wedge w${i} ${i === top ? 'top' : ''}`);
    if (!calm()) animate(el, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 600, delay: 350 + i * 250, easing: spring });
    st.play('rank', 350 + i * 250, 2 ** (SCALE[i] / 12));
  });
  [0, 6, 12, 18].forEach((hour, i) => {
    const el = document.createElementNS(NS, 'text');
    el.setAttribute('x', String([0, 106, 0, -106][i]));
    el.setAttribute('y', String([-101, 3.5, 108, 3.5][i]));
    el.textContent = String(hour);
    dial.append(el);
  });
  const legend = h('ul', { class: 'rc-legend' }, ...percents.map((p, i) => {
    const at = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
    const row = h('li', { class: `w${i} ${i === top ? 'top' : ''}` }, icon(PERIOD_ICONS[i]),
      h('span', {}, t(`recap.${PERIODS[i]}`), h('small', { class: 'num' }, `${at(i * 6)}–${at(i * 6 + 6)}`)),
      h('span', { class: 'rc-spent num' }, duration(spent[i])), h('b', { class: 'num' }, `${p}%`));
    enter(row, 450 + i * 250, 'translateX(30px)');
    return row;
  }));
  const row = h('div', { class: 'rc-row rc-clock' });
  row.append(dial, legend);
  return [eyebrow('recap.timeOfDay'), hero(st, count(percents[top], n => `${Math.round(n)}%`, 1300, 700), t(`recap.top.${PERIODS[top]}`)), row];
}

function outro(st: Stage): Node[] {
  const head = h('h2', { class: 'rc-wrap' }, t('recap.wrap'));
  enter(head, 150, 'scale(0.6)', 700, spring);
  const thanks = h('p', { class: 'rc-text' }, t('recap.thanks'));
  enter(thanks, 450);
  const status = h('div', { class: 'rc-status', role: 'status' });
  const save = button('rc-save', t('recap.save'), async () => {
    save.disabled = true;
    status.replaceChildren();
    try {
      const file = await st.save();
      status.replaceChildren(h('p', {}, t('recap.saved', { file })), button('rc-reveal', t('recap.show'), () => st.reveal(), { cls: 'link', icon: icons.folder }));
    } catch {
      status.replaceChildren(h('p', { class: 'error' }, t('recap.saveFailed')));
    }
    save.disabled = false;
    if (save.isConnected) save.focus();
  }, { cls: 'primary big', icon: icons.download });
  const done = button('rc-done', t('recap.done'), () => st.done(), { cls: `big ${st.r.sessions ? '' : 'primary'}` });
  const actions = h('div', { class: 'actions' }, st.r.sessions > 0 && save, done);
  enter(actions, 700);
  st.play('wrap', 100);
  const sparks = h('div', { class: 'rc-sparks', 'aria-hidden': 'true' });
  if (!calm()) burst(sparks, 300, spread(20, 160, 560));
  const words = h('div', { class: 'rc-outro-words' }, head, thanks, actions, status);
  if (!st.r.sessions) return [sparks, words];
  // The card as it will be saved, dealt onto the table.
  const holder = h('div', { class: 'rc-card', role: 'img', 'aria-label': t('recap.preview') });
  void st.card().then(canvas => {
    if (!canvas) return holder.remove();
    holder.append(canvas);
    enter(canvas, 100, 'perspective(1200px) translateX(-60px) rotateY(55deg) rotate(-6deg)', 800, spring);
  });
  return [sparks, h('div', { class: 'rc-outro' }, holder, words)];
}

export const SCENES: Record<Screen, (st: Stage) => Node[]> = { intro, sessions, hours, games, platforms, platformMonths, milestones, month, day, clock, outro };
