// The level in the top bar: the number in a ring of the XP gathered, and a small panel that explains it.
import type { LevelView } from '../api.ts';
import { h } from '../dom.ts';
import { lang, t } from '../i18n.ts';

const figure = (n: number) => new Intl.NumberFormat(lang).format(Math.floor(n));

/** The panel hangs under the chip wherever the other controls have pushed it. */
export function place(e: Event, name = '--level-x'): void {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  document.documentElement.style.setProperty(name, `${Math.max(8, innerWidth - r.right - 100)}px`);
}

export function levelChip({ level, xp, need }: LevelView): HTMLElement {
  const label = t('level.chip', { level, xp: figure(xp), need: figure(need) });
  // A new level is a new ring: it starts empty and fills, instead of running backwards.
  return h('button', { type: 'button', class: 'level-chip', 'data-k': 'level', popovertarget: 'level-panel', title: label, 'aria-label': label, onclick: (e: Event) => place(e) },
    h('span', { class: `lvl-${level} level-ring`, style: `--p: ${(xp / need).toFixed(3)}` }),
    h('span', { class: `level-num num ${level > 99 ? 'wide' : ''}` }, level));
}

export function levelPanel({ level, xp, need, sessions }: LevelView): HTMLElement {
  return h('div', { id: 'level-panel', class: 'level-panel', popover: 'auto', role: 'dialog', 'aria-label': t('level.title', { level }) },
    h('h2', {}, t('level.title', { level })),
    h('div', { class: 'level-bar', 'aria-hidden': 'true' }, h('span', { style: `transform: scaleX(${(xp / need).toFixed(3)})` })),
    h('p', { class: 'num level-xp' }, t('level.xp', { xp: figure(xp), need: figure(need) })),
    h('p', { class: 'hint' }, t('level.left', { n: figure(need - Math.floor(xp)), level: level + 1 })),
    h('p', { class: 'hint' }, t('level.sessions', { n: figure(sessions) })),
    h('p', { class: 'hint level-rule' }, t('level.rule')),
    h('p', { class: 'hint' }, t('level.timed')));
}
