// The start screen: recent games, a line of numbers, the playtime map, then what there is to say about them.
import { api, now, type Dashboard, type GameView } from '../api.ts';
import { withTimer } from '../days.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { date, duration, hoursShort, t, time, tn } from '../i18n.ts';
import { cached, gameOf, go, importFile, invalidate, openGame, render, signIn, ui } from '../store.ts';
import { art, button, cover, gameRow } from './bits.ts';
import { addGameDialog } from './dialogs.ts';
import { hideTip, playMap, showTip } from './map.ts';

export function dashboardView(): HTMLElement {
  if (!ui.state!.games.length) return firstRun();
  const answer = cached<Dashboard>('dashboard', api.dashboard);
  const data = answer === 'error' ? undefined : answer;
  return h('div', { class: 'page dash', 'data-scroll': 'dash' }, h('div', { class: 'page-col' },
    h('h1', { class: 'sr' }, t('nav.dashboard')),
    recentGames(),
    answer === 'error' && h('div', { class: 'block' }, h('p', {}, t('dash.error')),
      button('dash-retry', t('load.retry'), () => { invalidate(); render(); }, { icon: icons.refresh })),
    !answer && h('div', { class: 'block', role: 'status', 'aria-label': t('load.label') }, h('div', { class: 'skeleton short' }), h('div', { class: 'skeleton tall' })),
    data && numbers(data),
    data && playMap(data),
    data && h('div', { class: 'split' }, mostPlayed(data), recentSessions(data)),
    data && h('div', { class: `split ${data.onThisDay.length ? '' : 'one'}` }, timeOfDay(data), data.onThisDay.length > 0 && onThisDay(data))));
}

function recentGames(): HTMLElement {
  const played = ui.state!.games.filter(g => g.lastPlayedAt).sort((a, b) => b.lastPlayedAt! - a.lastPlayedAt!);
  const list = (played.length ? played : [...ui.state!.games].sort((a, b) => b.createdAt - a.createdAt)).slice(0, 6);
  const [first, ...rest] = list;
  const label = t(played.length ? 'dash.recent' : 'dash.added');
  const live = (g: GameView) => ui.state!.timer?.gameId === g.id;
  return h('section', { class: 'recent', 'aria-label': label },
    h('button', { type: 'button', class: 'feature', 'data-k': `last-${first.id}`, title: first.title, onclick: () => openGame(first.id) },
      cover(first),
      h('span', { class: 'feature-stage' },
        art(first),
        h('span', { class: 'plate' },
          h('span', { class: live(first) ? 'plate-note live' : 'plate-note' }, live(first) ? t('key.running')
            : first.lastPlayedAt ? t('dash.last', { date: date(first.lastPlayedAt) }) : label),
          h('span', { class: 'plate-title' }, first.title),
          h('span', { class: 'plate-note' }, `${duration(first.hours)} · ${t(`status.${first.status}`)}`)))),
    ...rest.map(g => h('button', { type: 'button', class: 'recent-item', 'data-k': `last-${g.id}`, title: g.title, 'aria-label': g.title, onclick: () => openGame(g.id) }, cover(g))));
}

function numbers(data: Dashboard): HTMLElement {
  const d = withTimer(data, ui.state!.timer, now());
  const item = (label: string, value: string, note = '', cls = '') =>
    h('div', {}, h('dt', {}, label), h('dd', { class: `big ${cls}` }, value), note && h('dd', { class: 'note' }, note));
  return h('dl', { class: 'numbers' },
    item(t('num.week'), hoursShort(d.week), t('num.prevWeek', { hours: hoursShort(d.prevWeek) }), 'time'),
    item(t('num.year'), hoursShort(d.year), '', 'time'),
    item(t('num.total'), hoursShort(d.total), '', 'time'),
    item(t('num.streak'), tn('days', data.streak), t('num.best', { days: tn('days', data.bestStreak) })),
    item(t('num.done'), String(data.doneThisYear), '', 'done'),
    item(t('num.platinum'), String(data.platinum), '', 'platinum'));
}

const block = (cls: string, title: string, head: Node | false, ...body: (Node | false)[]) =>
  h('section', { class: `block ${cls}` }, h('div', { class: 'block-head' }, h('h2', {}, title), head), ...body);

function mostPlayed(data: Dashboard): HTMLElement {
  const list = ui.topAll ? data.mostPlayed.all : data.mostPlayed.year;
  const max = Math.max(...list.map(x => x.hours), 1);
  const choice = (all: boolean) => h('button', {
    type: 'button', class: 'filter', 'data-k': all ? 'top-all' : 'top-year', 'aria-pressed': String(ui.topAll === all), onclick: () => go({ topAll: all }),
  }, t(all ? 'top.all' : 'top.year'));
  return block('top', t('top.title'), h('div', { class: 'choice', role: 'group', 'aria-label': t('top.title') }, choice(false), choice(true)),
    list.length
      ? h('ul', { class: 'rows' }, ...list.map(x => { const g = gameOf(x.gameId); return g ? gameRow(`top-${g.id}`, g, '', hoursShort(x.hours), () => openGame(g.id), x.hours / max) : null; }))
      : h('p', { class: 'hint' }, t('top.empty')));
}

function recentSessions(data: Dashboard): HTMLElement {
  return block('latest', t('sessions.title'), false,
    data.recent.length
      ? h('ul', { class: 'rows' }, ...data.recent.map(s => {
        const g = gameOf(s.gameId);
        const when = s.startedAt !== undefined && s.endedAt !== undefined ? `${date(s.day)}, ${time(s.startedAt)}–${time(s.endedAt)}` : date(s.day);
        return g ? gameRow(`recent-${s.id}`, g, when, duration(s.hours), () => openGame(g.id)) : null;
      }))
      : h('p', { class: 'hint' }, t('sessions.empty')));
}

const hour = (i: number) => `${String(i % 24).padStart(2, '0')}:00`;

function timeOfDay(data: Dashboard): HTMLElement {
  const max = Math.max(...data.hoursOfDay);
  const peak = data.hoursOfDay.indexOf(max);
  return block('clockface', t('tod.title'), max > 0 && h('p', { class: 'muted' }, t('tod.peak', { time: hour(peak) })),
    max > 0 ? h('div', { class: 'bars', role: 'group', 'aria-label': t('tod.title') },
      ...data.hoursOfDay.map((v, i) => {
        const bar = h('span', {});
        bar.style.height = `${v ? Math.max(3, (v / max) * 100) : 0}%`;
        const text = `${hour(i)}–${hour(i + 1)}: ${duration(v)}`;
        // One tab stop, left and right walk the hours.
        return h('div', {
          class: 'bar', role: 'img', 'data-k': `hour-${i}`, tabindex: i === peak ? '0' : '-1', 'aria-label': text,
          onmouseenter: (e: Event) => showTip(e, text), onmouseleave: hideTip, onfocus: (e: Event) => showTip(e, text), onblur: hideTip,
          onkeydown: (e: KeyboardEvent) => {
            const self = e.currentTarget as HTMLElement;
            const to = (e.key === 'ArrowLeft' ? self.previousElementSibling : e.key === 'ArrowRight' ? self.nextElementSibling : null) as HTMLElement | null;
            if (!to || e.altKey) return;
            e.preventDefault();
            self.tabIndex = -1;
            to.tabIndex = 0;
            to.focus();
          },
        }, bar);
      })) : h('p', { class: 'hint' }, t('tod.empty')),
    max > 0 && h('div', { class: 'bar-hours', 'aria-hidden': 'true' }, ...[0, 6, 12, 18, 24].map(n => h('span', {}, String(n).padStart(2, '0')))));
}

function onThisDay(data: Dashboard): HTMLElement {
  return block('memories', t('otd.title'), false,
    h('ul', { class: 'rows' }, ...data.onThisDay.map(m => {
      const g = gameOf(m.gameId);
      return g ? gameRow(`otd-${m.event}-${g.id}`, g, t(`otd.${m.event}`), String(m.year), () => openGame(g.id)) : null;
    })));
}

function firstRun(): HTMLElement {
  const sync = ui.state!.sync;
  return h('div', { class: 'first' },
    h('span', { class: 'first-icon' }, icon(icons.timer)),
    h('h1', {}, t('first.title')),
    h('p', {}, t('first.text')),
    h('div', { class: 'first-actions' },
      button('first-signin', ui.signingIn ? t('set.signing') : t('first.signin'), () => void signIn(), { cls: 'primary big', icon: icons.login, disabled: !sync.configured || !!sync.account || ui.signingIn }),
      !sync.account && button('first-import', t('first.import'), () => void importFile(), { cls: 'big', icon: icons.upload }),
      button('first-add', t('first.add'), () => addGameDialog(), { cls: 'big', icon: icons.plus })),
    !sync.configured && h('p', { class: 'hint' }, t('set.nokeys')));
}
