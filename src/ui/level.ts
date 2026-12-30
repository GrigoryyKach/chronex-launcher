// The level as a card of the phone's dashboard: the number in a ring of the XP gathered; a press opens the profile.
// Also `place`, for the streak's panel.
import type { LevelView } from '../api.ts';
import { h } from '../dom.ts';
import { lang, t } from '../i18n.ts';
import { go } from '../store.ts';

const figure = (n: number) => new Intl.NumberFormat(lang).format(Math.floor(n));

/** The panel hangs under the chip wherever the other controls have pushed it. */
export function place(e: Event, name = '--streak-x'): void {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  document.documentElement.style.setProperty(name, `${Math.max(8, innerWidth - r.right - 100)}px`);
}

export function levelChip({ level, xp, need }: LevelView): HTMLElement {
  const label = t('level.chip', { level, xp: figure(xp), need: figure(need) });
  // A new level is a new ring: it starts empty and fills, instead of running backwards.
  return h('button', { type: 'button', class: 'level-chip', 'data-k': 'level', title: label, 'aria-label': label, onclick: () => go({ view: 'profile', query: '', back: [] }) },
    h('span', { class: `lvl-${level} level-ring`, style: `--p: ${(xp / need).toFixed(3)}` }),
    h('span', { class: `level-num num ${level > 99 ? 'wide' : ''}` }, level));
}
