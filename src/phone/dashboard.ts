// The first screen: what was played last, the year, the numbers, then the lists. No map of days; the graph if chosen.
import { api, type Dashboard, type GameView } from '../api.ts';
import { h } from '../dom.ts';
import { date, t } from '../i18n.ts';
import { icons } from '../icons.ts';
import { cached, go, invalidate, openGame, render, ui } from '../store.ts';
import { button, cover, LOGO } from '../ui/bits.ts';
import { mostPlayed, numbers, onThisDay, recentSessions } from '../ui/dashboard.ts';
import { playGraph } from '../ui/graph.ts';
import { gameMenu } from '../ui/menus.ts';
import { recapBand } from './recap.ts';
import { levelChip } from '../ui/level.ts';
import { streakChip } from '../ui/streak.ts';
import { emptyScreen } from './empty.ts';
import { rollButton } from './roll.ts';
import { cardHours, p } from './i18n.ts';

function logo(): HTMLElement {
  const span = h('span', { class: 'ph-logo', role: 'img', 'aria-label': 'Chronex', 'data-keep': 'logo' });
  const paths = LOGO.map(([kind, d]) => `<path fill="${kind === 'ink' ? 'currentColor' : `url(#logo-${kind})`}" d="${d}"/>`).join('');
  span.innerHTML = '<svg viewBox="0 0 101 24"><defs>'
    + '<linearGradient id="logo-mark" x1="12" y1="3" x2="12" y2="21" gradientUnits="userSpaceOnUse"><stop/><stop offset="1"/></linearGradient>'
    + '<linearGradient id="logo-name" x1="72" y1="12" x2="101" y2="12" gradientUnits="userSpaceOnUse"><stop offset="0.6"/><stop offset="1"/></linearGradient>'
    + `</defs>${paths}</svg>`;
  return span;
}

/** Sync's state as one icon; a press opens the settings, where it is all said. */
function syncButton(): HTMLElement {
  const { sync } = ui.state!;
  const phase = !sync.configured ? 'local' : !sync.account && sync.phase !== 'expired' ? 'off' : sync.phase;
  const text = phase === 'idle' ? t(sync.lastSyncAt ? 'set.lastSync' : 'sync.never') : t(`sync.${phase}`);
  const glyph = { local: icons.drive, off: icons.cloud, idle: icons.cloudCheck, syncing: icons.refresh, offline: icons.cloudOff, error: icons.cloudAlert, expired: icons.cloudAlert }[phase];
  return button('sync', sync.pending ? `${text}. ${t(ui.state!.settings.autoBackup ? 'sync.pending' : 'sync.unsent', { n: sync.pending })}` : text, () => go({ view: 'settings', tab: 'data' }), { cls: `ghost sync ${phase}`, icon: glyph, iconOnly: true });
}

/** The streak and the level: the window's two chips, as cards; a press opens the same panels. */
function progress(): HTMLElement {
  const { streak, level } = ui.state!;
  const card = (chip: HTMLElement, label: string) => {
    chip.classList.add('ph-card');
    chip.append(h('span', { class: 'ph-card-label' }, label));
    return chip;
  };
  return h('section', { class: 'ph-progress' }, card(streakChip(streak), p('streak')), card(levelChip(level), p('level')));
}

function recentGames(): HTMLElement {
  const games = ui.state!.games;
  const played = games.filter(g => g.lastPlayedAt).sort((a, b) => b.lastPlayedAt! - a.lastPlayedAt!);
  const list = (played.length ? played : [...games].sort((a, b) => b.createdAt - a.createdAt)).slice(0, 10);
  const label = t(played.length ? 'dash.recent' : 'dash.added');
  const live = (g: GameView) => ui.state!.timer?.gameId === g.id;
  return h('section', { class: 'ph-recent', 'aria-label': label },
    h('h2', {}, label),
    h('ul', { 'data-scroll': 'recent' }, ...list.map(g => h('li', { class: played[0] === g ? 'latest' : '', 'data-k': `recent-li-${g.id}`, oncontextmenu: gameMenu(g) },
      h('button', { type: 'button', class: 'card-open', 'data-k': `last-${g.id}`, onclick: () => openGame(g.id) },
        cover(g, true),
        h('span', { class: 'card-title' }, g.title),
        h('span', { class: `card-meta ${live(g) ? 'live' : ''}` }, live(g) ? t('key.running') : g.lastPlayedAt ? `${date(g.lastPlayedAt)} · ${cardHours(g.hours)}` : cardHours(g.hours)))))));
}

export function dashboardScreen(): HTMLElement {
  if (!ui.state!.games.length) return emptyScreen();
  const answer = cached<Dashboard>('dashboard', api.dashboard);
  const data = answer === 'error' ? undefined : answer;
  return h('div', { class: 'ph-screen' },
    h('div', { class: 'ph-scroll', 'data-scroll': 'dash' },
      h('header', { class: 'ph-title ph-home' }, h('h1', { class: 'sr' }, t('nav.dashboard')), logo(), h('div', { class: 'ph-home-keys' }, rollButton(), syncButton())),
      h('div', { class: 'ph-col' },
        recentGames(),
        recapBand(),
        progress(),
        answer === 'error' && h('div', { class: 'block' }, h('p', {}, t('dash.error')),
          button('dash-retry', t('load.retry'), () => { invalidate(); render(); }, { icon: icons.refresh })),
        !answer && h('div', { class: 'block', role: 'status', 'aria-label': t('load.label') }, h('div', { class: 'skeleton short' }), h('div', { class: 'skeleton tall' })),
        data && numbers(data),
        data && ui.state!.settings.playtime === 'graph' && playGraph(data),
        data && mostPlayed(data),
        data && recentSessions(data),
        data && data.onThisDay.length > 0 && onThisDay(data))));
}
