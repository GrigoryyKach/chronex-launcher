// "What shall I play?": choose the pools, open a pack, keep the card or reroll it.
import type { GameView } from '../api.ts';
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { duration, t, tn } from '../i18n.ts';
import { deck } from '../roll.ts';
import { prepare, voices, type Sound } from '../sound.ts';
import { openGame, ui } from '../store.ts';
import { button, soundButton, statusClass, statusText } from './bits.ts';
import { animate, burst, calm, fontsReady, spread } from './fx.ts';

type Pool = 'PLAYING' | 'PLANS' | 'DROPPED';
const POOLS: Pool[] = ['PLAYING', 'PLANS', 'DROPPED'];
const inPool: Record<Pool, (g: GameView) => boolean> = {
  PLAYING: g => g.status === 'PLAYING' || g.replaying, PLANS: g => g.status === 'PLANS', DROPPED: g => g.status === 'DROPPED',
};
const KEY = 'roll';
const out = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
const REROLLS: Sound[] = ['reroll1', 'reroll2', 'reroll3', 'reroll4'];
const SOUNDS: Sound[] = ['pack', 'open', 'flip', 'card', ...REROLLS];
let rerolls = 0; // the variants take turns

function remembered(): Pool[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(saved)) return POOLS.filter(p => saved.includes(p));
  } catch { /* a broken or blocked store means the default */ }
  return [...POOLS];
}

const mark = () => h('span', { class: 'roll-mark', 'aria-hidden': 'true' });
/** A card's back: what flies out of the pack and what every card turns over from. */
const back = () => h('span', { class: 'cardback', 'aria-hidden': 'true' }, mark());
const glare = () => h('span', { class: 'pack-glare', 'aria-hidden': 'true' });

/** The cover once it is loaded; after 1.5 s the show goes on with the title tile. */
function load(g: GameView): { ready: Promise<unknown>; img: HTMLImageElement | null } {
  if (!g.coverUrl) return { ready: Promise.resolve(), img: null };
  const img = h('img', { alt: '', draggable: 'false' });
  img.addEventListener('error', () => img.remove());
  img.src = g.coverUrl;
  return { img, ready: Promise.race([img.decode().catch(() => {}), new Promise(ok => setTimeout(ok, 1500))]) };
}

/** The pointer leans the thing towards itself and the glare follows; CSS does the rest. */
function tilt(el: HTMLElement, strength: number): void {
  if (calm()) return;
  el.addEventListener('pointermove', e => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', `${x * strength}deg`);
    el.style.setProperty('--rx', `${-y * strength}deg`);
    el.style.setProperty('--gx', String(x));
    el.style.setProperty('--gy', String(y));
  });
  el.addEventListener('pointerleave', () => { for (const p of ['--rx', '--ry', '--gx', '--gy']) el.style.removeProperty(p); });
}

export function openRandomizer(): void {
  const stage = h('div', { class: 'roll-stage' });
  const live = h('p', { class: 'sr', role: 'status' });
  let playing = false; // the game's page was chosen: focus goes there, not back to the dice
  const sfx = voices();
  void prepare(...SOUNDS);
  const close = button('roll-close', t('notice.close'), () => dialog.close(), { cls: 'ghost roll-close', icon: icons.close, iconOnly: true });
  const dialog = h('dialog', { class: 'roll', 'aria-label': t('roll.title') }, close, soundButton('roll-sound', 'ghost roll-sound'), stage, live);
  dialog.addEventListener('close', () => {
    dialog.remove();
    sfx.fade();
    if (!playing) document.querySelector<HTMLElement>('[data-k="roll"]')?.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  if (!calm()) animate(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  choose();

  function choose(): void {
    const games = ui.state!.games;
    let chosen = remembered();
    const boxes = POOLS.map(p => h('input', { type: 'checkbox', 'data-k': `roll-${p}`, checked: chosen.includes(p) }));
    const all = h('input', { type: 'checkbox', 'data-k': 'roll-all' });
    const reason = h('p', { class: 'roll-reason', role: 'status' });
    const picked = () => games.filter(g => chosen.some(p => inPool[p](g)));
    const go = button('roll-go', t('roll.open'), () => void pack(picked()), { cls: 'primary big', icon: icons.dices });
    const update = () => {
      all.checked = chosen.length === POOLS.length;
      all.indeterminate = chosen.length > 0 && !all.checked;
      const n = picked().length;
      go.disabled = !n;
      reason.textContent = !chosen.length ? t('roll.none') : !n ? t('roll.empty') : tn('roll.games', n);
    };
    const changed = () => {
      chosen = POOLS.filter((_, i) => boxes[i].checked);
      try { localStorage.setItem(KEY, JSON.stringify(chosen)); } catch { /* not remembered, that is all */ }
      update();
    };
    boxes.forEach(box => box.addEventListener('change', changed));
    all.addEventListener('change', () => { boxes.forEach(box => (box.checked = all.checked)); changed(); });
    const panel = h('div', { class: 'roll-pick' },
      h('h2', {}, t('roll.title')),
      h('p', { class: 'hint' }, t('roll.text')),
      h('div', { class: 'roll-choices' }, ...POOLS.map((p, i) => h('label', { class: `roll-choice pool-${p}` },
        boxes[i], h('span', { class: 'roll-choice-name' }, t(`status.${p}`)), h('span', { class: 'roll-choice-count num' }, games.filter(inPool[p]).length)))),
      h('label', { class: 'check' }, all, h('span', {}, t('roll.all'))),
      reason,
      h('div', { class: 'actions end' }, go));
    update();
    stage.replaceChildren(panel);
    if (!calm()) animate(panel, [{ transform: 'translateY(16px) scale(0.98)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: out });
    boxes[0].focus();
  }

  async function pack(pool: GameView[]): Promise<void> {
    const draw = deck(pool);
    const first = draw();
    const cover = load(first);
    stage.inert = true; // one pack per press
    await Promise.all([prepare(...SOUNDS), fontsReady(['CHRONEX', t('roll.click'), tn('roll.games', pool.length), t('roll.reroll'), t('key.play'), ...pool.map(g => g.title)].join(' '))]);
    stage.inert = false;
    if (!dialog.open) return;
    const top = h('span', { class: 'pack-top foil', 'aria-hidden': 'true' }, glare());
    const body = h('span', { class: 'pack-body foil' },
      mark(), h('span', { class: 'pack-name' }, 'CHRONEX'), h('span', { class: 'pack-sub' }, tn('roll.games', pool.length)), glare());
    const sealed = h('button', { type: 'button', class: 'pack', 'data-k': 'roll-pack', 'aria-label': `${t('roll.click')}: ${tn('roll.games', pool.length)}` }, body, top);
    const halo = h('span', { class: 'pack-halo', 'aria-hidden': 'true' });
    const drop = h('div', { class: 'pack-drop' }, sealed);
    const hint = h('p', { class: 'pack-hint', 'aria-hidden': 'true' }, t('roll.click'));
    const scene = h('div', { class: 'roll-scene pack-scene' }, halo, drop, hint);
    let opened = false;
    sealed.addEventListener('click', async () => {
      if (opened) return;
      opened = true;
      await cover.ready;
      await prepare(...SOUNDS); // the context has gone to sleep since the pack landed
      if (dialog.open) reveal(scene, sealed, first, cover.img, draw, pool.length);
    });
    tilt(sealed, 24);
    stage.replaceChildren(scene);
    sealed.focus({ preventScroll: true });
    if (calm()) return;
    sfx.play('pack');
    // The sealed pack drops in turning and lands with a small bounce.
    animate(drop, [
      { transform: 'translateY(-62vh) rotateY(-200deg) rotate(-14deg) scale(0.6)', opacity: 0 },
      { opacity: 1, offset: 0.25 },
      { transform: 'translateY(20px) rotateY(12deg) rotate(2deg) scale(1.03)', offset: 0.72 },
      { transform: 'translateY(-7px) rotateY(-5deg) rotate(-1deg) scale(0.995)', offset: 0.87 },
      { transform: 'none', opacity: 1 },
    ], { duration: 950, easing: 'cubic-bezier(0.3, 0.6, 0.3, 1)' });
    animate(halo, [{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 700, delay: 500, easing: out });
    animate(hint, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 400, delay: 800, easing: out });
  }

  /** The cover (or a tile with the title) on the front, the mark on the back. */
  function face(g: GameView, img: HTMLImageElement | null): HTMLElement {
    const front = h('span', { class: 'card-front' }, h('span', { class: 'card-blank', 'aria-hidden': 'true' }, g.title));
    // A picture that failed has no width; one still on its way appears when it arrives.
    if (img && !(img.complete && !img.naturalWidth)) front.append(img);
    front.append(h('span', { class: 'shine', 'aria-hidden': 'true' }), glare());
    return h('div', { class: 'roll-card' }, h('div', { class: 'flip', role: 'img', 'aria-label': g.title }, front, back()));
  }

  const about = (g: GameView) => [
    h('h3', { title: g.title }, g.title),
    h('p', {}, h('span', { class: statusClass(g) }, statusText(g)), ` · ${duration(g.hours)}`),
  ];

  const shine = (card: HTMLElement, delay: number) => animate(card.querySelector('.shine')!, [{ transform: 'translateX(-160%) skewX(-18deg)' }, { transform: 'translateX(260%) skewX(-18deg)' }], { duration: 750, delay, easing: 'cubic-bezier(0.4, 0, 0.3, 1)' });

  function reveal(packScene: HTMLElement, packEl: HTMLElement, first: GameView, img: HTMLImageElement | null, draw: () => GameView, size: number): void {
    let game = first;
    let busy = true;
    let holder = face(game, img);
    const info = h('div', { class: 'roll-info' }, ...about(game));
    const reroll = button('roll-reroll', t('roll.reroll'), () => void again(), { cls: 'big', icon: icons.refresh, disabled: size < 2 });
    const play = button('roll-play', t('key.play'), () => { playing = true; dialog.close(); openGame(game.id); }, { cls: 'primary big', icon: icons.play });
    const actions = h('div', { class: 'actions roll-actions' }, reroll, play);
    const slot = h('div', { class: 'roll-slot' }, holder);
    const flash = h('span', { class: 'roll-flash', 'aria-hidden': 'true' });
    const rays = h('span', { class: 'roll-rays', 'aria-hidden': 'true' });
    const sparks = h('div', { class: 'sparks' });
    const result = h('div', { class: 'roll-scene roll-result' }, h('div', { class: 'roll-altar' }, rays, flash, slot, sparks), info, actions,
      size < 2 && h('p', { class: 'hint roll-single' }, t('roll.single')));
    tilt(slot, 18);
    const announce = () => (live.textContent = `${game.title}. ${statusText(game)}, ${duration(game.hours)}`);
    const ready = () => { busy = false; packScene.remove(); announce(); play.focus({ preventScroll: true }); };
    stage.append(result);

    if (calm()) {
      sfx.play('flip');
      ready();
      animate(result, [{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
      return;
    }
    dialog.focus(); // the pack's button is about to leave
    // Started with the animations below; 1.705 s is when the chosen card faces us.
    sfx.fade();
    sfx.play('open');
    sfx.play('flip', { at: 1.705 });

    // Where things are, before anything moves. The shake leaves the pack grown to 1.1 about its middle,
    // and the slit is 15% down its height: every card comes up through that line and nowhere else.
    packScene.classList.add('opening');
    for (const p of ['--rx', '--ry']) packEl.style.removeProperty(p);
    packEl.style.transition = 'none';
    const box = packEl.getBoundingClientRect();
    const slit = box.top + box.height / 2 - 0.35 * 1.1 * box.height;
    const middle = box.left + box.width / 2;
    /** Hides what is still below the slit (`below`: that part of the card, in percent). */
    const inPack = (below: number) => `inset(0 -60px ${below}% -60px)`;
    const free = 'inset(-60px -60px -60px -60px)';

    // 0: the pack swells and shakes
    packEl.style.pointerEvents = 'none';
    animate(packEl, [
      { transform: 'none' }, { transform: 'scale(0.94) rotate(-3deg)', offset: 0.2 }, { transform: 'scale(1.03) rotate(3deg)', offset: 0.45 },
      { transform: 'scale(1.06) rotate(-2.5deg)', offset: 0.7 }, { transform: 'scale(1.1)' },
    ], { duration: 440, easing: 'ease-in-out' });
    animate(packScene.querySelector('.pack-hint')!, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 });
    // 420: the top tears off, light comes out, the backs fly
    animate(packEl.querySelector('.pack-top')!, [{ transform: 'none', opacity: 1 }, { transform: 'translate(30px, -54px) rotate(14deg)', opacity: 1, offset: 0.32 }, { transform: 'translate(230px, -240px) rotate(75deg)', opacity: 0 }], { duration: 640, delay: 420, easing: 'cubic-bezier(0.3, 0.2, 0.4, 1)' });
    const beam = h('span', { class: 'pack-beam', 'aria-hidden': 'true' });
    packEl.prepend(beam);
    animate(beam, [{ opacity: 0, transform: 'scale(0.6, 0.1)' }, { opacity: 1, transform: 'scale(1, 1)', offset: 0.3 }, { opacity: 0, transform: 'scale(1.8, 1.25)' }], { duration: 800, delay: 430, easing: 'ease-out' });
    const fan = h('div', { class: 'fan', 'aria-hidden': 'true' });
    packScene.append(fan);
    const scene = packScene.getBoundingClientRect();
    fan.style.left = `${middle - scene.left}px`;
    fan.style.top = `${slit - scene.top}px`;
    const wide = Math.min(360, innerWidth * 0.32);
    const half = 225 * 0.66 / 2; // of a flying card, on screen
    [-1, -0.64, -0.3, 0.3, 0.64, 1].forEach((side, i) => {
      const flyer = back();
      fan.append(flyer);
      const x = side * wide, x0 = side * box.width * 0.2, y = Math.max(half + 32 - slit, -half - 20 - (1 - Math.abs(side)) * 80);
      const at = (dx: number, dy: number, turn: number) => `translate(-50%, -50%) translate(${dx}px, ${dy}px) rotate(${turn}deg) scale(0.66)`;
      animate(flyer, [
        { transform: at(x0, half, 0), clipPath: inPack(100), easing: 'cubic-bezier(0.3, 0, 0.6, 1)' },
        { transform: at(x0, -half, 0), clipPath: inPack(0), offset: 0.3 },
        { transform: at(x0, -half, 0), clipPath: free, offset: 0.301, easing: 'cubic-bezier(0.2, 0.6, 0.4, 1)' },
        { transform: at(x, y, side * 30), clipPath: free, opacity: 1, offset: 0.62, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)' },
        { transform: at(x * 1.45, y + 480, side * 90), clipPath: free, opacity: 0 },
      ], { duration: 1300, delay: 520 + i * 30 });
    });
    burst(fan, 470, spread(24, 90, 250));
    animate(packEl.querySelector('.pack-body')!, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(34px) rotate(-3deg)', opacity: 1, offset: 0.35 }, { transform: 'translateY(70vh) rotate(-16deg)', opacity: 0 }], { duration: 700, delay: 1150, easing: 'cubic-bezier(0.5, 0, 0.75, 0.4)' });
    animate(packScene.querySelector('.pack-halo')!, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 700, delay: 1100 });

    // 640: the chosen card comes up out of the slit back first, floats forward, hangs, turns over
    const rest = holder.getBoundingClientRect();
    const small = Math.min(0.55, (slit - 16) / rest.height), tall = rest.height * small;
    const up = (y: number) => `translate(${middle - rest.left - rest.width / 2}px, ${y - rest.top - rest.height / 2}px) scale(${small})`;
    animate(holder, [
      { transform: up(slit + tall / 2), clipPath: inPack(100), easing: 'cubic-bezier(0.3, 0, 0.4, 1)' },
      { transform: up(slit - tall / 2), clipPath: inPack(0), offset: 0.33 },
      { transform: up(slit - tall / 2), clipPath: free, offset: 0.331 },
      // it waits there while the others fan out
      { transform: up(slit - tall / 2), clipPath: free, offset: 0.47, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
      { transform: 'translateY(-14px) scale(1.09)', clipPath: free, offset: 0.74, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
      { transform: 'none', clipPath: free },
    ], { duration: 1500, delay: 640 });
    // then comes forward: from here on the pack and the rest of the cards are behind it
    packScene.animate([{ zIndex: 0 }, { zIndex: 0 }], { duration: 1, delay: 1345, fill: 'forwards' });
    animate(holder.firstElementChild!, [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: 0.48 }, { transform: 'rotateY(196deg)', offset: 0.59, easing: 'cubic-bezier(0.6, 0, 0.2, 1)' }, { transform: 'rotateY(-9deg)', offset: 0.87 }, { transform: 'rotateY(0deg)' }], { duration: 1500, delay: 640 });
    // the turn: flash, rays, sparks, a streak of light across the cover
    animate(flash, [{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 0.95, transform: 'scale(1.05)', offset: 0.25 }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 760, delay: 1580, easing: 'ease-out' });
    animate(rays, [{ opacity: 0, transform: 'scale(0.5) rotate(0deg)' }, { opacity: 1, transform: 'scale(1) rotate(16deg)' }], { duration: 800, delay: 1660, easing: out });
    animate(rays, [{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 50_000, delay: 1660, iterations: Infinity });
    burst(sparks, 1720, spread(32, 160, 310));
    shine(holder, 1880);
    const rise = [info, actions].map((el, i) => animate(el, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: 1960 + i * 110, easing: out }));
    // Buttons that cannot be seen yet must not be pressed.
    actions.inert = true;
    rise[1].finished.then(() => { if (!dialog.open) return; actions.inert = false; fan.remove(); ready(); }, () => {});

    async function again(): Promise<void> {
      if (busy) return;
      busy = true;
      const next = draw();
      const cover = load(next);
      await Promise.all([cover.ready, prepare(...SOUNDS)]);
      if (!dialog.open) return;
      sfx.fade(); // whatever still rings from the last card
      if (calm()) sfx.play('card');
      else sfx.play(REROLLS[rerolls++ % REROLLS.length], { rate: 0.97 + Math.random() * 0.06, gain: 0.85 + Math.random() * 0.15 });
      game = next;
      const old = holder;
      holder = face(game, cover.img);
      old.setAttribute('aria-hidden', 'true');
      slot.append(holder);
      const done = () => { old.remove(); sparks.replaceChildren(); busy = false; announce(); };
      if (calm()) {
        info.replaceChildren(...about(game));
        done();
        animate(holder, [{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
        return;
      }
      // The old card is swept off; the next comes in from the other side and turns to us.
      animate(old, [{ transform: 'none', opacity: 1 }, { transform: 'translateX(-24px) rotate(-3deg)', opacity: 1, offset: 0.2 }, { transform: 'translateX(-115%) rotate(-18deg) scale(0.72)', opacity: 0 }], { duration: 440, easing: 'cubic-bezier(0.45, 0, 0.8, 0.5)' });
      const coming = animate(holder, [{ transform: 'translateX(115%) rotate(18deg) scale(0.72)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'translateX(-10px) rotate(-2deg) scale(1.04)', offset: 0.75 }, { transform: 'none', opacity: 1 }], { duration: 660, delay: 110, easing: out });
      animate(holder.firstElementChild!, [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: 0.28 }, { transform: 'rotateY(0deg)' }], { duration: 660, delay: 110, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' });
      shine(holder, 640);
      burst(sparks, 540, spread(16, 150, 250));
      animate(info, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(8px)' }], { duration: 160 }).finished.then(() => {
        info.replaceChildren(...about(game));
        animate(info, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 240, easing: out });
      }, () => {});
      coming.finished.then(done, () => {});
    }
  }
}
