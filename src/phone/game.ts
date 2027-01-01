// A game on the phone: the picture, what can be read and changed, and the timer under the thumb.
import { money } from '../achievements.ts';
import { api, now, type GameView } from '../api.ts';
import { h } from '../dom.ts';
import { clock, date, duration, t } from '../i18n.ts';
import { icons } from '../icons.ts';
import { goBack, run, ui } from '../store.ts';
import { MARKS, scale, value } from '../ui/beat.ts';
import { art, button, cover } from '../ui/bits.ts';
import { confirmDeleteGame, confirmDiscard } from '../ui/dialogs.ts';
import { editGame } from '../ui/editor.ts';
import { facts, history, statusChoice } from '../ui/game.ts';
import { lastNote, statCards } from '../ui/sessions.ts';
import { p } from './i18n.ts';

/** Start, or the running clock with its two buttons; it stays at the bottom while the page scrolls. */
function timerDock(g: GameView): HTMLElement {
  const timer = ui.state!.timer;
  if (timer?.gameId === g.id) {
    return h('div', { class: 'ph-dock running' },
      h('p', { class: 'clock', 'data-clock': timer.startedAt, role: 'timer' }, clock(now() - timer.startedAt)),
      button('discard', t('key.discard'), () => confirmDiscard(), { cls: 'ghost big' }),
      button('key', t('key.stop'), () => void run(api.stopTimer()), { cls: 'primary huge', icon: icons.square }));
  }
  return h('div', { class: 'ph-dock' },
    !!timer && h('p', { class: 'key-state' }, t('key.busy')),
    button('key', p('start'), () => void run(api.startTimer(g.id)), { cls: 'primary huge', icon: icons.play, disabled: !!timer }));
}

/** The times already in the file; looking them up needs keys, which live on the computer. */
function beat(g: GameView): HTMLElement | false {
  return !!g.beat && h('section', { class: 'beat' },
    h('h2', {}, t('beat.title')),
    h('dl', { class: 'beat-values' }, ...MARKS.map(([k, label]) => h('div', {}, h('dt', {}, t(label)), h('dd', { class: g.beat![k] ? 'num' : 'muted' }, value(g.beat![k]))))),
    scale(g),
    h('p', { class: 'hint' }, `IGDB: ${g.beat.name}${g.beat.year ? `, ${g.beat.year}` : ''}`));
}

export function gameScreen(g: GameView): HTMLElement {
  const price = g.price > 0 && g.hours >= 1 / 60 ? money(g.price / g.hours, ui.state!.settings.language, ui.state!.currency) : '';
  const figure = (label: string, text: string) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, text));
  return h('div', { class: 'ph-screen ph-game' },
    h('div', { class: 'ph-scroll', 'data-scroll': `game-${g.id}` },
      h('header', { class: 'ph-hero' },
        art(g),
        h('div', { class: 'ph-hero-bar' },
          button('back', t('game.back'), goBack, { cls: 'back', icon: icons.back, iconOnly: true }),
          button('edit', t('game.edit'), () => editGame(g), { icon: icons.pencil })),
        h('div', { class: 'ph-hero-row' },
          cover(g),
          h('div', { class: 'headline' },
            h('h1', { class: g.title.length > 34 ? 'long' : '' }, g.title),
            h('p', { class: 'muted' }, g.lastPlayedAt ? t('dash.last', { date: date(g.lastPlayedAt) }) : t('game.never'))))),
      h('div', { class: 'ph-col' },
        h('dl', { class: 'ph-figures' },
          figure(t('game.hours'), duration(g.hours)),
          figure(t('game.rating'), g.rating === undefined ? '—' : `${g.rating}\u00a0/\u00a010`),
          figure(t('game.perHour'), price || '—')),
        h('section', { class: 'status', 'aria-label': t('game.status') }, ...statusChoice(g)),
        statCards(g), lastNote(g),
        // What the game is comes first: a history of ten years would push it far down.
        h('section', { class: 'ph-facts', 'aria-label': g.title }, facts(g)),
        beat(g), history(g),
        button('delete-game', p('deleteGame'), () => void confirmDeleteGame(g), { cls: 'danger big', icon: icons.trash, disabled: ui.state!.timer?.gameId === g.id }))),
    timerDock(g));
}
