// "The day": 24 hours across the bottom of the window, always visible.
import { now } from '../api.ts';
import { dayOf, midnight, type Segment } from '../day.ts';
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { duration, t, time, weekday } from '../i18n.ts';
import { go, titleOf, ui } from '../store.ts';
import { button } from './bits.ts';

const describe = (s: Segment) => `${titleOf(s.gameId)}, ${time(s.from)}–${s.live ? t('day.now') : time(s.to)}, ${duration((s.to - s.from) / 3_600_000)}`;

export function daybar(selected: string | undefined): HTMLElement {
  const at = now();
  const start = midnight(at, ui.dayBack);
  const day = dayOf(start, ui.state!.week, ui.state!.timer, at);
  const span = day.end - day.start;
  const readout = h('p', { class: 'readout', 'aria-live': 'polite' }, day.segments.length ? t('day.hint') : day.untimed ? '' : t('day.empty'));
  const idle = readout.textContent!;
  // Kept across redraws (so a hovered description stays); replaced when the day or the idle text changes.
  readout.dataset.keep = `${start} ${idle}`;
  const say = (e: Event, text: string) => { (e.currentTarget as Element).closest('.daybar')!.querySelector('.readout')!.textContent = text; };

  const bars = day.segments.map(s => {
    const bar = h('button', {
      type: 'button', class: `seg ${s.live ? 'live' : ''}`, 'data-k': `seg-${s.id}`, 'aria-label': describe(s),
      'aria-current': s.gameId === selected ? 'true' : undefined,
      onclick: () => go({ view: 'play', selected: s.gameId }),
      onmouseenter: (e: Event) => say(e, describe(s)), onfocus: (e: Event) => say(e, describe(s)),
      onmouseleave: (e: Event) => say(e, idle), onblur: (e: Event) => say(e, idle),
    });
    // Set through the CSSOM: a style attribute could be refused by the app's CSP.
    bar.style.setProperty('--from', String((s.from - day.start) / span));
    bar.style.setProperty('--len', String((s.to - s.from) / span));
    return bar;
  });

  const marker = ui.dayBack === 0 ? h('div', { class: 'now', 'aria-hidden': 'true' }, h('span', {}, time(at))) : null;
  marker?.style.setProperty('--from', String((at - day.start) / span));

  return h('footer', { class: 'daybar', 'data-day': start },
    h('div', { class: 'day-sum' },
      h('div', { class: 'day-nav' },
        button('day-prev', t('day.prev'), () => { ui.dayBack++; go({}); }, { cls: 'ghost arrow small', icon: icons.left, iconOnly: true, disabled: ui.dayBack >= 6 }),
        h('span', { class: 'day-name' }, ui.dayBack ? weekday(start) : t('day.today')),
        button('day-next', t('day.next'), () => { ui.dayBack--; go({}); }, { cls: 'ghost arrow small', icon: icons.right, iconOnly: true, disabled: ui.dayBack === 0 })),
      h('p', { class: 'day-total' }, duration(day.hours))),
    h('div', { class: 'ruler-wrap' },
      h('div', { class: 'day-notes' }, readout, day.untimed > 0 && h('p', { class: 'untimed' }, t('day.untimed', { hours: duration(day.untimed) }))),
      h('div', { class: 'ruler', role: 'group', 'aria-label': t('day.label') }, ...bars, marker),
      h('div', { class: 'hours', 'aria-hidden': 'true' }, ...[0, 3, 6, 9, 12, 15, 18, 21, 24].map(n => h('span', {}, String(n).padStart(2, '0'))))));
}

/** Once a second: move "now" and grow the running bar in place, so focus and hover stay put. */
export function tickDaybar(el: HTMLElement): void {
  const at = now();
  const start = Number(el.dataset.day);
  const day = dayOf(start, ui.state!.week, ui.state!.timer, at);
  const span = day.end - day.start;
  const live = day.segments.find(s => s.live);
  const bar = el.querySelector<HTMLElement>('.seg.live');
  if (live && bar) {
    bar.style.setProperty('--len', String((live.to - live.from) / span));
    bar.setAttribute('aria-label', describe(live));
    el.querySelector('.day-total')!.textContent = duration(day.hours);
  }
  const marker = el.querySelector<HTMLElement>('.now');
  if (marker) {
    marker.style.setProperty('--from', String((at - day.start) / span));
    marker.firstElementChild!.textContent = time(at);
  }
}
