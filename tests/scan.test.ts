import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Found, GameView } from '../src/api.ts';
import { gameDir, plain, suggest } from '../src/scan.ts';

const found = (path: string, folder: string, group: string) => ({ launch: { path }, folder, group }) as Found;

test('the game folder of a found file', () => {
  assert.equal(gameDir(found('D:\\Games\\Peak\\peak.exe', 'Peak', 'Peak')), 'D:/Games/Peak');
  assert.equal(gameDir(found('D:\\Games\\Peak\\bin\\x64\\tool.exe', 'Peak\\bin\\x64', 'Peak')), 'D:/Games/Peak');
  // two folders of one name, on two shelves, are two games
  assert.notEqual(gameDir(found('D:\\A\\Games\\Peak\\a.exe', 'Games\\Peak', 'Peak')), gameDir(found('D:\\B\\Games\\Peak\\b.exe', 'Games\\Peak', 'Peak')));
  assert.equal(gameDir(found('E:\\Lib\\steamapps\\common\\Hades\\x\\h.exe', 'x', 'Hades')), 'E:\\Lib\\steamapps\\common\\Hades');
  // loose files: right in the chosen folder, or on a shelf of it
  assert.equal(gameDir(found('D:\\Games\\peak.exe', '', 'Peak')), null);
  assert.equal(gameDir(found('D:\\x\\Games\\peak.exe', 'Games', 'Peak')), null);
});

test('suggestions: up to eight, games with a file below, a start before a middle', () => {
  const game = (title: string, launch = false) => ({ title, launch: launch ? {} : null }) as GameView;
  const games = [game('Old Lamp'), game('Lantern', true), game('Lamp Keeper'), game('Other')];
  assert.deepEqual(suggest(games, 'la').map(g => g.title), ['Lamp Keeper', 'Old Lamp', 'Lantern']);
  assert.equal(suggest(Array.from({ length: 20 }, (_, i) => game(`A ${i}`)), 'a').length, 8);
  assert.deepEqual(suggest(games, ' '), []);
  assert.equal(plain('Hollow-Peak: II'), plain('hollow peak ii'));
});
