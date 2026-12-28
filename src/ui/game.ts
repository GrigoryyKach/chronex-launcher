// A game's page: its picture with the one big key that is also the clock, status, facts, file, sessions.
import { money } from '../achievements.ts';
import { api, now, type GameDetail, type GameView, type Status } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { hoursShort, clock, date, lang, monthName, t } from '../i18n.ts';
import { cached, chooseFile, goBack, go, run, ui } from '../store.ts';
import { beatBlock } from './beat.ts';
import { art, button, cover, toggle } from './bits.ts';
import { confirmDiscard, pickStatus } from './dialogs.ts';
import { editGame } from './editor.ts';
import { gameMore } from './menus.ts';
import { lastNote, statCards } from './sessions.ts';

export const STATUSES: Status[] = ['PLANS', 'PLAYING', 'DONE', 'DROPPED'];

export function gameView(g: GameView): HTMLElement {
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
            : h('p', { class: 'muted' }, `${hoursShort(g.hours)} · ${g.lastPlayedAt ? t('dash.last', { date: date(g.lastPlayedAt) }) : t('game.never')}`)),
        key(g)))),
    h('div', { class: 'page-col game-cols' },
      h('div', { class: 'game-main' }, status(g), statCards(g), lastNote(g), history(g)),
      h('aside', {}, facts(g), beatBlock(g), fileRow(g))));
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
        button('edit', t('game.edit'), () => editGame(g), { icon: icons.pencil }),
        h('button', { type: 'button', class: 'btn icon-btn', 'data-k': 'more', 'aria-label': t('menu.more'), title: t('menu.more'), 'aria-haspopup': 'menu', onclick: gameMore(g) }, icon(icons.more)))),
    ...statusChoice(g));
}

/** The four statuses and what a replay has to say. */
export function statusChoice(g: GameView): (Node | false)[] {
  return [
    h('div', { class: 'segmented', role: 'group', 'aria-label': t('game.status') }, ...STATUSES.map(s => h('button', {
      type: 'button', class: `seg s-${s}`, 'data-k': `status-${s}`, 'aria-pressed': String(g.current === s),
      disabled: g.doneBefore && s === 'PLANS', title: g.doneBefore && s === 'PLANS' ? t('game.noPlans') : undefined,
      onclick: () => pickStatus(g, s),
    }, s === 'DONE' && g.doneCount > 1 ? `${t('status.DONE')} ×${g.doneCount}` : t(`status.${s}`)))),
    g.doneBefore && h('div', { class: 'replay' },
      g.replaying && h('p', { class: 'replay-now' }, t('status.replaying')),
      h('p', { class: 'hint' }, t('game.finishedBefore', { date: g.finishedAt ? date(g.finishedAt) : '—' })),
      g.replaying && h('p', { class: 'hint' }, t('game.pressDone', { year: new Date(now()).getFullYear() }))),
  ];
}

export function facts(g: GameView): HTMLElement {
  const cash = (n: number) => money(n, lang, ui.state!.currency);
  const pair = (label: string, value: string | Node, cls = '') => h('div', {}, h('dt', {}, label), h('dd', { class: cls }, value));
  return h('dl', { class: 'facts' },
    pair(t('game.hours'), hoursShort(g.hours), 'time'),
    pair(t('game.price'), g.price > 0 ? cash(g.price) : t('price.free')),
    // Under a minute played, a price per hour says nothing (the site's threshold).
    g.price > 0 && pair(t('game.perHour'), g.hours >= 1 / 60 ? cash(g.price / g.hours) : '—'),
    pair(t('game.first'), g.firstLaunchAt ? date(g.firstLaunchAt) : t('game.never')),
    pair(t('game.last'), g.lastPlayedAt ? date(g.lastPlayedAt) : t('game.never')),
    g.finishedAt !== undefined && pair(t('game.finished'), date(g.finishedAt), 's-DONE'),
    pair(t('game.rating'), g.rating === undefined ? '—' : `${g.rating} / 10`),
    pair(t('game.platforms'), g.platforms.join(', ') || '—'),
    g.hasPlatinum && pair(t('platinum'), icon(icons.trophy), 'platinum'));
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
      l.steam && toggle('via-steam', l.viaSteam, on => void run(api.setViaSteam(g.id, on)), t('file.steam')),
      button('file-change', t('file.change'), () => void chooseFile(g.id), { cls: 'link' }),
      button('file-remove', t('file.remove'), () => void run(api.unbindFile(g.id)), { cls: 'link' })));
}

// What was opened or closed by hand; the newest year starts open.
const toggled = new Set<string>();

export function history(g: GameView): HTMLElement {
  const detail = cached<GameDetail>(`detail-${g.id}`, () => api.gameDetail(g.id));
  const all = typeof detail === 'object' ? detail.activities : [];
  const years = [...new Set(all.map(a => a.year))];
  const edit = () => editGame(g, 'activities');
  return h('section', { class: 'history' },
    h('div', { class: 'block-head' }, h('h2', {}, t('history.title')),
      all.length > 0 && button('history-edit', t('game.edit'), edit, { icon: icons.pencil, cls: 'ghost' })),
    typeof detail !== 'object' ? h('p', { class: 'hint' }, t(detail === 'error' ? 'err.failed' : 'load.label'))
      : !all.length && h('p', { class: 'hint' }, t('history.empty'), ' ', button('history-add', t('history.add'), edit, { cls: 'link' })),
    ...years.map((year, i) => {
      const key = `${g.id}-${year}`, shown = (i === 0) !== toggled.has(key);
      return h('div', { class: 'year', 'data-k': `year-${year}` },
        h('button', { type: 'button', class: 'year-head', 'data-k': `year-open-${year}`, 'aria-expanded': String(shown), onclick: () => { if (!toggled.delete(key)) toggled.add(key); go({}); } },
          icon(shown ? icons.chevron : icons.chevronRight), h('span', {}, year)),
        shown && h('ul', {}, ...all.filter(a => a.year === year).sort((a, b) => b.month - a.month).map(a => h('li', { 'data-k': `act-${a.id}` },
          h('span', {}, monthName(a.month)),
          h('span', { class: `s-${a.status}` }, t(`status.${a.status}`)),
          h('span', { class: 'muted' }, a.platforms.join(', ')),
          a.hasPlatinum ? h('span', { class: 'platinum', role: 'img', title: t('platinum'), 'aria-label': t('platinum') }, icon(icons.trophy)) : h('span', {})))));
    }));
}
