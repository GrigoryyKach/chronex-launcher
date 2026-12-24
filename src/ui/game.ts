// A game's page: its picture with the one big key that is also the clock, status, facts, file, sessions.
import { api, now, type GameView, type SessionView, type Status } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { clock, date, duration, t, time } from '../i18n.ts';
import { cached, chooseFile, goBack, go, run, ui } from '../store.ts';
import { beatBlock } from './beat.ts';
import { art, button, cover } from './bits.ts';
import { confirmDiscard, editGameDialog, pickStatus } from './dialogs.ts';
import { gameMore, sessionMenu, sessionMore } from './menus.ts';

const STATUSES: Status[] = ['PLANS', 'PLAYING', 'DONE', 'DROPPED'];

export function gameView(g: GameView): HTMLElement {
  const answer = cached<SessionView[]>(`sessions-${g.id}`, () => api.gameSessions(g.id));
  const gone = g.launch && !g.launch.exists;
  return h('div', { class: 'page game', 'data-scroll': `game-${g.id}` },
    h('div', { class: 'banner' },
      art(g),
      button('back', t('game.back'), goBack, { cls: 'back', icon: icons.back }),
      h('div', { class: 'banner-bar' }, h('div', { class: 'banner-col' },
        cover(g),
        h('div', { class: 'headline' },
          h('h1', { class: g.title.length > 34 ? 'long' : '', title: g.title }, g.title),
          gone ? h('p', { class: 'error' }, t('file.gone'))
            : h('p', { class: 'muted' }, `${duration(g.hours)} · ${g.lastPlayedAt ? t('dash.last', { date: date(g.lastPlayedAt) }) : t('game.never')}`)),
        key(g)))),
    h('div', { class: 'page-col game-cols' },
      h('div', { class: 'game-main' }, status(g), sessions(answer)),
      h('aside', {}, facts(g, Array.isArray(answer) ? answer : undefined), beatBlock(g), fileRow(g))));
}

/** The one big control. While this game is timed, the same place is the clock. */
function key(g: GameView): HTMLElement {
  const timer = ui.state!.timer;
  if (timer?.gameId === g.id) {
    const waiting = timer.phase === 'waiting';
    return h('div', { class: `key running ${waiting ? 'waiting' : ''}` },
      h('div', { class: 'key-time' },
        h('p', { class: 'clock', 'data-clock': timer.startedAt, role: 'timer' }, clock(now() - timer.startedAt)),
        h('p', { class: 'key-state', role: 'status' }, waiting ? t('key.waiting') : timer.watching ? t('key.auto') : t('key.manual'))),
      h('div', { class: 'key-actions' },
        button('key', t('key.stop'), () => void run(api.stopTimer()), { cls: 'primary big', icon: icons.square }),
        button('discard', t('key.discard'), () => confirmDiscard(), { cls: 'ghost' })));
  }
  const busy = !!timer;
  const ready = g.launch?.exists;
  return h('div', { class: 'key' },
    h('div', { class: 'key-actions' },
      ready
        ? button('key', t('key.play'), () => void run(api.play(g.id)), { cls: 'primary huge', icon: icons.play, disabled: busy })
        : button('key', t('key.choose'), () => void chooseFile(g.id), { cls: 'primary huge', icon: icons.file }),
      !ready && button('timer-only', t('key.timerOnly'), () => void run(api.startTimer(g.id)), { cls: 'big', icon: icons.timer, disabled: busy })),
    busy && h('p', { class: 'key-state' }, t('key.busy')));
}

function status(g: GameView): HTMLElement {
  return h('section', { class: 'status' },
    h('div', { class: 'block-head' },
      h('h2', {}, t('game.status')),
      h('div', { class: 'actions' },
        button('edit', t('game.edit'), () => editGameDialog(g), { icon: icons.pencil }),
        h('button', { type: 'button', class: 'btn icon-btn', 'data-k': 'more', 'aria-label': t('menu.more'), title: t('menu.more'), 'aria-haspopup': 'menu', onclick: gameMore(g) }, icon(icons.more)))),
    h('div', { class: 'segmented', role: 'group', 'aria-label': t('game.status') }, ...STATUSES.map(s => h('button', {
      type: 'button', class: `seg s-${s}`, 'data-k': `status-${s}`, 'aria-pressed': String(g.current === s),
      disabled: g.doneBefore && s === 'PLANS', title: g.doneBefore && s === 'PLANS' ? t('game.noPlans') : undefined,
      onclick: () => pickStatus(g, s),
    }, s === 'DONE' && g.doneCount > 1 ? `${t('status.DONE')} ×${g.doneCount}` : t(`status.${s}`)))),
    g.doneBefore && h('div', { class: 'replay' },
      g.replaying && h('p', { class: 'replay-now' }, t('status.replaying')),
      h('p', { class: 'hint' }, t('game.finishedBefore', { date: g.finishedAt ? date(g.finishedAt) : '—' })),
      g.replaying && h('p', { class: 'hint' }, t('game.pressDone', { year: new Date(now()).getFullYear() }))));
}

function facts(g: GameView, list: SessionView[] | undefined): HTMLElement {
  const pair = (label: string, value: string | Node, cls = '') => h('div', {}, h('dt', {}, label), h('dd', { class: cls }, value));
  return h('dl', { class: 'facts' },
    pair(t('game.hours'), duration(g.hours), 'time'),
    pair(t('game.first'), g.firstLaunchAt ? date(g.firstLaunchAt) : t('game.never')),
    pair(t('game.last'), g.lastPlayedAt ? date(g.lastPlayedAt) : t('game.never')),
    g.finishedAt !== undefined && pair(t('game.finished'), date(g.finishedAt), 's-DONE'),
    pair(t('game.rating'), g.rating === undefined ? '—' : `${g.rating} / 10`),
    pair(t('game.platforms'), g.platforms.join(', ') || '—'),
    g.hasPlatinum && pair(t('platinum'), icon(icons.trophy), 'platinum'),
    pair(t('game.sessions'), list ? String(list.length) : '…'),
    pair(t('game.average'), list?.length ? duration(list.reduce((n, s) => n + s.hours, 0) / list.length) : '—'));
}

function fileRow(g: GameView): HTMLElement {
  const l = g.launch;
  return h('section', { class: `file ${l && !l.exists ? 'gone' : ''}` },
    h('h2', {}, t('file.title')),
    !l && h('p', { class: 'hint' }, t('file.none')),
    !!l && h('div', { class: 'file-id' },
      icon(l.exists ? icons.file : icons.alert),
      h('div', {}, h('p', { class: 'file-name', title: l.name }, l.name), h('p', { class: 'file-path', title: l.path }, h('bdi', {}, l.path)))),
    !!l && l.exists && !l.watchable && h('p', { class: 'hint' }, t('file.manual')),
    !!l && h('div', { class: 'file-actions' },
      l.steam && h('label', { class: 'check' },
        h('input', { type: 'checkbox', 'data-k': 'via-steam', checked: l.viaSteam, onchange: (e: Event) => void run(api.setViaSteam(g.id, (e.target as HTMLInputElement).checked)) }),
        h('span', {}, t('file.steam'))),
      button('file-change', t('file.change'), () => void chooseFile(g.id), { cls: 'link' }),
      button('file-remove', t('file.remove'), () => void run(api.unbindFile(g.id)), { cls: 'link' })));
}

function sessions(list: SessionView[] | 'error' | undefined): HTMLElement {
  const all = Array.isArray(list) ? list : [];
  return h('section', { class: 'sessions' }, h('h2', {}, t('game.sessions')),
    h('div', { 'aria-live': 'polite' },
      !list ? h('div', { class: 'skeleton short', 'aria-label': t('sessions.loading') })
        : list === 'error' ? h('p', { class: 'hint' }, t('sessions.error'))
          : !all.length ? h('p', { class: 'hint' }, t('sessions.empty'))
            : h('ul', {}, ...(ui.allSessions ? all : all.slice(0, 10)).map(s => h('li', { 'data-k': `session-${s.id}`, oncontextmenu: sessionMenu(s, false) },
              h('span', {}, date(s.day)),
              h('span', { class: 'muted' }, s.startedAt !== undefined && s.endedAt !== undefined ? `${time(s.startedAt)}–${time(s.endedAt)}` : ''),
              s.pending ? h('span', { class: 'pending', role: 'img', title: t('sessions.pending'), 'aria-label': t('sessions.pending') }, icon(icons.cloudOff)) : h('span', {}),
              h('span', { class: 'num' }, duration(s.hours)),
              h('button', { type: 'button', class: 'btn square ghost row-more', 'data-k': `more-${s.id}`, 'aria-label': `${t('menu.more')}: ${date(s.day)}, ${duration(s.hours)}`, title: t('menu.more'), 'aria-haspopup': 'menu', onclick: sessionMore(s) }, icon(icons.more)))))),
    all.length > 10 && button('show-all', t(ui.allSessions ? 'sessions.less' : 'sessions.all', { n: all.length }), () => go({ allSessions: !ui.allSessions }), { cls: 'link' }));
}
