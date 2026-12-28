// The Year in Review without the DOM: which screens a year has, and how a wheel turns them.
import type { Recap } from './api.ts';

export type Screen = 'intro' | 'sessions' | 'hours' | 'games' | 'platforms' | 'platformMonths' | 'milestones' | 'month' | 'day' | 'clock' | 'outro';

/** A screen with nothing to show is left out: a year filled in by hand has no sessions at all. */
export function screens(r: Recap): Screen[] {
  const all: [Screen, unknown][] = [
    ['intro', true],
    ['sessions', r.sessions > 0],
    ['hours', r.hours > 0],
    ['games', r.topGames.length],
    ['platforms', r.topPlatforms.length],
    // Twelve cells of one platform would say nothing.
    ['platformMonths', new Set(r.platformMonths.flatMap(m => (m ? [m.name] : []))).size > 1],
    ['milestones', r.games || r.firstDone || r.replayed || r.platinums],
    ['month', r.bestMonth],
    ['day', r.mostSessionsDay || r.mostHoursDay],
    ['clock', r.clock.top !== null],
    ['outro', true],
  ];
  return all.filter(x => x[1]).map(x => x[0]);
}

/** Hours as days of play on end. Under a day only `hours`, to a tenth while they are few. */
export function nonstop(total: number): { days: number; hours: number } {
  const whole = Math.round(total < 10 ? total * 10 : total) / (total < 10 ? 10 : 1);
  return { days: Math.floor(whole / 24), hours: Math.round((whole % 24) * 10) / 10 };
}

/**
 * The weeks the year's line is drawn through. An unfinished week of the running year would look like
 * a fall, so it is left out, unless it already reaches the one before or is the only one.
 */
export function lineWeeks(weeks: number[], year: number, today: Date): number[] {
  const n = weeks.length;
  if (n < 2 || year !== today.getFullYear() || weeks[n - 1] >= weeks[n - 2]) return weeks;
  const passed = Math.round((Date.UTC(year, today.getMonth(), today.getDate()) - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
  return passed < n * 7 ? weeks.slice(0, -1) : weeks;
}

/** The squares of the hours screen: one for each 24 hours, the last holds what is left (`last`, of 1). */
export function squares(total: number): { n: number; last: number } {
  const n = Math.max(1, Math.ceil(total / 24 - 1e-9));
  return { n, last: total / 24 - (n - 1) };
}

/** The most columns or fewer: the arrangement of `n` squares that makes them largest in a `w`×`h` box. */
export function grid(n: number, w: number, h: number): { cols: number; rows: number; side: number; gap: number } {
  const GAP = 0.18; // of a side
  let best = { cols: 1, rows: n, side: 0, gap: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const side = Math.min(w / (cols + GAP * (cols - 1)), h / (rows + GAP * (rows - 1)), n > 1 ? 96 : 220);
    // of two equally large, the wider one
    if (side >= best.side - 1e-9) best = { cols, rows, side, gap: side * GAP };
  }
  return best;
}

/**
 * One page per push of the wheel or swipe of a touchpad: returns -1, 0 or 1 for each wheel event.
 * The inertia that follows a swipe is swallowed until the wheel has been quiet, or pushes again.
 */
export function wheelGate(): (delta: number, at: number) => number {
  let last = -1e9, turned = -1e9, sum = 0, size = 0, locked = false;
  return (delta, at) => {
    const now = Math.abs(delta);
    const quiet = at - last > 180;
    // Inertia only ever fades: growing again is a new swipe; equal big steps are a mouse wheel still turning.
    const again = locked && at - turned > 400 && (now > size * 1.5 || (now >= 100 && now === size));
    last = at;
    size = now;
    if (quiet || again) { sum = 0; locked = false; }
    if (locked) return 0;
    sum += delta;
    if (Math.abs(sum) < 40) return 0;
    locked = true;
    turned = at;
    return Math.sign(sum);
  };
}
