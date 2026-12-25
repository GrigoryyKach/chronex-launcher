// What each thing offers on the right button. Text fields and selected text are handled here too.
import { api, clipboard, type GameView, type SessionView, type Status } from '../api.ts';
import { icons } from '../icons.ts';
import { date, duration, t } from '../i18n.ts';
import { chooseFile, openGame, run, ui } from '../store.ts';
import { confirmDeleteGame, confirmDeleteSession, pickStatus } from './dialogs.ts';
import { editGame } from './editor.ts';
import { noteDialog } from './sessions.ts';
import { asContextMenu, closeMenu, openMenu, type Item } from './menu.ts';

const STATUSES: Status[] = ['PLANS', 'PLAYING', 'DONE', 'DROPPED'];

function gameItems(g: GameView): Item[] {
  const timer = ui.state!.timer;
  const mine = timer?.gameId === g.id;
  const onPage = ui.view === 'game' && ui.selected === g.id;
  // A phone only times: nothing to launch and no file to choose.
  const phone = ui.state!.platform === 'android';
  const play: Item = mine
    ? { k: 'menu-play', label: t('key.stop'), icon: icons.square, run: () => void run(api.stopTimer()) }
    : phone
      ? { k: 'menu-play', label: t('key.timerOnly'), icon: icons.timer, disabled: !!timer, run: () => void run(api.startTimer(g.id)) }
    : g.launch?.exists
      ? { k: 'menu-play', label: t('key.play'), icon: icons.play, disabled: !!timer, run: () => void run(api.play(g.id)) }
      : { k: 'menu-play', label: t('key.choose'), icon: icons.file, run: () => void chooseFile(g.id) };
  return [
    play,
    ...(onPage ? [] : [{ k: 'menu-open', label: t('menu.open'), icon: icons.open, run: () => openGame(g.id) }]),
    'sep',
    ...STATUSES.map((s): Item => ({
      k: `menu-status-${s}`, label: t(`status.${s}`), checked: g.current === s, disabled: g.doneBefore && s === 'PLANS',
      run: () => pickStatus(g, s),
    })),
    'sep',
    { k: 'menu-edit', label: t('menu.edit'), icon: icons.pencil, run: () => editGame(g) },
    { k: 'menu-delete', label: t('menu.deleteGame'), icon: icons.trash, danger: true, disabled: mine, run: () => void confirmDeleteGame(g) },
  ];
}

// Only the right button has a place of its own; a keyboard request reports another one.
const point = (e: MouseEvent) => (e.button === 2 ? { x: e.clientX, y: e.clientY } : undefined);
/** The thing clicked, or the button inside it that can take the focus back. */
const holder = (e: Event) => {
  const el = e.currentTarget as HTMLElement;
  // A row's menu belongs to its "more" button, not to whichever button comes first.
  return el.matches('button') ? el : el.querySelector<HTMLElement>('[aria-haspopup="menu"]') ?? el.querySelector('button')!;
};

/** For `oncontextmenu` of anything that stands for a game. */
export const gameMenu = (g: GameView) => (e: MouseEvent) => {
  e.preventDefault();
  openMenu(gameItems(g), g.title, holder(e), point(e));
};

/** For a "more" button: the same menu, hanging under it. */
export const gameMore = (g: GameView) => (e: Event) => openMenu(gameItems(g), g.title, e.currentTarget as HTMLElement);

function sessionItems(s: SessionView, withOpen: boolean): Item[] {
  return [
    ...(withOpen ? [{ k: 'menu-open', label: t('menu.open'), icon: icons.open, run: () => openGame(s.gameId) }, 'sep' as const] : []),
    { k: 'menu-note', label: t(s.note ? 'note.edit' : 'note.add'), icon: icons.note, run: () => noteDialog(s) },
    { k: 'menu-delete-session', label: t('menu.deleteSession'), icon: icons.trash, danger: true, run: () => confirmDeleteSession(s) },
  ];
}

// The phone's sheet shows the name, so there it says which session.
const sessionName = (s: SessionView) => (ui.state!.platform === 'android' ? `${date(s.day)} · ${duration(s.hours)}` : t('sessions.title'));

export const sessionMenu = (s: SessionView, withOpen: boolean) => (e: MouseEvent) => {
  e.preventDefault();
  openMenu(sessionItems(s, withOpen), sessionName(s), holder(e), point(e));
};

export const sessionMore = (s: SessionView, withOpen = false) => (e: Event) => openMenu(sessionItems(s, withOpen), sessionName(s), e.currentTarget as HTMLElement);

type Field = HTMLInputElement | HTMLTextAreaElement;
const textField = (el: Element | null): el is Field => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|url|number|password)$/.test(el.type));

// A secret key goes in and never comes out: no copying, cutting or dragging from a password field.
const secret = (el: EventTarget | null) => el instanceof HTMLInputElement && el.type === 'password';
for (const type of ['copy', 'cut', 'dragstart']) document.addEventListener(type, e => { if (secret(e.target)) e.preventDefault(); }, true);
document.addEventListener('keydown', e => {
  if (secret(e.target) && (((e.ctrlKey || e.metaKey) && ['KeyC', 'KeyX', 'Insert'].includes(e.code)) || (e.shiftKey && e.code === 'Delete'))) e.preventDefault();
}, true);

function fieldItems(field: Field): Item[] {
  // A number field has no selection API: there the page's selection tells.
  const chosen = field.selectionStart === null ? String(getSelection()) !== '' : field.selectionStart !== field.selectionEnd;
  const act = (fn: () => void) => () => { field.focus(); fn(); };
  const items: Item[] = [
    { k: 'menu-cut', label: t('menu.cut'), icon: icons.cut, disabled: !chosen || field.readOnly, run: act(() => clipboard.write('cut')) },
    { k: 'menu-copy', label: t('menu.copy'), icon: icons.copy, disabled: !chosen, run: act(() => clipboard.write('copy')) },
    {
      k: 'menu-paste', label: t('menu.paste'), icon: icons.paste, disabled: field.readOnly,
      // No text in the clipboard is an error to the plugin, and nothing to say to the user.
      run: () => void clipboard.read().catch(() => '').then(text => {
        if (!text) return;
        field.focus();
        document.execCommand('insertText', false, text);
      }),
    },
    'sep',
    { k: 'menu-all', label: t('menu.all'), icon: icons.selectAll, disabled: !field.value, run: act(() => field.select()) },
  ];
  return secret(field) ? items.filter(x => x === 'sep' || (x.k !== 'menu-cut' && x.k !== 'menu-copy')) : items;
}

// The webview's menu never shows. Elements with their own menu have handled the event already.
document.addEventListener('contextmenu', e => {
  // On a phone a long press in a field keeps Android's own selection and paste.
  if (ui.state?.platform === 'android' && textField(e.target as Element)) return;
  const handled = e.defaultPrevented;
  e.preventDefault();
  if (handled) return;
  const target = e.target as Element;
  if (target.closest('.menu')) return;
  if (textField(target)) return openMenu(fieldItems(target), t('menu.text'), target, point(e));
  const selection = getSelection();
  if (selection && !selection.isCollapsed && selection.containsNode(target, true) && target instanceof HTMLElement) {
    return openMenu([{ k: 'menu-copy', label: t('menu.copy'), icon: icons.copy, run: () => clipboard.write('copy') }], t('menu.text'), target, point(e));
  }
  closeMenu();
});

addEventListener('keydown', e => {
  if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
  e.preventDefault(); // or the webview raises its own event too
  if (document.activeElement instanceof HTMLElement) asContextMenu(document.activeElement);
});

addEventListener('hashchange', () => closeMenu());
