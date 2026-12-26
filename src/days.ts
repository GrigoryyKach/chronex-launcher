// Calendar arithmetic for the playtime map. Pure, so it is tested in tests/days.test.ts.
import type { Dashboard, TimerView } from './api.ts';

const HOUR = 3_600_000;

/** Local midnight `back` days before `ts`. Calendar arithmetic, so DST days stay 23 or 25 hours. */
export function midnight(ts: number, back = 0): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
}

/** 0 = Monday. */
export const weekdayOf = (ts: number) => (new Date(ts).getDay() + 6) % 7;
export const weekStart = (ts: number) => midnight(ts, weekdayOf(ts));

/** Brightness step of a day: none, under 1 h, 1–2, 2–4, 4–6, 6 and more. */
export const level = (hours: number) => (hours <= 0 ? 0 : hours < 1 ? 1 : hours < 2 ? 2 : hours < 4 ? 3 : hours < 6 ? 4 : 5);

export type Period = 'last' | number;

/** Every day the map draws: 53 week columns ending this week, or one calendar year. */
export function periodDays(period: Period, now: number): number[] {
  const first = period === 'last' ? midnight(weekStart(now), 52 * 7) : new Date(period, 0, 1).getTime();
  const last = period === 'last' ? midnight(now) : new Date(period, 11, 31).getTime();
  const days: number[] = [];
  for (let day = first; day <= last; day = midnight(day, -1)) days.push(day);
  return days;
}

/** Arrow keys on the map: up and down move a day, left and right a week. Stays on days that exist. */
export function step(day: number, key: string, days: number[], now: number): number {
  const by = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[key];
  const i = days.indexOf(day);
  if (by === undefined || i < 0) return day;
  const next = days[i + by];
  return next === undefined || next > now ? day : next;
}

/** The running timer's hours, cut at midnights. */
export function timerParts(timer: TimerView | null, now: number): { day: number; hours: number }[] {
  const parts: { day: number; hours: number }[] = [];
  for (let from = timer?.startedAt ?? now; from < now;) {
    const next = midnight(from, -1);
    parts.push({ day: midnight(from), hours: (Math.min(next, now) - from) / HOUR });
    from = next;
  }
  return parts;
}

/** `Dashboard` leaves the running timer out; this adds it. */
export function withTimer(d: Dashboard, timer: TimerView | null, now: number) {
  const days = new Map(d.days.map(x => [x.day, x.hours]));
  const hours = { ...d.hours };
  const y = new Date(now).getFullYear(), january = new Date(y, 0, 1).getTime(), before = new Date(y - 1, 0, 1).getTime();
  for (const p of timerParts(timer, now)) {
    days.set(p.day, (days.get(p.day) ?? 0) + p.hours);
    hours.total += p.hours;
    if (p.day >= january) hours.year += p.hours;
    else if (p.day >= before) hours.lastYear += p.hours;
  }
  return { days, hours };
}

/** This year against the whole last one, in percent; null when there is nothing to compare with. */
export const change = (year: number, lastYear: number) => (lastYear > 0 ? Math.round((year - lastYear) / lastYear * 100) : null);

/** Six weeks from the Monday on or before the 1st: the calendar keeps one height. */
export function monthDays(year: number, month: number): number[] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - lead + i).getTime());
}

// The playtime graph. A month is its first midnight.
export const monthStart = (ts: number) => new Date(new Date(ts).getFullYear(), new Date(ts).getMonth(), 1).getTime();

/** The months of the period: the last twelve with this one, or all of a year. */
export function periodMonths(period: Period, now: number): number[] {
  const d = new Date(now);
  return Array.from({ length: 12 }, (_, i) => (period === 'last' ? new Date(d.getFullYear(), d.getMonth() - 11 + i, 1) : new Date(period, i, 1)).getTime());
}

/** Every day of the month that starts at `start`. */
export function daysOfMonth(start: number): number[] {
  const d = new Date(start);
  return Array.from({ length: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() }, (_, i) => new Date(d.getFullYear(), d.getMonth(), i + 1).getTime());
}

export interface Point { start: number; hours: number | null } // null: not come yet, so not drawn

/** One point per day of the chosen month, else one per month of the period. */
export function graphPoints(hours: Map<number, number>, period: Period, month: number, now: number): Point[] {
  if (month) return daysOfMonth(month).map(day => ({ start: day, hours: day > now ? null : hours.get(day) ?? 0 }));
  const sums = new Map<number, number>();
  for (const [day, h] of hours) sums.set(monthStart(day), (sums.get(monthStart(day)) ?? 0) + h);
  return periodMonths(period, now).map(m => ({ start: m, hours: m > now ? null : sums.get(m) ?? 0 }));
}

/** Round steps of the hour scale, from 0 to the first one that covers `max`. */
export function ticks(max: number): number[] {
  if (max <= 0) return [0, 1, 2, 3, 4];
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(0.25, [1, 2, 5, 10].map(n => n * mag).find(n => n >= raw)!);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/**
 * An SVG path through the points that rises and falls only where they do (Fritsch–Butland tangents),
 * so it never dips below zero between two of them or overshoots a peak.
 */
export function smooth(p: [number, number][]): string {
  if (!p.length) return '';
  const slope = p.slice(1).map(([x, y], i) => (y - p[i][1]) / (x - p[i][0]));
  const tangent = p.map((_, i) => {
    const a = slope[i - 1] ?? slope[i] ?? 0, b = slope[i] ?? a;
    return a * b > 0 ? 2 / (1 / a + 1 / b) : 0;
  });
  const n = (v: number) => Math.round(v * 1000) / 1000;
  return `M${n(p[0][0])},${n(p[0][1])}` + p.slice(1).map(([x, y], i) => {
    const [px, py] = p[i], third = (x - px) / 3;
    return `C${n(px + third)},${n(py + tangent[i] * third)} ${n(x - third)},${n(y - tangent[i + 1] * third)} ${n(x)},${n(y)}`;
  }).join('');
}
