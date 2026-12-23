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
  let { week, prevWeek, year, total } = d;
  const monday = weekStart(now), before = midnight(monday, 7), january = new Date(new Date(now).getFullYear(), 0, 1).getTime();
  for (const p of timerParts(timer, now)) {
    days.set(p.day, (days.get(p.day) ?? 0) + p.hours);
    total += p.hours;
    if (p.day >= january) year += p.hours;
    if (p.day >= monday) week += p.hours;
    else if (p.day >= before) prevWeek += p.hours;
  }
  return { days, week, prevWeek, year, total };
}
