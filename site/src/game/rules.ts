// The game without the screen: a streak of days running over a calendar with wrapped edges.
// Cells that lie under the page's heading are holes: the streak flies over them.

export type Dir = 0 | 1 | 2 | 3; // up, right, down, left
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

export interface Board { cols: number; rows: number; blocked: Uint8Array }
export interface Item { cell: number; kind: 'done' | 'platinum' | 'dropped'; born: number; until: number } // seconds of play
export interface Game {
  board: Board;
  body: number[]; // head first
  dir: Dir;
  turns: Dir[]; // pressed and not yet taken
  grow: number;
  items: Item[];
  time: number; // seconds played
  nextPlatinum: number;
  nextDropped: number;
  rand: () => number;
}
export type Step = { kind: 'move' } | { kind: 'eat'; item: Item } | { kind: 'dead'; cell: number };

export const free = (b: Board, c: number) => !b.blocked[c];

/** The neighbour in a direction: round the edges and over the holes. Stays put if the whole line is a hole. */
export function next(b: Board, cell: number, dir: Dir): number {
  let x = cell % b.cols, y = Math.floor(cell / b.cols);
  for (let i = 0; i < Math.max(b.cols, b.rows); i++) {
    x = (x + DX[dir] + b.cols) % b.cols;
    y = (y + DY[dir] + b.rows) % b.rows;
    if (free(b, y * b.cols + x)) return y * b.cols + x;
  }
  return cell;
}

export const days = (g: Game) => g.body.length + g.grow;

/** How long one step takes, in seconds: gentle for twenty seconds, then quicker up to a limit. */
export const interval = (time: number) => Math.max(0.085, 0.165 - Math.max(0, time - 20) * 0.0012);

/** A free cell with nothing on it, at least `far` steps (on the wrapped grid) from the head. */
export function empty(g: Game, far = 0): number | null {
  const { cols, rows } = g.board;
  const taken = new Set([...g.body, ...g.items.map(i => i.cell)]);
  const hx = g.body[0] % cols, hy = Math.floor(g.body[0] / cols);
  const choices: number[] = [];
  for (let c = 0; c < cols * rows; c++) {
    if (!free(g.board, c) || taken.has(c)) continue;
    const dx = Math.abs((c % cols) - hx), dy = Math.abs(Math.floor(c / cols) - hy);
    if (Math.min(dx, cols - dx) + Math.min(dy, rows - dy) >= far) choices.push(c);
  }
  return choices.length ? choices[Math.floor(g.rand() * choices.length)] : null;
}

/** A new streak in the longest open stretch near the middle of the lower part, where nobody has to react at once. */
export function start(board: Board, length: number, rand: () => number): Game {
  const { cols, rows } = board;
  let head = 0, best = -Infinity;
  for (let y = 0; y < rows; y++) {
    let run = 0;
    for (let x = 0; x < cols; x++) {
      run = free(board, y * cols + x) ? run + 1 : 0;
      // the end of a run: room behind it for the body, the rest of the row ahead
      const score = Math.min(run, 6) * 100 - Math.abs(y - rows * 0.7) * 3 - Math.abs(x - cols * 0.3);
      if (run && score > best) { best = score; head = y * cols + x; }
    }
  }
  const g: Game = { board, body: [head], dir: 1, turns: [], grow: length - 1, items: [], time: 0, nextPlatinum: 10, nextDropped: 8, rand };
  return g;
}

/** Keeps the field stocked: something to finish, now and then a platinum, more and more dropped ones. */
export function stock(g: Game): void {
  const cells = g.board.blocked.reduce((n, v) => n + (v ? 0 : 1), 0);
  g.items = g.items.filter(i => i.until > g.time);
  const count = (kind: Item['kind']) => g.items.filter(i => i.kind === kind).length;
  const put = (kind: Item['kind'], life: number, far: number) => {
    const cell = empty(g, far);
    if (cell !== null) g.items.push({ cell, kind, born: g.time, until: g.time + life });
  };
  for (let n = count('done'); n < Math.max(1, Math.min(4, Math.round(cells / 220))); n++) put('done', Infinity, 4);
  if (g.time >= g.nextPlatinum) {
    put('platinum', 7, 6);
    g.nextPlatinum = g.time + 14 + g.rand() * 8;
  }
  if (g.time >= g.nextDropped) {
    if (count('dropped') < Math.ceil(cells / 55)) put('dropped', 30, 7);
    g.nextDropped = g.time + Math.max(1.4, 5 - g.time * 0.04);
  }
}

/** A turn back into itself is not taken; two quick turns are remembered. */
export function turn(g: Game, dir: Dir): void {
  const last = g.turns[g.turns.length - 1] ?? g.dir;
  if (dir !== last && dir !== (last + 2) % 4 && g.turns.length < 2) g.turns.push(dir);
}

const hits = (g: Game, cell: number) =>
  g.items.some(i => i.kind === 'dropped' && i.cell === cell) || g.body.indexOf(cell) >= 0 && !(g.grow === 0 && cell === g.body[g.body.length - 1]);

/** Whether the coming step ends the game, with the turn that is waiting. */
export const doomed = (g: Game) => hits(g, next(g.board, g.body[0], g.turns[0] ?? g.dir));

export function step(g: Game): Step {
  g.dir = g.turns.shift() ?? g.dir;
  const cell = next(g.board, g.body[0], g.dir);
  if (hits(g, cell)) return { kind: 'dead', cell };
  g.body.unshift(cell);
  const item = g.items.find(i => i.cell === cell);
  if (item) {
    g.items.splice(g.items.indexOf(item), 1);
    g.grow += item.kind === 'platinum' ? 3 : 1;
  }
  if (g.grow > 0) g.grow--;
  else g.body.pop();
  return item ? { kind: 'eat', item } : { kind: 'move' };
}

/** Cells that can be reached from `from`, up to `enough`. */
function room(g: Game, from: number, walls: Set<number>, enough: number): number {
  const seen = new Set([from]), queue = [from];
  for (let i = 0; i < queue.length && seen.size < enough; i++) {
    for (let d = 0; d < 4; d++) {
      const n = next(g.board, queue[i], d as Dir);
      if (!seen.has(n) && !walls.has(n)) { seen.add(n); queue.push(n); }
    }
  }
  return seen.size;
}

/**
 * How the streak plays by itself: the shortest way to the nearest prize, but never into a pocket
 * smaller than itself; with no way there, towards the most room.
 */
export function steer(g: Game): Dir {
  const walls = new Set([...g.body.slice(0, -1), ...g.items.filter(i => i.kind === 'dropped').map(i => i.cell)]);
  const prizes = new Set(g.items.filter(i => i.kind !== 'dropped').map(i => i.cell));
  const need = days(g) + 8;
  const options = ([g.dir, (g.dir + 1) % 4, (g.dir + 3) % 4] as Dir[])
    .map(dir => ({ dir, cell: next(g.board, g.body[0], dir) }))
    .filter(o => !walls.has(o.cell))
    .map(o => ({ ...o, room: room(g, o.cell, walls, need) }));
  if (!options.length) return g.dir;
  const safe = options.filter(o => o.room >= need);
  // breadth first from all safe first steps at once: the first prize met names the step
  const first = new Map<number, Dir>(safe.map(o => [o.cell, o.dir]));
  const queue = safe.map(o => o.cell);
  for (let i = 0; i < queue.length; i++) {
    if (prizes.has(queue[i])) return first.get(queue[i])!;
    for (let d = 0; d < 4; d++) {
      const n = next(g.board, queue[i], d as Dir);
      if (!first.has(n) && !walls.has(n)) { first.set(n, first.get(queue[i])!); queue.push(n); }
    }
  }
  return options.sort((a, b) => b.room - a.room)[0].dir;
}
