// The phone's frame: the screen, the running timer above four tabs, and the system's Back.
import './phone.css';
import { api, now, onImporting, onNotice, onState, type AppState } from '../api.ts';
import { midnight } from '../days.ts';
import { h, icon, morph } from '../dom.ts';
import { clock, setLang, setTimeFormat, t } from '../i18n.ts';
import { icons } from '../icons.ts';
import { gameOf, go, goBack, invalidate, live, openGame, readHash, run, setRender, setToast, titleOf, ui, type View } from '../store.ts';
import { achievementsView } from '../ui/achievements.ts';
import { closeMenu } from '../ui/menu.ts';
import { button } from '../ui/bits.ts';
import { defineMedals } from '../ui/medal.ts';
import { levelTip, avatar, pictures, profileParts } from '../ui/profile.ts';
import { interrupts, loading, missingBanner, notice, toaster } from '../ui/shared.ts';
import { streakPanel } from '../ui/streak.ts';
import { unlocks } from '../ui/unlock.ts';
import { updatePlate } from '../ui/update.ts';
import { p } from './i18n.ts';
import { phoneIcons } from './icons.ts';
import { dashboardScreen } from './dashboard.ts';
import { gameScreen } from './game.ts';
import { libraryScreen } from './library.ts';
import { releasesScreen } from './releases.ts';
import { settingsScreen } from './settings.ts';

const app = document.getElementById('app')!;
document.documentElement.classList.add('phone');
const root = h('div', { class: 'shell' });
const toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
const corner = unlocks();
app.replaceChildren(root, h('div', { class: 'corner' }, corner, toasts));
defineMedals();

// The settings are behind the profile's gear (and the dashboard's sync button).
const TABS: [View, string, 'nav.dashboard' | 'nav.library' | 'nav.achievements' | 'nav.profile'][] = [
  ['dashboard', phoneIcons.home, 'nav.dashboard'], ['library', phoneIcons.library, 'nav.library'],
  ['achievements', icons.trophy, 'nav.achievements'], ['profile', icons.circleUserRound, 'nav.profile'],
];

const toTop = () => root.querySelector('main [data-scroll]')?.scrollTo({ top: 0, behavior: 'smooth' });

function nav(): HTMLElement {
  return h('nav', { class: 'ph-nav', 'aria-label': t('nav.label') }, ...TABS.map(([view, glyph, key]) => h('button', {
    type: 'button', 'data-k': `tab-${view}`, 'aria-current': ui.view === view || (view === 'library' && ui.view === 'releases') || (view === 'profile' && ui.view === 'settings') ? 'page' : undefined,
    onclick: () => (ui.view === view ? toTop() : go({ view, query: '', back: [] })),
  }, view === 'profile' && ui.state && pictures().avatar ? h('span', { class: 'ico' }, avatar('')) : icon(glyph), h('span', {}, t(key)))));
}

/** The running timer, on every screen but that game's own page, which is the clock itself. */
function timerBar(s: AppState): HTMLElement | null {
  const timer = s.timer;
  if (!timer || (ui.view === 'game' && ui.selected === timer.gameId)) return null;
  const title = titleOf(timer.gameId);
  return h('div', { class: 'ph-timer', 'data-k': 'timer-bar' },
    h('button', { type: 'button', class: 'ph-timer-open', 'data-k': 'running', 'aria-label': `${p('running')}: ${title}`, onclick: () => openGame(timer.gameId) },
      icon(icons.timer),
      h('span', { class: 'ph-timer-title' }, title),
      h('span', { class: 'num ph-timer-clock', 'data-clock': timer.startedAt }, clock(now() - timer.startedAt))),
    button('timer-stop', p('stopShort'), () => void run(api.stopTimer()), { cls: 'primary', icon: icons.square }));
}

let loadError = false;

function screen(): HTMLElement {
  if (!ui.state) {
    return loadError
      ? h('div', { class: 'first' }, h('h1', {}, t('load.error')), button('retry', t('load.retry'), () => void load(), { cls: 'primary big', icon: icons.refresh }))
      : h('div', { class: 'page', role: 'status', 'aria-label': t('load.label') }, h('div', { class: 'page-col' },
        h('div', { class: 'skeleton mid' }), h('div', { class: 'skeleton short' }), h('div', { class: 'skeleton tall' })));
  }
  if (ui.view === 'settings') return settingsScreen();
  if (ui.view === 'library') return libraryScreen();
  if (ui.view === 'releases') return releasesScreen();
  if (ui.view === 'achievements') return achievementsView();
  if (ui.view === 'profile') return profileScreen();
  const game = ui.view === 'game' ? gameOf(ui.selected) : undefined;
  return game ? gameScreen(game) : dashboardScreen();
}

function profileScreen(): HTMLElement {
  return h('div', { class: 'ph-screen' }, h('div', { class: 'ph-scroll', 'data-scroll': 'profile' },
    h('header', { class: 'ph-title' }, h('h1', {}, t('nav.profile')),
      button('profile-settings', t('nav.settings'), () => go({ view: 'settings' }), { cls: 'ghost square', icon: icons.settings, iconOnly: true })),
    h('div', { class: 'ph-col pf' }, ...profileParts(false))));
}

let told = false; // "updated to …" is said once

function render(): void {
  const s = ui.state;
  if (s) { setLang(s.settings.language); setTimeFormat(s.timeFormat); document.documentElement.dataset.theme = s.settings.theme; }
  const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('#app [data-k]')?.dataset.k;
  const busy = loading();
  const main = h('main', {}, screen());
  const bottom = h('div', { class: 'ph-bottom' }, s && timerBar(s), nav());
  if (busy) main.inert = bottom.inert = true;
  morph(root, h('div', {}, s && missingBanner(s), main, s && updatePlate(s), bottom, s && streakPanel(s.streak), s && levelTip(s.level),
    busy && h('div', { class: 'loading-cover', role: 'alert', 'data-k': 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('p', {}, t('load.library')))));
  if (s?.updatedFrom && !told) { told = true; toaster(toasts)(t('update.done', { version: s.version }), false); }
  if (focused && !document.querySelector('dialog')) {
    const again = app.querySelector<HTMLElement>(`[data-k="${CSS.escape(focused)}"]`);
    if (again && again !== document.activeElement) again.focus({ preventScroll: true });
  }
  interrupts(s, corner, busy);
  for (const draw of live) draw();
  guardBack();
}

/*
 * The system's Back walks the webview's history. While there is something to close, one extra entry waits
 * there: the press takes it, closes one thing, and it is put back if more remains. With nothing left the
 * press leaves the app.
 */
let guarded = false;

// Android webviews before 114 have no popover: the streak's panel would lie open over everything.
// There the open one is named on <html> (a redraw leaves that alone) and the chips are answered here.
const popovers = 'showPopover' in HTMLElement.prototype;
const html = document.documentElement;
if (!popovers) {
  html.classList.add('no-popover');
  document.addEventListener('click', e => {
    const at = e.target as Element;
    if (at.closest('.streak-panel')) return;
    const id = at.closest('[popovertarget]')?.getAttribute('popovertarget');
    if (id && id !== html.dataset.panel) html.dataset.panel = id;
    else delete html.dataset.panel;
    guardBack();
  });
}
const openPopover = () => popovers ? document.querySelector<HTMLElement>('[popover]:popover-open') : document.getElementById(html.dataset.panel ?? '');
const canBack = () => !!document.querySelector('dialog[open], .menu') || !!openPopover() || ui.view !== 'dashboard';

function guardBack(): void {
  if (guarded === canBack()) return;
  if ((guarded = !guarded)) history.pushState(null, '');
  else history.back(); // closed by hand: the entry goes, so the next press is not wasted
}

function stepBack(): void {
  // A menu lies over its dialog, so it goes first.
  if (document.querySelector('.menu')) return closeMenu(true);
  const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop();
  if (dialog) {
    // Escape first: a window with something typed into it asks before it closes.
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    if (dialog.dispatchEvent(escape)) dialog.close();
    return;
  }
  const popover = openPopover();
  if (popover) return popovers ? popover.hidePopover() : void delete html.dataset.panel;
  if (ui.view === 'game') goBack();
  else if (ui.view === 'settings') go({ view: ui.from });
  else if (ui.view !== 'dashboard') go({ view: 'dashboard', query: '', back: [] });
}

addEventListener('popstate', () => {
  if (!guarded) return; // our own `history.back()`
  guarded = false;
  stepBack();
  guardBack();
});
/*
 * A popover's shade lets a press through to what lies under it, and an old webview has no shade at all.
 * A finger that lands outside an open panel or menu only closes it: cancelling the touch as it starts
 * stops the click, the long press and the scroll that would follow.
 */
let shut: HTMLElement | null = null;
addEventListener('touchstart', e => {
  const popup = document.querySelector<HTMLElement>('.menu') ?? openPopover();
  if (!popup) return;
  const dialog = (e.target as Element).closest('dialog');
  if (dialog && !dialog.contains(popup)) return; // a window that opened over the panel
  const box = popup.getBoundingClientRect(), { clientX: x, clientY: y } = e.changedTouches[0]!;
  if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return;
  e.preventDefault();
  shut = popup;
}, { capture: true, passive: false });
addEventListener('touchcancel', () => { shut = null; }, true);
addEventListener('touchend', () => {
  if (!shut) return;
  if (shut.matches('.menu')) closeMenu();
  else if (!popovers) delete html.dataset.panel;
  else if (shut.matches(':popover-open')) shut.hidePopover();
  shut = null;
  guardBack();
}, true);
// Windows and sheets open and close without a redraw.
new MutationObserver(guardBack).observe(document.body, { childList: true });
document.addEventListener('toggle', guardBack, true);
document.addEventListener('close', () => setTimeout(render), true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog') && ui.view === 'game') goBack(); });

setRender(render);
setToast(toaster(toasts));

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

let today = midnight(now());
setInterval(() => {
  if (!ui.state) return;
  for (const el of app.querySelectorAll<HTMLElement>('[data-clock]')) el.textContent = clock(now() - Number(el.dataset.clock));
  if (midnight(now()) !== today) { today = midnight(now()); invalidate(); render(); }
}, 1000);

readHash();
void onState(state => { state.updatedFrom ??= ui.state?.updatedFrom; ui.state = state; invalidate(); render(); });
void onNotice(notice);
void onImporting(() => { ui.importing = true; render(); });
void load();
