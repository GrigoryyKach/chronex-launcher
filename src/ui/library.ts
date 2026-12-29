import { api, type GameView } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { match, narrow, platformsOf, yearsOf, type Price } from '../filters.ts';
import { duration, lang, t } from '../i18n.ts';
import { pageSlots, ROWS } from '../pages.ts';
import { gameOf, go, openGame, run, ui, type Filter, type Sort } from '../store.ts';
import { button, cover, select, statusClass, statusText } from './bits.ts';
import { addGameDialog } from './dialogs.ts';
import { narrow as tight } from './narrow.ts';
import { libSwitch } from './releases.ts';
import { emptyView } from './empty.ts';
import { gameMenu } from './menus.ts';

const FILTERS: Filter[] = ['all', 'ready', 'PLAYING', 'PLANS', 'DONE', 'DROPPED'];
// Each in its usual direction: newest, most hours, A to Z. "Reversed" turns it round.
const compare: Record<Sort, (a: GameView, b: GameView) => number> = {
  last: (a, b) => b.lastPlayedAt! - a.lastPlayedAt! || a.title.localeCompare(b.title, lang), // a past year has many equal dates
  hours: (a, b) => b.hours - a.hours,
  title: (a, b) => a.title.localeCompare(b.title, lang),
};

/** Games never launched stay at the end whichever way the dates run. */
function order(a: GameView, b: GameView): number {
  if (ui.sort === 'last' && !(a.lastPlayedAt && b.lastPlayedAt)) return Number(!a.lastPlayedAt) - Number(!b.lastPlayedAt);
  return (ui.reversed ? -1 : 1) * compare[ui.sort](a, b);
}

const NO_NARROWING = { platforms: [], price: '' as Price, platinum: false, year: null };
/** The library as the year, platform, price and platinum filters have it; a card shows the status it is listed under. */
const narrowed = () => narrow(ui.state!.games, ui);

export function found(games = narrowed()): GameView[] {
  const q = ui.query.trim().toLocaleLowerCase();
  return games.filter(g => match[ui.filter](g) && g.title.toLocaleLowerCase().includes(q)).sort(order);
}

export function libraryView(): HTMLElement {
  const games = ui.state!.games;
  // With no games the switch is still there: the releases are how the first one may come.
  if (!games.length) {
    return h('div', { class: 'library' },
      h('div', { class: 'toolbar' }, h('div', { class: 'tabs-row' }, h('div', { class: 'filters' }),
        h('div', { class: 'tabs-end' }, libSwitch(), !tight.matches && h('span', { class: 'year-room', 'aria-hidden': 'true' })))),
      emptyView());
  }
  const scoped = narrowed();
  const list = found(scoped);
  // `ui.first` is the game that keeps its place when the width, and with it the page size, changes.
  const size = ROWS * ui.columns;
  const pages = Math.ceil(list.length / size);
  const page = Math.max(0, Math.min(pages - 1, Math.floor(ui.first / size)));
  const label = (f: Filter) => (f === 'all' || f === 'ready' ? t(`filter.${f}`) : t(`status.${f}`));
  return h('div', { class: 'library' },
    h('div', { class: 'toolbar' },
      h('h1', { class: 'sr' }, t('nav.library')),
      // the counts keep the width of the whole library's, so choosing a filter moves nothing
      h('div', { class: 'tabs-row' }, h('div', { class: 'filters', role: 'group', 'aria-label': t('lib.filter'), style: `--digits: ${String(games.length).length}ch` }, ...FILTERS.map(f => h('button', {
        type: 'button', class: 'filter', 'data-k': `filter-${f}`, 'data-st': f === 'all' || f === 'ready' ? undefined : f, 'aria-pressed': String(ui.filter === f), onclick: () => go({ filter: f }),
      }, h('span', {}, label(f), h('span', { class: 'count' }, scoped.filter(match[f]).length))))), h('div', { class: 'tabs-end' }, libSwitch(), !tight.matches && yearFilter(games))),
      // a narrow window has no room beside the statuses: the year starts the second line
      tight.matches && yearFilter(games),
      narrowing(games),
      // sorting and "Add" wrap as one, so neither is left alone on a line
      h('div', { class: 'tools' }, h('div', { class: 'sorting' },
        h('label', { class: 'sort' },
          h('span', {}, t('lib.sort')),
          select({ 'data-k': 'sort', onchange: (e: Event) => go({ sort: (e.target as HTMLSelectElement).value as Sort, reversed: false }) },
            ...(['last', 'hours', 'title'] as Sort[]).map(s => h('option', { value: s, selected: ui.sort === s }, t(`sort.${s}`))))),
        direction()),
      button('add', t('lib.add'), () => addGameDialog(), { cls: 'primary', icon: icons.plus }))),
    h('div', { class: 'library-scroll', 'data-scroll': 'grid' },
      list.length
        ? h('ul', { class: 'grid' }, ...list.slice(page * size, (page + 1) * size).map(card))
        : h('div', { class: 'none' }, h('p', {}, t('lib.none')),
          button('reset', t('lib.reset'), () => go({ query: '', filter: 'all', ...NO_NARROWING })))),
    pages > 1 && pager(page, pages, size, list.length));
}

/** All years, or one of those the library has. */
export function yearFilter(games: GameView[]): HTMLElement {
  const all = yearsOf(games);
  // A year chosen before it left the library can still be unchosen.
  const years = ui.year && !all.includes(ui.year) ? [ui.year, ...all] : all;
  return select({ 'data-k': 'year', 'aria-label': t('lib.year'), class: ui.year ? 'on' : '', onchange: (e: Event) => go({ year: Number((e.target as HTMLSelectElement).value) || null }) },
    h('option', { value: '', selected: !ui.year }, t('year.all')),
    ...years.map(y => h('option', { value: y, selected: ui.year === y }, y)));
}

/** Platforms (several, any of them), price, platinum. */
function narrowing(games: GameView[]): HTMLElement {
  const all = platformsOf(games);
  // A platform chosen before it left the library can still be unchosen.
  const names = [...all, ...ui.platforms.filter(p => !all.includes(p))];
  const chosen = names.filter(p => ui.platforms.includes(p));
  const summary = !chosen.length ? t('lib.platforms') : chosen.length < 3 ? chosen.join(', ') : `${chosen[0]} +${chosen.length - 1}`;
  const flip = (p: string) => go({ platforms: ui.platforms.includes(p) ? ui.platforms.filter(x => x !== p) : [...ui.platforms, p] });
  return h('div', { class: 'narrowing', role: 'group', 'aria-label': t('lib.filter') },
    h('div', { class: 'platforms-filter' },
      h('button', {
        type: 'button', class: `filter drop ${chosen.length ? 'on' : ''}`, 'data-k': 'platforms', title: chosen.join(', ') || undefined,
        'aria-expanded': String(ui.platformsOpen), 'aria-haspopup': 'true', onclick: () => go({ platformsOpen: !ui.platformsOpen }),
      }, h('span', {}, summary), icon(icons.chevron)),
      ui.platformsOpen && h('div', { class: 'platforms-panel', role: 'group', 'aria-label': t('lib.platforms') },
        h('div', { class: 'platform-grid' }, ...names.map(p => h('button', {
          type: 'button', class: 'tile', 'data-k': `on-${p}`, title: p, 'aria-pressed': String(ui.platforms.includes(p)), onclick: () => flip(p),
        }, h('span', { class: 'name' }, p), h('span', { class: 'count' }, narrow(games, { ...ui, platforms: [p] }).length)))),
        button('platforms-clear', t('lib.clear'), () => go({ platforms: [] }), { cls: 'ghost', disabled: !chosen.length }))),
    select({ 'data-k': 'price', 'aria-label': t('lib.price'), class: ui.price ? 'on' : '', onchange: (e: Event) => go({ price: (e.target as HTMLSelectElement).value as Price }) },
      ...(['', 'free', 'paid'] as const).map(p => h('option', { value: p, selected: ui.price === p }, t(p === 'free' ? 'price.freeOnes' : `price.${p || 'all'}`)))),
    h('button', { type: 'button', class: 'filter platinum-filter', 'data-k': 'platinum', 'aria-pressed': String(ui.platinum), onclick: () => go({ platinum: !ui.platinum }) },
      icon(icons.trophy), h('span', {}, t('platinum'))),
    // always there, unseen while there is nothing to reset: its place is kept
    button('clear-filters', t('lib.clearAll'), () => go({ ...NO_NARROWING }), { cls: 'link', disabled: !ui.platforms.length && !ui.price && !ui.platinum && !ui.year }));
}

// The panel closes on a press outside it and on Escape; choosing in it keeps it open.
addEventListener('pointerdown', e => {
  if (ui.platformsOpen && !(e.target as Element).closest?.('.platforms-filter')) go({ platformsOpen: false });
}, true);
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !ui.platformsOpen || document.querySelector('dialog')) return;
  e.preventDefault();
  go({ platformsOpen: false });
  document.querySelector<HTMLElement>('[data-k="platforms"]')?.focus();
});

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
  return h('li', { class: 'card', oncontextmenu: gameMenu(gameOf(g.id)!) },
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
