// The player's page: the card (banner, avatar, name, level) and the numbers of all time. The window and the
// phone share it; the card is what one shows to others, so nothing personal of the account is on it.
import '../profile.css';
import { api, now, type AppState, type GameView, type ProfileStats } from '../api.ts';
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
  const { level, xp, need } = ui.state!.level;
  return h('div', { class: 'pf-level' },
    h('p', { class: 'pf-level-head' }, h('strong', {}, t('level.title', { level })), infoButton(),
      h('span', { class: 'num level-xp' }, t('level.xp', { xp: figure(Math.floor(xp)), need: figure(need) }))),
    h('div', { class: 'level-bar', 'aria-hidden': 'true' }, h('span', { style: `transform: scaleX(${(xp / need).toFixed(3)})` })));
}

// How the level grows: a popover over the page, like the streak's panel. A press opens it; with a mouse or
// the keyboard on the computer it also comes and goes with the pointer and the focus.
const tip = () => document.getElementById('level-tip')!;
const phone = () => document.documentElement.classList.contains('phone');
let leaving = 0;

function showTip(button: Element): void {
  clearTimeout(leaving);
  const box = tip();
  if (box.matches(':popover-open')) return;
  box.showPopover();
  const at = button.getBoundingClientRect(), { offsetWidth: w, offsetHeight: height } = box;
  const under = at.bottom + 6;
  document.documentElement.style.setProperty('--tip-x', `${Math.max(8, Math.min(at.left + at.width / 2 - w / 2, innerWidth - w - 8))}px`);
  document.documentElement.style.setProperty('--tip-y', `${under + height > innerHeight - 8 ? at.top - height - 6 : under}px`);
}

/** Gone, unless the pointer or the keyboard is back on the button or the tip a moment later. */
function leaveTip(): void {
  clearTimeout(leaving);
  leaving = window.setTimeout(() => {
    const box = tip();
    if (box.matches(':popover-open') && !box.matches(':hover') && !document.querySelector('.pf-info:is(:hover, :focus-visible)')) box.hidePopover();
  }, 150);
}

function infoButton(): HTMLElement {
  const here = (e: Event) => showTip(e.currentTarget as Element);
  return h('button', {
    type: 'button', class: 'pf-info', 'data-k': 'pf-rule', popovertarget: 'level-tip', 'aria-label': t('profile.how'), 'aria-describedby': 'level-tip',
    // On the computer a press never takes away what the pointer has just opened.
    ...(phone() ? {} : {
      onmouseenter: here, onfocus: (e: Event) => { if ((e.currentTarget as Element).matches(':focus-visible')) here(e); },
      onmouseleave: leaveTip, onblur: leaveTip, onclick: (e: Event) => { e.preventDefault(); here(e); },
    }),
  }, icon(icons.info));
}

/** Lives next to the streak's panel, outside the page: a redraw leaves it open. */
export function levelTip({ level, xp, need, sessions }: AppState['level']): HTMLElement {
  return h('div', {
    id: 'level-tip', class: 'level-tip streak-panel', popover: 'auto', role: 'tooltip',
    onmouseenter: () => clearTimeout(leaving), onmouseleave: () => { if (!phone()) leaveTip(); },
  },
    h('p', {}, h('strong', {}, t('level.left', { n: figure(need - Math.floor(xp)), level: level + 1 }))),
    h('p', { class: 'hint' }, t('level.rule')),
    h('p', { class: 'hint' }, t('level.timed')),
    h('p', { class: 'hint' }, t('level.sessions', { n: figure(sessions) })));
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

/** A card of the grid: its title inside. */
const box = (k: string, title: string, ...body: (Node | false)[]) => h('section', { class: `pf-box pf-${k}` }, h('h2', {}, title), ...body);
/** A figure with its label under it; `wide` takes two columns. */
const number = (label: string, value: string | Node, cls = '', title?: string) =>
  h('div', { class: cls.includes('wide') ? 'pf-wide' : undefined, title }, h('dt', {}, label), h('dd', { class: `num ${cls}` }, value));

/** A game in its card, which opens it wherever it is pressed; a deleted one is the lines alone. */
function game(k: string, title: string, key: string, g: GameView | undefined, ...lines: (Node | string | false)[]): HTMLElement {
  return box(`game ${k}${g ? '' : ' pf-gone'}`, title,
    !!g && cover(g),
    h('div', { class: 'pf-body' },
      !!g && h('button', { type: 'button', class: 'pf-open', 'data-k': key, title: g.title, onclick: () => openGame(g.id) }, h('span', {}, g.title)),
      ...lines.map(line => !!line && h('p', { class: 'pf-line' }, line))));
}
const none = (k: string, title: string, text: string) => box(`game ${k}`, title, h('p', { class: 'pf-none' }, text));

function numbers(s: ProfileStats): HTMLElement {
  const { achievements, streak, timer } = ui.state!;
  // As on the dashboard, the running timer counts.
  const hours = timerParts(timer, now()).reduce((sum, part) => sum + part.hours, s.hours);
  const platform = s.platform ? `${s.platform.name} · ${tn('pf.games', s.platform.games)}` : t('profile.notYet');
  const favorite = s.favorite;
  return h('div', { class: 'pf-grid' },
    favorite ? game('pf-love', t('profile.favorite'), 'pf-fav', gameOf(favorite.gameId),
      h('span', { class: 'pf-rating', role: 'img', 'aria-label': t('profile.ratingOf', { n: figure(favorite.rating) }) }, icon(icons.star), h('span', { class: 'num' }, figure(favorite.rating))),
      !!favorite.runs && tn('pf.runs', favorite.runs),
      duration(favorite.hours)) : none('pf-love pf-unrated', t('profile.favorite'), t('profile.noRating')),
    s.longest ? game('pf-longest', t('profile.longest'), 'pf-longest', gameOf(s.longest.gameId), h('strong', { class: 'num time' }, duration(s.longest.hours)), dayOf(s.longest.day))
      : none('pf-longest', t('profile.longest'), t('profile.notYet')),
    s.most ? game('pf-most', t('profile.most'), 'pf-most', gameOf(s.most.gameId), h('strong', { class: 'num time' }, duration(s.most.hours)))
      : none('pf-most', t('profile.most'), t('profile.notYet')),
    box('library', t('profile.library'), h('dl', { class: 'pf-numbers' },
      number(t('profile.games'), figure(s.games)),
      number(t('profile.played'), figure(s.played)),
      number(t('profile.done'), figure(s.done), 'done'),
      number(t('profile.dropped'), figure(s.dropped), 's-DROPPED'),
      number(t('profile.replayed'), figure(s.replayed)),
      number(t('profile.platinum'), figure(s.platinum), 'platinum'),
      number(t('profile.achievements'), h('button', { type: 'button', class: 'pf-link', 'data-k': 'pf-achievements', onclick: () => go({ view: 'achievements', back: [] }) },
        h('span', {}, `${figure(achievements.earned)} / ${figure(achievements.total)}`), icon(icons.chevronRight))),
      number(t('profile.rating'), s.rating == null ? '—' : figure(s.rating), '', s.rated ? t('profile.rated', { n: figure(s.rated) }) : undefined))),
    box('activity', t('profile.time'), h('dl', { class: 'pf-numbers' },
      number(t('profile.hours'), wholeHours(hours), 'time'),
      number(t('profile.sessions'), figure(s.sessions)),
      number(t('profile.days'), figure(s.days)),
      number(t('profile.streak'), tn('days', streak.longest)),
      number(t('profile.platform'), platform, 'wide', platform),
      number(t('profile.timeOfDay'), s.timeOfDay == null ? t('profile.notYet') : t(`recap.${(['night', 'morning', 'day', 'evening'] as const)[s.timeOfDay]}` as Key), 'wide'))));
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
    ...(stats ? [numbers(stats)] : []),
    ...(answer === 'error' ? [h('div', { class: 'block' }, h('p', {}, t('dash.error')),
      button('profile-retry', t('load.retry'), () => { invalidate(); render(); }, { icon: icons.refresh }))] : []),
    ...(answer === undefined ? [h('div', { class: 'block', role: 'status', 'aria-label': t('load.label') }, h('div', { class: 'skeleton tall' }))] : []),
  ];
}

export function profileView(): HTMLElement {
  return h('div', { class: 'page', 'data-scroll': 'profile' },
    h('div', { class: 'page-col pf' }, h('h1', { class: 'sr' }, t('nav.profile')), ...profileParts(true)));
}
