import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ActivityView, GameView, Status } from '../src/api.ts';
import { match, narrow, platformsOf, type Narrow, type Tab } from '../src/filters.ts';

const at = new Date(2026, 4, 20);
const act = (year: number, month: number, status: Status, platforms: string[], hasPlatinum = false): ActivityView =>
  ({ id: `${year}-${month}`, year, month, status, platforms, hasPlatinum });
const game = (id: string, activities: ActivityView[], extra: Partial<GameView> = {}): GameView => ({
  id, title: id, coverUrl: '', status: activities.some(a => a.status === 'DONE') ? 'DONE' : activities[0]?.status ?? 'PLANS', hours: 0,
  hasPlatinum: activities.some(a => a.hasPlatinum), platforms: [], createdAt: 0, launch: null, doneBefore: false, doneCount: 0, current: 'PLANS', replaying: false, price: 10, activities, ...extra,
});
const off: Narrow = { platforms: [], price: '', platinum: false };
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
