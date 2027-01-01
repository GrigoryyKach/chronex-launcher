// The first time a game is finished: its cover steps out of the dark, is sealed, and tells how it went.
import type { GameView, SessionView, TimerView } from '../api.ts';
import { h } from '../dom.ts';
import { finishStats, type FinishStats } from '../finish.ts';
import { date, duration, lang, t, tn } from '../i18n.ts';
import { prepare, voices } from '../sound.ts';
import { blankCover, button } from './bits.ts';
import { animate, burst, calm, fontsReady, loadCover, parallax, spread, shrinkTall } from './fx.ts';

const BURST = 1500; // the line has closed round the cover; the words and numbers are timed from here
const out = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
/** The numbers' tones climb the scale the sounds are in (semitones above D). */
const SCALE = [0, 4, 7, 12, 16];

type Stat = { key: keyof FinishStats; label: string; text: (part: number) => string; counts: boolean };

function statList(s: FinishStats): Stat[] {
  const figure = new Intl.NumberFormat(lang);
  const all: (Stat | false)[] = [
    s.first !== undefined && { key: 'first', label: t('finish.first'), text: () => date(s.first!), counts: false },
    s.hours !== undefined && { key: 'hours', label: t('finish.hours'), text: p => duration(s.hours! * p), counts: true },
    s.sessions !== undefined && { key: 'sessions', label: t('finish.sessions'), text: p => figure.format(Math.round(s.sessions! * p)), counts: true },
    s.average !== undefined && { key: 'average', label: t('finish.average'), text: p => duration(s.average! * p), counts: true },
    s.days !== undefined && { key: 'days', label: t('finish.days'), text: p => (s.days ? tn('days', Math.round(s.days * p)) : t('finish.sameDay')), counts: !!s.days },
  ];
  return all.filter(x => x !== false);
}

function svg(cls: string, markup: string): SVGSVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('class', cls);
  el.innerHTML = markup;
  return el;
}

/** The blurred cover behind everything: drawn tiny, so blowing it up costs nothing per frame. */
function backdrop(img: HTMLImageElement | null): HTMLElement {
  const box = h('div', { class: 'fin-bg' });
  if (img) {
    const small = h('canvas', { width: '40', height: '60' });
    small.getContext('2d')?.drawImage(img, 0, 0, 40, 60);
    box.append(small);
  }
  return box;
}

/**
 * `game` and `sessions` are from before Done was pressed. Resolves when the window is on screen
 * (other windows wait for it from then on).
 */
export async function openCeremony(game: GameView, sessions: SessionView[], timer: TimerView | null, now: number): Promise<void> {
  const stats = statList(finishStats(game, sessions, timer, now));
  const when = date(now);
  const cover = loadCover(game.coverUrl, 1000);
  await Promise.all([cover.ready, prepare('finish', 'stat', 'flip'),
    fontsReady([t('finish.title'), t('levelup.continue'), when, game.title, '0123456789', ...stats.flatMap(s => [s.label, s.text(1)])].join(' '))]);
  const img = cover.img?.naturalWidth ? cover.img : null;

  const bg = backdrop(img);
  const rays = h('div', { class: 'fin-rays' });
  const dust = h('div', { class: 'fin-dust' }, ...spread(46, 120, 900).map(s => {
    const dot = h('i', { class: `spark t${s.tone}` });
    Object.assign(dot.style, { width: `${s.size / 2}px`, height: `${s.size / 2}px`, translate: `${s.x}px ${s.y * 0.7}px` });
    return dot;
  }));
  const flash = h('div', { class: 'fin-flash' });
  const sparks = h('div', { class: 'sparks' });
  const waves = [h('div', { class: 'fin-wave' }), h('div', { class: 'fin-wave' })];

  const shine = h('span', { class: 'shine' });
  const glare = h('span', { class: 'fin-glare' });
  const veil = h('span', { class: 'fin-veil' });
  const card = h('div', { class: 'fin-card' }, blankCover(), img, shine, glare, veil);
  const line = svg('fin-line', '<defs><linearGradient id="fin-grad" x1="0" y1="1" x2="1" y2="0"><stop class="mark-a"/><stop offset="0.5" class="fin-stop-done"/><stop offset="1" class="mark-b"/></linearGradient></defs>'
    + '<rect x="0" y="0" width="100%" height="100%" rx="20" pathLength="100" stroke="url(#fin-grad)"/>');
  const seal = h('div', { class: 'fin-seal' }, h('span', { class: 'roll-mark' }));
  const sealAt = h('div', { class: 'fin-seal-at' }, seal);
  const rise = h('div', { class: 'fin-rise' }, card, line, sealAt);
  const tiltBox = h('div', { class: 'fin-tilt' }, rise);
  const hero = h('div', { class: 'fin-hero', 'aria-hidden': 'true' }, rays, flash, ...waves, tiltBox, sparks);

  const eyebrow = h('p', { class: 'fin-eyebrow' }, t('finish.title'));
  const title = h('h2', { class: `fin-title ${game.title.length > 34 ? 'long' : ''}`, title: game.title }, game.title);
  const day = h('p', { class: 'fin-date' }, when);
  const values = stats.map(s => h('dd', { class: 'num', 'data-final': s.text(1) }, s.text(1)));
  const tiles = stats.map((s, i) => h('div', { class: `fin-stat fs-${s.key}` }, h('dt', {}, s.label), values[i]));
  const ok = button('finish-ok', t('levelup.continue'), () => dialog.close(), { cls: 'primary big' });
  const info = h('div', { class: 'fin-info' }, eyebrow, title, day, stats.length > 0 && h('dl', { class: 'fin-stats' }, ...tiles), ok);

  const dialog = h('dialog', { class: 'finish', tabindex: '-1', 'aria-label': [t('finish.title'), game.title, when, ...stats.map(s => `${s.label}: ${s.text(1)}`)].map(x => x.replace(/\.$/, '')).join('. ') },
    bg, dust, h('div', { class: 'fin-stage' }, hero, info));
  const sfx = voices();
  const born = performance.now();
  dialog.addEventListener('click', e => {
    // A click beside the content closes it, but not one that was already on its way when it appeared.
    if (!(e.target as Element).closest('.fin-card, .fin-info') && performance.now() - born > 500) dialog.close();
  });
  dialog.addEventListener('close', () => { sfx.fade(); stop(); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  dialog.focus();
  const stage = dialog.querySelector<HTMLElement>('.fin-stage')!;
  shrinkTall(stage, info, dialog);

  const stop = parallax(dialog, [
    { el: bg, shift: -26 }, { el: rays, shift: 34 }, { el: dust, shift: 62 }, { el: sparks, shift: 46 },
    { el: tiltBox, shift: 14, tilt: 13 }, { el: glare, shift: 150 }, { el: sealAt, shift: 22 },
    { el: info, shift: -7, crisp: true },
  ]);

  if (calm()) {
    sfx.play('flip');
    animate(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
    veil.remove();
    ok.focus();
    return;
  }

  sfx.play('finish');
  animate(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
  animate(bg.firstElementChild ?? bg, [{ transform: 'scale(1.25)', opacity: 0 }, { opacity: 0.4, offset: 0.55 }, { transform: 'scale(1)', opacity: 1 }], { duration: 2400, easing: out });
  // The cover comes up out of the dark, leaning back, and stands up.
  animate(rise, [
    { transform: 'translateY(90px) rotateX(34deg) scale(0.72)', opacity: 0 },
    { opacity: 1, offset: 0.35 },
    { transform: 'translateY(-12px) rotateX(-5deg) scale(1.02)', offset: 0.82 },
    { transform: 'none', opacity: 1 },
  ], { duration: 1100, delay: 100, easing: out });
  animate(veil, [{ opacity: 1 }, { opacity: 0.75, offset: 0.3 }, { opacity: 0 }], { duration: 1400, delay: 200 });
  // It has the whole window to itself until the light comes, then makes room for the words.
  const box = hero.getBoundingClientRect();
  const middle = `${Math.round((innerWidth / 2 - box.x - box.width / 2) / Number(stage.style.zoom || 1))}px`;
  animate(hero, [{ translate: middle }, { translate: '0px' }], { duration: 850, delay: BURST + 20, easing: 'cubic-bezier(0.65, 0, 0.2, 1)' });
  // A line is drawn round it; when it closes, the light comes.
  animate(line.querySelector('rect')!, [{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: 800, delay: BURST - 800, easing: 'cubic-bezier(0.55, 0, 0.3, 1)' });
  animate(flash, [{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 0.9, transform: 'scale(1)', offset: 0.18 }, { opacity: 0, transform: 'scale(1.7)' }], { duration: 800, delay: BURST - 60, easing: 'ease-out' });
  waves.forEach((wave, i) => animate(wave, [{ opacity: 0, transform: 'scale(1)' }, { opacity: 0.85, offset: 0.1 }, { opacity: 0, transform: `scale(${1.35 + i * 0.3})` }], { duration: 900 + i * 250, delay: BURST - 30 + i * 140, easing: out }));
  animate(rays, [{ opacity: 0, scale: '0.5' }, { opacity: 1, scale: '1' }], { duration: 900, delay: BURST, easing: out });
  animate(rays, [{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 60_000, delay: BURST, iterations: Infinity });
  animate(dust, [{ opacity: 0, transform: 'scale(0.7)' }, { opacity: 0.7, transform: 'scale(1)' }], { duration: 1400, delay: BURST, easing: out });
  burst(sparks, BURST, spread(56, 180, 520));
  animate(card, [{ transform: 'scale(1)' }, { transform: 'scale(1.045)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 520, delay: BURST - 30 });
  animate(shine, [{ transform: 'translateX(-160%) skewX(-18deg)' }, { transform: 'translateX(330%) skewX(-18deg)' }], { duration: 950, delay: BURST + 80, easing: 'cubic-bezier(0.4, 0, 0.3, 1)' });
  // the seal is stamped on
  animate(seal, [
    { transform: 'scale(2.6) rotate(-50deg)', opacity: 0 },
    { transform: 'scale(0.9) rotate(4deg)', opacity: 1, offset: 0.7 },
    { transform: 'scale(1) rotate(0deg)', opacity: 1 },
  ], { duration: 420, delay: BURST - 120, easing: 'cubic-bezier(0.5, 0, 0.4, 1)' });

  const enter = (el: Element, delay: number) => animate(el, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay, easing: out });
  // (not before the cover is out of their way)
  enter(eyebrow, BURST + 420);
  enter(title, BURST + 500);
  enter(day, BURST + 580);
  tiles.forEach((tile, i) => {
    const at = BURST + 680 + i * 130;
    enter(tile, at);
    // The number counts up on a clock of its own, so a paused timeline pauses it too.
    const count = animate(values[i], [{ opacity: 1 }, { opacity: 1 }], { duration: 600, delay: at });
    let heard = false;
    const tick = () => {
      if (!dialog.isConnected) return;
      const running = count.playState !== 'finished';
      const p = running ? count.effect!.getComputedTiming().progress ?? 0 : 1;
      if (!heard && Number(count.currentTime) >= at) {
        heard = true;
        sfx.play('stat', { rate: 2 ** (SCALE[i] / 12) });
      }
      if (stats[i].counts) values[i].textContent = stats[i].text(1 - (1 - p) ** 3);
      if (running) requestAnimationFrame(tick);
    };
    tick();
  });
  const last = enter(ok, BURST + 1100);
  last.finished.then(() => { if (dialog.open) ok.focus(); }, () => {});
}
