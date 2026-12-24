// What the window of found files decides by itself. No DOM: tests/scan.test.ts.
import type { Found, GameView } from './api.ts';

/** Letters and digits alone: what "the same title" means here. */
export const plain = (s: string) => s.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Up to eight games for what is typed: those without a file first, names that start with it before those that contain it. */
export function suggest(games: GameView[], typed: string): GameView[] {
  const q = typed.trim().toLocaleLowerCase();
  if (!q) return [];
  const rank = (g: GameView) => (g.launch ? 2 : 0) + (g.title.toLocaleLowerCase().startsWith(q) ? 0 : 1);
  return games.filter(g => g.title.toLocaleLowerCase().includes(q)).sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title)).slice(0, 8);
}

/**
 * The folder of the file's game, as the core sees it: Steam's, else the one named after the group. Null: a file
 * that lies loose. The group alone would not do: two games' folders may share a name.
 */
export function gameDir({ launch, folder, group }: Found): string | null {
  const steam = /^.*?[\\/]steamapps[\\/]common[\\/][^\\/]+/i.exec(launch.path);
  if (steam) return steam[0];
  const inside = folder.split(/[\\/]/).filter(Boolean);
  const at = inside.indexOf(group);
  // The path's parts without the file and what lies below the game's folder.
  return at < 0 ? null : launch.path.split(/[\\/]/).slice(0, at - inside.length).join('/');
}
