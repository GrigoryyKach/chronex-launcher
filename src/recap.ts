// The Year in Review without the DOM: which screens a year has, and how a wheel turns them.
import type { Recap } from './api.ts';

export type Screen = 'intro' | 'sessions' | 'hours' | 'games' | 'platforms' | 'milestones' | 'month' | 'day' | 'clock' | 'outro';

/** A screen with nothing to show is left out: a year filled in by hand has no sessions at all. */
export function screens(r: Recap): Screen[] {
  const all: [Screen, unknown][] = [
    ['intro', true],
    ['sessions', r.sessions > 0],
    ['hours', r.hours > 0 && r.mostPlayed],
    ['games', r.topGames.length],
    ['platforms', r.topPlatforms.length],
    ['milestones', r.games || r.firstDone || r.replayed || r.platinums],
    ['month', r.bestMonth],
    ['day', r.mostSessionsDay || r.mostHoursDay],
    ['clock', r.clock.top !== null],
    ['outro', true],
  ];
  return all.filter(x => x[1]).map(x => x[0]);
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
