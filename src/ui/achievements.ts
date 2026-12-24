// The achievements tab: how far the collection has got, then every medal, by the site's four sections.
import { api, type Achievement, type Rarity } from '../api.ts';
import { amount, CATEGORIES, conditionOf, ICONS, nameOf, themeOf, type Category } from '../achievements.ts';
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { dayOf, lang, t } from '../i18n.ts';
import { cached, go, ui } from '../store.ts';
import { button } from './bits.ts';
import { medal } from './medal.ts';

export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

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
      h('div', { class: 'ach-bar', 'aria-hidden': 'true' }, !a.earned && h('span', { style: `transform: scaleX(${part.toFixed(4)})` }))));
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

export function achievementsView(): HTMLElement {
  const list = cached<Achievement[]>('achievements', api.achievements);
  const page = (...body: (Node | false)[]) => h('div', { class: 'page', 'data-scroll': 'achievements' }, h('div', { class: 'page-col ach-page' }, ...body));
  if (list === undefined) return page(h('div', { class: 'skeleton mid' }), h('div', { class: 'skeleton tall' }));
  if (list === 'error') return page(h('p', { class: 'hint' }, t('load.error')), button('ach-retry', t('load.retry'), () => go({}), { icon: icons.refresh }));
  const currency = ui.state!.achievements.currency;
  const shown = list.filter(a => (!ui.achRarity || a.rarity === ui.achRarity) && (ui.achShow === 'all' || a.earned === (ui.achShow === 'earned')));
  const section = (category: Category) => {
    const themes: readonly string[] = CATEGORIES[category];
    const mine = list.filter(a => themes.includes(themeOf(a.id)));
    const visible = shown.filter(a => themes.includes(themeOf(a.id)));
    return visible.length > 0 && h('section', { class: 'ach-section', 'data-k': `ach-section-${category}` },
      h('h2', {}, t(`ach.cat.${category}`), h('span', { class: 'num' }, t('ach.of', { value: mine.filter(a => a.earned).length, need: mine.length }))),
      h('ul', { class: 'ach-grid' }, ...visible.map(a => card(a, currency))));
  };
  return page(
    head(list),
    ...(Object.keys(CATEGORIES) as Category[]).map(section),
    !shown.length && h('p', { class: 'ach-none', 'data-k': 'ach-none' }, t('ach.none')));
}
