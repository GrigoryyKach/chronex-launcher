// The mini game of the first screen: the launcher's activity map, and a streak of days running over it.
// One canvas for the field, a few real buttons over it. It plays itself until someone takes over.
// The page always scrolls: nothing here listens to the wheel or to swipes, keys are taken only while playing.
import { days, doomed, DX, DY, interval, start, steer, step, stock, turn, type Board, type Dir, type Game, type Item } from './rules.ts';
import { CSS } from './style.ts';
import { ENGLISH, type GameTexts, type Plural } from './texts.ts';
import { draw, ICON, svg } from './icons.ts';
import { Sound } from './sound.ts';

export { ENGLISH };
export type { GameTexts };

type Mode = 'idle' | 'play' | 'pause' | 'over';
interface Wave { x: number; y: number; age: number; life: number; color: string; strength: number }
interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string }

const RECORD = 'chronex-game-record';
const KEYS: Record<string, Dir> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3, KeyW: 0, KeyD: 1, KeyS: 2, KeyA: 3 };
// the four big arrows of the Chronex mark, as a pad; they point to the middle, so each carries a small sign of its way
const PAD = [
  ['M16 10.8036L12.4444 7.248V0H19.5556V7.248Z', '10 -1 12 13', 'M14 5.5 16 3.5 18 5.5'],
  ['M24.752 19.5556L21.1964 16L24.752 12.4444H32V19.5556Z', '20 10 13 12', 'M26.5 14 28.5 16 26.5 18'],
  ['M12.4444 32V24.752L16 21.1964L19.5556 24.752V32Z', '10 20 12 13', 'M14 26.5 16 28.5 18 26.5'],
  ['M0 19.5556V12.4444H7.248L10.8036 16L7.248 19.5556Z', '-1 10 13 12', 'M5.5 14 3.5 16 5.5 18'],
] as const;

const store = {
  get: () => { try { return Number(localStorage.getItem(RECORD)) || 0; } catch { return 0; } },
  set: (n: number) => { try { localStorage.setItem(RECORD, String(n)); } catch { /* private window: the record lasts the visit */ } },
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => {
  const x = rgb(a), y = rgb(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`;
};

/** `peek` is for the tests: what is on the field right now. */
export function mountGame(host: HTMLElement, options: { texts: GameTexts; clear?: HTMLElement }): { destroy(): void; peek(): { mode: Mode; game: Game } } {
  const { texts, clear } = options;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const off = new AbortController();
  const on = (target: EventTarget, type: string, listener: (e: never) => void, opts: AddEventListenerOptions = {}) =>
    target.addEventListener(type, listener as EventListener, { ...opts, signal: off.signal });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';

  // colours from the page's tokens, the launcher's own where it has none
  const css = getComputedStyle(host);
  const colour = (name: string, or: string) => { const v = css.getPropertyValue(`--${name}`).trim(); return /^#[0-9a-f]{6}$/i.test(v) ? v : or; };
  const C = {
    paper: colour('paper', '#0f1115'), empty: colour('heat-0', '#1d232c'), heat: [colour('heat-1', '#503695'), colour('heat-2', '#6c44c0'), colour('heat-3', '#895af0'), colour('heat-4', '#b08cfc'), colour('heat-5', '#e2d3ff')],
    done: colour('done', '#3dd68c'), gold: colour('gold', '#f5c518'), dropped: colour('dropped', '#ff6b6b'), blue: colour('mark-a', '#2eb6fe'), violet: colour('mark-b', '#8162fe'),
  };

  // ── the page ──
  const canvas = el('canvas', 'cxg-field');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', texts.field);
  canvas.dataset.k = 'game-field';
  const button = (k: string, cls: string, run: () => void) => {
    const b = el('button', `cxg-btn ${cls}`);
    b.type = 'button';
    b.dataset.k = k;
    on(b, 'click', run);
    return b;
  };
  const icon = (markup: string) => { const s = el('span'); s.innerHTML = markup; return s.firstElementChild as SVGElement; };
  const clock = el('dd', 'cxg-clock'), streak = el('dd'), best = el('dd');
  const stat = (label: string, value: HTMLElement) => el('div', '', el('dt', '', label), value);
  const main = button('game-play', 'cxg-main', () => (mode === 'play' ? pause(true) : mode === 'pause' ? resume() : play()));
  const mute = button('game-sound', 'cxg-icon', () => { sound.toggle(); label(); });
  const legend = el('ul', 'cxg-legend', ...([[C.done, ICON.check, texts.done], [C.gold, ICON.trophy, texts.platinum], [C.dropped, ICON.x, texts.dropped]] as const).map(([tone, glyph, words]) => {
    const mark = el('b');
    mark.style.background = tone;
    mark.innerHTML = svg(glyph);
    return el('li', '', mark, words);
  }));
  const hud = el('div', 'cxg-hud', legend, el('div', 'cxg-bar',
    el('dl', 'cxg-stats', stat(texts.session, clock), stat(texts.streak, streak), stat(texts.best, best)),
    el('div', 'cxg-buttons', main, mute)));
  const pad = el('div', 'cxg-pad', ...PAD.map(([d, box, way], i) => {
    const k = ['up', 'right', 'down', 'left'][i] as 'up' | 'right' | 'down' | 'left';
    const b = el('button');
    b.type = 'button';
    b.dataset.k = `game-${k}`;
    b.setAttribute('aria-label', texts[k]);
    b.innerHTML = `<svg viewBox="${box}" aria-hidden="true"><path d="${d}"/><path class="cxg-way" d="${way}"/></svg>`;
    // on touching, not on letting go; a click from a keyboard still works
    on(b, 'pointerdown', (e: PointerEvent) => { e.preventDefault(); press(i as Dir); });
    on(b, 'click', (e: MouseEvent) => { if (!e.detail) press(i as Dir); });
    return b;
  }));
  const status = el('p', 'cxg-sr');
  status.setAttribute('role', 'status');
  host.append(canvas, hud, pad, status);

  // ── state ──
  const sound = new Sound();
  let mode: Mode = 'idle';
  let game: Game;
  let record = store.get();
  let board: Board = { cols: 0, rows: 0, blocked: new Uint8Array() };
  const touch = matchMedia('(pointer: coarse)').matches;
  host.classList.toggle('cxg-touch', touch);
  // where the part kept for the cross begins: a column on the right, or rows at the bottom
  let aside = { x: Infinity, y: Infinity };
  let pitch = 32, side = 28, ox = 0, oy = 0, width = 0, height = 0, dpr = 1;
  let prev: number[] = []; // where each part of the streak was before the last step
  let since = 0, graced = false, shake = 0, flash = 0, clockShown = '', died = 0;
  let waves: Wave[] = [], sparks: Spark[] = [];
  let card: HTMLElement | null = null;
  let reached = new Set<string>();
  let visible = true, frame = 0, last = 0;
  // the map: a fixed pattern of played days, and the warmth the streak and the pointer leave on it
  const map = document.createElement('canvas');
  const mapCtx = map.getContext('2d')!;
  const ctx = canvas.getContext('2d')!;
  let base = new Uint8Array(), heat = new Float32Array(), shade = new Int8Array();
  const hot = new Set<number>();

  const X = (c: number) => ox + (c % board.cols) * pitch;
  const Y = (c: number) => oy + Math.floor(c / board.cols) * pitch;
  const box = (g: CanvasRenderingContext2D, x: number, y: number, size: number, fill: string) => {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(x, y, size, size, size * 0.22);
    g.fill();
  };

  function paintCell(c: number): void {
    mapCtx.clearRect(X(c) - 1, Y(c) - 1, side + 2, side + 2);
    if (board.blocked[c]) {
      // the calendar goes on faintly behind the cross
      if (X(c) + side > aside.x || Y(c) + side > aside.y) {
        mapCtx.globalAlpha = 0.35;
        box(mapCtx, X(c), Y(c), side, C.empty);
        mapCtx.globalAlpha = 1;
      }
      return;
    }
    mapCtx.globalAlpha = 1;
    box(mapCtx, X(c), Y(c), side, C.empty);
    if (base[c]) {
      mapCtx.globalAlpha = base[c] === 1 ? 0.34 : base[c] === 2 ? 0.55 : 0.8;
      box(mapCtx, X(c), Y(c), side, C.heat[base[c] === 3 ? 1 : 0]);
    }
    if (shade[c] > 0) {
      mapCtx.globalAlpha = Math.min(0.85, shade[c] / 12);
      box(mapCtx, X(c), Y(c), side, C.heat[2]);
    }
    mapCtx.globalAlpha = 1;
  }

  function warm(c: number, by: number): void {
    if (calm || c < 0 || c >= heat.length || board.blocked[c]) return;
    heat[c] = Math.min(1, heat[c] + by);
    hot.add(c);
  }

  function cool(dt: number): void {
    const k = Math.exp(-dt / 2.6);
    for (const c of hot) {
      heat[c] *= k;
      const s = Math.round(heat[c] * 11);
      if (s !== shade[c]) { shade[c] = s; paintCell(c); }
      if (heat[c] < 0.04) hot.delete(c);
    }
  }

  // ── layout ──
  function holes(cols: number, rows: number): Uint8Array {
    const blocked = new Uint8Array(cols * rows);
    const origin = host.getBoundingClientRect();
    const hide = (r: DOMRect, pad: number) => {
      if (!r.width || !r.height) return;
      let x0 = r.left - origin.left - pad, x1 = r.right - origin.left + pad;
      const y0 = r.top - origin.top - pad, y1 = r.bottom - origin.top + pad;
      // a sliver of field beside a block is no use and looks broken: then the whole rows go
      if (x0 - ox < pitch * 3 && ox + cols * pitch - x1 < pitch * 3) { x0 = -pitch; x1 = width + pitch; }
      for (let y = Math.max(0, Math.floor((y0 - oy) / pitch)); y < rows && oy + y * pitch < y1; y++) {
        for (let x = Math.max(0, Math.floor((x0 - ox) / pitch)); x < cols && ox + x * pitch < x1; x++) {
          if (ox + x * pitch + side > x0 && oy + y * pitch + side > y0) blocked[y * cols + x] = 1;
        }
      }
    };
    if (clear) hide(clear.getBoundingClientRect(), pitch * 0.25);
    if (!touch) hide(hud.getBoundingClientRect(), 4);
    else for (let c = 0; c < cols * rows; c++) {
      if (ox + (c % cols) * pitch + side > aside.x || oy + Math.floor(c / cols) * pitch + side > aside.y) blocked[c] = 1;
    }
    // a heading over nearly everything would leave no game at all: then it lies over the field
    return blocked.reduce((n, v) => n + (v ? 0 : 1), 0) > 60 ? blocked : new Uint8Array(cols * rows);
  }

  function layout(): void {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    dpr = Math.min(2, devicePixelRatio || 1);
    pitch = Math.round(Math.max(22, Math.min(44, Math.min(w, h) / 21)));
    const gap = Math.max(3, Math.round(pitch * 0.15));
    side = pitch - gap;
    const cols = Math.max(8, Math.floor((w - gap) / pitch)), rows = Math.max(8, Math.floor((h - gap) / pitch));
    ox = Math.round((w - (cols * pitch - gap)) / 2);
    oy = Math.round((h - (rows * pitch - gap)) / 2);
    const resized = w !== width || h !== height;
    width = w; height = h;
    if (touch) {
      const column = w > h;
      host.classList.toggle('cxg-side', column);
      host.classList.toggle('cxg-tight', column && !!clear && clear.getBoundingClientRect().right > host.getBoundingClientRect().right - 176);
      const bar = hud.getBoundingClientRect().top - host.getBoundingClientRect().top;
      // 144 is the cross, 36 the strip under it
      aside = column ? { x: w - 176, y: Infinity } : { x: Infinity, y: Math.min(h - 36 - 144, bar) - 4 };
    }
    const blocked = holes(cols, rows);
    const same = cols === board.cols && rows === board.rows && blocked.every((v, i) => v === board.blocked[i]);
    if (resized) {
      canvas.width = map.width = Math.round(w * dpr);
      canvas.height = map.height = Math.round(h * dpr);
    }
    const before = board;
    board = { cols, rows, blocked };
    if (!same) {
      if (mode === 'play') pause(false);
      const n = cols * rows;
      if (before.cols !== cols || before.rows !== rows) {
        // days played: mostly empty, some light, a few strong; the same on every visit
        base = Uint8Array.from({ length: n }, (_, i) => { const r = (Math.sin(i * 127.1 + Math.floor(i / cols) * 311.7) * 43758.5453) % 1; const v = Math.abs(r); return v < 0.66 ? 0 : v < 0.86 ? 1 : v < 0.96 ? 2 : 3; });
        heat = new Float32Array(n);
        shade = new Int8Array(n);
        hot.clear();
      }
      respawn(game ? days(game) : 6, game?.time ?? 0);
    }
    if (!same || resized) {
      mapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      mapCtx.clearRect(0, 0, w, h);
      for (let c = 0; c < cols * rows; c++) paintCell(c);
    }
    place();
    render();
    wake();
  }

  /** The end card and the pad stand in the free part, under the heading and above the bar. */
  function place(): void {
    const origin = host.getBoundingClientRect(), bar = hud.getBoundingClientRect();
    if (clear) host.style.setProperty('--cxg-head', `${Math.round(clear.getBoundingClientRect().bottom - origin.top)}px`);
    if (!touch) pad.style.bottom = `${Math.max(0, origin.bottom - bar.top) + 8}px`;
    if (!card) return;
    // on a touch screen the legend floats above the bar, and beside the column the whole height is free
    const column = host.classList.contains('cxg-side');
    const floor = column ? height : ((touch && legend.offsetHeight ? legend.getBoundingClientRect().top : bar.top) - origin.top);
    card.style.left = column ? `${(width - 176) / 2}px` : '';
    const top = clear ? clear.getBoundingClientRect().bottom - origin.top : 0;
    card.style.top = `${Math.round(Math.max(top + card.offsetHeight / 2 + 8, Math.min((top + floor) / 2, height - card.offsetHeight / 2 - 8)))}px`;
  }

  function respawn(length: number, time: number): void {
    game = start(board, length, Math.random);
    game.time = time;
    game.nextPlatinum = time + 6;
    game.nextDropped = time + (mode === 'idle' ? 2 : 8);
    stock(game);
    prev = [...game.body];
    since = 0;
    waves = [];
    sparks = [];
  }

  // ── play ──
  function fill(text: string, values: Record<string, string | number>): string {
    return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
  }
  const plural = (forms: Plural, n: number) => fill(forms[new Intl.PluralRules(document.documentElement.lang || 'en').select(n) as keyof Plural] ?? forms.other, { n });
  const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  function label(): void {
    const [glyph, words] = mode === 'play' ? [ICON.pause, texts.pause] : mode === 'pause' ? [ICON.play, texts.resume] : mode === 'over' ? [ICON.again, texts.again] : [ICON.play, texts.play];
    main.replaceChildren(icon(svg(glyph)), words);
    mute.replaceChildren(icon(svg(sound.on ? ICON.sound : ICON.muted)));
    mute.setAttribute('aria-label', sound.on ? texts.soundOff : texts.soundOn);
    mute.setAttribute('aria-pressed', String(sound.on));
    host.classList.toggle('cxg-playing', mode === 'play');
    host.classList.toggle('cxg-idle', mode === 'idle');
    host.classList.toggle('cxg-has-best', record > 0);
    figures();
  }

  function figures(): void {
    const idle = mode === 'idle';
    clockShown = mmss(idle ? 0 : game?.time ?? 0);
    clock.textContent = clockShown;
    streak.textContent = plural(texts.days, idle || !game ? 0 : days(game));
    best.textContent = plural(texts.days, record);
  }

  function setMode(to: Mode): void {
    mode = to;
    label();
    wake();
    render();
  }

  function play(dir?: Dir): void {
    card?.remove();
    card = null;
    reached = new Set();
    mode = 'play';
    respawn(3, 0);
    if (dir !== undefined) turn(game, dir);
    // a moment to look before the first step
    since = -0.6;
    canvas.focus({ preventScroll: true });
    sound.start();
    ring(game.body[0], C.blue, 0.8);
    setMode('play');
    place();
  }

  function pause(mine: boolean): void {
    if (mode !== 'play') return;
    setMode('pause');
    status.textContent = texts.paused;
    // a pause by leaving must not pull the page back
    if (mine) main.focus({ preventScroll: true });
  }

  function resume(): void {
    status.textContent = '';
    since = -0.4;
    canvas.focus({ preventScroll: true });
    setMode('play');
  }

  function press(dir: Dir): void {
    if (mode === 'play') turn(game, dir);
    else if (mode === 'pause') { resume(); turn(game, dir); }
  }

  function over(at: number): void {
    const length = days(game), fresh = length > record;
    if (fresh) { record = length; store.set(record); }
    sound.lose();
    if (!calm) {
      shake = 1;
      flash = 1;
      burst(at, C.dropped, 26);
      for (const c of game.body) burst(c, C.heat[3], 3);
    }
    const again = button('game-again', 'cxg-main', () => play());
    again.append(icon(svg(ICON.again)), texts.again);
    const time = fill(texts.time, { m: Math.floor(game.time / 60), s: Math.floor(game.time % 60) });
    card = el('div', 'cxg-card', el('p', 'cxg-title', texts.saved),
      ...(fresh ? [el('p', 'cxg-record', texts.record)] : []),
      el('p', 'cxg-line', `${time} · ${texts.streak}: ${plural(texts.days, length)} · ${texts.best}: ${plural(texts.days, record)}`), again);
    status.textContent = `${texts.saved}. ${card.querySelector('.cxg-line')!.textContent}`;
    died = performance.now();
    host.querySelector('.cxg-toast')?.remove();
    setMode('over');
    host.append(card);
    place();
    again.focus({ preventScroll: true });
  }

  function toast(key: keyof GameTexts['achievements'], tone: string): void {
    if (reached.has(key)) return;
    reached.add(key);
    host.querySelector('.cxg-toast')?.remove();
    const mark = el('b');
    mark.innerHTML = svg(ICON.trophy);
    const t = el('div', 'cxg-toast', mark, el('div', '', el('small', '', texts.unlocked), el('span', '', texts.achievements[key])));
    t.style.setProperty('--tone', tone);
    t.setAttribute('role', 'status');
    on(t, 'animationend', () => t.remove());
    host.append(t);
    // just above the bar, where the legend stands; on a touch screen over the figures, so it hides no days
    const origin = host.getBoundingClientRect(), bar = hud.querySelector('.cxg-bar')!.getBoundingClientRect();
    if (touch) Object.assign(t.style, { left: `${bar.left - origin.left}px`, width: `${bar.width}px`, bottom: `${origin.bottom - bar.bottom}px` });
    else t.style.bottom = `${origin.bottom - bar.top + 6}px`;
    sound.milestone();
  }

  // ── effects ──
  function ring(c: number, color: string, strength: number, life = 0.9): void {
    if (!calm) waves.push({ x: X(c) + side / 2, y: Y(c) + side / 2, age: 0, life, color, strength });
  }
  function burst(c: number, color: string, n: number): void {
    if (calm) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = pitch * (1.5 + Math.random() * 6);
      sparks.push({ x: X(c) + side / 2, y: Y(c) + side / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.5 + Math.random() * 0.6, size: 2 + Math.random() * side * 0.18, color });
    }
  }

  function eaten(item: Item): void {
    const platinum = item.kind === 'platinum';
    burst(item.cell, platinum ? C.gold : C.done, platinum ? 34 : 12);
    ring(item.cell, platinum ? C.gold : C.done, platinum ? 1 : 0.55, platinum ? 1.8 : 0.7);
    if (mode !== 'play') return;
    if (platinum) { sound.platinum(); toast('platinum', C.gold); } else sound.eat(days(game));
    for (const [n, key, tone] of [[30, 'thirty', '#ffb53d'], [15, 'fifteen', '#c07bff'], [5, 'five', '#4f9dff']] as const) {
      if (days(game) >= n && !reached.has(key)) { toast(key, tone); ring(item.cell, tone, 1, 1.6); break; }
    }
  }

  function advance(): void {
    stock(game);
    if (mode === 'idle') {
      // it keeps to a modest length and a light field, so it can go on for ever
      let n = 0;
      game.items = game.items.filter(i => i.kind !== 'dropped' || ++n <= 5);
      game.turns = [steer(game)];
      if (days(game) > 18) {
        for (const c of game.body.slice(7)) burst(c, C.heat[2], 1);
        game.body.length = 7;
        game.grow = 0;
        ring(game.body[0], C.violet, 0.5, 1.4);
      }
    }
    prev = [...game.body];
    const result = step(game);
    if (result.kind === 'dead') {
      if (mode === 'play') over(result.cell);
      else respawn(6, game.time);
      return;
    }
    // the part that grew was not anywhere before: it comes out of the old tail
    while (prev.length < game.body.length) prev.push(prev[prev.length - 1]);
    warm(game.body[0], 0.75);
    if (result.kind === 'eat') eaten(result.item);
    if (mode === 'play') figures();
  }

  // ── drawing ──
  /** How far a part is from where it was: 0 or 1 cells for a step, more for a jump round an edge or over a hole. */
  const jump = (a: number, b: number) => Math.abs((a % board.cols) - (b % board.cols)) + Math.abs(Math.floor(a / board.cols) - Math.floor(b / board.cols));

  function glow(x: number, y: number, r: number, color: string, alpha: number): void {
    const [cr, cg, cb] = color.startsWith('#') ? rgb(color) : [137, 90, 240];
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${cr},${cg},${cb},${alpha})`);
    g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function drawItem(i: Item): void {
    const age = game.time - i.born, left = i.until - game.time;
    const x = X(i.cell) + side / 2, y = Y(i.cell) + side / 2;
    const born = calm ? 1 : Math.min(1, age / 0.3);
    const beat = calm ? 0 : Math.sin(age * (i.kind === 'platinum' ? 9 : 3.4));
    const size = side * (i.kind === 'dropped' ? 0.96 : 1.04 + beat * 0.07) * (born * (1.7 - 0.7 * born));
    const tone = i.kind === 'done' ? C.done : i.kind === 'platinum' ? C.gold : C.dropped;
    if (i.kind !== 'dropped') glow(x, y, pitch * (i.kind === 'platinum' ? 2.4 : 1.6), tone, 0.3 + beat * 0.08);
    ctx.globalAlpha = i.kind === 'platinum' && left < 2.2 && Math.sin(left * 18) < 0 ? 0.35 : i.kind === 'dropped' && left < 1 ? left : 1;
    box(ctx, x - size / 2, y - size / 2, size, i.kind === 'dropped' ? mix(C.empty, C.dropped, 0.72) : tone);
    draw(ctx, i.kind === 'done' ? ICON.check : i.kind === 'platinum' ? ICON.trophy : ICON.x, x, y, size * 0.68, C.paper, i.kind === 'platinum' ? 2.2 : 3);
    if (i.kind === 'platinum') {
      ctx.strokeStyle = C.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, side * 0.95, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, left / (i.until - i.born)));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawStreak(t: number): void {
    const n = game.body.length;
    const tail = (i: number) => {
      const k = n > 1 ? i / (n - 1) : 0;
      return k < 0.5 ? mix(C.heat[4], C.heat[3], k * 2) : mix(C.heat[3], C.heat[1], (k - 0.5) * 2);
    };
    const part = (c: number, dx: number, dy: number, i: number, alpha: number) => {
      const size = side * (i === 0 ? 1.12 : 1.02 - 0.2 * (i / Math.max(1, n)));
      const x = X(c) + dx + (side - size) / 2, y = Y(c) + dy + (side - size) / 2;
      ctx.globalAlpha = alpha;
      if (i === 0) glow(x + size / 2, y + size / 2, pitch * 1.9, C.violet, 0.5 * alpha);
      ctx.globalAlpha = alpha;
      box(ctx, x, y, size, mode === 'over' ? mix(C.empty, C.dropped, 0.55) : tail(i));
      if (i === 0) {
        // two eyes of the mark's blue, looking where it goes
        const d = game.dir, cx = x + size / 2 + DX[d] * size * 0.18, cy = y + size / 2 + DY[d] * size * 0.18;
        for (const s of [-1, 1]) box(ctx, cx - DY[d] * s * size * 0.18 - size * 0.08, cy + DX[d] * s * size * 0.18 - size * 0.08, size * 0.16, C.paper);
      }
    };
    for (let i = n - 1; i >= 0; i--) {
      const b = game.body[i], a = prev[i] ?? b;
      if (a === b) part(b, 0, 0, i, 1);
      else if (jump(a, b) === 1) part(a, (X(b) - X(a)) * t, (Y(b) - Y(a)) * t, i, 1);
      else {
        // round an edge or over the heading: it sinks away on one side and comes out on the other
        part(a, 0, 0, i, 1 - t);
        part(b, 0, 0, i, t);
      }
    }
    ctx.globalAlpha = 1;
  }

  function render(): void {
    if (!board.cols) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const jolt = shake * shake * pitch * 0.35;
    ctx.setTransform(dpr, 0, 0, dpr, (Math.random() - 0.5) * jolt * dpr, (Math.random() - 0.5) * jolt * dpr);
    ctx.drawImage(map, 0, 0, width, height);
    // waves of colour run through the days
    if (waves.length) {
      for (let c = 0; c < board.cols * board.rows; c++) {
        if (board.blocked[c]) continue;
        const x = X(c) + side / 2, y = Y(c) + side / 2;
        for (const w of waves) {
          const far = (Math.hypot(x - w.x, y - w.y) - w.age * pitch * 22) / (pitch * 1.3);
          if (far < -2 || far > 2) continue;
          const a = Math.exp(-far * far) * (1 - w.age / w.life) * w.strength;
          if (a < 0.04) continue;
          ctx.globalAlpha = a;
          box(ctx, X(c), Y(c), side, w.color);
        }
      }
      ctx.globalAlpha = 1;
    }
    for (const i of game.items) drawItem(i);
    const every = mode === 'idle' ? 0.19 : interval(game.time);
    drawStreak(calm || mode !== 'play' && mode !== 'idle' ? 1 : Math.max(0, Math.min(1, since / every)));
    for (const s of sparks) {
      ctx.globalAlpha = 1 - s.age / s.life;
      box(ctx, s.x - s.size / 2, s.y - s.size / 2, s.size, s.color);
    }
    ctx.globalAlpha = 1;
    if (flash > 0) {
      ctx.globalAlpha = flash * 0.16;
      ctx.fillStyle = C.dropped;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }

  // ── the loop: runs only while something moves and can be seen ──
  const moving = () => visible && !document.hidden && (mode === 'play' || !calm && (mode === 'idle' || waves.length > 0 || sparks.length > 0 || shake > 0 || flash > 0));

  function tick(now: number): void {
    frame = 0;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (mode === 'play' || mode === 'idle' && !calm) {
      since += dt;
      if (since > 0 || mode === 'idle') game.time += dt;
      const every = mode === 'idle' ? 0.19 : interval(game.time);
      if (since >= every) {
        // about to end: a short breath in which a turn still saves it
        if (mode === 'play' && !graced && doomed(game)) { graced = true; since = every - 0.09; }
        else { since = Math.min(since - every, every); graced = false; advance(); }
      }
      if (mode === 'play' && mmss(game.time) !== clockShown) figures();
    }
    cool(dt);
    for (const w of waves) w.age += dt;
    waves = waves.filter(w => w.age < w.life);
    for (const s of sparks) {
      s.age += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= 1 - 2.5 * dt;
      s.vy = s.vy * (1 - 2.5 * dt) + pitch * 5 * dt;
    }
    sparks = sparks.filter(s => s.age < s.life);
    shake = Math.max(0, shake - dt * 2.8);
    flash = Math.max(0, flash - dt * 2.2);
    render();
    wake();
  }

  function wake(): void {
    if (!frame && moving()) {
      if (!last || performance.now() - last > 100) last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  // ── input ──
  on(window, 'keydown', (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const dir = KEYS[e.code], here = e.target === canvas;
    if (mode === 'play') {
      if (dir !== undefined) turn(game, dir);
      else if (e.code === 'Space' || e.code === 'Escape') { if (!e.repeat) pause(true); }
      else return;
      e.preventDefault();
    } else if (mode === 'pause') {
      // the arrows scroll the page again; Esc and Enter on the field take it back
      if (e.code === 'Escape' || e.code === 'Enter' && here) { e.preventDefault(); if (!e.repeat) resume(); }
    } else if (mode === 'over' && dir !== undefined && performance.now() - died < 900) {
      // keys still being pressed as the game ends must not throw the page down
      e.preventDefault();
    } else if (here && (dir !== undefined || e.code === 'Enter')) {
      e.preventDefault();
      if (!e.repeat) play(dir);
    }
  });
  // the pointer leaves a soft trail on the map while nobody plays
  let trail = -1;
  on(canvas, 'pointermove', (e: PointerEvent) => {
    if (mode === 'play' || calm) return;
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left - ox) / pitch), y = Math.floor((e.clientY - r.top - oy) / pitch);
    if (x < 0 || y < 0 || x >= board.cols || y >= board.rows || y * board.cols + x === trail) return;
    trail = y * board.cols + x;
    warm(trail, 0.9);
    for (let d = 0; d < 4; d++) if (x + DX[d] >= 0 && x + DX[d] < board.cols) warm((y + DY[d]) * board.cols + x + DX[d], 0.3);
    wake();
  }, { passive: true });
  on(document, 'visibilitychange', () => { if (document.hidden) pause(false); else wake(); });
  on(window, 'blur', () => pause(false));
  const seen = new IntersectionObserver(([entry]) => {
    const share = entry.intersectionRect.height / Math.min(entry.boundingClientRect.height || 1, innerHeight);
    visible = entry.isIntersecting && entry.intersectionRect.height > 0;
    // scrolled on: the game waits
    if (share < 0.8) pause(false);
    wake();
  }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20) });
  seen.observe(host);
  let due = 0;
  const later = () => { due ||= requestAnimationFrame(() => { due = 0; layout(); }); };
  const sizes = new ResizeObserver(later);
  sizes.observe(host);
  if (clear) sizes.observe(clear);
  // not the bar: its buttons change their words during a game, and the field must not move for that
  void document.fonts?.ready.then(() => { if (!off.signal.aborted) later(); });

  label();
  layout();

  return {
    peek: () => ({ mode, game }),
    destroy() {
      off.abort();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(due);
      seen.disconnect();
      sizes.disconnect();
      sound.close();
      for (const node of [canvas, hud, pad, status, card, host.querySelector('.cxg-toast')]) node?.remove();
      host.classList.remove('cxg-playing', 'cxg-idle', 'cxg-has-best');
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
    },
  };
}
