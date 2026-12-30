// What the window and the phone both say around their screens.
import { api, type AppState, type Notice } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { date, duration, t, time, tn, type Key } from '../i18n.ts';
import { go, run, toast, ui, type ToastAction } from '../store.ts';
import { button } from './bits.ts';
import { celebrate } from './levelup.ts';
import { noteDialog } from './sessions.ts';
import { askName } from './profileEdit.ts';
import { offer } from './unlock.ts';

export function missingBanner(s: AppState): HTMLElement | null {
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

export function notice({ code, params = {} }: Notice): void {
  const shown = typeof params.hours === 'number' ? { ...params, hours: duration(params.hours) } : params;
  const xp = typeof params.xp === 'number' ? ` · +${Math.round(params.xp)} XP` : '';
  toast(t(`notice.${code}` as Key, shown) + xp, code === 'sync_failed' || code === 'not_detected' || code === 'delete_kept');
}

/** An import is being read, or an empty library is being filled from Drive. */
export function loading(): boolean {
  const s = ui.state;
  return ui.importing || (!!s && !s.games.length && s.sync.phase === 'syncing' && !s.sync.lastSyncAt);
}

/** Toasts in `host`; an error stays until it is dismissed. */
export const toaster = (host: HTMLElement) => (text: string, error: boolean, action?: ToastAction) => {
  const box = h('div', { class: `toast ${error ? 'error' : ''}` }, h('p', {}, text));
  if (action) box.append(button(`toast-act-${Math.random().toString(36).slice(2)}`, action.label, () => { box.remove(); action.run(); }, { cls: 'link' }));
  box.append(button(`toast-${Math.random().toString(36).slice(2)}`, t('notice.close'), () => box.remove(), { cls: 'ghost square', icon: icons.close, iconOnly: true }));
  host.append(box);
  while (host.children.length > 3) host.firstChild!.remove();
  if (!error) setTimeout(() => box.remove(), action ? 10_000 : 5000);
};

const asked = new Set<string>(); // sessions whose note has been asked for

/** The windows that come by themselves, after a redraw: a new level, a session's note, achievements. */
export function interrupts(s: AppState | null, corner: HTMLElement, busy: boolean): void {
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
  // The nickname, after the windows above and before the achievements; never over a game that is being timed.
  if (s) askName(s, !busy && !ui.finishing && !ui.signingIn && !document.hidden && !s.timer && !s.level.celebrate && !s.askNote);
  offer(corner, busy || ui.finishing || ui.signingIn || !s || s.timer?.phase === 'waiting' || !!s.level.celebrate || !!s.askNote || !!document.querySelector('dialog.note'));
}
