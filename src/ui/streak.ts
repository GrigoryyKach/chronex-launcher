// The streak in the top bar: a flame with the number of days, and a calendar like the site's.
import { api, type AppState, type StreakDay } from '../api.ts';
import { monthDays } from '../days.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { lang, t, tn, weekdayName } from '../i18n.ts';
import { cached, go, today } from '../store.ts';
import { button } from './bits.ts';
import { place } from './level.ts';

let back = 0; // months back from the current one
let asked = false; // the days are fetched once the panel has been opened

export function streakChip({ current, today: done }: AppState['streak']): HTMLElement {
  const label = t(!current ? 'streak.none' : done ? 'streak.done' : 'streak.pending', { days: tn('days', current) });
  return h('button', {
    type: 'button', class: `streak-chip ${!current ? 'out' : done ? '' : 'waiting'}`, 'data-k': 'streak', popovertarget: 'streak-panel',
    title: label, 'aria-label': label,
    // Every opening starts at the current month.
    onclick: (e: Event) => { place(e, '--streak-x'); back = 0; asked = true; go({}); },
  }, icon(icons.flame), h('span', { class: 'num' }, current));
}

function calendar(days: StreakDay[]): HTMLElement {
  const states = new Map(days.map(d => [d.day, d.state]));
  const now = new Date(today()), start = new Date(days[0]?.day ?? today());
  const reach = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth();
  back = Math.min(back, Math.max(0, reach));
  const shown = new Date(now.getFullYear(), now.getMonth() - back, 1);
  const title = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(shown).replace(/\s?[гр]\.$/, '');
  const full = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long' });
  const cells = monthDays(shown.getFullYear(), shown.getMonth());
  const cell = (day: number) => {
    const date = new Date(day), state = states.get(day);
    const note = state === 'active' ? t('streak.day.active') : state === 'frozen' ? t('streak.day.frozen') : '';
    const label = note ? `${full.format(date)}, ${note}` : full.format(date);
    return h('td', { class: `${state ?? ''} ${date.getMonth() === shown.getMonth() ? '' : 'other'} ${day === today() ? 'now' : ''}`, title: label },
      h('span', { 'aria-hidden': 'true' }, state === 'active' ? icon(icons.flame) : state === 'frozen' ? icon(icons.snowflake) : date.getDate()),
      h('span', { class: 'sr' }, label));
  };
  return h('div', { class: 'calendar' },
    h('div', { class: 'cal-head' },
      button('streak-prev', t('streak.prev'), () => { back++; go({}); }, { cls: 'ghost square', icon: icons.chevronLeft, iconOnly: true, disabled: back >= reach }),
      h('h3', { 'aria-live': 'polite' }, title),
      button('streak-next', t('streak.next'), () => { back--; go({}); }, { cls: 'ghost square', icon: icons.chevronRight, iconOnly: true, disabled: !back })),
    h('table', {},
      h('thead', {}, h('tr', {}, ...[0, 1, 2, 3, 4, 5, 6].map(i => h('th', { scope: 'col' }, weekdayName(i))))),
      h('tbody', {}, ...[0, 1, 2, 3, 4, 5].map(w => h('tr', {}, ...cells.slice(w * 7, w * 7 + 7).map(cell))))));
}

export function streakPanel({ current, longest, freezes }: AppState['streak']): HTMLElement {
  const answer = asked ? cached<StreakDay[]>('streak', api.streakDays) : undefined;
  return h('div', { id: 'streak-panel', class: 'streak-panel', popover: 'auto', role: 'dialog', 'aria-label': t('streak.title') },
    h('h2', {}, t('streak.now', { days: tn('days', current) })),
    h('p', { class: 'hint' }, t('streak.best', { days: tn('days', longest) })),
    Array.isArray(answer) ? calendar(answer) : h('div', { class: 'calendar' }, answer === 'error' ? h('p', {}, t('dash.error')) : h('div', { class: 'skeleton tall' })),
    h('p', { class: 'freezes' }, icon(icons.snowflake), h('span', {}, t('streak.freezes', { n: freezes }))),
    h('p', { class: 'hint' }, t('streak.rule')),
    h('p', { class: 'hint' }, t('streak.earn')));
}
