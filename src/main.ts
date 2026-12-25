// The window: top bar and the current screen. Everything redraws from `AppState`.
import { api, now, onImporting, onNotice, onState, windowAction, type AppState, type Notice } from './api.ts';
import { midnight } from './days.ts';
import { h, icon, morph } from './dom.ts';
import { icons } from './icons.ts';
import { clock, date, duration, setLang, t, tn, time, type Key } from './i18n.ts';
import { achievementsView } from './ui/achievements.ts';
import { gameOf, go, goBack, invalidate, openGame, readHash, run, setRender, setToast, toast, titleOf, ui, live } from './store.ts';
import { button, LOGO } from './ui/bits.ts';
import { dashboardView } from './ui/dashboard.ts';
import { gameView } from './ui/game.ts';
import { levelChip, levelPanel } from './ui/level.ts';
import { streakChip, streakPanel } from './ui/streak.ts';
import { celebrate } from './ui/levelup.ts';
import { openRandomizer } from './ui/randomizer.ts';
import { found, libraryView } from './ui/library.ts';
import { hideTip } from './ui/tip.ts';
import { scanPressed, scanning } from './ui/scan.ts';
import { currentService, forgetTypedKeys } from './ui/integrations.ts';
import { noteDialog } from './ui/sessions.ts';
import { settingsView } from './ui/settings.ts';
import { updatePlate } from './ui/update.ts';
import { defineMedals } from './ui/medal.ts';
import { offer, unlocks } from './ui/unlock.ts';

const app = document.getElementById('app')!;
const toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });

const root = h('div', { class: 'shell' });
// Achievements stand above the plain notices in the same corner, so neither covers the other.
const corner = unlocks();
app.replaceChildren(root, h('div', { class: 'corner' }, corner, toasts));
defineMedals();

const searchBox = () => app.querySelector<HTMLInputElement>('.search input')!;
const search = () => h('label', { class: 'search' }, icon(icons.search), h('input', {
  type: 'search', 'data-k': 'search', autocomplete: 'off', spellcheck: 'false', value: ui.query,
  placeholder: t('search.placeholder'), 'aria-label': t('search.label'),
  oninput: (e: Event) => { const q = (e.target as HTMLInputElement).value; go({ query: q, view: q ? 'library' : ui.view }); },
  onkeydown: (e: KeyboardEvent) => {
    const first = e.key === 'Enter' && ui.state && found()[0];
    if (first) openGame(first.id);
    if (e.key === 'Escape') { e.preventDefault(); go({ query: '' }); (e.target as HTMLElement).blur(); }
  },
}));

const logo = () => {
  const span = h('span', { class: 'logo', role: 'img', 'aria-label': 'Chronex', 'data-tauri-drag-region': true });
  // The mark's gradient runs down it, the name's along its end; a narrow window shows the mark's part only.
  const paths = LOGO.map(([kind, d]) => `<path fill="${kind === 'ink' ? 'currentColor' : `url(#logo-${kind})`}" d="${d}"/>`).join('');
  span.innerHTML = '<svg viewBox="0 0 101 24" preserveAspectRatio="xMinYMid slice"><defs>'
    + '<linearGradient id="logo-mark" x1="12" y1="3" x2="12" y2="21" gradientUnits="userSpaceOnUse"><stop/><stop offset="1"/></linearGradient>'
    + '<linearGradient id="logo-name" x1="72" y1="12" x2="101" y2="12" gradientUnits="userSpaceOnUse"><stop offset="0.6"/><stop offset="1"/></linearGradient>'
    + `</defs>${paths}</svg>`;
  return span;
};

function syncChip(s: AppState): HTMLElement {
  const { sync } = s;
  const phase = !sync.configured ? 'local' : !sync.account && sync.phase !== 'expired' ? 'off' : sync.phase === 'off' ? 'off' : sync.phase;
  const text = phase === 'idle' ? (sync.lastSyncAt ? t('sync.idle', { time: time(sync.lastSyncAt) }) : t('sync.never')) : t(`sync.${phase}` as Key);
  const glyph = { local: icons.drive, off: icons.cloud, idle: icons.cloudCheck, syncing: icons.refresh, offline: icons.cloudOff, error: icons.cloudAlert, expired: icons.cloudAlert }[phase];
  const label = sync.pending ? `${text}. ${t(s.settings.autoBackup ? 'sync.pending' : 'sync.unsent', { n: sync.pending })}` : text;
  return h('button', { type: 'button', class: `sync ${phase}`, 'data-k': 'sync', title: label, 'aria-label': label, onclick: () => go({ view: 'settings', tab: 'data', find: '' }) },
    // The bar has room for the state alone; what waits to be sent is in the tooltip.
    icon(glyph), h('span', { class: 'sync-text' }, text));
}

/** The running timer, on every screen but that game's own page. */
function running(s: AppState): HTMLElement | null {
  const timer = s.timer;
  if (!timer || (ui.view === 'game' && ui.selected === timer.gameId)) return null;
  const title = titleOf(timer.gameId);
  return h('button', { type: 'button', class: 'running-chip', 'data-k': 'running', title, onclick: () => openGame(timer.gameId) },
    icon(icons.timer),
    h('span', { class: 'running-title' }, title),
    h('span', { class: 'num', 'data-clock': timer.startedAt }, clock(now() - timer.startedAt)));
}

function topbar(s: AppState | null): HTMLElement {
  const tab = (view: 'dashboard' | 'library' | 'achievements') => h('button', {
    type: 'button', class: 'tab', 'data-k': `tab-${view}`, 'aria-current': ui.view === view ? 'page' : undefined, onclick: () => go({ view, query: '', back: [] }),
  }, t(`nav.${view}`));
  // Two equal sides around the search keep it in the middle of the window.
  return h('header', { class: `topbar ${s?.timer ? 'timing' : ''}`, 'data-tauri-drag-region': true },
    h('div', { class: 'top-side', 'data-tauri-drag-region': true },
      h('div', { class: 'brand', 'data-tauri-drag-region': true }, logo()),
      h('nav', { class: 'tabs', 'aria-label': t('nav.label') }, tab('dashboard'), tab('library'), tab('achievements')),
      s && button('roll', t('roll.title'), openRandomizer, { cls: 'ghost tool', icon: icons.dices, iconOnly: true, disabled: !s.games.length })),
    search(),
    h('div', { class: 'top-side end', 'data-tauri-drag-region': true },
    s && running(s),
    s && syncChip(s),
    s && button('scan', t(scanning ? 'scan.stop' : 'scan.button'), scanPressed, { cls: `ghost tool ${scanning ? 'spinning' : ''}`, icon: icons.refresh, iconOnly: true }),
    s && streakChip(s.streak),
    s && levelChip(s.level),
    button('nav-settings', t('nav.settings'), () => go({ view: 'settings' }), { cls: `ghost tool ${ui.view === 'settings' ? 'on' : ''}`, icon: icons.settings, iconOnly: true }),
    h('div', { class: 'wins' },
      button('win-min', t('win.minimize'), () => windowAction('minimize'), { cls: 'win', icon: icons.minimize, iconOnly: true }),
      button('win-max', t('win.maximize'), () => windowAction('toggleMaximize'), { cls: 'win', icon: icons.maximize, iconOnly: true }),
      button('win-close', t('win.close'), () => windowAction('close'), { cls: 'win close', icon: icons.close, iconOnly: true }))));
}

function missingBanner(s: AppState): HTMLElement | null {
  const list = s.sync.missing;
  if (!list.length) return null;
  return h('section', { class: 'missing', 'aria-label': tn('missing.title', list.length) },
    h('div', { class: 'missing-head' },
      icon(icons.alert),
      h('p', {}, tn('missing.title', list.length)),
      button('missing-show', t(ui.missingOpen ? 'missing.hide' : 'missing.show'), () => { ui.missingOpen = !ui.missingOpen; go({}); }, { cls: 'link' }),
      button('missing-add', t('missing.add'), () => void run(api.resolveMissing(true)), { cls: 'primary' }),
      button('missing-leave', t('missing.leave'), () => void run(api.resolveMissing(false)))),
    ui.missingOpen && h('ul', {}, ...list.map(m => h('li', {},
      h('span', { class: 'missing-title', title: m.title }, m.title),
      h('span', { class: 'muted' }, `${date(m.endedAt)}, ${time(m.endedAt)}`),
      h('span', { class: 'num' }, m.kind === 'game' ? t('missing.game') : duration(m.hours))))));
}

let loadError = false;

function screen(): HTMLElement {
  if (!ui.state) {
    return loadError
      ? h('div', { class: 'first' }, h('h1', {}, t('load.error')), button('retry', t('load.retry'), () => void load(), { cls: 'primary big', icon: icons.refresh }))
      : h('div', { class: 'page', role: 'status', 'aria-label': t('load.label') }, h('div', { class: 'page-col loading' },
        h('div', { class: 'skeleton mid' }), h('div', { class: 'skeleton short' }), h('div', { class: 'skeleton tall' })));
  }
  if (ui.view === 'settings') return settingsView();
  if (ui.view === 'library') return libraryView();
  if (ui.view === 'achievements') return achievementsView();
  const game = ui.view === 'game' ? gameOf(ui.selected) : undefined;
  return game ? gameView(game) : dashboardView();
}

const asked = new Set<string>(); // sessions whose note has been asked for
let told = false; // "updated to …" is said once

function render(): void {
  const s = ui.state;
  if (s) { setLang(s.settings.language); document.documentElement.dataset.theme = s.settings.theme; }
  const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('#app [data-k]')?.dataset.k;

  // The search shows the key fields too; anywhere else what was typed into them is erased.
  forgetTypedKeys(ui.view !== 'settings' ? '' : ui.find ? 'all' : ui.tab === 'integrations' ? currentService() : '');

  const busy = loading();
  const header = topbar(s);
  const main = h('main', {}, screen());
  // While a library loads only the window's own buttons answer.
  if (busy) {
    main.inert = true;
    header.querySelectorAll<HTMLElement>('.top-side > :not(.wins), .search').forEach(el => (el.inert = true));
  }
  const plate = s && updatePlate(s);
  const next = h('div', {}, header, s && missingBanner(s), main, s && streakPanel(s.streak), s && levelPanel(s.level), plate,
    busy && h('div', { class: 'loading-cover', role: 'alert', 'data-k': 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, t('load.library'))));
  morph(root, next);
  // The pages end above the notice, so their last rows and buttons can be reached.
  const shown = root.querySelector<HTMLElement>('.update-plate');
  root.classList.toggle('noticed', !!shown);
  if (shown) root.style.setProperty('--notice', `${shown.offsetHeight}px`);
  if (s?.updatedFrom && !told) { told = true; toast(t('update.done', { version: s.version })); }
  // A label must not outlive the square or bar it points at.
  if (ui.view !== 'dashboard') hideTip();

  // A button of the notice that has gone hands the focus to nothing: the big key would start a game on Enter.
  if (focused && !focused.startsWith('update-') && !document.querySelector('dialog')) {
    // The control may be gone or disabled now: fall back to its neighbour or the big key.
    const again = app.querySelector<HTMLButtonElement>(`[data-k="${CSS.escape(focused)}"]`);
    const neighbour: Record<string, string> = { 'sign-in': 'sign-out', 'sign-out': 'sign-in', reset: 'filter-all', 'clear-filters': 'platforms', 'platforms-clear': 'platforms', 'timer-only': 'key', 'page-next': 'page-prev', 'page-prev': 'page-next', 'streak-next': 'streak-prev', 'streak-prev': 'streak-next' };
    const target = again && !again.disabled ? again : app.querySelector<HTMLElement>(`[data-k="${neighbour[focused] ?? 'key'}"]`);
    if (target && target !== document.activeElement) target.focus({ preventScroll: true });
  }

  // The page holds whole rows, so it depends on how many covers fit: draw again when that changes.
  const grid = app.querySelector('.grid');
  const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : ui.columns;
  if (columns !== ui.columns) { ui.columns = columns; render(); }
  // The new level waits for another dialog, a starting game and a loading library.
  if (s && !busy && !ui.finishing) celebrate(s.level, s.timer?.phase === 'waiting' || ui.signingIn);
  // An achievement waits for all of that, and for the level window that is still to come.
  // Then the note of the session that just ended, when the window is there to be seen; achievements after it.
  const ask = s?.askNote;
  if (ask && !asked.has(ask.sessionId) && !busy && !ui.finishing && !document.hidden && !s.level.celebrate && !document.querySelector('dialog')) {
    asked.add(ask.sessionId);
    noteDialog({ id: ask.sessionId, gameId: ask.gameId, day: ask.day, hours: ask.hours }, true);
    void run(api.noteAsked());
  }
  offer(corner, busy || ui.finishing || ui.signingIn || !s || s.timer?.phase === 'waiting' || !!s.level.celebrate || !!s.askNote || !!document.querySelector('dialog.note'));
  for (const draw of live) draw();
}

/** An import is being read, or an empty library is being filled from Drive. */
function loading(): boolean {
  const s = ui.state;
  return ui.importing || (!!s && !s.games.length && s.sync.phase === 'syncing' && !s.sync.lastSyncAt);
}

// A dialog that was in the way has closed: draw again, so a waiting level window can open.
// (A timeout, not a microtask: the dialog's own handler removes it first.)
document.addEventListener('close', () => setTimeout(render), true);

// A hidden or minimized window keeps its news for later.
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

addEventListener('resize', () => { if (ui.state && ui.view === 'library') render(); });

setRender(render);
setToast((text, error, action) => {
  const box = h('div', { class: `toast ${error ? 'error' : ''}` }, h('p', {}, text));
  if (action) box.append(button(`toast-act-${Math.random().toString(36).slice(2)}`, action.label, () => { box.remove(); action.run(); }, { cls: 'link' }));
  box.append(button(`toast-${Math.random().toString(36).slice(2)}`, t('notice.close'), () => box.remove(), { cls: 'ghost square', icon: icons.close, iconOnly: true }));
  toasts.append(box);
  while (toasts.children.length > 3) toasts.firstChild!.remove();
  if (!error) setTimeout(() => box.remove(), action ? 10_000 : 5000); // errors stay until dismissed
});

function notice({ code, params = {} }: Notice): void {
  const shown = typeof params.hours === 'number' ? { ...params, hours: duration(params.hours) } : params;
  const xp = typeof params.xp === 'number' ? ` · +${Math.round(params.xp)} XP` : '';
  toast(t(`notice.${code}` as Key, shown) + xp, code === 'sync_failed' || code === 'not_detected' || code === 'delete_kept');
}

async function load(): Promise<void> {
  loadError = false;
  render();
  try {
    const state = await api.getState();
    if (ui.state) ui.state.updatedFrom ??= state.updatedFrom;
    else ui.state = state;
  } catch {
    loadError = true;
  }
  render();
}

addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); searchBox().focus(); searchBox().select(); return; }
  if (ui.view !== 'game' || e.ctrlKey || e.metaKey || document.querySelector('dialog')) return;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'checkbox';
  if ((e.altKey && e.key === 'ArrowLeft') || (e.key === 'Escape' && !typing && !e.defaultPrevented)) { e.preventDefault(); goBack(); }
});
addEventListener('hashchange', () => { readHash(); render(); });

let today = midnight(now());
let seconds = 0;
setInterval(() => {
  if (!ui.state) return;
  for (const el of app.querySelectorAll<HTMLElement>('[data-clock]')) el.textContent = clock(now() - Number(el.dataset.clock));
  if (midnight(now()) !== today) { today = midnight(now()); invalidate(); render(); return; }
  // Today's square and the sums grow with the running timer.
  if (ui.state.timer && ui.view === 'dashboard' && ++seconds % 30 === 0) render();
}, 1000);

readHash();
void onState(state => { state.updatedFrom ??= ui.state?.updatedFrom; ui.state = state; invalidate(); render(); });
void onNotice(notice);
void onImporting(() => { ui.importing = true; render(); });
void load();
