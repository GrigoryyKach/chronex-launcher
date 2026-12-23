// The playtime map: a square per day, brighter for more hours. One tab stop, arrows walk the days.
import { api, now, type Dashboard, type GameHours } from '../api.ts';
import { level, periodDays, step, timerParts, weekdayOf, withTimer, type Period } from '../days.ts';
import { h } from '../dom.ts';
import { duration, fullDate, hoursShort, month, t, tn, weekdayName } from '../i18n.ts';
import { cached, gameOf, go, openGame, today, ui } from '../store.ts';
import { gameRow, select } from './bits.ts';
import { gameMenu } from './menus.ts';

/** One floating label for hovered and focused squares and bars; it lives outside the redrawn tree. */
const tip = h('div', { class: 'tip', 'aria-hidden': 'true', hidden: true });
document.body.append(tip);

export function showTip(e: Event, text: string): void {
  const r = (e.currentTarget as Element).getBoundingClientRect();
  tip.textContent = text;
  tip.hidden = false;
  const half = tip.offsetWidth / 2;
  tip.style.left = `${Math.min(innerWidth - half - 8, Math.max(half + 8, r.left + r.width / 2))}px`;
  tip.style.top = `${r.top - 8}px`;
}
export const hideTip = () => { tip.hidden = true; };

const dayText = (day: number, hours: number) => `${fullDate(day)}: ${hours ? duration(hours) : t('map.none')}`;

export function playMap(data: Dashboard): HTMLElement {
  const at = now();
  const { days: hours } = withTimer(data, ui.state!.timer, at);
  const years = [...new Set([...hours.keys()].map(d => new Date(d).getFullYear()))].sort((a, b) => b - a);
  const period: Period = ui.period !== 'last' && years.includes(ui.period) ? ui.period : 'last';
  const days = periodDays(period, at);
  const lead = weekdayOf(days[0]);
  const weeks = Math.ceil((lead + days.length) / 7);
  const inView = days.filter(d => hours.get(d));
  const sum = inView.reduce((n, d) => n + hours.get(d)!, 0);
  const todayStart = today();
  const chosen = days.includes(ui.day) ? ui.day : 0;
  const stop = days.includes(ui.cursor) && ui.cursor <= todayStart ? ui.cursor : Math.min(todayStart, days[days.length - 1]);

  const cell = (day: number): HTMLElement => {
    if (day > todayStart) return h('span', { class: 'cell future' });
    const value = hours.get(day) ?? 0;
    const text = dayText(day, value);
    return h('button', {
      type: 'button', class: `cell l${level(value)} ${day === todayStart ? 'today' : ''}`, 'data-k': `day-${day}`, 'data-day': day,
      tabindex: day === stop ? '0' : '-1', 'aria-label': text, 'aria-pressed': String(day === chosen),
      onclick: () => go({ day: day === ui.day ? 0 : day, cursor: day }),
      onmouseenter: (e: Event) => showTip(e, text), onmouseleave: hideTip, onblur: hideTip,
      onfocus: (e: Event) => { ui.cursor = day; showTip(e, text); },
      onkeydown: (e: KeyboardEvent) => {
        if (!e.key.startsWith('Arrow') || e.altKey) return;
        e.preventDefault();
        const cellNow = e.currentTarget as HTMLElement;
        const next = cellNow.parentElement!.querySelector<HTMLElement>(`[data-day="${step(day, e.key, days, now())}"]`);
        if (!next || next === cellNow) return;
        cellNow.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      },
    });
  };

  // A month is named over the first week that starts in it; a name too close to the next one is left out.
  const starts: { col: number; day: number }[] = [];
  for (let col = 0; col < weeks; col++) {
    const day = days[Math.max(0, col * 7 - lead)];
    if (!starts.length || new Date(day).getMonth() !== new Date(starts[starts.length - 1].day).getMonth()) starts.push({ col, day });
  }
  const months = starts.filter((m, i) => (starts[i + 1]?.col ?? weeks) - m.col >= 3).map(m => {
    const label = h('span', { 'data-k': `month-${m.col}` }, month(m.day));
    label.style.gridColumn = `${m.col + 1} / span 3`;
    return label;
  });

  const grid = h('div', { class: 'cells', role: 'group', 'aria-label': t('map.label') },
    ...Array.from({ length: lead }, () => h('span', { class: 'cell blank' })), ...days.map(cell));
  const table = h('div', { class: 'map-table' },
    h('div', { class: 'map-months', 'aria-hidden': 'true' }, ...months),
    h('div', { class: 'map-weekdays', 'aria-hidden': 'true' }, ...[0, 1, 2, 3, 4, 5, 6].map(i => h('span', {}, i % 2 || i > 4 ? '' : weekdayName(i)))),
    grid);
  table.style.setProperty('--weeks', String(weeks));

  return h('section', { class: 'block map', 'aria-label': t('map.title') },
    h('div', { class: 'block-head' },
      h('div', { class: 'block-title' },
        h('h2', {}, t('map.title')),
        h('p', { class: 'muted' }, inView.length ? t('map.sum', { hours: hoursShort(sum), days: tn('days', inView.length) }) : t('map.empty'))),
      select({ 'data-k': 'period', 'aria-label': t('map.period'), onchange: (e: Event) => {
        const v = (e.target as HTMLSelectElement).value;
        go({ period: v === 'last' ? 'last' : Number(v), day: 0 });
      } },
        h('option', { value: 'last', selected: period === 'last' }, t('map.last')),
        ...years.map(y => h('option', { value: y, selected: period === y }, y)))),
    table,
    h('div', { class: 'map-foot' },
      h('p', { class: 'hint' }, chosen || !inView.length ? '' : t('map.hint')),
      legend()),
    !!chosen && dayDetail(chosen, hours.get(chosen) ?? 0));
}

/** Hover or focus spells out the steps. */
function legend(): HTMLElement {
  const steps = [1, 2, 3, 4, 5].map(l => t(`map.step${l as 1}`)).join(' · ');
  return h('div', {
    class: 'legend', role: 'img', tabindex: '0', 'data-k': 'legend', 'aria-label': `${t('map.legend')}: ${steps}`,
    onmouseenter: (e: Event) => showTip(e, steps), onmouseleave: hideTip, onfocus: (e: Event) => showTip(e, steps), onblur: hideTip,
  },
    h('span', {}, t('map.less')),
    ...[0, 1, 2, 3, 4, 5].map(l => h('span', { class: `cell l${l}` })),
    h('span', {}, t('map.more')));
}

function dayDetail(day: number, total: number): HTMLElement {
  const answer = total ? cached<GameHours[]>(`day-${day}`, () => api.dayGames(day)) : [];
  let list = Array.isArray(answer) ? answer : undefined;
  const running = timerParts(ui.state!.timer, now()).find(p => p.day === day);
  if (list && running) {
    const id = ui.state!.timer!.gameId;
    list = [...list.filter(x => x.gameId !== id), { gameId: id, hours: running.hours + (list.find(x => x.gameId === id)?.hours ?? 0) }]
      .sort((a, b) => b.hours - a.hours);
  }
  return h('div', { class: 'day-detail', 'aria-live': 'polite' },
    h('h3', {}, dayText(day, total)),
    answer === 'error' ? h('p', { class: 'hint' }, t('dash.error'))
      : !list ? h('div', { class: 'skeleton short' })
        : h('ul', {}, ...list.map(x => { const g = gameOf(x.gameId); return g && gameRow(`dg-${g.id}`, g, '', duration(x.hours), () => openGame(g.id), gameMenu(g)); })));
}
