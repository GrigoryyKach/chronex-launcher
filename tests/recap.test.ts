import assert from 'node:assert/strict';
import test from 'node:test';
import type { Recap, SessionView } from '../src/api.ts';
import { recapOf, type MockActivity } from '../src/mockRecap.ts';
import { grid, lineWeeks, nonstop, screens, squares, wheelGate } from '../src/recap.ts';

const s = (gameId: string, y: number, m: number, d: number, hours: number): SessionView =>
  ({ id: `${gameId}-${y}-${m}-${d}-${hours}`, gameId, hours, day: new Date(y, m, d).getTime(), endedAt: new Date(y, m, d, 20).getTime(), pending: false });

test('a year filled in by hand keeps only the screens it can show', () => {
  const acts: MockActivity[] = [{ gameId: 'a', year: 2023, month: 1, status: 'DONE', platforms: ['PC'], hasPlatinum: false }];
  const r: Recap = recapOf(2023, [], acts);
  assert.deepEqual(screens(r), ['intro', 'platforms', 'milestones', 'outro']);
  assert.deepEqual(screens(recapOf(2000, [], [])), ['intro', 'outro']);
});

test('ties go to the longer day, percents make 100, New Year belongs to the session date', () => {
  const r = recapOf(2025, [s('a', 2025, 0, 1, 1), s('b', 2025, 0, 1, 1), s('a', 2025, 2, 3, 2), s('b', 2025, 2, 3, 2), s('a', 2024, 11, 31, 9)], []);
  assert.equal(r.sessions, 4);
  assert.equal(r.mostSessionsDay?.day, new Date(2025, 2, 3).getTime());
  assert.equal(r.clock.percents.reduce((a, b) => a + b, 0), 100);
  assert.equal(r.bestMonth?.month, 3);
  assert.equal(screens(r).length, 8); // no platforms or milestones without activities
});

test('the wheel turns one page per push', () => {
  const gate = wheelGate();
  // a touchpad swipe: a strong start, then a second of fading inertia
  const swipe = [8, 30, 90, 140, 120, 100, 80, 60, 50, 40, 30, 22, 16, 12, 8, 6, 4, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
  assert.equal(swipe.reduce((n, d, i) => n + gate(d, 1000 + i * 40), 0), 1);
  assert.equal(gate(-100, 5000), -1); // one notch of a mouse
  assert.equal(gate(-100, 5100), 0);
  assert.equal(gate(-100, 5600), -1);
});

test('hours as squares of a day each, however many', () => {
  assert.deepEqual([0.5, 14, 24, 457, 2000].map(nonstop), [{ days: 0, hours: 0.5 }, { days: 0, hours: 14 }, { days: 1, hours: 0 }, { days: 19, hours: 1 }, { days: 83, hours: 8 }]);
  assert.equal(squares(24).n, 1);
  assert.equal(squares(457).n, 20);
  assert.equal(squares(8000).n, 334);
  for (const hours of [0.5, 14, 24, 457, 2000, 8000]) {
    const { n } = squares(hours), g = grid(n, 700, 250);
    assert.ok(g.cols * g.rows >= n && g.cols * g.side + (g.cols - 1) * g.gap <= 700.001 && g.rows * g.side + (g.rows - 1) * g.gap <= 250.001, `${hours}`);
    assert.ok(g.side >= 12, `${hours}: squares of ${g.side}px`);
  }
});

test("the year's line leaves out an unfinished week that would look like a fall", () => {
  const thursday = new Date(2026, 0, 15); // the third week has one day
  assert.deepEqual(lineWeeks([5, 6, 1], 2026, thursday), [5, 6]);
  assert.deepEqual(lineWeeks([5, 6, 6], 2026, thursday), [5, 6, 6]);
  assert.deepEqual(lineWeeks([1], 2026, new Date(2026, 0, 2)), [1]);
  assert.deepEqual(lineWeeks([5, 6, 1], 2026, new Date(2026, 0, 21)), [5, 6, 1]); // its seventh day
  assert.deepEqual(lineWeeks([5, 6, 1], 2025, thursday), [5, 6, 1]);
});

test('the platform of the month is shown when two different ones win a month', () => {
  const act = (month: number, platforms: string[], status: MockActivity['status'] = 'PLAYING', gameId = 'a'): MockActivity => ({ gameId, year: 2025, month, status, platforms, hasPlatinum: false });
  const now = new Date(2026, 4, 1).getTime();
  assert.ok(!screens(recapOf(2025, [], [act(1, ['PC']), act(2, ['PC']), act(3, ['PS5'], 'PLANS')], now)).includes('platformMonths'));
  const r = recapOf(2025, [s('a', 2025, 1, 3, 4)], [act(1, ['PC']), act(2, ['PS5'])], now);
  assert.deepEqual(r.platformMonths.slice(0, 3), [{ name: 'PC', hours: 0, games: 1 }, { name: 'PS5', hours: 4, games: 1 }, null]);
  assert.deepEqual(screens(r).filter(x => x.startsWith('platform')), ['platforms', 'platformMonths']);
});
