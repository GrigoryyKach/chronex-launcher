// node --experimental-strip-types --test site/src/game/rules.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { days, doomed, interval, next, start, steer, step, stock, turn, type Board, type Game } from './rules.ts';

const board = (cols: number, rows: number, holes: number[] = []): Board => {
  const blocked = new Uint8Array(cols * rows);
  for (const c of holes) blocked[c] = 1;
  return { cols, rows, blocked };
};
let seed = 1;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const game = (b: Board, body: number[]): Game => ({ board: b, body, dir: 1, turns: [], grow: 0, items: [], time: 0, nextPlatinum: 99, nextDropped: 99, rand });

test('edges wrap and holes are flown over', () => {
  const b = board(5, 3, [1, 2]);
  assert.equal(next(b, 4, 1), 0);
  assert.equal(next(b, 0, 1), 3);
  assert.equal(next(b, 0, 0), 10);
});

test('eating grows, a platinum grows by three, dropped and itself end it', () => {
  const g = game(board(8, 4), [2, 1, 0]);
  g.items = [{ cell: 3, kind: 'done', born: 0, until: 9 }, { cell: 4, kind: 'platinum', born: 0, until: 9 }, { cell: 6, kind: 'dropped', born: 0, until: 9 }];
  step(g);
  assert.equal(days(g), 4);
  step(g);
  assert.equal(days(g), 7);
  step(g);
  assert.ok(doomed(g));
  assert.equal(step(g).kind, 'dead');
  const self = game(board(8, 4), [9, 10, 2, 1, 0]);
  self.dir = 0;
  assert.equal(step(self).kind, 'dead');
});

test('no turning back into itself; the tail tip may be followed', () => {
  const g = game(board(4, 4), [1, 0]);
  turn(g, 3);
  assert.equal(g.turns.length, 0);
  turn(g, 2); turn(g, 3); turn(g, 0);
  assert.deepEqual(g.turns, [2, 3]);
  const ring = game(board(2, 2), [0, 1, 3, 2]);
  ring.dir = 2;
  assert.equal(step(ring).kind, 'move');
});

test('gentle at first, then quicker, never too quick', () => {
  assert.equal(interval(0), interval(20));
  assert.ok(interval(40) < interval(20));
  assert.equal(interval(1000), 0.085);
});

test('left alone it keeps collecting and does not die, holes and all', () => {
  for (const [cols, rows] of [[16, 28], [48, 27], [64, 25]]) {
    const holes: number[] = [];
    for (let y = 1; y < rows * 0.4; y++) for (let x = Math.floor(cols * 0.2); x < cols * 0.8; x++) holes.push(y * cols + x);
    const g = start(board(cols, rows, holes), 6, rand);
    let eaten = 0;
    for (let i = 0; i < 4000; i++) {
      g.time += 0.19;
      stock(g);
      g.turns = [steer(g)];
      const s = step(g);
      assert.notEqual(s.kind, 'dead', `${cols}x${rows}, step ${i}`);
      if (s.kind === 'eat') eaten++;
      if (days(g) > 18) { g.body.length = 6; g.grow = 0; }
    }
    assert.ok(eaten > 150, `${cols}x${rows}: ${eaten} eaten`);
  }
});
