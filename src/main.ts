// The window: top bar, the current screen, the day strip. Everything redraws from `AppState`.
import { api, now, onNotice, onState, windowAction, type AppState, type Notice } from './api.ts';
import { midnight } from './day.ts';
import { h, icon, morph } from './dom.ts';
import { icons } from './icons.ts';
import { clock, date, duration, setLang, t, tn, time, type Key } from './i18n.ts';
import { current, go, readHash, run, setRender, setToast, toast, ui } from './store.ts';
import { button } from './ui/bits.ts';
import { daybar, tickDaybar } from './ui/daybar.ts';
import { found, libraryView } from './ui/library.ts';
import { playView, shelfStep } from './ui/play.ts';
import { settingsView } from './ui/settings.ts';

const app = document.getElementById('app')!;
const toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });

const root = h('div', { class: 'shell' });
app.replaceChildren(root, toasts);

const searchBox = () => app.querySelector<HTMLInputElement>('.search input')!;
const search = () => h('label', { class: 'search' }, icon(icons.search), h('input', {
  type: 'search', 'data-k': 'search', autocomplete: 'off', spellcheck: 'false', value: ui.query,
  placeholder: t('search.placeholder'), 'aria-label': t('search.label'),
  oninput: (e: Event) => { const q = (e.target as HTMLInputElement).value; go({ query: q, view: q ? 'library' : ui.view }); },
  onkeydown: (e: KeyboardEvent) => {
    const first = e.key === 'Enter' && ui.state && found()[0];
    if (first) go({ query: '', view: 'play', selected: first.id });
    if (e.key === 'Escape') { e.preventDefault(); go({ query: '' }); (e.target as HTMLElement).blur(); }
  },
}));

const mark = () => {
  // The Chronex mark (site app/icon.svg), the one place with its gradient.
  const span = h('span', { class: 'mark', 'aria-hidden': 'true', 'data-tauri-drag-region': true });
  span.innerHTML = '<svg viewBox="0 0 32 32"><defs><linearGradient id="mark" x1="16" y1="0" x2="16" y2="32" gradientUnits="userSpaceOnUse"><stop class="mark-a"/><stop offset="1" class="mark-b"/></linearGradient></defs><path fill="url(#mark)" d="M16 10.8036L12.4444 7.248V0H19.5556V7.248L16 10.8036ZM24.752 19.5556L21.1964 16L24.752 12.4444H32V19.5556H24.752ZM0 19.5556V12.4444H7.248L10.8036 16L7.248 19.5556H0ZM12.4444 32V24.752L16 21.1964L19.5556 24.752V32H12.4444ZM16 8.26667L17.7778 6.48889V1.77778H14.2222V6.48889L16 8.26667ZM14.2222 30.2222H17.7778V25.5111L16 23.7333L14.2222 25.5111V30.2222ZM25.5111 17.7778H30.2222V14.2222H25.5111L23.7333 16L25.5111 17.7778Z"/></svg>';
  return span;
};

function syncChip(s: AppState): HTMLElement {
  const { sync } = s;
  const phase = !sync.configured ? 'local' : !sync.account && sync.phase !== 'expired' ? 'off' : sync.phase === 'off' ? 'off' : sync.phase;
  const text = phase === 'idle' ? (sync.lastSyncAt ? t('sync.idle', { time: time(sync.lastSyncAt) }) : t('sync.never')) : t(`sync.${phase}` as Key);
  const glyph = { local: icons.drive, off: icons.cloud, idle: icons.cloudCheck, syncing: icons.refresh, offline: icons.cloudOff, error: icons.cloudAlert, expired: icons.cloudAlert }[phase];
  const label = sync.pending ? `${text}. ${t('sync.pending', { n: sync.pending })}` : text;
  return h('button', { type: 'button', class: `sync ${phase}`, 'data-k': 'sync', title: label, 'aria-label': label, onclick: () => go({ view: 'settings' }) },
    icon(glyph), h('span', { class: 'sync-text' }, label));
}

function topbar(s: AppState | null): HTMLElement {
  const tab = (view: 'play' | 'library') => h('button', {
    type: 'button', class: 'tab', 'data-k': `tab-${view}`, 'aria-current': ui.view === view ? 'page' : undefined, onclick: () => go({ view }),
  }, t(`nav.${view}`));
  return h('header', { class: 'topbar', 'data-tauri-drag-region': true },
    h('div', { class: 'brand', 'data-tauri-drag-region': true }, mark(), h('span', { class: 'wordmark', 'data-tauri-drag-region': true }, 'Chronex')),
    h('nav', { class: 'tabs', 'aria-label': t('nav.label') }, tab('play'), tab('library')),
    h('div', { class: 'drag', 'data-tauri-drag-region': true }),
    search(),
    s && syncChip(s),
    button('nav-settings', t('nav.settings'), () => go({ view: 'settings' }), { cls: `ghost tool ${ui.view === 'settings' ? 'on' : ''}`, icon: icons.settings, iconOnly: true }),
    h('div', { class: 'wins' },
      button('win-min', t('win.minimize'), () => windowAction('minimize'), { cls: 'win', icon: icons.minimize, iconOnly: true }),
      button('win-max', t('win.maximize'), () => windowAction('toggleMaximize'), { cls: 'win', icon: icons.maximize, iconOnly: true }),
      button('win-close', t('win.close'), () => windowAction('close'), { cls: 'win close', icon: icons.close, iconOnly: true })));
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
      : h('div', { class: 'loading', role: 'status', 'aria-label': t('load.label') },
        h('div', { class: 'stage' }, h('div', { class: 'console' }, h('div', { class: 'skeleton title' }), h('div', { class: 'skeleton line' }), h('div', { class: 'skeleton key-shape' }), h('div', { class: 'skeleton lines' })), h('div', { class: 'skeleton art' })),
        h('div', { class: 'skeleton shelf-shape' }));
  }
  if (ui.view === 'settings') return settingsView();
  if (ui.view === 'library') return libraryView();
  return playView(current());
}

/** Arrows only when the covers do not fit the row. */
function fitShelf(): void {
  const shelf = app.querySelector<HTMLElement>('.shelf');
  const items = shelf?.querySelectorAll<HTMLElement>('li');
  if (!shelf || !items?.length) return;
  const width = items[items.length - 1].getBoundingClientRect().right - items[0].getBoundingClientRect().left;
  shelf.classList.toggle('fits', width + 8 <= shelf.clientWidth);
}
addEventListener('resize', fitShelf);

let shown = '';

function render(): void {
  const s = ui.state;
  if (s) setLang(s.settings.language);
  const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('#app [data-k]')?.dataset.k;
  const selected = s && ui.view === 'play' ? current()?.id : undefined;

  const next = h('div', {}, topbar(s), s && missingBanner(s), h('main', {}, screen()), s && daybar(selected));
  morph(root, next);
  fitShelf();

  // Scroll the shelf only when the choice changes, never under the user's own scrolling.
  if ((selected ?? '') !== shown) {
    shown = selected ?? '';
    if (selected) app.querySelector(`[data-k="shelf-${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  if (focused && !document.querySelector('dialog')) {
    // The control may be gone or disabled now: fall back to the neighbour arrow or the big key.
    const again = app.querySelector<HTMLButtonElement>(`[data-k="${CSS.escape(focused)}"]`);
    const neighbour: Record<string, string> = { 'day-next': 'day-prev', 'day-prev': 'day-next', 'sign-in': 'sign-out', 'sign-out': 'sign-in', reset: 'filter-all' };
    const target = again && !again.disabled ? again : app.querySelector<HTMLElement>(`[data-k="${neighbour[focused] ?? 'key'}"]`);
    if (target && target !== document.activeElement) target.focus({ preventScroll: true });
  }
}

setRender(render);
setToast((text, error) => {
  const box = h('div', { class: `toast ${error ? 'error' : ''}` }, h('p', {}, text));
  box.append(button(`toast-${Math.random().toString(36).slice(2)}`, t('notice.close'), () => box.remove(), { cls: 'ghost arrow small', icon: icons.close, iconOnly: true }));
  toasts.append(box);
  while (toasts.children.length > 3) toasts.firstChild!.remove();
  if (!error) setTimeout(() => box.remove(), 5000); // errors stay until dismissed
});

function notice({ code, params = {} }: Notice): void {
  const shown = typeof params.hours === 'number' ? { ...params, hours: duration(params.hours) } : params;
  toast(t(`notice.${code}` as Key, shown), code === 'sync_failed' || code === 'not_detected');
}

async function load(): Promise<void> {
  loadError = false;
  render();
  try {
    const state = await api.getState();
    ui.state ??= state;
  } catch {
    loadError = true;
  }
  render();
}

addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); searchBox().focus(); searchBox().select(); return; }
  if (ui.view !== 'play' || !ui.state?.games.length || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog')) return;
  const on = document.activeElement as HTMLElement | null;
  // Arrows change the game from the body, the shelf or the key; other controls keep their own keys.
  const free = !on || on === document.body || /^(shelf-|key$)/.test(on.dataset.k ?? '');
  if (!free) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); shelfStep(e.key === 'ArrowLeft' ? -1 : 1, true); }
  if (e.key === 'Enter' && (!on || on === document.body)) { e.preventDefault(); app.querySelector<HTMLElement>('[data-k="key"]')?.click(); }
});
addEventListener('hashchange', () => { readHash(); render(); });

let today = midnight(now());
setInterval(() => {
  if (!ui.state) return;
  for (const el of app.querySelectorAll<HTMLElement>('[data-clock]')) el.textContent = clock(now() - Number(el.dataset.clock));
  if (midnight(now()) !== today) { today = midnight(now()); render(); return; }
  const bar = app.querySelector<HTMLElement>('.daybar');
  if (bar) tickDaybar(bar);
}, 1000);

readHash();
void onState(state => { ui.state = state; render(); });
void onNotice(notice);
void load();
