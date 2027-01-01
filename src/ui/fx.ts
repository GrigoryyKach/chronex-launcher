// What the randomizer and the level window share. Every step is a Web Animation started up front with its
// delay, so a sequence is one timeline and closing the window ends all of it.
import { h } from '../dom.ts';
import { randomBelow } from '../roll.ts';

/** The CSS reset does not reach Web Animations: they ask here. */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** `both`: the first frame holds through the delay, the last one stays. */
export const animate = (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => el.animate(frames, { fill: 'both', ...options });

/** Display type must not swap in halfway through a show: wait for the faces this text needs, a second at most. */
export const fontsReady = (text: string) => Promise.race([
  Promise.all(['600 1em Tektur', '1em Onest'].map(font => document.fonts.load(font, text))).catch(() => {}),
  new Promise(ok => setTimeout(ok, 1000)),
]);

/** The cover once it is loaded; after `wait` ms the show goes on with the title tile. */
export function loadCover(url: string, wait: number): { ready: Promise<unknown>; img: HTMLImageElement | null } {
  if (!url) return { ready: Promise.resolve(), img: null };
  const img = h('img', { alt: '', draggable: 'false' });
  img.addEventListener('error', () => img.remove());
  img.src = url;
  return { img, ready: Promise.race([img.decode().catch(() => {}), new Promise(ok => setTimeout(ok, wait))]) };
}

/**
 * A layer that follows the pointer: `shift` px at the window's edge (negative: against it), `tilt` degrees
 * of lean towards it. `crisp` keeps text on whole pixels.
 */
export interface Layer { el: HTMLElement; shift: number; tilt?: number; crisp?: boolean }

/**
 * Depth under the pointer. Only transforms: a layer that leans owns its `transform`, the rest move by
 * `translate`, which adds up with their animations. Catches up smoothly, goes home when the pointer leaves,
 * and asks for no frames once everything is still. Returns how to stop it.
 */
export function parallax(area: HTMLElement, layers: Layer[]): () => void {
  if (calm()) return () => {};
  let x = 0, y = 0, toX = 0, toY = 0, frame = 0, before = 0;
  const draw = (now: number) => {
    const k = 1 - Math.exp(-Math.min(64, Math.max(0, now - before)) / 110);
    before = now;
    x += (toX - x) * k;
    y += (toY - y) * k;
    const still = Math.abs(toX - x) + Math.abs(toY - y) < 0.002;
    if (still) { x = toX; y = toY; }
    for (const l of layers) {
      const at = [x * l.shift, y * l.shift].map(v => `${l.crisp ? Math.round(v) : v.toFixed(2)}px`);
      if (l.tilt) l.el.style.transform = `translate(${at.join(', ')}) rotateY(${(x * l.tilt).toFixed(2)}deg) rotateX(${(-y * l.tilt * 0.8).toFixed(2)}deg)`;
      else l.el.style.translate = at.join(' ');
    }
    frame = still ? 0 : requestAnimationFrame(draw);
  };
  const aim = (nx: number, ny: number) => {
    toX = Math.max(-1, Math.min(1, nx));
    toY = Math.max(-1, Math.min(1, ny));
    if (!frame) { before = performance.now(); frame = requestAnimationFrame(draw); }
  };
  const move = (e: PointerEvent) => aim((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  const home = () => aim(0, 0);
  area.addEventListener('pointermove', move);
  document.documentElement.addEventListener('pointerleave', home);
  addEventListener('blur', home);
  return () => {
    cancelAnimationFrame(frame);
    document.documentElement.removeEventListener('pointerleave', home);
    removeEventListener('blur', home);
  };
}

interface Spark { x: number; y: number; size: number; turn: number; delay: number; life: number; tone: number }

/** Directions all round, evenly spaced and then unsettled, so no burst looks like a clock face. */
export function spread(count: number, near: number, far: number): Spark[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = ((i + randomBelow(100) / 100) / count) * Math.PI * 2;
    const reach = near + randomBelow(far - near);
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, size: 5 + randomBelow(9), turn: randomBelow(540) - 270, delay: randomBelow(90), life: 700 + randomBelow(500), tone: i % 4 };
  });
}

export function burst(host: HTMLElement, delay: number, sparks: Spark[]): void {
  for (const s of sparks) {
    const dot = h('i', { class: `spark t${s.tone}` });
    dot.style.width = dot.style.height = `${s.size}px`;
    host.append(dot);
    const at = (part: number, drop: number) => `translate(calc(-50% + ${s.x * part}px), calc(-50% + ${s.y * part + drop}px))`;
    animate(dot, [
      { transform: `${at(0, 0)} scale(0.4)`, opacity: 0 },
      { opacity: 1, offset: 0.08 },
      { transform: `${at(0.75, 0)} rotate(${s.turn * 0.6}deg) scale(1)`, opacity: 1, offset: 0.45 },
      // a little gravity at the end
      { transform: `${at(1, 30)} rotate(${s.turn}deg) scale(0.2)`, opacity: 0 },
    ], { duration: s.life, delay: delay + s.delay, easing: 'cubic-bezier(0.15, 0.6, 0.35, 1)' });
  }
}

/** A full-window show taller than its window (a phone on its side, large text) is drawn smaller: `box` until `part` fits `host`. */
export function shrinkTall(box: HTMLElement, part: HTMLElement, host: HTMLElement): void {
  const cut = () => {
    const a = part.getBoundingClientRect(), b = host.getBoundingClientRect();
    return a.top < b.top - 1 || a.bottom > b.bottom + 1;
  };
  const fit = () => {
    box.style.zoom = '';
    for (let k = 0.95; k > 0.5 && cut(); k -= 0.05) box.style.zoom = k.toFixed(2);
  };
  fit(); // at once, for what measures the window right after
  new ResizeObserver(fit).observe(host);
}
