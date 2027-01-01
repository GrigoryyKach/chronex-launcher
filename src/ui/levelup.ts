// The window of a new level. One timeline: the ring closes, the number changes, light bursts.
import { api, type LevelView } from '../api.ts';
import { h } from '../dom.ts';
import { lang, t, tn } from '../i18n.ts';
import { prepare, voices } from '../sound.ts';
import { run } from '../store.ts';
import { button } from './bits.ts';
import { animate, burst, calm, fontsReady, parallax, spread, shrinkTall } from './fx.ts';

type Celebrate = NonNullable<LevelView['celebrate']>;

const BURST = 1150; // the ring is closed; everything else is timed from here
const out = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
/** The count's ticks climb the scale the sounds are in (semitones above D). */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19];
let shown = '';

/** Called after every redraw; `busy` means wait: a game is starting or a library is loading. */
export function celebrate({ celebrate: c, sessions }: LevelView, busy: boolean): void {
  if (!c) { shown = ''; return; }
  const id = `${c.from}-${c.to}-${c.counted}`;
  if (busy || id === shown || document.querySelector('dialog')) return;
  shown = id;
  void Promise.all([fontsReady(heading(c) + subline(c, sessions) + t('levelup.continue') + '0123456789'), prepare('level', 'tick', 'flip')]).then(() => {
    // Something else may have opened meanwhile: the next redraw asks again.
    if (document.querySelector('dialog')) shown = '';
    else open(c, sessions);
  });
}

// A library just counted is not a promotion: it says where the player stands.
const heading = (c: Celebrate) => t(c.counted ? 'levelup.yours' : 'levelup.title');
const subline = ({ from, to, counted }: Celebrate, sessions: number) =>
  counted ? tn('counted', sessions) : to - from > 1 ? tn('levels', to - from) : t('levelup.next');

function ring(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 240 240');
  svg.setAttribute('class', 'lv-ring');
  svg.innerHTML = '<defs><linearGradient id="lv-grad" x1="0" y1="1" x2="1" y2="0"><stop class="mark-a"/><stop offset="0.55" class="mark-b"/><stop offset="1" class="lv-stop-time"/></linearGradient></defs>'
    + '<circle class="lv-track" cx="120" cy="120" r="108"/><circle class="lv-arc" cx="120" cy="120" r="108" pathLength="100" stroke="url(#lv-grad)"/>';
  return svg;
}

function open(c: Celebrate, sessions: number): void {
  const { from, to, counted } = c;
  const figure = new Intl.NumberFormat(lang);
  // A library just counted, or a long way up (a Drive library arriving), is run through; a step is turned over.
  const start = counted ? 1 : from;
  const runUp = counted || to - from > 3;
  const svg = ring();
  const arc = svg.querySelector('.lv-arc')!;
  const oldNum = h('span', { class: 'lv-old' }, figure.format(start));
  const newNum = h('span', { class: 'lv-new' }, figure.format(to));
  const sub = subline(c, sessions);
  const rays = h('div', { class: 'lv-rays' });
  const glow = h('div', { class: 'lv-glow' });
  const flash = h('div', { class: 'lv-flash' });
  const waves = [h('div', { class: 'lv-wave' }), h('div', { class: 'lv-wave' })];
  // The four pieces of the Chronex mark close in on the number.
  const arms = [0, 90, 180, 270].map(angle => h('div', { class: 'lv-arm', style: `rotate: ${angle}deg` }, h('div', { class: 'lv-arrow' })));
  const sparks = h('div', { class: 'sparks' });
  const emblem = h('div', { class: 'lv-emblem', 'aria-hidden': 'true' }, glow, rays, ...waves, svg, ...arms,
    h('div', { class: 'lv-number' }, h('div', { class: `lv-digits ${to > 99 ? 'wide' : ''}` }, oldNum, newNum)), flash, sparks);
  const title = h('h2', { class: 'lv-title' }, heading(c));
  const note = h('p', { class: 'lv-sub' }, sub);
  const ok = button('level-ok', t('levelup.continue'), () => dialog.close(), { cls: 'primary big' });
  const dialog = h('dialog', { class: 'levelup', tabindex: '-1', 'aria-label': `${t('level.title', { level: to })}. ${sub}` },
    h('div', { class: 'lv-box' }, title, emblem, note, ok));
  const born = performance.now();
  const sfx = voices();
  dialog.addEventListener('click', e => {
    // A click beside the window closes it, but not one that was already on its way when it appeared.
    if (e.target === dialog && performance.now() - born > 500) dialog.close();
  });
  dialog.addEventListener('close', () => { sfx.fade(); stop(); dialog.remove(); void run(api.levelSeen()); });
  document.body.append(dialog);
  dialog.showModal();
  dialog.focus();
  const card = dialog.querySelector<HTMLElement>('.lv-box')!;
  shrinkTall(card, card, dialog);
  // The same depth as the finished-game window, more gently.
  const stop = parallax(dialog, [{ el: rays, shift: 22 }, { el: glow, shift: 10 }, { el: sparks, shift: 28 }, { el: title, shift: -4, crisp: true }]);

  if (calm()) {
    sfx.play('flip');
    oldNum.remove();
    animate(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
    ok.focus();
    return;
  }

  sfx.play('level');
  animate(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
  animate(emblem, [{ transform: 'scale(0.82)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 450, easing: out });
  animate(title, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 350, delay: 120, easing: out });
  const fill = animate(arc, [{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: BURST - 150, delay: 150, easing: 'cubic-bezier(0.55, 0, 0.25, 1)' });
  animate(glow, [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 0.55, transform: 'scale(0.9)', offset: 0.45 }, { opacity: 1, transform: 'scale(1.25)', offset: 0.55 }, { opacity: 0.75, transform: 'scale(1)' }], { duration: 2100, delay: 100 });
  arms.forEach((arm, i) => animate(arm.firstElementChild!, [
    { transform: 'translateY(-48px) scale(0.6)', opacity: 0 },
    { transform: 'translateY(-14px) scale(1)', opacity: 1, offset: 0.4 },
    { transform: 'translateY(7px) scale(1)', opacity: 1, offset: 0.72, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
    { transform: 'translateY(-10px) scale(1.25)', opacity: 1, offset: 0.83 },
    { transform: 'translateY(0) scale(1)', opacity: 1 },
  ], { duration: 1450, delay: 150 + i * 12 }));
  // the burst
  animate(flash, [{ opacity: 0, transform: 'scale(0.3)' }, { opacity: 1, transform: 'scale(1)', offset: 0.18 }, { opacity: 0, transform: 'scale(1.7)' }], { duration: 640, delay: BURST - 60, easing: 'ease-out' });
  waves.forEach((wave, i) => animate(wave, [{ opacity: 0, transform: 'scale(0.95)' }, { opacity: 0.9, transform: 'scale(1)', offset: 0.08 }, { opacity: 0, transform: `scale(${1.6 + i * 0.45})` }], { duration: 750 + i * 220, delay: BURST - 40 + i * 120, easing: out }));
  animate(rays, [{ opacity: 0, transform: 'scale(0.5) rotate(0deg)' }, { opacity: 1, transform: 'scale(1) rotate(14deg)' }], { duration: 700, delay: BURST, easing: out });
  animate(rays, [{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 40_000, delay: BURST, iterations: Infinity });
  burst(sparks, BURST, spread(38, 130, 240));
  animate(svg, [{ transform: 'rotate(-90deg) scale(1)' }, { transform: 'rotate(-90deg) scale(1.09)', offset: 0.3 }, { transform: 'rotate(-90deg) scale(1)' }], { duration: 500, delay: BURST - 40 });

  // the number
  if (runUp) {
    newNum.remove();
    animate(oldNum, [{ transform: 'scale(1)' }, { transform: 'scale(1.32)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 540, delay: BURST - 40, easing: out });
    // The count follows the ring's own clock, so a paused timeline pauses it too.
    const steps = Math.min(22, to - start);
    let step = 0;
    const tick = () => {
      if (!dialog.isConnected) return;
      const p = fill.effect!.getComputedTiming().progress ?? 0;
      oldNum.textContent = figure.format(Math.round(start + (to - start) * p));
      // a tick each time the number has moved on, so they speed up and slow down with it
      if (Math.floor(p * steps) > step) {
        step = Math.floor(p * steps);
        sfx.play('tick', { rate: 2 ** (SCALE[Math.floor((step / steps) * (SCALE.length - 1))] / 12) });
      }
      if (fill.playState !== 'finished') requestAnimationFrame(tick);
      else oldNum.textContent = figure.format(to);
    };
    tick();
  } else {
    animate(oldNum, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-70%) scale(0.7)', opacity: 0 }], { duration: 230, delay: BURST - 120, easing: 'ease-in' });
    animate(newNum, [
      { transform: 'translateY(80%) scale(0.6)', opacity: 0 },
      { transform: 'translateY(-7%) scale(1.32)', opacity: 1, offset: 0.55 },
      { transform: 'translateY(0) scale(1)', opacity: 1 },
    ], { duration: 580, delay: BURST - 20, easing: out });
  }
  animate(note, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 350, delay: BURST + 280, easing: out });
  const last = animate(ok, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, delay: BURST + 560, easing: out });
  last.finished.then(() => { if (dialog.open) ok.focus(); }, () => {});
}
