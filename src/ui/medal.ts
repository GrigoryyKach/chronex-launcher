// The medal of an achievement: a plate that gets richer with rarity, built round the Chronex mark's arrows.
// Each shape is drawn once as a <symbol>; the cards only point at it, so ninety-six of them stay cheap.
import type { Rarity } from '../api.ts';
import { h, icon } from '../dom.ts';

const at = (radius: number, degrees: number) => {
  const a = (degrees - 90) * Math.PI / 180;
  return `${(50 + radius * Math.cos(a)).toFixed(2)},${(50 + radius * Math.sin(a)).toFixed(2)}`;
};
const ring = (corners: number, radius: (i: number) => number, turn = 0) =>
  Array.from({ length: corners }, (_, i) => at(radius(i), turn + i * 360 / corners));
const poly = (points: string[], cls: string) => `<polygon class="${cls}" points="${points.join(' ')}"/>`;

/** The bevel between two outlines, each facet lit from the top left. */
function facets(outer: string[], inner: string[]): string {
  return outer.map((p, i) => {
    const j = (i + 1) % outer.length;
    const [x, y] = [p, outer[j]].map(s => s.split(',').map(Number)).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
    const light = Math.cos(Math.atan2(y / 2 - 50, x / 2 - 50) + 3 * Math.PI / 4);
    return `<polygon points="${p} ${outer[j]} ${inner[j]} ${inner[i]}" fill="${light > 0 ? '#fff' : '#000'}" fill-opacity="${(Math.abs(light) * 0.5).toFixed(2)}"/>`;
  }).join('');
}

/** One piece of the mark, pointing at the middle. */
const arrow = (degrees: number, cls = 'm-arm') =>
  `<path class="${cls}" transform="rotate(${degrees} 50 50)" d="M43.5 1h13v8.500L50 16l-6.500-6.500z"/>`;
const arms = (from = 0) => [0, 90, 180, 270].map(a => arrow(a + from)).join('');

function gem(corners: number, out: number, within: number, turn: number): string {
  const outer = ring(corners, () => out, turn), inner = ring(corners, () => within, turn);
  return poly(outer, 'm-body') + facets(outer, inner) + poly(inner, 'm-core');
}

const SHAPES: Record<Rarity, () => string> = {
  common: () => poly(ring(8, () => 42, 22.5), 'm-body') + poly(ring(8, () => 35, 22.5), 'm-core'),
  uncommon: () => gem(8, 46, 35, 22.5) + poly(ring(8, () => 30.5, 22.5), 'm-line'),
  rare: () => gem(8, 37, 29, 22.5) + arms() + poly(ring(8, () => 25, 22.5), 'm-line'),
  epic: () => {
    const star = ring(16, i => (i % 2 ? 37 : 45), 45), inner = ring(16, () => 31, 45);
    return poly(star, 'm-body') + facets(star, inner) + poly(inner, 'm-body') + gem(8, 31, 25, 22.5) + arms();
  },
  legendary: () => {
    const rays = ring(32, i => (i % 4 === 0 ? 44 : i % 2 ? 37 : 49), 0);
    return poly(rays, 'm-rays') + gem(8, 39, 28, 22.5) + poly(ring(8, () => 25, 22.5), 'm-line')
      + [0, 90, 180, 270].map(a => arrow(a, 'm-gild')).join('');
  },
};

/** The symbols, once per document; `href="#medal-epic"` points here. */
export function defineMedals(): void {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'medal-defs');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = Object.entries(SHAPES).map(([rarity, draw]) => `<symbol id="medal-${rarity}" viewBox="0 0 100 100">${draw()}</symbol>`).join('');
  document.body.append(svg);
}

export function medal(rarity: Rarity, glyph: string, locked = false): HTMLElement {
  const face = h('span', { class: 'medal-face' });
  face.innerHTML = `<svg viewBox="0 0 100 100"><use href="#medal-${rarity}"/></svg>`;
  return h('span', { class: `medal r-${rarity} ${locked ? 'locked' : ''}`, 'aria-hidden': 'true' },
    face, icon(glyph, 'medal-ico'), h('span', { class: 'medal-glint' }));
}
