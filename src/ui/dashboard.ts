// The start screen: recent games, a line of numbers, the playtime map, then what there is to say about them.
import { money } from '../achievements.ts';
import { api, now, type Dashboard, type GameView, type OnThisDay, type Yearly } from '../api.ts';
import { change, withTimer } from '../days.ts';
import { h, morph } from '../dom.ts';
import { icons } from '../icons.ts';
import { date, duration, hoursShort, lang, t, time } from '../i18n.ts';
import { cached, gameOf, go, invalidate, live, openGame, render, ui } from '../store.ts';
import { recapBand } from './recap.ts';
import { art, button, cover, gameRow, statusText } from './bits.ts';
import { open } from './dialogs.ts';
import { emptyView } from './empty.ts';
import { gameMenu, sessionMenu } from './menus.ts';
import { playMap } from './map.ts';
import { hideTip, showTip } from './tip.ts';

export function dashboardView(): HTMLElement {
  if (!ui.state!.games.length) return emptyView();
  const answer = cached<Dashboard>('dashboard', api.dashboard);
  const data = answer === 'error' ? undefined : answer;
  return h('div', { class: 'page dash', 'data-scroll': 'dash' }, h('div', { class: 'page-col' },
    h('h1', { class: 'sr' }, t('nav.dashboard')),
    recentGames(),
    recapBand(),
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
    h('button', { type: 'button', class: 'feature', 'data-k': `last-${first.id}`, title: first.title, onclick: () => openGame(first.id), oncontextmenu: gameMenu(first) },
      cover(first),
      h('span', { class: 'feature-stage' },
        art(first),
        h('span', { class: 'plate' },
          h('span', { class: live(first) ? 'plate-note live' : 'plate-note' }, live(first) ? t('key.running')
            : first.lastPlayedAt ? t('dash.last', { date: date(first.lastPlayedAt) }) : label),
          h('span', { class: 'plate-title' }, first.title),
          h('span', { class: 'plate-note' }, `${duration(first.hours)} · ${statusText(first)}`)))),
    ...rest.map(g => h('button', { type: 'button', class: 'recent-item', 'data-k': `last-${g.id}`, title: g.title, 'aria-label': g.title, onclick: () => openGame(g.id), oncontextmenu: gameMenu(g) }, cover(g, true))));
}

function numbers(data: Dashboard): HTMLElement {
  const { hours } = withTimer(data, ui.state!.timer, now());
  const year = new Date(now()).getFullYear();
  const plain = (n: number) => new Intl.NumberFormat(lang).format(n);
  const cash = (n: number, digits: number) => money(n, lang, ui.state!.currency, digits);
  // Two pieces that stay whole, so a narrow card breaks before the dash, into two lines at most.
  const part = (text: string) => h('span', {}, text);
  // `was`: last year's number, told in a label under the card; the handlers are always set, for morph to replace them.
  const item = (k: string, label: string, value: string, note: (string | false)[], cls = '', was = '') => {
    const tell = (e: Event) => { if (was) showTip(e, [h('span', { class: 'muted' }, t('num.year', { year: year - 1 })), h('strong', { class: `num ${cls}` }, was)], true, 6); }; // 6: the plate behind the card
    return h('div', { class: `n-${k} ${was ? 'has-tip' : ''}`, onmouseenter: tell, onmouseleave: hideTip }, h('dt', {}, label), h('dd', { class: `big ${cls}` }, value),
      h('dd', { class: 'note' }, ...note.filter(x => x !== false).flatMap((x, i) => [i ? ' ' : '', part(i ? `— ${x}` : x)])),
      was ? h('dd', { class: 'sr' }, t('num.was', { year: year - 1, value: was })) : false);
  };
  const yearly = (k: 'hours' | 'done' | 'dropped' | 'platinum', v: Yearly, show: (n: number) => string, cls: string) => {
    const by = change(v.year, v.lastYear);
    return item(k, t(`num.${k}`), show(v.total), [t('num.thisYear', { value: show(v.year) }),
      by !== null && (by === 0 ? t('num.same') : t(by > 0 ? 'num.more' : 'num.less', { n: plain(Math.abs(by)) }))],
    cls, v.lastYear > 0 ? show(v.lastYear) : '');
  };
  return h('dl', { class: 'numbers' },
    item('played', t('num.played'), plain(data.played), [t('num.active', { n: plain(data.active) })]),
    yearly('hours', hours, hoursShort, 'time'),
    yearly('done', data.done, plain, 'done'),
    yearly('dropped', data.dropped, plain, 'dropped'),
    item('spent', t('num.spent'), cash(data.spent, 0), [data.perHour !== null && t('num.perHour', { value: cash(data.perHour, data.perHour < 100 ? 1 : 0) })]),
    yearly('platinum', data.platinum, plain, 'platinum'));
}

const block = (cls: string, title: string, head: Node | false, ...body: (Node | false)[]) =>
  // The title and a text beside it share a baseline; a control goes to the right, centred.
  h('section', { class: `block ${cls}` }, h('div', { class: 'block-head' },
    h('div', { class: 'block-title' }, h('h2', {}, title), head instanceof HTMLParagraphElement && head),
    !(head instanceof HTMLParagraphElement) && head), ...body);

function mostPlayed(data: Dashboard): HTMLElement {
  const list = ui.topAll ? data.mostPlayed.all : data.mostPlayed.year;
  const max = Math.max(...list.map(x => x.hours), 1);
  const choice = (all: boolean) => h('button', {
    type: 'button', class: 'filter', 'data-k': all ? 'top-all' : 'top-year', 'aria-pressed': String(ui.topAll === all), onclick: () => go({ topAll: all }),
  }, t(all ? 'top.all' : 'top.year'));
  return block('top', t('top.title'), h('div', { class: 'choice', role: 'group', 'aria-label': t('top.title') }, choice(false), choice(true)),
    list.length
      ? h('ul', { class: 'rows' }, ...list.map(x => { const g = gameOf(x.gameId); return g ? gameRow(`top-${g.id}`, g, '', hoursShort(x.hours), () => openGame(g.id), gameMenu(g), x.hours / max) : null; }))
      : h('p', { class: 'hint' }, t('top.empty')));
}

function recentSessions(data: Dashboard): HTMLElement {
  return block('latest', t('sessions.title'), false,
    data.recent.length
      ? h('ul', { class: 'rows' }, ...data.recent.map(s => {
        const g = gameOf(s.gameId);
        const when = s.startedAt !== undefined && s.endedAt !== undefined ? `${date(s.day)}, ${time(s.startedAt)}–${time(s.endedAt)}` : date(s.day);
        return g ? gameRow(`recent-${s.id}`, g, when, duration(s.hours), () => openGame(g.id), sessionMenu(s, true)) : null;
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

/** "First finish, last played" and one year; years that differ stand with their events, the latest beside. */
function anniversary({ events }: OnThisDay): { said: string; year: string } {
  const latest = Math.max(...events.map(e => e.year)), one = events.every(e => e.year === latest);
  const said = events.map((e, i) => {
    const name = t(`otd.${e.event}`);
    return `${i ? name.toLocaleLowerCase(lang) : name}${one ? '' : ` ${e.year}`}`;
  }).join(', ');
  return { said, year: String(latest) };
}

/** `k` keeps the rows of the block and of the window apart. */
function anniversaryRow(k: string, m: OnThisDay, g: GameView, open_: () => void): HTMLElement {
  const { said, year } = anniversary(m);
  return gameRow(`${k}-${g.id}`, g, said, year, open_, gameMenu(g));
}

const anniversaries = (list: OnThisDay[]) => list.flatMap(m => { const g = gameOf(m.gameId); return g ? [{ m, g }] : []; });
const SHOWN = 3;

function onThisDay(data: Dashboard): HTMLElement {
  const all = anniversaries(data.onThisDay);
  return block('memories', t('otd.title'), false,
    h('ul', { class: 'rows' }, ...all.slice(0, SHOWN).map(({ m, g }) => anniversaryRow('otd', m, g, () => openGame(g.id)))),
    all.length > SHOWN && button('otd-all', t('otd.all', { n: all.length }), () => allOfToday(data.onThisDay), { cls: 'ghost' }));
}

function allOfToday(list: OnThisDay[]): void {
  const box = h('div', { class: 'otd-scroll memories' });
  // Redrawn with the page: a deleted game goes, and leaving the dashboard (the menu's "Open") closes the window.
  const draw = () => {
    if (ui.view !== 'dashboard') return dialog.close();
    morph(box, h('div', {}, h('ul', { class: 'rows' }, ...anniversaries(list).map(({ m, g }) =>
      anniversaryRow('otd-row', m, g, () => { dialog.close(); openGame(g.id); })))));
  };
  const dialog: HTMLDialogElement = open(t('otd.title'), box,
    h('div', { class: 'actions end' }, button('otd-close', t('win.close'), () => dialog.close())));
  dialog.classList.add('otd-window');
  live.add(draw);
  dialog.addEventListener('close', () => live.delete(draw));
  draw();
}
