import { api, type GameView } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { duration, lang, t } from '../i18n.ts';
import { pageSlots, ROWS } from '../pages.ts';
import { go, openGame, run, ui, type Filter, type Sort } from '../store.ts';
import { button, cover, select, statusClass, statusText } from './bits.ts';
import { addGameDialog } from './dialogs.ts';
import { emptyView } from './empty.ts';
import { gameMenu } from './menus.ts';

const FILTERS: Filter[] = ['all', 'ready', 'PLAYING', 'PLANS', 'DONE', 'DROPPED'];
const match: Record<Filter, (g: GameView) => boolean> = {
  all: () => true, ready: g => !!g.launch?.exists,
  PLAYING: g => g.status === 'PLAYING' || g.replaying, PLANS: g => g.status === 'PLANS', DONE: g => g.status === 'DONE', DROPPED: g => g.status === 'DROPPED',
};
// Each in its usual direction: newest, most hours, A to Z. "Reversed" turns it round.
const compare: Record<Sort, (a: GameView, b: GameView) => number> = {
  last: (a, b) => b.lastPlayedAt! - a.lastPlayedAt!,
  hours: (a, b) => b.hours - a.hours,
  title: (a, b) => a.title.localeCompare(b.title, lang),
};

/** Games never launched stay at the end whichever way the dates run. */
function order(a: GameView, b: GameView): number {
  if (ui.sort === 'last' && !(a.lastPlayedAt && b.lastPlayedAt)) return Number(!a.lastPlayedAt) - Number(!b.lastPlayedAt);
  return (ui.reversed ? -1 : 1) * compare[ui.sort](a, b);
}

export function found(): GameView[] {
  const q = ui.query.trim().toLocaleLowerCase();
  return ui.state!.games.filter(g => match[ui.filter](g) && g.title.toLocaleLowerCase().includes(q)).sort(order);
}

export function libraryView(): HTMLElement {
  const games = ui.state!.games;
  if (!games.length) return emptyView();
  const list = found();
  // `ui.first` is the game that keeps its place when the width, and with it the page size, changes.
  const size = ROWS * ui.columns;
  const pages = Math.ceil(list.length / size);
  const page = Math.max(0, Math.min(pages - 1, Math.floor(ui.first / size)));
  const label = (f: Filter) => (f === 'all' || f === 'ready' ? t(`filter.${f}`) : t(`status.${f}`));
  return h('div', { class: 'library' },
    h('div', { class: 'toolbar' },
      h('h1', { class: 'sr' }, t('nav.library')),
      h('div', { class: 'filters', role: 'group', 'aria-label': t('lib.filter') }, ...FILTERS.map(f => h('button', {
        type: 'button', class: 'filter', 'data-k': `filter-${f}`, 'aria-pressed': String(ui.filter === f), onclick: () => go({ filter: f }),
      }, h('span', {}, label(f), h('span', { class: 'count' }, games.filter(match[f]).length))))),
      h('div', { class: 'sorting' },
        h('label', { class: 'sort' },
          h('span', {}, t('lib.sort')),
          select({ 'data-k': 'sort', onchange: (e: Event) => go({ sort: (e.target as HTMLSelectElement).value as Sort, reversed: false }) },
            ...(['last', 'hours', 'title'] as Sort[]).map(s => h('option', { value: s, selected: ui.sort === s }, t(`sort.${s}`))))),
        direction()),
      button('add', t('lib.add'), () => addGameDialog(), { cls: 'primary', icon: icons.plus })),
    h('div', { class: 'library-scroll', 'data-scroll': 'grid' },
      list.length
        ? h('ul', { class: 'grid' }, ...list.slice(page * size, (page + 1) * size).map(card))
        : h('div', { class: 'none' }, h('p', {}, t('lib.none')),
          button('reset', t('lib.reset'), () => go({ query: '', filter: 'all' })))),
    pages > 1 && pager(page, pages, size, list.length));
}

function pager(page: number, pages: number, size: number, total: number): HTMLElement {
  const to = (n: number) => {
    go({ first: n * size });
    document.querySelector('.library-scroll')!.scrollTop = 0;
  };
  return h('nav', { class: 'pager', 'aria-label': t('page.label') },
    h('div', { class: 'pages' },
      button('page-prev', t('page.prev'), () => to(page - 1), { cls: 'ghost', icon: icons.chevronLeft, disabled: page === 0 }),
      ...pageSlots(page + 1, pages).map((n, i) => n
        ? h('button', {
          type: 'button', class: 'page-n num', 'data-k': `page-${n}`, 'aria-current': n === page + 1 ? 'page' : undefined, onclick: () => to(n - 1),
        }, n)
        : h('span', { class: 'page-gap', 'data-k': `gap-${i}`, 'aria-hidden': 'true' }, '…')),
      button('page-next', t('page.next'), () => to(page + 1), { cls: 'ghost next', icon: icons.chevronRight, disabled: page === pages - 1 })),
    h('p', { class: 'page-range num', role: 'status' }, t('page.range', { from: page * size + 1, to: Math.min(total, (page + 1) * size), total })));
}

/** Says which way the list runs now; a press turns it round. */
function direction(): HTMLElement {
  const label = t(`dir.${ui.sort}.${ui.reversed ? 'back' : 'usual'}`);
  // Usual is descending for dates and hours, ascending for titles.
  const down = (ui.sort === 'title') === ui.reversed;
  return button('sort-dir', label, () => go({ reversed: !ui.reversed }), { cls: 'dir', icon: down ? icons.descending : icons.ascending, iconOnly: true });
}

function card(g: GameView): HTMLElement {
  const busy = !!ui.state!.timer;
  return h('li', { class: 'card', oncontextmenu: gameMenu(g) },
    h('button', { type: 'button', class: 'card-open', 'data-k': `card-${g.id}`, title: g.title, onclick: () => openGame(g.id) },
      cover(g),
      h('span', { class: 'card-title' }, g.title),
      h('span', { class: 'card-meta' },
        h('span', {}, duration(g.hours)),
        ui.state!.timer?.gameId === g.id
          ? h('span', { class: 'live' }, icon(icons.timer), t('key.running'))
          : h('span', { class: statusClass(g) }, statusText(g)))),
    g.launch?.exists && h('button', {
      type: 'button', class: 'card-play', 'data-k': `card-play-${g.id}`, 'aria-label': t('lib.playCard', { title: g.title }), disabled: busy,
      onclick: () => { openGame(g.id); void run(api.play(g.id)); },
    }, icon(icons.play)));
}
