// The playtime graph, the map's other form: months of a period or days of a month. One tab stop, arrows walk the points.
import { now, type Dashboard } from '../api.ts';
import { graphPoints, monthStart, smooth, ticks, withTimer, type Period, type Point } from '../days.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { dayOf, duration, fullDate, hoursShort, lang, month as monthShort, monthName, monthYear, t, tn } from '../i18n.ts';
import { go, ui } from '../store.ts';
import { select } from './bits.ts';
import { dayDetail } from './map.ts';
import { hideTip, showTip } from './tip.ts';

export function playGraph(data: Dashboard): HTMLElement {
  const at = now();
  const { days: hours } = withTimer(data, ui.state!.timer, at);
  const played = [...hours].filter(([, h]) => h > 0).map(([day]) => day);
  const years = [...new Set(played.map(d => new Date(d).getFullYear()))].sort((a, b) => b - a);
  const period: Period = ui.period !== 'last' && years.includes(ui.period) ? ui.period : 'last';
  // The months that can be chosen: those of the period with something in them.
  const busy = new Set(played.map(monthStart));
  const months = graphPoints(hours, period, 0, at).map(p => p.start).filter(m => busy.has(m));
  const month = months.includes(ui.graphMonth) ? ui.graphMonth : 0;
  const points = graphPoints(hours, period, month, at);
  const drawn = points.filter((p): p is Point & { hours: number } => p.hours !== null);
  const chosen = month && drawn.some(p => p.start === ui.day) ? ui.day : 0;
  const stop = drawn.some(p => p.start === ui.cursor) ? ui.cursor : chosen || drawn.at(-1)?.start;

  const inView = played.filter(d => (month ? monthStart(d) === month : points.some(p => p.start === monthStart(d))));
  const sum = inView.reduce((n, d) => n + hours.get(d)!, 0);
  const best = drawn.reduce<Point & { hours: number } | undefined>((a, p) => (p.hours > (a?.hours ?? 0) ? p : a), undefined);

  const scale = ticks(best?.hours ?? 0), top = scale.at(-1)!;
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
  // Everything is placed in per cent of the plot, so no size has to be measured.
  const x = (i: number) => (i + 0.5) / points.length * 100, y = (v: number) => (1 - v / top) * 100;
  const xy = drawn.map((p, i): [number, number] => [x(i), y(p.hours)]);
  const line = smooth(xy);
  const svg = h('span', { class: 'graph-svg', 'aria-hidden': 'true', 'data-keep': `graph-${points.length}-${top}-${line}` });
  svg.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none">'
    + '<defs><linearGradient id="graph-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0"/><stop offset="1"/></linearGradient></defs>'
    + `<path class="graph-grid" d="${scale.map(v => `M0,${y(v)}H100`).join('')}${points.map((_, i) => `M${x(i)},0V100`).join('')}"/>`
    + (xy.length ? `<path class="graph-area" fill="url(#graph-fill)" d="${line}L${xy.at(-1)![0]},100L${xy[0][0]},100Z"/><path class="graph-line" d="${line}"/>` : '')
    + '</svg>';

  const name = (p: Point) => (month ? fullDate(p.start) : monthYear(p.start));
  const point = (p: Point & { hours: number }, i: number) => {
    const text = `${name(p)}: ${p.hours ? duration(p.hours) : t('map.none')}`;
    const dot = h('i', { class: 'graph-dot', 'aria-hidden': 'true' });
    dot.style.top = `${y(p.hours)}%`;
    const tip = (e: Event) => showTip({ currentTarget: (e.currentTarget as Element).firstElementChild } as unknown as Event, text);
    const b = h('button', {
      type: 'button', class: 'graph-point', 'data-k': `pt-${p.start}`, tabindex: p.start === stop ? '0' : '-1',
      'aria-label': text, 'aria-pressed': month ? String(p.start === chosen) : undefined,
      onclick: (e: MouseEvent) => {
        if (month) return go({ day: p.start === ui.day ? 0 : p.start, cursor: p.start });
        if (!busy.has(p.start)) return;
        hideTip();
        go({ graphMonth: p.start, cursor: 0, day: 0 });
        // From the keyboard the focus follows into the month.
        if (!e.detail) document.querySelector<HTMLElement>('.graph-point[tabindex="0"]')?.focus({ preventScroll: true });
      },
      onmouseenter: tip, onmouseleave: hideTip, onblur: hideTip,
      onfocus: (e: Event) => { ui.cursor = p.start; tip(e); },
      onkeydown: (e: KeyboardEvent) => {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (by === undefined || e.altKey) return;
        e.preventDefault();
        const here = e.currentTarget as HTMLElement;
        const next = (by < 0 ? here.previousElementSibling : here.nextElementSibling) as HTMLElement | null;
        if (!next?.matches('button')) return;
        here.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      },
    }, dot);
    b.style.left = `${i / points.length * 100}%`;
    b.style.width = `${100 / points.length}%`;
    return b;
  };

  // Names under the columns; where there is no room, the styles leave the ones marked `thin` out.
  const label = (p: Point, i: number) => {
    const d = new Date(p.start);
    const thin = month ? d.getDate() !== 1 && d.getDate() % 5 !== 0 : (points.length - 1 - i) % 2 !== 0;
    const span = h('span', { class: thin ? 'thin' : '', 'data-k': `x-${p.start}` }, month ? String(d.getDate()) : monthShort(p.start));
    span.style.left = `${x(i)}%`;
    return span;
  };
  const mark = (v: number) => {
    const span = h('span', { 'data-k': `y-${v}` }, number.format(v));
    span.style.top = `${y(v)}%`;
    return span;
  };

  const choose = (k: string, aria: string, patch: (v: string) => Partial<typeof ui>, options: HTMLOptionElement[]) =>
    select({ 'data-k': k, 'aria-label': aria, onchange: (e: Event) => go({ ...patch((e.target as HTMLSelectElement).value), day: 0, cursor: 0 }) }, ...options);
  const title = t(month ? 'map.title' : 'graph.title');

  return h('section', { class: 'block graph', 'aria-label': title },
    h('div', { class: 'block-head' },
      h('div', { class: 'block-title' },
        h('h2', {}, title),
        h('p', { class: 'muted' }, inView.length ? t('map.sum', { hours: hoursShort(sum), days: tn('days', inView.length) }) : t('graph.empty'))),
      h('div', { class: 'graph-choice' },
        h('p', { class: 'graph-best' }, !!best && h('span', {}, icon(icons.flame),
          t('graph.best', { name: month ? dayOf(best.start) : period === 'last' ? monthYear(best.start) : monthName(new Date(best.start).getMonth() + 1), hours: hoursShort(best.hours) }))),
        choose('period', t('map.period'), v => ({ period: v === 'last' ? 'last' : Number(v), graphMonth: 0 }), [
          h('option', { value: 'last', selected: period === 'last' }, t('map.last')),
          ...years.map(n => h('option', { value: n, selected: period === n }, n))]),
        choose('graph-month', t('graph.month'), v => ({ graphMonth: Number(v) }), [
          h('option', { value: 0, selected: !month }, t('graph.whole')),
          ...[...months].reverse().map(m => h('option', { value: m, selected: month === m }, period === 'last' ? monthYear(m) : monthName(new Date(m).getMonth() + 1)))]))),
    h('div', { class: 'graph-body' },
      h('div', { class: 'graph-y num', 'aria-hidden': 'true' }, ...scale.map(mark)),
      h('div', { class: 'graph-plot', role: 'group', 'aria-label': t('graph.label') }, svg, ...drawn.map(point)),
      h('div', { class: 'graph-x', 'aria-hidden': 'true' }, ...points.map(label))),
    !!chosen && dayDetail(chosen, hours.get(chosen) ?? 0));
}
