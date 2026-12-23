// What one local day of the 24-hour strip holds. Pure, so it is tested in tests/day.test.ts.
import type { SessionView, TimerView } from './api.ts';

export interface Segment { id: string; gameId: string; from: number; to: number; live: boolean }
export interface Day { start: number; end: number; segments: Segment[]; hours: number; untimed: number }

const HOUR = 3_600_000;

/** Local midnight `back` days before `ts`. Calendar arithmetic, so DST days stay 23 or 25 hours. */
export function midnight(ts: number, back = 0): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
}

export function dayOf(start: number, week: SessionView[], timer: TimerView | null, now: number): Day {
  const end = midnight(start, -1);
  const segments: Segment[] = [];
  let untimed = 0;
  const add = (id: string, gameId: string, from: number, to: number, live: boolean) => {
    const a = Math.max(from, start), b = Math.min(to, end);
    if (b > a) segments.push({ id, gameId, from: a, to: b, live });
  };
  for (const s of week) {
    if (s.startedAt !== undefined && s.endedAt !== undefined) add(s.id, s.gameId, s.startedAt, s.endedAt, false);
    else if (s.day === start) untimed += s.hours;
  }
  if (timer) add('timer', timer.gameId, timer.startedAt, now, true);
  segments.sort((a, b) => a.from - b.from);
  const hours = segments.reduce((n, s) => n + (s.to - s.from) / HOUR, untimed);
  return { start, end, segments, hours, untimed };
}
