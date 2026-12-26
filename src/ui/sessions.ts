// Sessions: the four cards on a game's page, the last note, the window with a list of them, and notes.
import { api, now, type GameStats, type GameView, type SessionView } from '../api.ts';
import { h, icon, morph } from '../dom.ts';
import { icons } from '../icons.ts';
import { date, duration, monthYear, t, time, tn } from '../i18n.ts';
import { cached, errorText, gameOf, live, openGame, titleOf, ui } from '../store.ts';
import { button, cover, toggle } from './bits.ts';
import { confirmDeleteSession, guard, open } from './dialogs.ts';
import { sessionMenu } from './menus.ts';

const MAX_NOTE = 1000;
const list = (gameId: string) => cached<SessionView[]>(`sessions-${gameId}`, () => api.gameSessions(gameId));
const span = (s: SessionView) => (s.startedAt !== undefined && s.endedAt !== undefined ? `${time(s.startedAt)}–${time(s.endedAt)}` : '');

/** "+1 h 20 min to yesterday"; nothing to compare reads as the same. */
function change(diff: number, to: 'stats.yesterday' | 'stats.lastWeek'): string {
  const size = duration(Math.abs(diff));
  return Math.round(Math.abs(diff) * 60) === 0 ? t(`${to}.same`) : t(to, { diff: `${diff > 0 ? '+' : '−'}${size}` });
}

export function statCards(g: GameView): HTMLElement {
  const stats = cached<GameStats>(`stats-${g.id}`, () => api.gameStats(g.id));
  const s = typeof stats === 'object' ? stats : null;
  const timer = ui.state!.timer;
  // The running timer counts for today and this week before it is written down.
  const running = timer?.gameId === g.id && timer.phase === 'running' ? (now() - timer.startedAt) / 3_600_000 : 0;
  const card = (k: string, label: string, value: string, note: string) => h('div', { class: 'stat-card', 'data-k': `stat-${k}` },
    h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value num' }, value), h('span', { class: 'stat-note' }, note));
  return h('section', { class: 'stat-cards', 'aria-label': t('game.sessions') },
    card('today', t('stats.today'), s ? duration(s.today + running) : '…', s ? change(s.today + running - s.yesterday, 'stats.yesterday') : ''),
    card('week', t('stats.week'), s ? duration(s.week + running) : '…', s ? change(s.week + running - s.lastWeek, 'stats.lastWeek') : ''),
    card('average', t('game.average'), s?.sessions ? duration(s.average) : '—', ''),
    s?.sessions
      ? h('button', { type: 'button', class: 'stat-card open', 'data-k': 'sessions-open', 'aria-haspopup': 'dialog', onclick: () => sessionsWindow(g) },
        h('span', { class: 'stat-label' }, t('game.sessions')), h('span', { class: 'stat-value num' }, s.sessions),
        h('span', { class: 'stat-note' }, t('stats.all'), icon(icons.chevronRight)))
      : card('count', t('game.sessions'), s ? '0' : '…', s ? t('stats.none') : ''));
}

/** The note of the newest session that has one. */
export function lastNote(g: GameView): HTMLElement | false {
  const all = list(g.id);
  const s = Array.isArray(all) ? all.find(x => x.note) : undefined;
  return !!s && h('section', { class: 'last-note', 'data-k': 'last-note' },
    h('div', { class: 'block-head' },
      h('h2', {}, t('note.last')),
      h('span', { class: 'muted' }, `${date(s.day)} · ${duration(s.hours)}`),
      button('last-note-edit', t('note.edit'), () => noteDialog(s), { icon: icons.pencil, cls: 'ghost' })),
    h('p', { class: 'note-text clamp-3' }, s.note!));
}

/** Writing a note; `after` a session that has just ended, leaving is "Skip". */
export function noteDialog(s: { id?: string; gameId: string; day: number; hours: number; note?: string }, after = false): void {
  const before = s.note ?? '';
  const left = h('p', { class: 'hint', role: 'status' });
  const error = h('p', { class: 'error', role: 'alert' });
  const area = h('textarea', { 'data-k': 'note-text', rows: 5, maxlength: MAX_NOTE, 'aria-label': t('note.title') });
  area.value = before;
  area.autofocus = true;
  const count = () => { const n = MAX_NOTE - area.value.length; left.textContent = n < 100 ? t('note.left', { n }) : ''; };
  const save = async () => {
    if (area.value.trim() === before) return dialog.close();
    try {
      await api.setNote(s.id!, area.value);
      dialog.close();
    } catch (e) {
      error.textContent = errorText(e);
    }
  };
  area.addEventListener('input', count);
  area.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } });
  const dialog: HTMLDialogElement = open(t('note.title'),
    h('p', { class: 'muted' }, `${titleOf(s.gameId)} · ${date(s.day)} · ${duration(s.hours)}`),
    area, left, error,
    h('div', { class: 'actions end' },
      button('note-cancel', t(after ? 'note.skip' : 'add.cancel'), () => dialog.close()),
      button('note-save', t('edit.save'), () => void save(), { cls: 'primary', icon: icons.check })));
  dialog.classList.add('note');
  // "Skip" says what it does; only Escape asks first.
  guard(dialog, () => area.value !== before);
  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
  count();
}

const STEP = 100;

/** Every session of a game, or of the whole library, by month; rows are added as the list is scrolled. */
export function sessionsWindow(g?: GameView): void {
  const ask = () => (g ? list(g.id) : cached<SessionView[]>('sessions-all', api.allSessions));
  let limit = STEP, onlyNotes = false;
  const opened = new Set<string>();
  const total = h('p', { class: 'muted', role: 'status' });
  const filterRow = toggle('sessions-noted', false, on => { onlyNotes = on; limit = STEP; box.scrollTop = 0; draw(); }, t('sessions.noted'));
  const filter = filterRow.querySelector('input')!;
  const box = h('div', { class: 'sess-scroll' });

  // In the library's window a row says whose it is, and a press on it opens that game.
  const when = (s: SessionView) => {
    const parts = [h('span', {}, date(s.day)), h('span', { class: 'muted' }, span(s))];
    const of = g ? undefined : gameOf(s.gameId);
    return !of ? parts : [
      h('button', { type: 'button', class: 'sess-game', 'data-k': `sess-game-${s.id}`, title: of.title, },
        cover(of), h('span', {}, of.title)),
      h('span', { class: 'sess-when' }, ...parts),
    ];
  };

  const row = (s: SessionView) => {
    const of = g ? undefined : gameOf(s.gameId);
    // The whole row leads to the game, except its own buttons and a press that ended selecting text.
    const press = (e: Event) => {
      const li = e.currentTarget as HTMLElement, picked = getSelection();
      if ((e.target as Element).closest('button:not(.sess-game)') || (picked && !picked.isCollapsed && picked.containsNode(li, true))) return;
      dialog.close();
      openGame(of!.id);
    };
    const note = t(s.note ? 'note.edit' : 'note.add');
    return h('li', { 'data-k': `session-${s.id}`, class: of ? 'opens' : '', oncontextmenu: sessionMenu(s, !g), onclick: of ? press : undefined },
      h('div', { class: g ? 'sess-line' : 'sess-line of-all' },
        ...when(s),
        s.pending ? h('span', { class: 'pending', role: 'img', title: t('sessions.pending'), 'aria-label': t('sessions.pending') }, icon(icons.cloudOff)) : h('span', {}),
        h('span', { class: 'num' }, duration(s.hours)),
        h('button', {
          type: 'button', class: `btn square ghost note-btn ${s.note ? 'has' : ''}`, 'data-k': `note-${s.id}`, onclick: () => noteDialog(s),
          'aria-label': `${note}: ${date(s.day)} ${span(s)}`, title: note,
        }, icon(s.note ? icons.note : icons.notePlus)),
        h('button', {
          type: 'button', class: 'btn square ghost row-trash', 'data-k': `del-${s.id}`, onclick: () => confirmDeleteSession(s),
          'aria-label': `${t('menu.deleteSession')} ${date(s.day)}, ${duration(s.hours)}`, title: t('menu.deleteSession'),
        }, icon(icons.trash))),
      !!s.note && h('p', { class: `note-text ${opened.has(s.id) ? '' : 'clamp-2'}`, 'data-k': `note-of-${s.id}` }, s.note),
      !!s.note && h('button', {
        type: 'button', class: 'note-toggle', 'data-k': `note-more-${s.id}`, 'aria-expanded': String(opened.has(s.id)), hidden: !opened.has(s.id),
        onclick: () => { if (!opened.delete(s.id)) opened.add(s.id); draw(); },
      }, t(opened.has(s.id) ? 'note.less' : 'note.more')));
  };
  // Only a note that does not fit two lines offers to unfold, which is known once it is on screen.
  const fit = () => {
    for (const p of box.querySelectorAll<HTMLElement>('.note-text.clamp-2')) (p.nextElementSibling as HTMLElement).hidden = p.scrollHeight <= p.clientHeight + 1;
  };
  new ResizeObserver(fit).observe(box);

  const draw = () => {
    // Leaving the dashboard (a row's "Open") closes the library's window.
    if (!g && ui.view !== 'dashboard') return dialog.close();
    let all = ask();
    if (!g && Array.isArray(all)) all = all.filter(s => gameOf(s.gameId));
    if (!Array.isArray(all)) {
      total.textContent = t(all === 'error' ? 'sessions.error' : 'sessions.loading');
      return;
    }
    const noted = all.filter(s => s.note).length;
    if (!noted) onlyNotes = filter.checked = false;
    filterRow.hidden = !noted;
    const chosen = onlyNotes ? all.filter(s => s.note) : all;
    total.textContent = tn('sessions', chosen.length);
    // Whole months give the sums; only the first rows are built.
    const months = new Map<number, SessionView[]>();
    for (const s of chosen) {
      const d = new Date(s.day), key = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      months.set(key, [...(months.get(key) ?? []), s]);
    }
    let left = limit;
    const groups: HTMLElement[] = [];
    for (const [month, of] of months) {
      if (left <= 0) break;
      groups.push(h('section', { 'data-k': `month-${month}` },
        h('h3', {}, h('span', {}, monthYear(month)), h('span', { class: 'num muted' }, duration(of.reduce((n, s) => n + s.hours, 0)))),
        h('ul', {}, ...of.slice(0, left).map(row))));
      left -= of.length;
    }
    morph(box, h('div', {}, ...(groups.length ? groups : [h('p', { class: 'hint' }, t('sessions.empty'))])));
    fit();
  };
  box.addEventListener('scroll', () => {
    const all = ask();
    if (Array.isArray(all) && limit < all.length && box.scrollTop + box.clientHeight > box.scrollHeight - 400) { limit += STEP; draw(); }
  });

  const dialog: HTMLDialogElement = open(t('game.sessions'),
    h('div', { class: 'sess-head' }, g && h('p', {}, h('strong', {}, g.title)), total, filterRow), box,
    h('div', { class: 'actions end' }, button('sessions-close', t('win.close'), () => dialog.close())));
  dialog.classList.add('sessions-window');
  live.add(draw);
  dialog.addEventListener('close', () => live.delete(draw));
  draw();
}
