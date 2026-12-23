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
