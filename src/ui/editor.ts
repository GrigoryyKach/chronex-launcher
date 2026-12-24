// The big window that changes a game: what it is, how far it got, and the months it was played in.
import { api, type ActivityView, type GameDetail, type GamePatch, type GameView, type Status } from '../api.ts';
import { h, icon, morph } from '../dom.ts';
import { icons } from '../icons.ts';
import { monthName, t } from '../i18n.ts';
import { errorText, run, ui } from '../store.ts';
import { button, toggle } from './bits.ts';
import { dateField, dayStart, pick } from './dates.ts';
import { coverField, focusEnd, guard, open } from './dialogs.ts';

// As on the site; a name of the user's own already in a game is kept and offered too.
const PLATFORMS = ['PC', 'PS5', 'PS4', 'PS3', 'PS2', 'PS1', 'PSP', 'PS Vita', 'Xbox Series X/S', 'Xbox One', 'Xbox 360', 'Nintendo Switch 2', 'Nintendo Switch', 'Nintendo Wii', 'GameCube', 'Nintendo 64', 'Steam Deck', 'Steam Machine', 'Mobile', 'VR'];
const STATUSES: Status[] = ['PLANS', 'PLAYING', 'DONE', 'DROPPED'];
type Tab = 'general' | 'progress' | 'activities';
const TABS: Tab[] = ['general', 'progress', 'activities'];
type DateKey = 'firstLaunchAt' | 'finishedAt' | 'lastPlayedAt';
const DATES: [DateKey, string, 'game.first' | 'game.finished' | 'game.last'][] = [['firstLaunchAt', 'edit-first', 'game.first'], ['finishedAt', 'edit-finished', 'game.finished'], ['lastPlayedAt', 'edit-last', 'game.last']];
/** Which tab and which control a refusal is about. */
const WHERE: Record<string, [Tab, string]> = {
  title: ['general', 'edit-name'], duplicate: ['general', 'edit-name'], cover: ['general', 'cover-url'], app_id: ['general', 'edit-appid'], price: ['general', 'edit-price'],
  hours: ['progress', 'edit-hours'], date_order: ['progress', 'edit-finished-date'], date: ['progress', 'edit-first-date'],
  year: ['activities', 'year-add'], month: ['activities', 'year-add'], month_twice: ['activities', 'year-add'], platform: ['activities', 'year-add'],
};

/** The site's rule: Done if any month is Done, else what the newest month says. */
function overall(list: ActivityView[]): Status {
  if (!list.length) return 'PLANS';
  if (list.some(a => a.status === 'DONE')) return 'DONE';
  return [...list].sort((a, b) => b.year - a.year || b.month - a.month)[0].status;
}

const monthDays = (year: number, month: number): [number, number] => [new Date(year, month - 1, 1).getTime(), new Date(year, month, 0).getTime()];

export function editGame(g: GameView, tab: Tab = 'general'): void {
  if (document.querySelector('dialog.editor')) return;
  void run(api.gameDetail(g.id).then(d => build(d, tab)));
}

function build(d: GameDetail, first: Tab): void {
  let tab = first;
  const bad = new Map<string, string>();
  const rows: ActivityView[] = structuredClone(d.activities);
  const empty = new Set<number>(); // years added and still without a month
  const closed = new Set<number>();
  let platformsOf = ''; // the month whose platforms are shown
  let order: string[] = []; // its tiles, in the order they opened with
  const dates: Record<DateKey, number | undefined> = { firstLaunchAt: d.firstLaunchAt, finishedAt: d.finishedAt, lastPlayedAt: d.lastPlayedAt };
  const minutes = Math.round(d.hours * 60);

  const input = (k: string, value: string | number, more: Record<string, unknown> = {}) => h('input', { type: 'text', 'data-k': k, autocomplete: 'off', value, ...more });
  const field = (label: string, el: HTMLElement) => h('label', { class: 'field' }, h('span', {}, label), el);
  const number = (k: string, value: number | string, more: Record<string, unknown> = {}) => input(k, value, { type: 'number', min: 0, step: 'any', ...more });

  const name = input('edit-name', d.title, { maxlength: 200 });
  const cover = coverField(d.coverUrl);
  const appid = input('edit-appid', d.steamAppId, { inputmode: 'numeric', maxlength: 12 });
  const price = number('edit-price', d.price || '', { placeholder: '0' });
  const hours = number('edit-hours', Math.floor(minutes / 60), { step: 1, 'aria-label': `${t('game.hours')}, ${t('unit.h')}` });
  const mins = number('edit-minutes', minutes % 60, { step: 1, max: 59, 'aria-label': `${t('game.hours')}, ${t('unit.min')}` });
  const rating = number('edit-rating', d.rating ?? '', { max: 10, step: 0.1, placeholder: '—' });
  const dateBox = h('div', { class: 'editor-dates' });

  // A date before the first launch moves up to it, as on the site.
  const drawDates = () => morph(dateBox, h('div', {}, ...DATES.map(([key, k, label]) => dateField({
    k, label: t(label), value: dates[key], bad,
    set: next => {
      dates[key] = next;
      const start = dates.firstLaunchAt;
      if (start !== undefined) for (const later of ['finishedAt', 'lastPlayedAt'] as const) {
        if (dates[later] !== undefined && dayStart(dates[later]!) < dayStart(start)) dates[later] = start;
      }
      drawDates();
    },
  }))));

  const acts = h('div', { class: 'editor-acts' });
  const years = () => [...new Set([...rows.map(a => a.year), ...empty])].sort((a, b) => b - a);
  const yearOptions = (own: number) => {
    const used = new Set(years());
    const list = Array.from({ length: new Date().getFullYear() + 2 - 1990 }, (_, i) => new Date().getFullYear() + 1 - i);
    if (!list.includes(own)) list.push(own);
    return list.filter(y => y === own || !used.has(y)).sort((a, b) => b - a).map(y => [y, y]);
  };

  function addYear(): void {
    const used = new Set(years());
    let year = new Date().getFullYear();
    while (used.has(year) && year > 1990) year--;
    empty.add(year);
    closed.delete(year);
    drawActs();
    acts.querySelector<HTMLElement>(`[data-k="month-add-${year}"]`)?.focus();
  }

  function addMonth(year: number): void {
    const used = new Set(rows.filter(a => a.year === year).map(a => a.month));
    const top = Math.max(0, ...used);
    const month = [...Array(12)].map((_, i) => ((top + i) % 12) + 1).find(m => !used.has(m));
    if (!month) return;
    // Old months are filled in a row: the new one starts as its closest neighbour.
    const at = year * 12 + month;
    const like = [...rows].sort((a, b) => Math.abs(a.year * 12 + a.month - at) - Math.abs(b.year * 12 + b.month - at))[0];
    const row: ActivityView = { id: crypto.randomUUID(), year, month, status: like?.status ?? 'PLAYING', platforms: [...(like?.platforms ?? [])], hasPlatinum: false };
    rows.push(row);
    empty.delete(year);
    drawActs();
    acts.querySelector<HTMLElement>(`[data-k="act-month-${row.id}"]`)?.focus();
  }

  /** The month moved: a day of another month cannot stay. */
  function moved(a: ActivityView): void {
    const [from, to] = monthDays(a.year, a.month);
    bad.delete(`act-last-${a.id}`);
    if (a.lastPlayedAt !== undefined && (dayStart(a.lastPlayedAt) < from || dayStart(a.lastPlayedAt) > to)) a.lastPlayedAt = undefined;
  }

  function monthRow(a: ActivityView): HTMLElement {
    const [from, to] = monthDays(a.year, a.month);
    const taken = new Set(rows.filter(x => x.year === a.year && x !== a).map(x => x.month));
    const names = [...new Set([...PLATFORMS, ...(d.activities.find(x => x.id === a.id)?.platforms ?? []), ...d.activities.flatMap(x => x.platforms), ...a.platforms])];
    const shownPlatforms = platformsOf === a.id;
    // The chosen ones lead when the tiles open; after that nothing moves under the hand.
    if (shownPlatforms && !order.length) order = [...a.platforms, ...names.filter(p => !a.platforms.includes(p))];
    const months = pick(`act-month-${a.id}`, t('date.month'), a.month, Array.from({ length: 12 }, (_, i) => [i + 1, monthName(i + 1)]), m => { a.month = m; moved(a); drawActs(); });
    for (const o of months.querySelectorAll('option')) o.disabled = taken.has(+o.value);
    const column = (cls: string, label: string, el: HTMLElement) => h('div', { class: `field ${cls}` }, h('span', { 'aria-hidden': 'true' }, label), el);
    return h('li', { class: 'act', 'data-k': `row-${a.id}` },
      column('act-month', t('date.month'), months),
      column('act-status', t('game.status'), h('div', { class: 'segmented', role: 'group', 'aria-label': t('game.status') }, ...STATUSES.map(s => h('button', { type: 'button', class: `seg s-${s}`, 'data-k': `act-${s}-${a.id}`, 'aria-pressed': String(a.status === s), onclick: () => { a.status = s; drawActs(); } }, t(`status.${s}`))))),
      button(`act-delete-${a.id}`, `${t('editor.deleteMonth')}: ${monthName(a.month)} ${a.year}`, () => { rows.splice(rows.indexOf(a), 1); bad.delete(`act-last-${a.id}`); if (!rows.some(x => x.year === a.year)) empty.add(a.year); drawActs(); acts.querySelector<HTMLElement>(`[data-k="month-add-${a.year}"]`)?.focus(); }, { icon: icons.trash, iconOnly: true, cls: 'square ghost act-delete' }),
      column('act-platforms', t('game.platforms'), h('button', { type: 'button', class: 'btn ghost platforms', 'data-k': `act-platforms-${a.id}`, 'aria-expanded': String(shownPlatforms), onclick: () => { platformsOf = shownPlatforms ? '' : a.id; order = []; drawActs(); } },
        h('span', {}, a.platforms.join(', ') || t('editor.noPlatforms')), icon(shownPlatforms ? icons.chevron : icons.chevronRight))),
      dateField({ k: `act-last-${a.id}`, label: t('game.last'), value: a.lastPlayedAt, min: from, max: to, bad, set: next => { a.lastPlayedAt = next; drawActs(); } }),
      column('act-platinum', t('platinum'), h('span', { class: `platinum-switch ${a.hasPlatinum ? 'on' : ''}` }, icon(icons.trophy),
        toggle(`act-plat-${a.id}`, a.hasPlatinum, on => { a.hasPlatinum = on; drawActs(); }, undefined, { 'aria-label': t('platinum') }))),
      shownPlatforms && h('div', { class: 'platform-grid', role: 'group', 'aria-label': t('game.platforms') }, ...order.map(p => h('button', {
        type: 'button', class: 'tile', 'data-k': `plat-${a.id}-${p}`, 'aria-pressed': String(a.platforms.includes(p)),
        onclick: () => { a.platforms = a.platforms.includes(p) ? a.platforms.filter(x => x !== p) : [...a.platforms, p]; drawActs(); },
      }, p))));
  }

  function drawActs(): void {
    morph(acts, h('div', {},
      h('div', { class: 'actions' }, button('year-add', t('editor.addYear'), addYear, { icon: icons.plus })),
      ...years().map(year => {
        const of = rows.filter(a => a.year === year).sort((a, b) => b.month - a.month);
        const shownYear = !closed.has(year);
        const own = pick(`year-pick-${year}`, t('date.year'), year, yearOptions(year), to => {
          for (const a of of) { a.year = to; moved(a); }
          if (empty.delete(year)) empty.add(to);
          drawActs();
        });
        return h('div', { class: 'act-year', 'data-k': `edit-year-${year}` },
          h('div', { class: 'act-year-head' },
            button(`year-fold-${year}`, `${year}`, () => { if (!closed.delete(year)) closed.add(year); drawActs(); }, { icon: shownYear ? icons.chevron : icons.chevronRight, iconOnly: true, cls: 'square ghost' }),
            own,
            h('span', { class: 'muted' }, of.length ? '' : t('editor.emptyYear')),
            button(`month-add-${year}`, t('editor.addMonth'), () => addMonth(year), { icon: icons.plus, disabled: of.length >= 12 }),
            button(`year-delete-${year}`, `${t('editor.deleteYear')}: ${year}`, () => { for (const a of of) { rows.splice(rows.indexOf(a), 1); bad.delete(`act-last-${a.id}`); } empty.delete(year); drawActs(); acts.querySelector<HTMLElement>('[data-k="year-add"]')?.focus(); }, { icon: icons.trash, iconOnly: true, cls: 'square ghost' })),
          shownYear && h('ul', {}, ...of.map(monthRow)));
      }),
      h('p', { class: 'hint', role: 'status', 'data-k': 'overall' }, t('editor.overall', { status: t(`status.${overall(rows)}`) }))));
  }

  /** Only what differs from what the window opened with. */
  function changes(): GamePatch {
    const patch: GamePatch = {};
    if (name.value.trim() !== d.title) patch.title = name.value.trim();
    if (cover.value() !== d.coverUrl) patch.coverUrl = cover.value();
    if (appid.value.trim() !== d.steamAppId) patch.steamAppId = appid.value.trim();
    if ((Number(price.value) || 0) !== d.price) patch.price = Number(price.value) || 0;
    const played = (Number(hours.value) || 0) * 60 + (Number(mins.value) || 0);
    if (played !== minutes) patch.hours = played / 60;
    const stars = Math.round((Number(rating.value) || 0) * 10) / 10;
    if (stars !== (d.rating ?? 0)) patch.rating = stars || null;
    for (const [key] of DATES) {
      const [now, was] = [dates[key], d[key]];
      // The same day keeps the stored time: nothing to send.
      if ((now === undefined) !== (was === undefined) || (now !== undefined && dayStart(now) !== dayStart(was!))) patch[key] = now ?? null;
    }
    const flat = (list: ActivityView[]) => JSON.stringify([...list].sort((a, b) => a.id.localeCompare(b.id)).map(a => [a.id, a.year, a.month, a.status, a.platforms, a.lastPlayedAt ?? null, a.hasPlatinum]));
    if (flat(rows) !== flat(d.activities)) { patch.activities = rows; patch.activitiesFrom = d.activities; }
    return patch;
  }

  const error = h('p', { class: 'error', role: 'alert' });
  const panels: Record<Tab, HTMLElement> = {
    general: h('div', {},
      field(t('add.name'), name),
      cover.el,
      h('div', { class: 'editor-pair' }, field(t('editor.appid'), appid), field(`${t('editor.price')}, ${ui.state!.currency}`, price))),
    progress: h('div', {},
      h('div', { class: 'editor-numbers' },
        h('div', { class: 'field', role: 'group', 'aria-label': t('game.hours') }, h('span', {}, t('game.hours')),
          h('div', { class: 'units' }, hours, h('span', {}, t('unit.h')), mins, h('span', {}, t('unit.min')))),
        field(t('edit.rating'), rating)),
      dateBox),
    activities: acts,
  };
  const tabs = h('div', { class: 'editor-tabs', role: 'tablist' });
  const show = (next: Tab) => {
    tab = next;
    morph(tabs, h('div', {}, ...TABS.map(x => h('button', { type: 'button', role: 'tab', 'data-k': `edit-tab-${x}`, 'aria-selected': String(x === tab), onclick: () => show(x) }, t(`editor.${x}`)))));
    for (const x of TABS) panels[x].hidden = x !== tab;
  };

  const fail = (code: string, at?: string) => {
    const where = WHERE[code];
    error.textContent = code === 'date' ? t('editor.badDate') : errorText(code);
    if (!where) return;
    const k = at ?? where[1];
    show(where[0]);
    focusEnd(dialog.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`));
  };

  const save = async () => {
    error.textContent = '';
    const unread = [...bad.keys()][0];
    if (unread) {
      show(unread.startsWith('act-') ? 'activities' : 'progress');
      error.textContent = t('editor.badDate');
      focusEnd(dialog.querySelector<HTMLElement>(`[data-k="${CSS.escape(`${unread}-date`)}"]`));
      return;
    }
    for (const [el, code] of [[price, 'price'], [hours, 'hours'], [mins, 'hours'], [rating, 'rating']] as const) {
      if (el.validity.badInput || (code === 'rating' && el.value && !(Number(el.value) >= 0 && Number(el.value) <= 10))) {
        if (code === 'rating') { show('progress'); el.focus(); error.textContent = t('edit.badRating'); } else fail(code);
        return;
      }
    }
    if (!name.value.trim()) return fail('title');
    const lone = years().find(y => empty.has(y) && !rows.some(a => a.year === y));
    if (lone !== undefined) {
      closed.delete(lone);
      drawActs();
      show('activities');
      error.textContent = t('editor.needMonth', { year: lone });
      dialog.querySelector<HTMLElement>(`[data-k="month-add-${lone}"]`)?.focus();
      return;
    }
    const patch = changes();
    if (!Object.keys(patch).length) return dialog.close();
    try {
      await api.editGame(d.id, patch);
      dialog.close();
    } catch (e) {
      fail(String(e));
    }
  };

  let leave = () => {};
  const dialog: HTMLDialogElement = open(t('edit.title'),
    tabs,
    h('div', { class: 'editor-body' }, ...TABS.map(x => panels[x])),
    error,
    h('div', { class: 'actions end' }, button('edit-cancel', t('add.cancel'), () => leave()), button('edit-save', t('edit.save'), () => void save(), { cls: 'primary', icon: icons.check })));
  dialog.classList.add('editor');
  // A refusal goes once anything is touched again.
  for (const type of ['input', 'click']) dialog.querySelector('.editor-body')!.addEventListener(type, () => { error.textContent = ''; }, true);
  drawDates();
  drawActs();
  show(tab);
  leave = guard(dialog, () => bad.size > 0 || empty.size > 0 || Object.keys(changes()).length > 0);
}
