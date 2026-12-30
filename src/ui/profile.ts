// The player's page: the card (banner, avatar, name, level) and the numbers of all time. The window and the
// phone share it; the card is what one shows to others, so nothing personal of the account is on it.
import '../profile.css';
import { api, now, type GameView, type ProfileStats } from '../api.ts';
import { timerParts } from '../days.ts';
import { h, icon } from '../dom.ts';
import { dayOf, duration, lang, t, tn, wholeHours, type Key } from '../i18n.ts';
import { icons } from '../icons.ts';
import { graphemes } from '../profileRules.ts';
import { cached, gameOf, go, invalidate, openGame, render, ui } from '../store.ts';
import { button, cover, MARK } from './bits.ts';
import { addGameDialog } from './dialogs.ts';
import { editProfile } from './profileEdit.ts';

const figure = (n: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n);

// The pictures are not in the state: asked for when the profile's revision changes, and kept until then.
let held = { avatar: '', banner: '' };
let asked = 0;

export function pictures(): { avatar: string; banner: string } {
  const rev = ui.state!.profile.rev;
  if (rev !== asked) {
    asked = rev;
    if (!rev) held = { avatar: '', banner: '' };
    else void api.profileGet().then(p => { held = p; render(); }, () => { asked = 0; });
  }
  return held;
}

/** The picture, else the first letter of the name, else a silhouette. */
export function avatarFace(src: string, name: string, cls: string): HTMLElement {
  return h('span', { class: `avatar ${cls}`, 'aria-hidden': 'true' },
    src ? h('img', { src, alt: '', draggable: 'false' })
      : name ? h('span', { class: 'avatar-letter' }, graphemes(name)[0].toLocaleUpperCase(lang))
        : icon(icons.userRound));
}
export const avatar = (cls: string) => avatarFace(pictures().avatar, ui.state!.profile.name, cls);

/** The picture, else the mark large and cut by the edges, flat, in the theme's colours. */
export function bannerFace(src: string, cls: string): HTMLElement {
  if (src) return h('div', { class: cls }, h('img', { src, alt: '', draggable: 'false' }));
  const box = h('div', { class: `${cls} blank-banner`, 'aria-hidden': 'true' });
  box.innerHTML = '<svg viewBox="0 0 1200 300" preserveAspectRatio="xMidYMid slice">'
    + `<path class="b1" d="${MARK}" transform="translate(680 -40) scale(12)"/>`
    + `<path class="b2" d="${MARK}" transform="translate(470 150) scale(6)"/>`
    + `<path class="b3" d="${MARK}" transform="translate(180 -90) scale(7)"/></svg>`;
  return box;
}

function levelBlock(): HTMLElement {
  const { level, xp, need, sessions } = ui.state!.level;
  return h('div', { class: 'pf-level' },
    h('p', { class: 'pf-level-head' }, h('strong', {}, t('level.title', { level })), h('span', { class: 'num level-xp' }, t('level.xp', { xp: figure(Math.floor(xp)), need: figure(need) }))),
    h('div', { class: 'level-bar', 'aria-hidden': 'true' }, h('span', { style: `transform: scaleX(${(xp / need).toFixed(3)})` })),
    h('p', { class: 'hint' }, t('level.left', { n: figure(need - Math.floor(xp)), level: level + 1 })),
    h('button', { type: 'button', class: 'pf-how', 'data-k': 'pf-rule', 'aria-expanded': String(ui.ruleOpen), onclick: () => go({ ruleOpen: !ui.ruleOpen }) },
      h('span', {}, t('profile.how')), icon(icons.chevron)),
    ui.ruleOpen && h('div', { class: 'pf-rule hint' }, h('p', {}, t('level.rule')), h('p', {}, t('level.timed')), h('p', {}, t('level.sessions', { n: figure(sessions) }))));
}

function card(since: number | null | undefined): HTMLElement {
  const name = ui.state!.profile.name;
  return h('section', { class: 'pf-card' },
    h('div', { class: 'pf-top' },
      bannerFace(pictures().banner, 'pf-banner'),
      button('pf-edit', t('profile.edit'), () => void editProfile(), { cls: 'pf-edit', icon: icons.pencil })),
    h('div', { class: 'pf-head' },
      avatar('pf-avatar'),
      h('div', { class: 'pf-who' },
        h('h2', { class: 'pf-name' }, name || t('profile.player')),
        since ? h('p', { class: 'hint' }, t('profile.since', { date: dayOf(since) })) : false),
      levelBlock()));
}

const group = (k: string, title: string, ...body: (Node | false)[]) => h('section', { class: `pf-group pf-${k}` }, h('h2', {}, title), ...body);
const number = (label: string, value: string | Node, cls = '', note?: string) =>
  h('div', {}, h('dt', {}, label), h('dd', { class: `num ${cls}` }, value), note ? h('dd', { class: 'pf-note' }, note) : false);
const notYet = () => h('p', { class: 'pf-none' }, t('profile.notYet'));

/** A game with its cover; a deleted one is the line of numbers alone. */
function gameCard(k: string, g: GameView | undefined, ...lines: (Node | string)[]): HTMLElement {
  const text = h('span', { class: 'pf-game-text' }, g ? h('span', { class: 'pf-game-title' }, g.title) : false,
    ...lines.map(line => h('span', { class: 'pf-game-line' }, line)));
  return g
    ? h('button', { type: 'button', class: 'pf-game', 'data-k': k, onclick: () => openGame(g.id) }, cover(g), text)
    : h('div', { class: 'pf-game' }, text);
}

function numbers(s: ProfileStats): HTMLElement[] {
  const { achievements, streak, timer } = ui.state!;
  const favorite = s.favorite && gameOf(s.favorite.gameId);
  // As on the dashboard, the running timer counts.
  const hours = timerParts(timer, now()).reduce((sum, part) => sum + part.hours, s.hours);
  return [
    h('div', { class: 'pf-grid' },
      group('love', t('profile.favorite'),
        favorite ? gameCard('pf-fav', favorite,
          h('span', { class: 'pf-rating', 'aria-label': t('profile.ratingOf', { n: figure(s.favorite!.rating) }) }, icon(icons.star), h('span', { class: 'num' }, figure(s.favorite!.rating))),
          s.favorite!.runs ? tn('pf.runs', s.favorite!.runs) : '',
          duration(s.favorite!.hours)) : h('p', { class: 'pf-none pf-unrated' }, t('profile.noRating')),
        h('dl', { class: 'pf-facts' },
          h('div', {}, h('dt', {}, t('profile.platform')), h('dd', {}, s.platform ? `${s.platform.name} · ${tn('pf.games', s.platform.games)}` : t('profile.notYet'))),
          h('div', {}, h('dt', {}, t('profile.timeOfDay')), h('dd', {}, s.timeOfDay == null ? t('profile.notYet') : t(`recap.${(['night', 'morning', 'day', 'evening'] as const)[s.timeOfDay]}` as Key))))),
      h('div', { class: 'pf-sums' },
        group('library', t('profile.library'), h('dl', { class: 'pf-numbers' },
          number(t('profile.games'), figure(s.games)),
          number(t('profile.played'), figure(s.played)),
          number(t('profile.done'), figure(s.done), 'done'),
          number(t('profile.dropped'), figure(s.dropped), 's-DROPPED'),
          number(t('profile.replayed'), figure(s.replayed)),
          number(t('profile.platinum'), figure(s.platinum), 'platinum'),
          number(t('profile.achievements'), h('button', { type: 'button', class: 'pf-link', 'data-k': 'pf-achievements', onclick: () => go({ view: 'achievements', back: [] }) },
            h('span', {}, `${figure(achievements.earned)} / ${figure(achievements.total)}`), icon(icons.chevronRight))),
          number(t('profile.rating'), s.rating == null ? '—' : figure(s.rating), '', s.rated ? t('profile.rated', { n: figure(s.rated) }) : undefined))),
        group('time', t('profile.time'), h('dl', { class: 'pf-numbers' },
          number(t('profile.hours'), wholeHours(hours), 'time'),
          number(t('profile.sessions'), figure(s.sessions)),
          number(t('profile.days'), figure(s.days)),
          number(t('profile.streak'), tn('days', streak.longest)))))),
    h('div', { class: 'pf-pair' },
      group('longest', t('profile.longest'), s.longest
        ? gameCard('pf-longest', gameOf(s.longest.gameId), h('strong', { class: 'num time' }, duration(s.longest.hours)), dayOf(s.longest.day))
        : notYet()),
      group('most', t('profile.most'), s.most
        ? gameCard('pf-most', gameOf(s.most.gameId), h('strong', { class: 'num time' }, duration(s.most.hours)))
        : notYet())),
  ];
}

/** Everything under the page's title. `withFile`: the desktop's launch file when a game is added. */
export function profileParts(withFile: boolean): HTMLElement[] {
  if (!ui.state!.games.length) {
    return [card(null), h('div', { class: 'pf-empty' }, h('p', {}, t('profile.empty')),
      button('profile-add', t('profile.add'), () => addGameDialog(withFile), { cls: 'primary big', icon: icons.plus }))];
  }
  const answer = cached<ProfileStats>('profile', api.profileStats);
  const stats = answer === 'error' ? undefined : answer;
  return [
    card(stats?.since),
    ...(stats ? numbers(stats) : []),
    ...(answer === 'error' ? [h('div', { class: 'block' }, h('p', {}, t('dash.error')),
      button('profile-retry', t('load.retry'), () => { invalidate(); render(); }, { icon: icons.refresh }))] : []),
    ...(answer === undefined ? [h('div', { class: 'block', role: 'status', 'aria-label': t('load.label') }, h('div', { class: 'skeleton tall' }))] : []),
  ];
}

export function profileView(): HTMLElement {
  return h('div', { class: 'page', 'data-scroll': 'profile' },
    h('div', { class: 'page-col pf' }, h('h1', { class: 'sr' }, t('nav.profile')), ...profileParts(true)));
}
