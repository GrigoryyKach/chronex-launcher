// Small pieces shared by the screens.
import type { GameView } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { setSoundPrefs, soundPrefs } from '../sound.ts';
import { t } from '../i18n.ts';

/** Every control gets `data-k`: unique in the window, and what keeps focus across a re-render. */
export function button(k: string, label: string, onclick: () => void, opts: { cls?: string; icon?: string; iconOnly?: boolean; disabled?: boolean } = {}): HTMLButtonElement {
  return h('button', {
    type: 'button', class: `btn ${opts.cls ?? ''}`, 'data-k': k, onclick, disabled: opts.disabled,
    'aria-label': opts.iconOnly ? label : undefined, title: opts.iconOnly ? label : undefined,
  }, opts.icon && icon(opts.icon), !opts.iconOnly && h('span', {}, label));
}

/** A drop-down with the program's own arrow; the list itself is styled in CSS. */
export function select(attrs: Record<string, unknown>, ...options: HTMLOptionElement[]): HTMLElement {
  return h('span', { class: 'select' }, h('select', attrs, ...options), icon(icons.chevron));
}

/** A game's status as the site words it: a replay of a finished game says so, a second finish is counted. */
export const statusText = (g: GameView) => (g.replaying ? t('status.replaying') : g.status === 'DONE' && g.doneCount > 1 ? `${t('status.DONE')} ×${g.doneCount}` : t(`status.${g.status}`));
export const statusClass = (g: GameView) => `s-${g.replaying ? 'PLAYING' : g.status}`;

/** The Chronex mark's outline (site app/icon.svg), in a 32×32 box. */
export const MARK = 'M16 10.8036L12.4444 7.248V0H19.5556V7.248L16 10.8036ZM24.752 19.5556L21.1964 16L24.752 12.4444H32V19.5556H24.752ZM0 19.5556V12.4444H7.248L10.8036 16L7.248 19.5556H0ZM12.4444 32V24.752L16 21.1964L19.5556 24.752V32H12.4444ZM16 8.26667L17.7778 6.48889V1.77778H14.2222V6.48889L16 8.26667ZM14.2222 30.2222H17.7778V25.5111L16 23.7333L14.2222 25.5111V30.2222ZM25.5111 17.7778H30.2222V14.2222H25.5111L23.7333 16L25.5111 17.7778Z';

/**
 * What stands for a picture that is missing or does not open: the mark, quiet and a little tilted, filling its
 * positioned parent. Give a title only where it is written nowhere near.
 */
export function blankCover(title?: string): HTMLElement {
  const box = h('span', { class: 'blank', 'aria-hidden': 'true' });
  box.innerHTML = `<svg viewBox="0 0 32 32"><path d="${MARK}"/></svg>`;
  if (title) box.append(h('span', { class: 'blank-title' }, title));
  return box;
}

// Addresses that did not open are not asked for again on each redraw; a new one is, and all are once back online.
const broken = new Set<string>();
addEventListener('online', () => broken.clear());

/** An image that removes itself when it cannot be shown, or null if that is already known. */
export function picture(src: string, attrs: Record<string, unknown> = {}, onfail = () => {}): HTMLImageElement | null {
  if (!src || broken.has(src)) return null;
  const img = h('img', { alt: '', draggable: 'false', ...attrs, src });
  img.addEventListener('error', () => { broken.add(src); img.remove(); onfail(); });
  return img;
}

/** The cover, over the blank tile that shows when there is none. */
export function cover(g: GameView, titled = false): HTMLElement {
  const box = h('span', { class: 'cover', 'data-keep': `${g.coverUrl} ${g.title}` }, blankCover(titled ? g.title : undefined));
  const img = picture(g.coverUrl, { loading: 'lazy' });
  if (img) box.append(img);
  return box;
}

/** Picture behind a game: Steam's wide art, else the cover dimmed, else the blank tile. */
export function art(g: GameView): HTMLElement {
  const box = h('div', { class: 'art', 'aria-hidden': 'true', 'data-keep': `${g.id} ${g.steamAppId} ${g.coverUrl}` });
  const hero = g.steamAppId && /^\d+$/.test(g.steamAppId) ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.steamAppId}/library_hero.jpg` : '';
  const sources = [{ src: hero, cls: 'hero' }, { src: g.coverUrl, cls: 'dim' }];
  const next = (): void => {
    const source = sources.shift();
    if (!source) return void box.append(blankCover());
    const img = picture(source.src, { class: source.cls }, next);
    if (img) box.append(img);
    else next();
  };
  next();
  return box;
}

/** A small cover with a title and one line of detail; opens the game. */
export function gameRow(k: string, g: GameView, detail: string, value: string, open: () => void, menu: (e: MouseEvent) => void, share?: number): HTMLElement {
  const row = h('button', { type: 'button', class: 'row-game', 'data-k': k, onclick: open, oncontextmenu: menu },
    cover(g),
    h('span', { class: 'row-text' }, h('span', { class: 'row-title', title: g.title }, g.title), detail && h('span', { class: 'row-detail' }, detail),
      share !== undefined && h('span', { class: 'meter', 'aria-hidden': 'true' }, h('span', {}))),
    h('span', { class: 'row-value num' }, value));
  if (share !== undefined) row.querySelector<HTMLElement>('.meter > span')!.style.width = `${Math.max(2, share * 100)}%`;
  return h('li', {}, row);
}

/** The sound switch as one icon button; it redraws itself. */
export function soundButton(key: string, cls: string): HTMLElement {
  const { on } = soundPrefs();
  const el = button(key, t('set.sound'), () => {
    setSoundPrefs({ on: !on });
    const next = soundButton(key, cls);
    el.replaceWith(next);
    next.focus();
  }, { cls, icon: on ? icons.volume : icons.muted, iconOnly: true });
  el.setAttribute('aria-pressed', String(on));
  return el;
}

/** On or off: a real checkbox, drawn as a switch (styles.css). Without a text, give it an `aria-label`. */
export function toggle(k: string, checked: boolean, onchange: (on: boolean) => void, text?: string, attrs: Record<string, unknown> = {}): HTMLElement {
  return h('label', { class: 'switch' },
    h('input', { type: 'checkbox', role: 'switch', 'data-k': k, checked, onchange: (e: Event) => onchange((e.currentTarget as HTMLInputElement).checked), ...attrs }),
    text !== undefined && h('span', {}, text));
}
