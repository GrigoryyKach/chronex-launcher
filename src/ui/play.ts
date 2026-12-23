// The Play screen: one game on stage, one key that is also the clock, a shelf under it.
import { api, now, type GameView, type SessionView } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { clock, date, duration, t, time } from '../i18n.ts';
import { chooseFile, go, importFile, render, run, shelfOrder, signIn, titleOf, ui } from '../store.ts';
import { button, cover, statusTag } from './bits.ts';
import { addGameDialog, confirmDiscard } from './dialogs.ts';

export function playView(game: GameView | undefined): HTMLElement {
  if (!game) return firstRun();
  const shelf = shelfOrder(ui.state!.games);
  return h('div', { class: 'play' },
    h('div', { class: 'stage' },
      h('section', { class: 'console', 'aria-label': game.title },
        h('h1', { class: `stage-title ${game.title.length > 34 ? 'long' : ''}`, title: game.title }, game.title),
        facts(game),
        key(game),
        game.launch && fileRow(game),
        sessions(game)),
      art(game)),
    shelfRow(shelf, game));
}

function facts(g: GameView): HTMLElement {
  const pair = (label: string, value: string | HTMLElement) => h('div', {}, h('dt', {}, label), h('dd', {}, value));
  return h('dl', { class: 'facts' },
    pair(t('game.hours'), duration(g.hours)),
    pair(t('game.last'), g.lastPlayedAt ? date(g.lastPlayedAt) : t('game.never')),
    g.rating !== undefined && pair(t('game.rating'), String(g.rating)),
    pair(t('game.status'), statusTag(g)));
}

/** The one big control. While this game is timed, the same place is the clock. */
function key(g: GameView): HTMLElement {
  const timer = ui.state!.timer;
  if (timer?.gameId === g.id) {
    const waiting = timer.phase === 'waiting';
    return h('div', { class: `key running ${waiting ? 'waiting' : ''}` },
      h('p', { class: 'key-state', role: 'status' }, waiting ? t('key.waiting') : timer.watching ? t('key.auto') : t('key.manual')),
      h('p', { class: 'clock', 'data-clock': timer.startedAt, role: 'timer' }, clock(now() - timer.startedAt)),
      h('div', { class: 'key-actions' },
        button('key', t('key.stop'), () => void run(api.stopTimer()), { cls: 'primary big', icon: icons.square }),
        button('discard', t('key.discard'), () => confirmDiscard(), { cls: 'ghost' })));
  }
  const busy = !!timer;
  const ready = g.launch?.exists;
  return h('div', { class: 'key' },
    ready
      ? button('key', t('key.play'), () => void run(api.play(g.id)), { cls: 'primary huge', icon: icons.play, disabled: busy })
      : button('key', t('key.choose'), () => void chooseFile(g.id), { cls: 'primary huge', icon: icons.file }),
    !ready && button('timer-only', t('key.timerOnly'), () => void run(api.startTimer(g.id)), { icon: icons.timer, disabled: busy }),
    timer && h('p', { class: 'elsewhere' },
      h('span', {}, t('key.elsewhere', { title: titleOf(timer.gameId) })),
      button('show-running', t('key.show'), () => go({ selected: timer.gameId }), { cls: 'link' })));
}

function fileRow(g: GameView): HTMLElement {
  const l = g.launch!;
  return h('div', { class: `file ${l.exists ? '' : 'gone'}` },
    h('div', { class: 'file-id' },
      icon(l.exists ? icons.file : icons.alert),
      h('div', {}, h('p', { class: 'file-name', title: l.name }, l.name), h('p', { class: 'file-path', title: l.path }, h('bdi', {}, l.path)))),
    !l.exists && h('p', { class: 'file-note error' }, t('file.gone')),
    l.exists && !l.watchable && h('p', { class: 'file-note' }, t('file.manual')),
    h('div', { class: 'file-actions' },
      l.steam && h('label', { class: 'check' },
        h('input', { type: 'checkbox', 'data-k': 'via-steam', checked: l.viaSteam, onchange: (e: Event) => void run(api.setViaSteam(g.id, (e.target as HTMLInputElement).checked)) }),
        h('span', {}, t('file.steam'))),
      button('file-change', t('file.change'), () => void chooseFile(g.id), { cls: 'link' }),
      button('file-remove', t('file.remove'), () => void run(api.unbindFile(g.id)), { cls: 'link' })));
}

/** Last answer per game, drawn at once; a redraw follows only when a new answer differs. */
const lists = new Map<string, SessionView[] | 'error'>();

function sessions(g: GameView): HTMLElement {
  const list = lists.get(g.id);
  const answer = (next: SessionView[] | 'error') => {
    if (JSON.stringify(next) === JSON.stringify(lists.get(g.id))) return;
    lists.set(g.id, next);
    render();
  };
  void api.gameSessions(g.id).then(answer, () => answer('error'));
  return h('section', { class: 'sessions' }, h('h2', {}, t('sessions.title')),
    h('div', { 'aria-live': 'polite' },
      !list ? h('div', { class: 'skeleton lines', 'aria-label': t('sessions.loading') })
        : list === 'error' ? h('p', { class: 'hint' }, t('sessions.error'))
        : list.length ? sessionList(list.slice(0, 5)) : h('p', { class: 'hint' }, t('sessions.empty'))));
}

function sessionList(list: SessionView[]): HTMLElement {
  return h('ul', {}, ...list.map(s => h('li', {},
    h('span', {}, date(s.day)),
    h('span', { class: 'muted' }, s.startedAt !== undefined && s.endedAt !== undefined ? `${time(s.startedAt)}–${time(s.endedAt)}` : ''),
    s.pending ? h('span', { class: 'pending', title: t('sessions.pending'), 'aria-label': t('sessions.pending') }, icon(icons.cloudOff)) : h('span', {}),
    h('span', { class: 'num' }, duration(s.hours)))));
}

function art(g: GameView): HTMLElement {
  const box = h('div', { class: 'art', 'data-keep': `${g.id} ${g.steamAppId} ${g.coverUrl} ${g.title}` }, h('p', { class: 'art-title', 'aria-hidden': 'true' }, g.title));
  const hero = g.steamAppId && /^\d+$/.test(g.steamAppId) ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.steamAppId}/library_hero.jpg` : '';
  const sources = [{ src: hero, cls: 'hero' }, { src: g.coverUrl, cls: 'dim' }].filter(s => s.src);
  const next = () => {
    const source = sources.shift();
    if (!source) return;
    const img = h('img', { src: source.src, class: source.cls, alt: '', loading: 'lazy', draggable: 'false' });
    img.addEventListener('error', () => { img.remove(); next(); });
    img.addEventListener('load', () => box.classList.add('has-art'));
    box.append(img);
  };
  next();
  return box;
}

function shelfRow(games: GameView[], selected: GameView): HTMLElement {
  const step = (by: number, focus: boolean) => {
    const i = games.findIndex(g => g.id === selected.id);
    const next = games[(i + by + games.length) % games.length];
    go({ selected: next.id });
    if (focus) document.querySelector<HTMLElement>(`[data-k="shelf-${CSS.escape(next.id)}"]`)?.focus();
  };
  shelfStep = step;
  return h('nav', { class: 'shelf', 'aria-label': t('shelf.label') },
    h('ul', { class: 'shelf-track', 'data-scroll': 'shelf' }, ...games.map(g => h('li', {},
      h('button', {
        type: 'button', class: 'shelf-item', 'data-k': `shelf-${g.id}`, title: g.title, 'aria-label': g.title,
        'aria-current': g.id === selected.id ? 'true' : undefined, tabindex: g.id === selected.id ? '0' : '-1',
        onclick: () => go({ selected: g.id }),
        onkeydown: (e: KeyboardEvent) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (g.id !== selected.id) go({ selected: g.id });
          document.querySelector<HTMLElement>('[data-k="key"]')?.click();
        },
      }, cover(g))))),
    button('shelf-prev', t('shelf.prev'), () => step(-1, false), { cls: 'ghost arrow', icon: icons.left, iconOnly: true }),
    button('shelf-next', t('shelf.next'), () => step(1, false), { cls: 'ghost arrow', icon: icons.right, iconOnly: true }));
}

/** Set by the last shelf drawn; the window's arrow keys use it. */
export let shelfStep: (by: number, focus: boolean) => void = () => {};

function firstRun(): HTMLElement {
  const sync = ui.state!.sync;
  return h('div', { class: 'first' },
    h('h1', {}, t('first.title')),
    h('p', {}, t('first.text')),
    h('div', { class: 'first-actions' },
      button('first-signin', ui.signingIn ? t('set.signing') : t('first.signin'), () => void signIn(), { cls: 'primary big', icon: icons.login, disabled: !sync.configured || !!sync.account || ui.signingIn }),
      !sync.account && button('first-import', t('first.import'), () => void importFile(), { cls: 'big', icon: icons.upload }),
      button('first-add', t('first.add'), () => addGameDialog(), { cls: 'big', icon: icons.plus })),
    !sync.configured && h('p', { class: 'hint' }, t('set.nokeys')));
}
