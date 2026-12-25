// The program's own context menu, instead of the webview's. One at a time; opened by the right button,
// Shift+F10 or the menu key.
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';

export type Item =
  | { k: string; label: string; icon?: string; run: () => void; disabled?: boolean; danger?: boolean; checked?: boolean }
  | 'sep';

let menu: HTMLElement | null = null;
let opener: HTMLElement | null = null;

export function closeMenu(refocus = false): void {
  if (!menu) return;
  const [gone, back] = [menu, opener];
  menu = opener = null;
  gone.remove();
  if (!refocus || !back) return;
  // A redraw may have replaced the element since; its key finds the new one.
  const again = back.isConnected ? back : back.dataset.k ? document.querySelector<HTMLElement>(`[data-k="${CSS.escape(back.dataset.k)}"]`) : null;
  again?.focus({ preventScroll: true });
}

function entry(item: Item): HTMLElement {
  if (item === 'sep') return h('div', { class: 'menu-sep', role: 'separator' });
  const radio = item.checked !== undefined;
  return h('button', {
    type: 'button', class: `menu-item ${item.danger ? 'danger' : ''}`, 'data-k': item.k, tabindex: '-1', disabled: item.disabled,
    role: radio ? 'menuitemradio' : 'menuitem', 'aria-checked': radio ? String(item.checked) : undefined,
    onclick: () => { closeMenu(true); item.run(); },
  },
    icon(item.icon ?? (item.checked ? icons.check : '')),
    h('span', {}, item.label));
}

// After a touch no item is singled out: the ring is for a keyboard.
let touched = false;
addEventListener('pointerdown', e => { touched = e.pointerType === 'touch'; }, true);
addEventListener('keydown', () => { touched = false; }, true);

const enabled = () => [...menu!.querySelectorAll<HTMLButtonElement>('.menu-item:not(:disabled)')];

function keys(e: KeyboardEvent): void {
  e.stopPropagation(); // nothing behind the menu reacts while it is open
  const list = enabled();
  const i = list.indexOf(document.activeElement as HTMLButtonElement);
  const to = { ArrowDown: i + 1, ArrowUp: (i < 0 ? 0 : i) - 1, Home: 0, End: list.length - 1 }[e.key];
  if (to !== undefined) list[(to + list.length) % list.length]?.focus();
  else if (e.key === 'Escape' || e.key === 'Tab') closeMenu(true); // preventDefault keeps a dialog open
  else return;
  e.preventDefault();
}

/** At the pointer, or under `anchor` when there is none; never past an edge of the window. */
export function openMenu(items: Item[], label: string, anchor: HTMLElement, at?: { x: number; y: number }): void {
  closeMenu();
  opener = anchor;
  // A modal dialog makes everything outside it inert, so the menu goes inside; a popover is never clipped.
  menu = h('div', { class: 'menu', role: 'menu', 'aria-label': label, popover: 'manual', tabindex: '-1', onkeydown: keys }, ...items.map(entry));
  (anchor.closest('dialog') ?? document.body).append(menu);
  menu.showPopover?.(); // Android webviews before 114 have no popover
  const box = menu.getBoundingClientRect();
  const r = anchor.getBoundingClientRect();
  let { x, y } = at ?? { x: r.left, y: r.bottom + 4 };
  if (x + box.width > innerWidth - 8) x = Math.max(8, x - box.width);
  if (y + box.height > innerHeight - 8) y = Math.max(8, Math.min(y - box.height, innerHeight - box.height - 8));
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  // The pointer user gets no highlighted first item; the keyboard user starts on it.
  (at || touched ? menu : enabled()[0] ?? menu).focus({ preventScroll: true });
}

/** Keyboard requests arrive as the same `contextmenu` event, marked by having no button. */
export function asContextMenu(on: HTMLElement): void {
  const r = on.getBoundingClientRect();
  on.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + Math.min(r.width / 2, 24), clientY: r.top + Math.min(r.height / 2, 24) }));
}

const outside = (e: Event) => {
  // The phone closes its sheet itself, and keeps the press from what lies under the shade.
  if ((e as PointerEvent).pointerType === 'touch' && document.documentElement.classList.contains('phone')) return;
  if (menu && !menu.contains(e.target as Node)) closeMenu();
};
addEventListener('pointerdown', outside, true);
addEventListener('scroll', outside, true);
addEventListener('wheel', outside, { capture: true, passive: true });
addEventListener('blur', () => closeMenu());
addEventListener('resize', () => closeMenu());
