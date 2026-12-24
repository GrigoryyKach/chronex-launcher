// The one floating label with an arrow, for the number cards, the map and the bars. It lives outside the redrawn tree.
import { h } from '../dom.ts';

const tip = h('div', { class: 'tip', 'aria-hidden': 'true', hidden: true });
document.body.append(tip);
let held: Element | null = null;

/** Above the element or, with `below`, under it; on the other side when it does not fit. `out`: how far the
 * element's highlight reaches beyond it. */
export function showTip(e: Event, content: string | Node[], below = false, out = 0): void {
  const anchor = e.currentTarget as Element;
  const r = anchor.getBoundingClientRect();
  tip.replaceChildren(...(typeof content === 'string' ? [content] : content));
  held?.classList.remove('tipped');
  held = anchor;
  anchor.classList.add('tipped');
  // Hidden and shown again, so that the appearing is played again.
  tip.hidden = true;
  tip.classList.remove('under');
  tip.hidden = false;
  const width = tip.offsetWidth, height = tip.offsetHeight, gap = 8 + out;
  const under = below ? r.bottom + gap + height <= innerHeight : r.top - gap - height < 0;
  const centre = r.left + r.width / 2;
  // The bubble stays in the window; the arrow stays on the element.
  const left = Math.max(8, Math.min(innerWidth - width - 8, centre - width / 2));
  tip.classList.toggle('under', under);
  tip.style.left = `${left}px`;
  tip.style.top = `${under ? r.bottom + gap : r.top - gap - height}px`;
  tip.style.setProperty('--arrow', `${Math.max(10, Math.min(width - 10, centre - left))}px`);
}

export function hideTip(): void {
  tip.hidden = true;
  held?.classList.remove('tipped');
  held = null;
}
addEventListener('scroll', hideTip, true);
