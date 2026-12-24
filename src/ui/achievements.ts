// The achievements tab: how far the collection has got, then every medal, by the site's four sections.
import { api, type Achievement, type Rarity } from '../api.ts';
import { amount, CATEGORIES, conditionOf, ICONS, nameOf, themeOf, type Category } from '../achievements.ts';
import { closest, percentOf, shareOf } from '../closest.ts';
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { dayOf, lang, t } from '../i18n.ts';
import { cached, go, ui } from '../store.ts';
import { button } from './bits.ts';
import { calm } from './fx.ts';
import { medal } from './medal.ts';

export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

/** The light that slides over a card under the pointer; unseen until then. */
const glare = () => h('span', { class: 'ach-glare', 'aria-hidden': 'true' }, h('i'));

/** One of the achievements nearest to being earned, small enough to stand five in a row. */
function nearCard(a: Achievement, currency: string): HTMLElement {
  const value = t('ach.of', { value: amount(a.id, a.value, lang, currency), need: amount(a.id, a.need, lang, currency) });
  const percent = new Intl.NumberFormat(lang, { style: 'percent' }).format(percentOf(a) / 100);
  const name = nameOf(a.id, lang), how = conditionOf(a.id, a.need, lang, currency);
  return h('li', { class: `ach-near r-${a.rarity}`, 'data-k': `ach-near-${a.id}` },
    medal(a.rarity, icons[ICONS[themeOf(a.id)]], true),
    h('h3', { title: name }, name),
    h('p', { class: 'ach-how', title: how }, how),
    h('div', { class: 'ach-bar', 'aria-hidden': 'true' }, h('span', { style: `transform: scaleX(${shareOf(a).toFixed(4)})` })),
    h('p', { class: 'ach-when num' }, h('span', {}, value), h('b', {}, percent)),
    glare());
}

function card(a: Achievement, currency: string): HTMLElement {
  const part = a.earned ? 1 : Math.max(0, Math.min(1, a.value / a.need));
  const progress = t('ach.of', { value: amount(a.id, a.value, lang, currency), need: amount(a.id, a.need, lang, currency) });
  const fresh = ui.achNew.includes(a.id);
  return h('li', { class: `ach r-${a.rarity} ${a.earned ? 'earned' : 'locked'} ${ui.achFlash === a.id ? 'flash' : ''}`, 'data-k': `ach-${a.id}` },
    // Title, condition and the foot are rows of the grid itself, so they line up across a row of cards.
    medal(a.rarity, icons[ICONS[themeOf(a.id)]], !a.earned),
    h('h3', {}, nameOf(a.id, lang)),
    h('p', { class: 'ach-how' }, conditionOf(a.id, a.need, lang, currency)),
    // The same three lines on every card: rarity, date or progress, the bar (its room is kept when earned).
    h('div', { class: 'ach-foot' },
      h('p', {}, h('span', { class: 'ach-rarity' }, t(`rarity.${a.rarity}`)), fresh && h('span', { class: 'ach-new' }, t('ach.new'))),
      a.earned
        ? h('p', { class: 'ach-when' }, a.at === undefined ? t('ach.earned') : t('ach.earnedOn', { date: dayOf(a.at) }))
        : h('p', { class: 'ach-when num' }, progress),
      h('div', { class: 'ach-bar', 'aria-hidden': 'true' }, !a.earned && h('span', { style: `transform: scaleX(${part.toFixed(4)})` }))),
    glare());
}

function head(list: Achievement[]): HTMLElement {
  const earned = list.filter(a => a.earned);
  const chip = (r: Rarity) => {
    const all = list.filter(a => a.rarity === r), got = all.filter(a => a.earned).length;
    return h('button', {
      type: 'button', class: `ach-chip r-${r}`, 'data-k': `ach-rarity-${r}`, 'aria-pressed': String(ui.achRarity === r),
      onclick: () => go({ achRarity: ui.achRarity === r ? '' : r }),
    },
    medal(r, icons.trophy, !got),
    h('span', { class: 'ach-chip-text' },
      h('span', { class: 'ach-chip-name' }, t(`rarities.${r}`)),
      h('span', { class: 'ach-chip-count num' }, t('ach.of', { value: got, need: all.length }))));
  };
  const show = (k: typeof ui.achShow) => h('button', {
    type: 'button', class: 'filter', 'data-k': `ach-show-${k}`, 'aria-pressed': String(ui.achShow === k), onclick: () => go({ achShow: k }),
  }, t(`ach.show.${k}`));
  return h('header', { class: 'ach-head' },
    h('div', { class: 'ach-total' },
      h('h1', {}, t('nav.achievements')),
      h('p', { class: 'ach-score' }, h('strong', { class: 'num' }, String(earned.length)), h('span', { class: 'num' }, ` / ${list.length}`)),
      h('div', { class: 'ach-meter', role: 'progressbar', 'aria-label': t('ach.total'), 'aria-valuemin': '0', 'aria-valuemax': String(list.length), 'aria-valuenow': String(earned.length) },
        // one stretch per rarity, so the bar says what the collection is made of
        ...RARITIES.map(r => h('span', { class: `r-${r}`, style: `flex-grow: ${earned.filter(a => a.rarity === r).length}` })),
        h('span', { class: 'rest', style: `flex-grow: ${list.length - earned.length}` })),
      h('div', { class: 'filters', role: 'group', 'aria-label': t('ach.show') }, show('all'), show('earned'), show('locked'))),
    h('div', { class: 'ach-chips', role: 'group', 'aria-label': t('ach.byRarity') }, ...RARITIES.map(chip)));
}

/*
 * The cards answer the pointer: the one under it comes closer and leans after it, its medal further still.
 * The motion lives in Web Animations, not in attributes, so a redraw of the page does not disturb it.
 */
interface Tilt {
  card: HTMLElement;
  box: { x: number; y: number; w: number; h: number }; // taken once, on the way in: the card must not flee the pointer
  now: [number, number, number]; // pointer across and down (-1..1), lift (0..1)
  to: [number, number, number];
  parts: Animation[]; // card, medal, glare
}
const moving = new Map<HTMLElement, Tilt>();
let held: Tilt | null = null;
let frame = 0, before = 0;

function enter(card: HTMLElement): Tilt {
  let s = moving.get(card);
  if (!s) {
    // on its way back it is still in `moving`; a new one is measured at rest
    const r = card.getBoundingClientRect();
    const run = (el: Element) => el.animate([{}, {}], { duration: 1, fill: 'forwards' });
    s = {
      card, now: [0, 0, 0], to: [0, 0, 0],
      box: { x: r.left, y: r.top, w: r.width, h: r.height },
      parts: [run(card), run(card.querySelector('.medal')!), run(card.querySelector('.ach-glare > i')!)],
    };
  }
  // the latest is the last to be dropped from the trail
  moving.delete(card);
  moving.set(card, s);
  return s;
}

function drop(s: Tilt): void {
  s.parts.forEach(a => a.cancel());
  moving.delete(s.card);
}

function paint(s: Tilt): void {
  const [x, y, lift] = s.now;
  const set = (i: number, frame: Keyframe) => (s.parts[i].effect as KeyframeEffect).setKeyframes([frame, frame]);
  set(0, { transform: `perspective(800px) rotateX(${(-y * 6 * lift).toFixed(2)}deg) rotateY(${(x * 6 * lift).toFixed(2)}deg) scale(${(1 + 0.03 * lift).toFixed(4)})` });
  // `translate` and `scale` add to the turn the two highest rarities already make under the pointer.
  set(1, { translate: `${(x * 7 * lift).toFixed(2)}px ${(y * 7 * lift).toFixed(2)}px`, scale: String(1 + 0.08 * lift) });
  set(2, { transform: `translate(${(((x + 1) / 2) * s.box.w).toFixed(1)}px, ${(((y + 1) / 2) * s.box.h).toFixed(1)}px)`, opacity: lift.toFixed(3) });
}

function step(at: number): void {
  const k = 1 - Math.exp(-Math.min(64, Math.max(0, at - before)) / 55);
  before = at;
  let busy = false;
  for (const s of moving.values()) {
    let far = 0;
    s.now = s.now.map((v, i) => { const next = v + (s.to[i] - v) * k; far += Math.abs(s.to[i] - next); return next; }) as Tilt['now'];
    if (far < 0.008) s.now = [...s.to];
    else busy = true;
    if (s !== held && (!s.now[2] || !s.card.isConnected)) drop(s);
    else paint(s);
  }
  frame = busy ? requestAnimationFrame(step) : 0;
}

function wake(): void {
  if (!frame) { before = performance.now(); frame = requestAnimationFrame(step); }
}

function rest(): void {
  if (!held) return;
  held.to = [0, 0, 0];
  held = null;
  // A sweep of the mouse leaves a short trail: only the last few are still going home, the rest are there.
  [...moving.values()].slice(0, -3).forEach(drop);
  wake();
}

/** One set of listeners for the whole page. They are properties, so a redraw keeps them. */
const tilt = {
  onpointermove: (e: PointerEvent) => {
    if (calm() || e.pointerType === 'touch') return;
    const inside = (b: Tilt['box']) => e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h;
    if (!held || !held.card.isConnected || !inside(held.box)) {
      const card = (e.target as Element).closest<HTMLElement>('.ach, .ach-near');
      if (held?.card !== card) rest();
      if (!card) return;
      held = enter(card);
    }
    const { box } = held;
    const unit = (v: number) => Math.max(-1, Math.min(1, v * 2 - 1));
    held.to = [unit((e.clientX - box.x) / box.w), unit((e.clientY - box.y) / box.h), 1];
    wake();
  },
  onpointerleave: rest,
  onscroll: rest, // the card has moved from under the box taken for it
};

export function achievementsView(): HTMLElement {
  const list = cached<Achievement[]>('achievements', api.achievements);
  const page = (...body: (Node | false)[]) => h('div', { class: 'page', 'data-scroll': 'achievements', ...tilt }, h('div', { class: 'page-col ach-page' }, ...body));
  if (list === undefined) return page(h('div', { class: 'skeleton mid' }), h('div', { class: 'skeleton tall' }));
  if (list === 'error') return page(h('p', { class: 'hint' }, t('load.error')), button('ach-retry', t('load.retry'), () => go({}), { icon: icons.refresh }));
  const currency = ui.state!.currency;
  const shown = list.filter(a => (!ui.achRarity || a.rarity === ui.achRarity) && (ui.achShow === 'all' || a.earned === (ui.achShow === 'earned')));
  const section = (category: Category) => {
    const themes: readonly string[] = CATEGORIES[category];
    const mine = list.filter(a => themes.includes(themeOf(a.id)));
    const visible = shown.filter(a => themes.includes(themeOf(a.id)));
    return visible.length > 0 && h('section', { class: 'ach-section', 'data-k': `ach-section-${category}` },
      h('h2', {}, t(`ach.cat.${category}`), h('span', { class: 'num' }, t('ach.of', { value: mine.filter(a => a.earned).length, need: mine.length }))),
      h('ul', { class: 'ach-grid' }, ...visible.map(a => card(a, currency))));
  };
  const near = closest(list);
  return page(
    near.length > 0 && h('section', { class: 'ach-closest', 'data-k': 'ach-closest' },
      h('h2', {}, t('ach.near')), h('ul', { class: 'ach-nears' }, ...near.map(a => nearCard(a, currency)))),
    head(list),
    ...(Object.keys(CATEGORIES) as Category[]).map(section),
    !shown.length && h('p', { class: 'ach-none', 'data-k': 'ach-none' }, t('ach.none')));
}
