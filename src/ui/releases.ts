// The coming releases: the same on the computer and the phone, each giving it its own frame (releasesView,
// phone/releases.ts). The list is asked for when the page is opened; the core keeps a copy and limits how often.
import { api, now, type GameView, type Release, type Releases } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { lang, t } from '../i18n.ts';
import { blocks, coverUrl, FAMILIES, inFamily, owned, type Family } from '../releases.ts';
import { errorText, go, openGame, render, toast, ui } from '../store.ts';
import { button, cover } from './bits.ts';
import { narrow } from './narrow.ts';
import { open } from './dialogs.ts';

function load(): void {
  ui.releasesAsked = true;
  void api.upcoming().then(
    list => { ui.releases = list; },
    e => { if (typeof ui.releases !== 'object') ui.releases = e === 'upcoming_network' ? 'offline' : 'none'; },
  ).then(render);
}

const list = (): Releases | undefined => (typeof ui.releases === 'object' ? ui.releases : undefined);

/** How far each half of the library was scrolled, for the way back through the switch. */
const places: Partial<Record<'library' | 'releases', number>> = {};

/** "My games | Releases": the same control, in the same place, on both halves of the library. */
export function libSwitch(): HTMLElement {
  const half = (view: 'library' | 'releases', label: string) => h('button', {
    type: 'button', class: 'seg', 'data-k': `lib-${view}`, 'aria-pressed': String(ui.view === view),
    onclick: () => {
      if (ui.view === view) return;
      const box = () => document.querySelector<HTMLElement>('main [data-scroll]');
      places[ui.view as 'library'] = box()?.scrollTop ?? 0;
      go({ view });
      const next = box();
      if (next) next.scrollTop = places[view] ?? 0;
    },
  }, label);
  return h('div', { class: 'segmented two lib-switch', role: 'group', 'aria-label': t('nav.library') }, half('library', t('lib.mine')), half('releases', t('nav.releases')));
}

/** A date of the file is a calendar day, not a moment: read and written in UTC, so no zone moves it. */
function written(date: string, options: Intl.DateTimeFormatOptions): string {
  const [y, m, d = 1] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(lang, { ...options, timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d));
}
const monthName = (month: string) => written(month, { month: 'long' });
const dayOrMonth = (date: string) => (date.length === 7 ? monthName(date) : written(date, { day: 'numeric', month: 'short' }));
const fullDate = (date: string) => written(date, date.length === 7 ? { month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' });
const capital = (text: string) => text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);

/** The year only where it is not this one. */
const heading = (month: string) => capital(month.slice(0, 4) === String(new Date(now()).getFullYear()) ? monthName(month) : `${monthName(month)} ${month.slice(0, 4)}`);

/** The cover as the library draws it: a lazy picture over the mark. */
const picture = (game: Release) => cover({ coverUrl: coverUrl(game), title: game.name } as GameView);

function add(game: Release): void {
  let busy = false;
  const error = h('p', { class: 'error', role: 'alert' });
  const yes = button('rel-yes', t('rel.yes'), async () => {
    if (busy) return;
    busy = yes.disabled = true;
    error.textContent = '';
    try {
      const id = await api.addGame(game.name, undefined, false, game.steamAppId, coverUrl(game));
      dialog.close();
      toast(t('rel.added', { title: game.name }), false, { label: t('rel.open'), run: () => openGame(id) });
    } catch (e) {
      busy = yes.disabled = false;
      if (dialog.open) error.textContent = errorText(e);
      else toast(errorText(e), true);
    }
  }, { cls: 'primary', icon: icons.plus });
  const dialog: HTMLDialogElement = open(t('rel.addTitle'),
    h('div', { class: 'rel-about' }, picture(game),
      h('h3', {}, game.name),
      h('p', { class: 'num' }, fullDate(game.date)),
      h('p', { class: 'rel-platforms' }, game.platforms.join(' · '))),
    error,
    h('div', { class: 'actions end' }, button('rel-no', t('rel.no'), () => dialog.close()), yes));
  dialog.classList.add('rel-dialog');
}

function card(game: Release): HTMLElement {
  const mine = owned(game, ui.state!.games);
  return h('li', { class: `card rel-card ${mine ? 'owned' : ''}` },
    h('button', { type: 'button', class: 'card-open', 'data-k': `rel-${game.id}`, onclick: () => (mine ? openGame(mine.id) : add(game)) },
      picture(game),
      h('span', { class: 'card-title', title: game.name }, game.name),
      h('span', { class: 'card-meta' }, h('span', { class: 'num' }, dayOrMonth(game.date)), h('span', {}, game.platforms.join(' · '))),
      mine && h('span', { class: 'rel-mine' }, icon(icons.check), h('span', {}, t('rel.inLibrary')))));
}

/** The platforms to choose from: only those the list has (and the chosen one, so it can be unchosen). */
export function familyFilter(box: 'filters' | 'ph-chips'): HTMLElement | null {
  const games = list()?.games;
  if (!games) return null;
  const present = FAMILIES.filter(f => f === ui.family || games.some(g => inFamily(g, f)));
  const one = (f: Family | '') => h('button', {
    type: 'button', class: 'filter', 'data-k': `rel-family-${f || 'all'}`, 'aria-pressed': String(ui.family === f), onclick: () => go({ family: f }),
  }, !f ? t('rel.all') : f === 'mobile' ? t('rel.mobile') : f);
  return h('div', { class: box, role: 'group', 'aria-label': t('lib.platforms') }, one(''), ...present.map(one));
}

/** What scrolls under the filter. `grid`: the frame's class for a row of covers. */
export function releasesList(grid: string): (HTMLElement | false)[] {
  if (!ui.releasesAsked) load();
  const said = (text: string, ...more: HTMLElement[]) => [h('div', { class: 'none', role: 'status' }, h('p', {}, text), ...more)];
  if (ui.releases === 'none' || ui.releases === 'offline') {
    return said(t(ui.releases === 'none' ? 'rel.none' : 'rel.offline'),
      button('rel-retry', t('load.retry'), () => { ui.releases = undefined; load(); render(); }, { icon: icons.refresh }));
  }
  const data = list();
  if (!data) {
    return [h('ul', { class: `${grid} rel-loading`, role: 'status', 'aria-label': t('rel.loading') },
      ...Array.from({ length: 12 }, () => h('li', { class: 'skeleton' })))];
  }
  const family = ui.family;
  const { months, out } = blocks(family ? data.games.filter(g => inFamily(g, family)) : data.games, now());
  const block = (key: string, title: string, games: Release[]) => h('section', { class: 'rel-block', 'data-k': `rel-block-${key}` },
    h('h2', {}, title), h('ul', { class: grid }, ...games.map(card)));
  const source = h('p', { class: 'rel-source' },
    h('span', {}, t('rel.data')),
    h('button', { type: 'button', class: 'btn link', 'data-k': 'rel-igdb', onclick: () => void api.openIgdbSite() }, h('span', {}, 'IGDB.com'), icon(icons.external)),
    h('span', { class: 'num' }, t('rel.updated', { date: new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(data.updated) })));
  if (!months.length && !out.length) {
    return [...(family ? said(t('rel.filtered'), button('rel-all', t('rel.showAll'), () => go({ family: '' }))) : said(t('rel.none'))), source];
  }
  return [
    ...months.map(m => block(m.month, heading(m.month), m.games)),
    out.length > 0 && block('out', t('rel.out'), out),
    source,
  ];
}

export function releasesView(): HTMLElement {
  return h('div', { class: 'library releases' },
    h('div', { class: 'toolbar' },
      h('h1', { class: 'sr' }, t('rel.title')),
      // where the library has its year, the room is kept, so the switch does not move
      h('div', { class: 'tabs-row' }, familyFilter('filters') ?? h('div', { class: 'filters' }),
        h('div', { class: 'tabs-end' }, libSwitch(), !narrow.matches && h('span', { class: 'year-room', 'aria-hidden': 'true' })))),
    h('div', { class: 'library-scroll', 'data-scroll': 'releases' }, ...releasesList('grid')));
}
