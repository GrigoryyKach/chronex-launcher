import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8');
const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map(m => [m[1], m[2]]));
const base = tokens(css.slice(0, css.indexOf("\n[data-theme=")));
const themes: [string, Record<string, string>][] = [['chronex', base],
  ...[...css.matchAll(/\n\[data-theme='(\w+)'\] \{([^}]*)\}/g)].map(m => [m[1], { ...base, ...tokens(m[2]) }] as [string, Record<string, string>])];

const light = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

test('six themes, each readable', () => {
  assert.deepEqual(themes.map(t => t[0]), ['chronex', 'onyx', 'ember', 'aurora', 'sakura', 'synthwave']);
  for (const [name, c] of themes) {
    const at = (ink: string, on: string, least: number) => assert.ok(contrast(c[ink], c[on]) >= least, `${name}: ${ink} on ${on} is ${contrast(c[ink], c[on]).toFixed(2)}, wants ${least}`);
    for (const on of ['paper', 'paper-deep', 'panel', 'panel-hi']) { at('ink', on, 7); at('ink-2', on, 4.5); }
    at('action-ink', 'action', 4.5);
    at('action', 'paper', 4.5);
    at('time-ink', 'panel', 4.5);
    at('field-line', 'panel', 3);
    at('field-line', 'paper', 3);
  }
});

test('the background of each theme is the one the core paints the window with', () => {
  assert.deepEqual(themes.map(t => t[1]['paper-deep']), ['#0d1117', '#000000', '#14100d', '#091413', '#160e15', '#0f0a1f']);
});
