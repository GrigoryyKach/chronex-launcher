// What the screens share: the last AppState, what is selected, and how a command reports an error.
import { api, now, type AppState, type GameView } from './api.ts';
import { midnight } from './day.ts';
import { t, type Key } from './i18n.ts';

export type View = 'play' | 'library' | 'settings';
export type Filter = 'all' | 'ready' | 'PLAYING' | 'PLANS' | 'DONE' | 'DROPPED';
export type Sort = 'last' | 'hours' | 'title';

export const ui = {
  state: null as AppState | null,
  view: 'play' as View,
  selected: '',
  filter: 'all' as Filter,
  sort: 'last' as Sort,
  query: '',
  dayBack: 0,
  missingOpen: false,
  signingIn: false,
};

export let render: () => void = () => {};
export const setRender = (fn: () => void) => { render = fn; };

/** The view, game, filter and sort live in the URL hash. */
export function readHash(): void {
  const [view, query] = location.hash.slice(1).split('?');
  const p = new URLSearchParams(query);
  ui.view = view === 'library' || view === 'settings' ? view : 'play';
  ui.selected = p.get('game') ?? ui.selected;
  ui.filter = (p.get('filter') as Filter) || ui.filter;
  ui.sort = (p.get('sort') as Sort) || ui.sort;
}

export function go(patch: Partial<typeof ui>): void {
  Object.assign(ui, patch);
  const p = new URLSearchParams();
  if (ui.view === 'play' && ui.selected) p.set('game', ui.selected);
  if (ui.view === 'library') { p.set('filter', ui.filter); p.set('sort', ui.sort); }
  history.replaceState(null, '', `${location.pathname}${location.search}#${ui.view}${p.size ? `?${p}` : ''}`);
  render();
}

/** Games with a launch file first, then by last launch. */
export function shelfOrder(games: GameView[]): GameView[] {
  return [...games].sort((a, b) => Number(!!b.launch) - Number(!!a.launch)
    || (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0) || b.createdAt - a.createdAt);
}

/** The chosen game, else the one being timed, else the first on the shelf. */
export function current(): GameView | undefined {
  const s = ui.state!;
  return s.games.find(g => g.id === ui.selected)
    ?? s.games.find(g => g.id === s.timer?.gameId)
    ?? shelfOrder(s.games)[0];
}

export const titleOf = (id: string) => ui.state?.games.find(g => g.id === id)?.title ?? '';
export const today = () => midnight(now());

let toastHost: (text: string, error: boolean) => void = () => {};
export const setToast = (fn: typeof toastHost) => { toastHost = fn; };
export const toast = (text: string, error = false) => toastHost(text, error);

/** Runs a command; a rejected one becomes a readable message. Resolves to undefined on failure. */
export async function run<T>(command: Promise<T>): Promise<T | undefined> {
  try {
    return await command;
  } catch (e) {
    const key = `err.${String(e)}` as Key;
    toast(t(key) === key ? t('err.failed') : t(key), true);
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
  const n = await run(api.importFile());
  if (typeof n === 'number') toast(t('notice.imported', { n }));
}
