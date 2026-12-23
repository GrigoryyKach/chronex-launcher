// The numbers of a first playthrough, from the game as it was before Done was pressed. Pure, so it is tested.
import type { GameView, SessionView, TimerView } from './api.ts';
import { midnight } from './days.ts';

/** A number that is not known is left out, never shown as zero. */
export interface FinishStats { first?: number; hours?: number; sessions?: number; average?: number; days?: number }

export function finishStats(g: Pick<GameView, 'id' | 'hours' | 'firstLaunchAt'>, sessions: Pick<SessionView, 'hours'>[], timer: TimerView | null, now: number): FinishStats {
  // The session that is running right now counts like the others.
  const live = timer && timer.phase === 'running' && timer.gameId === g.id ? Math.max(0, now - timer.startedAt) / 3_600_000 : 0;
  const count = sessions.length + (live ? 1 : 0);
  const timed = sessions.reduce((sum, s) => sum + s.hours, live);
  const stats: FinishStats = {};
  // Calendar days, so a day of 23 or 25 hours still counts as one.
  const days = g.firstLaunchAt === undefined ? -1 : Math.round((midnight(now) - midnight(g.firstLaunchAt)) / 86_400_000);
  if (days >= 0) stats.first = g.firstLaunchAt;
  if (g.hours + live > 0) stats.hours = g.hours + live;
  if (count) {
    stats.sessions = count;
    if (timed > 0) stats.average = timed / count;
  }
  if (days >= 0) stats.days = days;
  return stats;
}
