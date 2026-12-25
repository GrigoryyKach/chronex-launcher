import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ActivityView, GameView, Status } from '../src/api.ts';
import { match, narrow, platformsOf, yearsOf, type Narrow, type Tab } from '../src/filters.ts';

const at = new Date(2026, 4, 20);
const act = (year: number, month: number, status: Status, platforms: string[], hasPlatinum = false): ActivityView =>
  ({ id: `${year}-${month}`, year, month, status, platforms, hasPlatinum });
const game = (id: string, activities: ActivityView[], extra: Partial<GameView> = {}): GameView => ({
  id, title: id, coverUrl: '', status: activities.some(a => a.status === 'DONE') ? 'DONE' : activities[0]?.status ?? 'PLANS', hours: 0,
  hasPlatinum: activities.some(a => a.hasPlatinum), platforms: [], createdAt: 0, launch: null, doneBefore: false, doneCount: 0, current: 'PLANS', replaying: false, price: 10, activities, ...extra,
});
const off: Narrow = { platforms: [], price: '', platinum: false, year: null };
const ids = (games: GameView[], n: Partial<Narrow>, tab: Tab = 'all') => narrow(games, { ...off, ...n }, at).filter(match[tab]).map(g => g.id);

// Dropped on PC, done on PS5.
const both = game('both', [act(2026, 5, 'DROPPED', ['PC']), act(2025, 3, 'DONE', ['PS5'], true)]);

test('a status is that of the chosen platforms', () => {
  assert.deepEqual([ids([both], { platforms: ['PC'] }, 'DROPPED'), ids([both], { platforms: ['PC'] }, 'DONE')], [['both'], []]);
  assert.deepEqual([ids([both], { platforms: ['PS5'] }, 'DONE'), ids([both], { platforms: ['PS5'] }, 'DROPPED')], [['both'], []]);
  assert.deepEqual([ids([both], { platforms: ['PC', 'PS5'] }, 'DONE'), ids([both], { platforms: ['PC', 'PS5'] }, 'DROPPED')], [['both'], []]);
  assert.deepEqual(ids([both], {}, 'DONE'), ['both']);
  assert.deepEqual(ids([both], { platforms: ['VR'] }), []);
});

test('a month with two platforms counts for each', () => {
  const g = game('two', [act(2026, 1, 'PLAYING', ['PC', 'Steam Deck'])]);
  assert.deepEqual([ids([g], { platforms: ['PC'] }, 'PLAYING'), ids([g], { platforms: ['Steam Deck'] }, 'PLAYING')], [['two'], ['two']]);
});

test('a replay and the number of finishes are those of the chosen platforms', () => {
  const g = game('again', [act(2026, 5, 'PLAYING', ['PC']), act(2025, 3, 'DONE', ['PC']), act(2024, 3, 'DONE', ['PS5']), act(2023, 1, 'DONE', ['PS5'])]);
  const [pc] = narrow([g], { ...off, platforms: ['PC'] }, at), [ps5] = narrow([g], { ...off, platforms: ['PS5'] }, at);
  assert.deepEqual([pc.replaying, pc.doneCount, ps5.replaying, ps5.doneCount], [true, 1, false, 2]);
});

test('platinum of a platform that is not chosen does not count', () => {
  assert.deepEqual([ids([both], { platinum: true }), ids([both], { platforms: ['PC'], platinum: true }), ids([both], { platforms: ['PS5'], platinum: true })], [['both'], [], ['both']]);
});

test('free and paid', () => {
  const games = [game('free', [], { price: 0 }), game('paid', [], { price: 0.5 })];
  assert.deepEqual([ids(games, { price: 'free' }), ids(games, { price: 'paid' }), ids(games, {})], [['free'], ['paid'], ['free', 'paid']]);
});

test('all the filters at once, and a game without months', () => {
  const games = [both, game('cheap', [act(2025, 1, 'DONE', ['PS5'], true)], { price: 0 }), game('none', [])];
  assert.deepEqual(ids(games, { platforms: ['PS5'], price: 'paid', platinum: true }, 'DONE'), ['both']);
  assert.deepEqual(ids(games, {}), ['both', 'cheap', 'none']);
  assert.deepEqual(ids(games, { platforms: ['PC', 'PS5'] }), ['both', 'cheap']);
  assert.deepEqual(platformsOf([...games, game('own', [act(2020, 1, 'PLANS', ['My Handheld', 'PC'])])]), ['PC', 'PS5', 'My Handheld']);
});

test('a year keeps its games, with status, finishes and platinum from its months alone', () => {
  const g = game('again', [act(2026, 5, 'PLAYING', ['PC']), act(2025, 3, 'DONE', ['PS5'], true), act(2025, 2, 'DONE', ['PC'])]);
  const of = (year: number, platforms: string[] = []) => narrow([g], { ...off, year, platforms }, at)[0];
  assert.deepEqual([of(2026).status, of(2026).replaying, of(2026).doneCount, of(2026).hasPlatinum], ['PLAYING', false, 0, false]);
  assert.deepEqual([of(2025).status, of(2025).doneCount, of(2025).hasPlatinum], ['DONE', 2, true]);
  assert.deepEqual([of(2025, ['PC']).doneCount, of(2025, ['PC']).hasPlatinum], [1, false]);
  assert.deepEqual([ids([g], { year: 2024 }), ids([g], { year: 2026, platforms: ['PS5'] }), ids([g], { year: 2026 }, 'DONE')], [[], [], []]);
  assert.deepEqual(ids([g], { year: 2025, platinum: true }, 'DONE'), ['again']);
});

test('a past year dates a game within that year, the current one keeps the last launch', () => {
  const day = (y: number, m: number, d = 1) => new Date(y, m - 1, d).getTime();
  const months = [act(2026, 5, 'PLAYING', ['PC']), { ...act(2025, 8, 'DONE', ['PC']), lastPlayedAt: day(2025, 8, 9) }, act(2025, 3, 'DONE', ['PC'])];
  const last = (g: GameView, year: number) => narrow([g], { ...off, year }, at)[0].lastPlayedAt;
  const g = game('g', months, { lastPlayedAt: day(2026, 5, 7) });
  assert.deepEqual([last(g, 2025), last(g, 2026)], [day(2025, 8, 9), day(2026, 5, 7)]);
  // The game's own date when it is of that month, else the month's first day; planned alone: no date.
  assert.equal(last(game('h', [act(2025, 3, 'DONE', ['PC'])], { lastPlayedAt: day(2025, 3, 20) }), 2025), day(2025, 3, 20));
  assert.equal(last(game('i', [act(2025, 3, 'DONE', ['PC'])], { lastPlayedAt: day(2026, 3, 20) }), 2025), day(2025, 3, 1));
  assert.equal(last(game('j', [act(2025, 3, 'PLANS', ['PC'])], { lastPlayedAt: day(2026, 3, 20) }), 2025), undefined);
});

test('the years of the library, newest first', () => {
  assert.deepEqual(yearsOf([both, game('old', [act(2019, 1, 'DONE', ['PC'])]), game('none', [])]), [2026, 2025, 2019]);
});
