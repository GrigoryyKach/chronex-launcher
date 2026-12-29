// The phone's library: the window's own filtering and order (ui/library.ts `found`), covers that load on as
// they are scrolled to, and the other filters in a sheet from below.
import type { GameView } from '../api.ts';
import { h, icon, morph } from '../dom.ts';
import { match, narrow, platformsOf, type Price } from '../filters.ts';
import { duration, t } from '../i18n.ts';
import { icons } from '../icons.ts';
import { gameOf, go, live, openGame, ui, type Filter, type Sort } from '../store.ts';
import { button, cover, select, statusClass, statusText } from '../ui/bits.ts';
import { addGameDialog, open } from '../ui/dialogs.ts';
import { found, yearFilter } from '../ui/library.ts';
import { gameMenu } from '../ui/menus.ts';
import { libSwitch } from '../ui/releases.ts';
import { emptyScreen } from './empty.ts';
import { p } from './i18n.ts';
import { phoneIcons } from './icons.ts';
import { rollButton } from './roll.ts';

// No "Ready to launch": nothing is launched from a phone.
const STATUSES: Filter[] = ['all', 'PLAYING', 'PLANS', 'DONE', 'DROPPED'];
const STEP = 60, MORE = 12;
let limit = STEP, shownFor = '';
let shown: GameView[] = [];

const narrowings = () => ui.platforms.length + Number(!!ui.price) + Number(ui.platinum) + Number(!!ui.year);
const reset = () => go({ platforms: [], price: '', platinum: false, year: null });

function card(g: GameView): HTMLElement {
  return h('li', { class: 'card', 'data-k': `li-${g.id}`, oncontextmenu: gameMenu(gameOf(g.id)!) },
    h('button', { type: 'button', class: 'card-open', 'data-k': `card-${g.id}`, onclick: () => openGame(g.id) },
      cover(g),
      h('span', { class: 'card-title' }, g.title),
      h('span', { class: 'card-meta' },
        h('span', { class: 'num' }, duration(g.hours)),
        ui.state!.timer?.gameId === g.id
          ? h('span', { class: 'live' }, icon(icons.timer))
          : h('span', { class: statusClass(g) }, statusText(g)))));
}

function scrolled(e: Event): void {
  const box = e.currentTarget as HTMLElement;
  if (limit >= shown.length || box.scrollTop + box.clientHeight <= box.scrollHeight - 1200) return;
  box.querySelector('.ph-grid')?.append(...shown.slice(limit, limit += MORE).map(card));
}

/** The first line of both halves of the library: the switch, the dice and "Add". */
export function libTitle(heading: string): HTMLElement {
  const any = ui.state!.games.length > 0;
  return h('div', { class: 'ph-title' },
    h('h1', { class: 'sr' }, heading),
    libSwitch(),
    any && rollButton(),
    any && button('add', t('lib.add'), () => addGameDialog(false), { cls: 'primary', icon: icons.plus }));
}

export function libraryScreen(): HTMLElement {
  const games = ui.state!.games;
  if (!games.length) return h('div', { class: 'ph-screen' }, h('header', { class: 'ph-bar ph-lib-head' }, libTitle(t('nav.library'))), emptyScreen());
  const scoped = narrow(games, ui);
  const list = found(scoped);
  shown = list;
  // Another filter, order or search starts from the top with the first screenfuls.
  const key = JSON.stringify([ui.filter, ui.platforms, ui.price, ui.platinum, ui.year, ui.sort, ui.reversed, ui.query]);
  if (key !== shownFor) {
    shownFor = key;
    limit = STEP;
    queueMicrotask(() => document.querySelector('.ph-lib-scroll')?.scrollTo({ top: 0 }));
  }
  const n = narrowings();
  const label = (f: Filter) => (f === 'all' ? t('filter.all') : t(`status.${f as 'PLANS'}`));
  const down = (ui.sort === 'title') === ui.reversed;
  return h('div', { class: 'ph-screen' },
    h('header', { class: 'ph-bar ph-lib-head' },
      libTitle(t('nav.library')),
      h('div', { class: 'ph-find' },
        h('label', { class: 'search' }, icon(icons.search), h('input', {
          type: 'search', 'data-k': 'search', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', value: ui.query,
          placeholder: t('search.label'), 'aria-label': t('search.label'),
          oninput: (e: Event) => go({ query: (e.target as HTMLInputElement).value }),
          onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); },
        })),
        h('button', { type: 'button', class: `btn ph-filters ${n ? 'on' : ''}`, 'data-k': 'filters', 'aria-label': n ? p('filtersOn', { n }) : p('filters'), 'aria-haspopup': 'dialog', onclick: filterSheet },
          icon(phoneIcons.sliders), n > 0 && h('span', { class: 'ph-badge num', 'aria-hidden': 'true' }, n))),
      h('div', { class: 'ph-chips', role: 'group', 'aria-label': t('lib.filter') }, ...STATUSES.map(f => h('button', {
        type: 'button', class: 'filter', 'data-k': `filter-${f}`, 'data-st': f === 'all' || f === 'ready' ? undefined : f, 'aria-pressed': String(ui.filter === f), onclick: () => go({ filter: f }),
      }, label(f), h('span', { class: 'count num' }, scoped.filter(match[f]).length))))),
    h('div', { class: 'ph-scroll ph-lib-scroll', 'data-scroll': 'ph-grid', onscroll: scrolled },
      h('div', { class: 'ph-order' },
        h('span', { class: 'muted num', role: 'status' }, p('found', { n: list.length })),
        h('div', { class: 'sorting' },
          select({ 'data-k': 'sort', 'aria-label': t('lib.sort'), onchange: (e: Event) => go({ sort: (e.target as HTMLSelectElement).value as Sort, reversed: false }) },
            ...(['last', 'hours', 'title'] as Sort[]).map(s => h('option', { value: s, selected: ui.sort === s }, t(`sort.${s}`)))),
          button('sort-dir', t(`dir.${ui.sort}.${ui.reversed ? 'back' : 'usual'}`), () => go({ reversed: !ui.reversed }), { cls: 'ghost', icon: down ? icons.descending : icons.ascending, iconOnly: true }))),
      list.length
        ? h('ul', { class: 'ph-grid' }, ...list.slice(0, limit).map(card))
        : h('div', { class: 'none' }, h('p', {}, t('lib.none')),
          button('reset', t('lib.reset'), () => go({ query: '', filter: 'all', platforms: [], price: '', platinum: false, year: null })))));
}

/** Platforms (several, any of them), price, platinum: what is chosen shows at once, behind the sheet. */
function filterSheet(): void {
  const body = h('div', { class: 'sheet-body' });
  const done = button('sheet-done', '', () => dialog.close(), { cls: 'primary big' });
  const clear = button('sheet-reset', p('reset'), reset, { cls: 'big' });
  const draw = () => {
    const games = ui.state!.games;
    const all = platformsOf(games);
    // A platform chosen before it left the library can still be unchosen.
    const names = [...all, ...ui.platforms.filter(x => !all.includes(x))];
    const flip = (name: string) => go({ platforms: ui.platforms.includes(name) ? ui.platforms.filter(x => x !== name) : [...ui.platforms, name] });
    morph(body, h('div', {},
      h('h3', {}, t('lib.year')),
      yearFilter(games),
      h('h3', {}, t('lib.platforms')),
      h('div', { class: 'platform-grid', role: 'group', 'aria-label': t('lib.platforms') }, ...names.map(name => h('button', {
        type: 'button', class: 'tile', 'data-k': `on-${name}`, 'aria-pressed': String(ui.platforms.includes(name)), onclick: () => flip(name),
      }, h('span', {}, name), h('span', { class: 'count num' }, narrow(games, { ...ui, platforms: [name] }).length)))),
      h('h3', {}, t('lib.price')),
      h('div', { class: 'segmented three', role: 'group', 'aria-label': t('lib.price') }, ...(['', 'free', 'paid'] as Price[]).map(v => h('button', {
        type: 'button', class: 'seg', 'data-k': `price-${v || 'all'}`, 'aria-pressed': String(ui.price === v), onclick: () => go({ price: v }),
      }, v === '' ? p('anyPrice') : t(v === 'free' ? 'price.freeOnes' : 'price.paid')))),
      h('button', { type: 'button', class: 'tile ph-platinum', 'data-k': 'platinum', 'aria-pressed': String(ui.platinum), onclick: () => go({ platinum: !ui.platinum }) },
        h('span', {}, icon(icons.trophy), t('platinum')))));
    done.querySelector('span')!.textContent = p('showGames', { n: found().length });
    clear.disabled = !narrowings();
  };
  const dialog: HTMLDialogElement = open(p('filters'), body, h('div', { class: 'sheet-foot' }, clear, done));
  dialog.classList.add('sheet');
  dialog.addEventListener('click', e => { if (e.target === dialog && e.offsetY < 0) dialog.close(); });
  dialog.addEventListener('close', () => live.delete(draw));
  live.add(draw);
  draw();
}
