import { api, type GameView } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { duration, lang, t } from '../i18n.ts';
import { go, run, ui, type Filter, type Sort } from '../store.ts';
import { button, cover } from './bits.ts';
import { addGameDialog } from './dialogs.ts';

const FILTERS: Filter[] = ['all', 'ready', 'PLAYING', 'PLANS', 'DONE', 'DROPPED'];
const match: Record<Filter, (g: GameView) => boolean> = {
  all: () => true, ready: g => !!g.launch?.exists,
  PLAYING: g => g.status === 'PLAYING', PLANS: g => g.status === 'PLANS', DONE: g => g.status === 'DONE', DROPPED: g => g.status === 'DROPPED',
};
const compare: Record<Sort, (a: GameView, b: GameView) => number> = {
  last: (a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0),
  hours: (a, b) => b.hours - a.hours,
  title: (a, b) => a.title.localeCompare(b.title, lang),
};

export function found(): GameView[] {
  const q = ui.query.trim().toLocaleLowerCase();
  return ui.state!.games.filter(g => match[ui.filter](g) && g.title.toLocaleLowerCase().includes(q)).sort(compare[ui.sort]);
}

export function libraryView(): HTMLElement {
  const games = ui.state!.games;
  const list = found();
  const label = (f: Filter) => (f === 'all' || f === 'ready' ? t(`filter.${f}`) : t(`status.${f}`));
  return h('div', { class: 'library' },
    h('div', { class: 'toolbar' },
      h('h1', { class: 'sr' }, t('nav.library')),
      h('div', { class: 'filters', role: 'group', 'aria-label': t('lib.filter') }, ...FILTERS.map(f => h('button', {
        type: 'button', class: 'filter', 'data-k': `filter-${f}`, 'aria-pressed': String(ui.filter === f), onclick: () => go({ filter: f }),
      }, h('span', {}, label(f)), h('span', { class: 'count' }, games.filter(match[f]).length)))),
      h('label', { class: 'sort' },
        h('span', {}, t('lib.sort')),
        h('select', { 'data-k': 'sort', onchange: (e: Event) => go({ sort: (e.target as HTMLSelectElement).value as Sort }) },
          ...(['last', 'hours', 'title'] as Sort[]).map(s => h('option', { value: s, selected: ui.sort === s }, t(`sort.${s}`))))),
      button('add', t('lib.add'), () => addGameDialog(), { cls: 'primary', icon: icons.plus })),
    list.length
      ? h('ul', { class: 'grid', 'data-scroll': 'grid' }, ...list.map(card))
      : h('div', { class: 'none' }, h('p', {}, t('lib.none')),
        button('reset', t('lib.reset'), () => { ui.query = ''; document.querySelector<HTMLInputElement>('.search input')!.value = ''; go({ filter: 'all' }); })));
}

function card(g: GameView): HTMLElement {
  const busy = !!ui.state!.timer;
  return h('li', { class: 'card' },
    h('button', { type: 'button', class: 'card-open', 'data-k': `card-${g.id}`, title: g.title, onclick: () => go({ view: 'play', selected: g.id }) },
      cover(g),
      h('span', { class: 'card-title' }, g.title),
      h('span', { class: 'card-meta' },
        h('span', {}, duration(g.hours)),
        ui.state!.timer?.gameId === g.id
          ? h('span', { class: 'live' }, icon(icons.timer), t('key.running'))
          : h('span', { class: `s-${g.status}` }, t(`status.${g.status}`)))),
    g.launch?.exists && h('button', {
      type: 'button', class: 'card-play', 'data-k': `card-play-${g.id}`, 'aria-label': t('lib.playCard', { title: g.title }), disabled: busy,
      onclick: () => { go({ view: 'play', selected: g.id }); void run(api.play(g.id)); },
    }, icon(icons.play)));
}
