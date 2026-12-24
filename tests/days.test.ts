import { test } from 'node:test';
import assert from 'node:assert/strict';
import { change, level, midnight, monthDays, periodDays, step, timerParts, weekdayOf, withTimer } from '../src/days.ts';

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
