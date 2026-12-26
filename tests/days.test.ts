import { test } from 'node:test';
import assert from 'node:assert/strict';
import { change, daysOfMonth, graphPoints, level, midnight, monthDays, periodDays, periodMonths, smooth, step, ticks, timerParts, weekdayOf, withTimer } from '../src/days.ts';

const at = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m).getTime();
const timer = (startedAt: number) => ({ gameId: 'g', startedAt, watching: true, phase: 'running' as const });

test('steps of the map are fixed thresholds', () => {
  assert.deepEqual([0, 0.5, 1, 2, 3.9, 4, 6, 14].map(level), [0, 1, 2, 3, 3, 4, 5, 5]);
});

test('the last 12 months are 53 week columns ending today', () => {
  const days = periodDays('last', at(23, 21));
  assert.equal(weekdayOf(days[0]), 0);
  assert.equal(days.length, 52 * 7 + weekdayOf(at(23)) + 1);
  assert.equal(days.at(-1), at(23));
  assert.ok(days.every((d, i) => !i || d === midnight(days[i - 1], -1)));
});

test('a year is the whole calendar year', () => {
  assert.equal(periodDays(2024, at(23)).length, 366);
  assert.equal(periodDays(2025, at(23)).length, 365);
});

test('arrows move by days and weeks and never into the future', () => {
  const days = periodDays('last', at(23, 12));
  assert.equal(step(at(23), 'ArrowUp', days, at(23, 12)), at(22));
  assert.equal(step(at(23), 'ArrowLeft', days, at(23, 12)), at(16));
  assert.equal(step(at(23), 'ArrowRight', days, at(23, 12)), at(23));
  assert.equal(step(days[0], 'ArrowUp', days, at(23, 12)), days[0]);
});

test('a timer over midnight is split between both days', () => {
  assert.deepEqual(timerParts(timer(at(22, 23)), at(23, 1, 30)), [{ day: at(22), hours: 1 }, { day: at(23), hours: 1.5 }]);
  assert.deepEqual(timerParts(null, at(23)), []);
});

test('the timer is added to the day and the sums', () => {
  const d = { days: [{ day: at(23), hours: 2 }], hours: { total: 100, year: 40, lastYear: 7 } } as Parameters<typeof withTimer>[0];
  const out = withTimer(d, timer(at(23, 10)), at(23, 11));
  assert.deepEqual([out.days.get(at(23)), out.hours.total, out.hours.year, out.hours.lastYear], [3, 101, 41, 7]);
});

test('the year is compared with the whole last one, or not at all', () => {
  assert.deepEqual([change(56, 50), change(40, 50), change(50, 50), change(3, 0)], [12, -20, 0, null]);
});

test('a month of the streak calendar is six weeks from a Monday', () => {
  for (let m = 0; m < 12; m++) {
    const days = monthDays(2026, m);
    assert.equal(days.length, 42);
    assert.equal(new Date(days[0]).getDay(), 1);
    assert.ok(days.includes(new Date(2026, m, 1).getTime()) && days.includes(new Date(2026, m + 1, 0).getTime()));
  }
});

test('the graph: twelve months up to this one, or a whole year', () => {
  const last = periodMonths('last', at(23));
  assert.equal(last.length, 12);
  assert.equal(last[0], new Date(2026, 0, 1).getTime());
  assert.equal(periodMonths('last', new Date(2026, 1, 3).getTime())[0], new Date(2025, 2, 1).getTime());
  assert.equal(periodMonths(2024, at(23))[11], new Date(2024, 11, 1).getTime());
  assert.equal(daysOfMonth(new Date(2024, 1, 1).getTime()).length, 29);
  assert.equal(daysOfMonth(new Date(2026, 11, 1).getTime()).at(-1), at(31));
});

test('the graph sums days into their months and leaves the future out', () => {
  const hours = new Map([[new Date(2026, 10, 30).getTime(), 2], [new Date(2026, 11, 1).getTime(), 1.5], [at(23), 0.5]]);
  const months = graphPoints(hours, 'last', 0, at(23, 12));
  assert.deepEqual(months.slice(-2).map(p => p.hours), [2, 2]);
  const year = graphPoints(hours, 2027, 0, at(23));
  assert.ok(year.every(p => p.hours === null));
  const days = graphPoints(hours, 'last', new Date(2026, 11, 1).getTime(), at(23, 12));
  assert.equal(days.length, 31);
  assert.deepEqual([days[0].hours, days[22].hours, days[23].hours], [1.5, 0.5, null]);
  // An empty library, and a year without sessions: zeros up to today.
  assert.ok(graphPoints(new Map(), 'last', 0, at(23)).every(p => p.hours === 0));
  assert.deepEqual(graphPoints(hours, 2025, 0, at(23)).map(p => p.hours), Array(12).fill(0));
  assert.equal(graphPoints(new Map([[at(5), 3]]), 'last', 0, at(23)).at(-1)!.hours, 3);
});

test('the hour scale has round steps that cover the data', () => {
  assert.deepEqual(ticks(0), [0, 1, 2, 3, 4]);
  assert.deepEqual(ticks(0.3), [0, 0.25, 0.5]);
  assert.deepEqual(ticks(3), [0, 1, 2, 3]);
  assert.deepEqual(ticks(98), [0, 50, 100]);
  assert.deepEqual(ticks(150), [0, 50, 100, 150]);
  for (const max of [0.1, 1, 7, 13, 26, 61, 240, 999]) {
    const t = ticks(max);
    assert.ok(t.at(-1)! >= max && t.length <= 6, `${max}: ${t}`);
  }
});

test('the line stays between neighbouring points', () => {
  const points: [number, number][] = [[0, 0], [1, 10], [2, 0], [3, 0], [4, 9], [5, 10], [6, 40]];
  const path = smooth(points);
  path.split('C').slice(1).forEach((c, i) => {
    const ys = c.trim().split(' ').map(q => Number(q.split(',')[1]));
    const lo = Math.min(points[i][1], points[i + 1][1]), hi = Math.max(points[i][1], points[i + 1][1]);
    assert.ok(ys.every(y => y >= lo - 1e-6 && y <= hi + 1e-6), `segment ${i}: ${ys}`);
  });
  assert.equal(smooth([[2, 3]]), 'M2,3');
});
