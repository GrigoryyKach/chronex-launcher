// What the screens share: the last AppState, where the user is, and how a command reports an error.
import { api, now, type AppState, type Rarity, type Releases } from './api.ts';
import { midnight, type Period } from './days.ts';
import type { Price, Tab } from './filters.ts';
import type { Family } from './releases.ts';
import { t, type Key } from './i18n.ts';

export type View = 'dashboard' | 'library' | 'releases' | 'achievements' | 'game' | 'profile' | 'settings';
export type Filter = Tab;
export type Sort = 'last' | 'hours' | 'title';
interface Origin { view: View; selected: string; query: string; first: number; scroll: number; focus?: string }

export const ui = {
  state: null as AppState | null,
  view: 'dashboard' as View,
  selected: '',
  filter: 'all' as Filter,
  platforms: [] as string[], // the library's other filters, on top of the status
  price: '' as Price,
  platinum: false,
  year: null as number | null,
  platformsOpen: false,
  sort: 'last' as Sort,
  reversed: false,
  query: '',
  period: 'last' as Period,
  graphMonth: 0, // the month the graph shows by days, 0 = the whole period
  cursor: 0, // the day of the map or point of the graph that holds the tab stop
  day: 0, // the chosen day, 0 = none
  topAll: false,
  tab: 'general', // the settings tab
  service: '', // the page of "Integrations"; '' is the first one
  find: '', // the settings search
  first: 0, // index of the game the library's page is kept on
  columns: 7, // covers in a row, measured after each draw
  back: [] as Origin[],
  from: 'profile' as View, // what the settings were opened from: the phone's Back goes there
  ruleOpen: false, // "how the level grows" on the profile
  missingOpen: false,
  signingIn: false,
  importing: false,
  achRarity: '' as Rarity | '',
  achShow: 'all' as 'all' | 'earned' | 'locked',
  achNew: [] as string[], // told together: marked until the page is left
  achFlash: '', // the one pressed in the corner
  releases: undefined as Releases | 'none' | 'offline' | undefined, // none: not published; offline: and no copy
  releasesAsked: false, // on this visit to the page
  family: '' as Family | '', // the releases' platform
  finishing: false, // a first Done is on its way to its ceremony: the level window waits
};

/** Open windows that follow the state: redrawn with every render. */
export const live = new Set<() => void>();

export let render: () => void = () => {};
export const setRender = (fn: () => void) => { render = fn; };

/** The view, game, filter and sort live in the URL hash. */
export function readHash(): void {
  const [view, query] = location.hash.slice(1).split('?');
  const p = new URLSearchParams(query);
  ui.view = view === 'library' || view === 'releases' || view === 'achievements' || view === 'profile' || view === 'settings' || view === 'game' ? view : 'dashboard';
  ui.selected = p.get('game') ?? ui.selected;
  ui.filter = (p.get('filter') as Filter) || ui.filter;
  ui.sort = (p.get('sort') as Sort) || ui.sort;
  ui.reversed = p.has('rev') || ui.reversed;
  ui.first = Number(p.get('from')) || ui.first;
  if (p.has('on')) ui.platforms = p.getAll('on');
  ui.price = (p.get('price') as Price) || ui.price;
  ui.platinum = p.has('plat') || ui.platinum;
  ui.year = Number(p.get('year')) || ui.year;
  ui.tab = p.get('tab') ?? ui.tab;
  ui.service = p.get('service') ?? ui.service;
}

export function go(patch: Partial<typeof ui>): void {
  // Another filter, order or search starts from the first page.
  const narrowed = (['filter', 'platforms', 'price', 'platinum', 'year', 'sort', 'reversed', 'query'] as const).some(k => patch[k] !== undefined && patch[k] !== ui[k]);
  if (patch.view === 'settings' && ui.view !== 'settings') ui.from = ui.view;
  Object.assign(ui, narrowed ? { first: 0 } : {}, patch);
  if (ui.view !== 'achievements') { ui.achNew = []; ui.achFlash = ''; }
  if (ui.view !== 'settings') ui.find = '';
  if (ui.view !== 'library') ui.platformsOpen = false;
  if (ui.view !== 'releases') ui.releasesAsked = false;
  if (ui.view !== 'profile') ui.ruleOpen = false;
  const p = new URLSearchParams();
  if (ui.view === 'settings') p.set('tab', ui.tab);
  if (ui.view === 'settings' && ui.tab === 'integrations' && ui.service) p.set('service', ui.service);
  if (ui.view === 'game') p.set('game', ui.selected);
  if (ui.view === 'library') { p.set('filter', ui.filter); p.set('sort', ui.sort); if (ui.reversed) p.set('rev', '1'); if (ui.first) p.set('from', String(ui.first));
    for (const name of ui.platforms) p.append('on', name);
    if (ui.price) p.set('price', ui.price);
    if (ui.platinum) p.set('plat', '1');
    if (ui.year) p.set('year', String(ui.year));
  }
  history.replaceState(null, '', `${location.pathname}${location.search}#${ui.view}${p.size ? `?${p}` : ''}`);
  render();
}

const scroller = () => document.querySelector<HTMLElement>('main [data-scroll]');

/** A game's page, remembering where it was opened from. */
export function openGame(id: string): void {
  if (ui.view === 'game' && ui.selected === id) return;
  ui.back.push({ view: ui.view, selected: ui.selected, query: ui.query, first: ui.first, scroll: scroller()?.scrollTop ?? 0, focus: (document.activeElement as HTMLElement | null)?.dataset.k });
  go({ view: 'game', selected: id, query: '' });
  document.querySelector<HTMLElement>('[data-k="key"]')?.focus({ preventScroll: true });
}

export function goBack(): void {
  const from = ui.back.pop();
  go(from ? { view: from.view, selected: from.selected, query: from.query, first: from.first } : { view: 'dashboard' });
  const box = scroller();
  if (box && from) box.scrollTop = from.scroll;
  if (from?.focus) document.querySelector<HTMLElement>(`[data-k="${CSS.escape(from.focus)}"]`)?.focus({ preventScroll: true });
}

export const gameOf = (id: string) => ui.state?.games.find(g => g.id === id);
export const titleOf = (id: string) => gameOf(id)?.title ?? '';
export const today = () => midnight(now());

// Answers that follow the state: asked again after every `state` event, drawn from the last one meanwhile.
let version = 0;
export const invalidate = () => { version++; };
const answers = new Map<string, { version: number; value?: unknown }>();

export function cached<T>(key: string, ask: () => Promise<T>): T | 'error' | undefined {
  const entry = answers.get(key) ?? { version: -1 };
  answers.set(key, entry);
  if (entry.version !== version) {
    entry.version = version;
    const keep = (value: unknown) => {
      if (JSON.stringify(value) === JSON.stringify(entry.value)) return;
      entry.value = value;
      render();
    };
    void ask().then(keep, () => keep('error'));
  }
  return entry.value as T | 'error' | undefined;
}

export interface ToastAction { label: string; run: () => void }
let toastHost: (text: string, error: boolean, action?: ToastAction) => void = () => {};
export const setToast = (fn: typeof toastHost) => { toastHost = fn; };
export const toast = (text: string, error = false, action?: ToastAction) => toastHost(text, error, action);

/** A command's error code as a sentence. */
export function errorText(e: unknown): string {
  const key = `err.${String(e)}` as Key;
  return t(key) === key ? t('err.failed') : t(key);
}

/** Runs a command; a rejected one becomes a readable message. Resolves to undefined on failure. */
export async function run<T>(command: Promise<T>): Promise<T | undefined> {
  try {
    return await command;
  } catch (e) {
    toast(errorText(e), true);
    return undefined;
  }
}

export async function chooseFile(gameId: string): Promise<void> {
  const picked = await run(api.pickFile());
  if (picked) await run(api.bindFile(gameId, picked.token, picked.launch.viaSteam));
}

export async function signIn(): Promise<void> {
  ui.signingIn = true;
  render();
  await run(api.signIn());
  ui.signingIn = false;
  render();
  // The pressed button was disabled, then removed: hand focus to what replaced it.
  document.querySelector<HTMLElement>('[data-k="sign-out"]')?.focus();
}

export async function importFile(): Promise<void> {
  // `importing` is set by the app once a file has been chosen, not while the dialog is open.
  const n = await run(api.importFile());
  ui.importing = false;
  render();
  if (typeof n === 'number') toast(t('notice.imported', { n }));
}
