// A date of our own: typed as dd.mm.yyyy, or chosen from a month. Values are local midnights.
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { dayOf, monthName, t, weekdayName } from '../i18n.ts';
import { button, select } from './bits.ts';
import { open } from './dialogs.ts';

export const dayStart = (ts: number) => new Date(ts).setHours(0, 0, 0, 0);
const YEAR_MIN = 1990;
const pad = (n: number) => String(n).padStart(2, '0');
const shown = (ts: number) => { const d = new Date(ts); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };

/** dd.mm.yyyy or yyyy-mm-dd; null for anything that is not a day. */
function parse(text: string): number | null {
  const a = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text), b = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const [y, m, d] = a ? [+a[3], +a[2], +a[1]] : b ? [+b[1], +b[2], +b[3]] : [0, 0, 0];
  const date = new Date(y, m - 1, d);
  return y >= YEAR_MIN && y <= 2100 && date.getMonth() === m - 1 && date.getDate() === d ? date.getTime() : null;
}

/** A drop-down of numbers. */
export function pick(k: string, label: string, value: number, options: (string | number)[][], set: (v: number) => void): HTMLElement {
  const el = select({ 'data-k': k, 'aria-label': label, onchange: (e: Event) => set(+(e.currentTarget as HTMLSelectElement).value) },
    ...options.map(([v, name]) => h('option', { value: v, selected: v === value }, name)));
  el.querySelector('select')!.value = String(value);
  return el;
}

export interface DateField {
  k: string; label: string;
  value: number | undefined;
  min?: number; max?: number; // the month's days, for a month of play
  bad: Map<string, string>; // what was typed and could not be read, by key
  set: (next: number | undefined) => void; // redraws the field
}

export function dateField(f: DateField): HTMLElement {
  const typed = (e: Event) => {
    const text = (e.currentTarget as HTMLInputElement).value.trim();
    const day = parse(text);
    f.bad.delete(f.k);
    if (text && (day === null || (f.min !== undefined && day < f.min) || (f.max !== undefined && day > f.max))) f.bad.set(f.k, text);
    f.set(f.bad.has(f.k) ? f.value : day ?? undefined);
  };
  return h('div', { class: 'field date-field' },
    h('span', {}, f.label),
    h('div', {},
      h('input', { type: 'text', 'data-k': `${f.k}-date`, 'aria-label': f.label, autocomplete: 'off', inputmode: 'numeric', maxlength: 10, placeholder: t('date.format'), 'aria-invalid': f.bad.has(f.k) ? 'true' : undefined, value: f.bad.get(f.k) ?? (f.value === undefined ? '' : shown(f.value)), onchange: typed }),
      button(`${f.k}-pick`, `${t('date.pick')}: ${f.label}`, () => calendar(f), { icon: icons.calendar, iconOnly: true, cls: 'square ghost' })));
}

function calendar(f: DateField): void {
  const first = new Date(f.value ?? f.min ?? Date.now());
  let year = first.getFullYear(), month = first.getMonth() + 1;
  const fixed = f.min !== undefined;
  const body = h('div', { class: 'calendar-body' });
  const choose = (next: number | undefined) => { f.bad.delete(f.k); dialog.close(); f.set(next); };
  const draw = () => {
    const days = new Date(year, month, 0).getDate(), lead = (new Date(year, month - 1, 1).getDay() + 6) % 7;
    const top = fixed ? h('p', {}, `${monthName(month)} ${year}`) : h('div', { class: 'calendar-top' },
      pick('cal-month', t('date.month'), month, Array.from({ length: 12 }, (_, i) => [i + 1, monthName(i + 1)]), v => { month = v; draw(); }),
      pick('cal-year', t('date.year'), year, Array.from({ length: new Date().getFullYear() + 2 - YEAR_MIN }, (_, i) => [new Date().getFullYear() + 1 - i, new Date().getFullYear() + 1 - i]), v => { year = v; draw(); }));
    const grid = h('div', { class: 'calendar-grid' },
      ...Array.from({ length: 7 }, (_, i) => h('span', { class: 'muted' }, weekdayName(i))),
      ...Array.from({ length: lead }, () => h('span', {})),
      ...Array.from({ length: days }, (_, i) => {
        const day = new Date(year, month - 1, i + 1).getTime();
        const on = f.value !== undefined && dayStart(f.value) === day;
        return h('button', { type: 'button', class: 'btn ghost', 'data-k': `day-${i + 1}`, 'aria-label': dayOf(day), 'aria-pressed': String(on), onclick: () => choose(day) }, i + 1);
      }));
    body.replaceChildren(top, grid);
  };
  const dialog: HTMLDialogElement = open(f.label, body,
    h('div', { class: 'actions end' }, button('cal-clear', t('date.clear'), () => choose(undefined), { cls: 'ghost' }), button('cal-close', t('win.close'), () => dialog.close())));
  dialog.classList.add('calendar');
  draw();
  dialog.querySelector<HTMLElement>('[aria-pressed="true"], [data-k="day-1"]')?.focus();
}
