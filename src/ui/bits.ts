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

/** The cover, or a flat tile with the title when there is none or it fails to load. */
export function cover(g: GameView): HTMLElement {
  const box = h('span', { class: 'cover', 'data-keep': `${g.coverUrl} ${g.title}` }, h('span', { class: 'cover-title', 'aria-hidden': 'true' }, g.title));
  if (g.coverUrl) {
    const img = h('img', { src: g.coverUrl, alt: '', loading: 'lazy', draggable: 'false' });
    img.addEventListener('error', () => img.remove());
    box.append(img);
  }
  return box;
}

/** Picture behind a game: Steam's wide art, else the cover dimmed, else nothing (a flat panel). */
export function art(g: GameView): HTMLElement {
  const box = h('div', { class: 'art', 'aria-hidden': 'true', 'data-keep': `${g.id} ${g.steamAppId} ${g.coverUrl}` });
  const hero = g.steamAppId && /^\d+$/.test(g.steamAppId) ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.steamAppId}/library_hero.jpg` : '';
  const sources = [{ src: hero, cls: 'hero' }, { src: g.coverUrl, cls: 'dim' }].filter(s => s.src);
  const next = () => {
    const source = sources.shift();
    if (!source) return;
    const img = h('img', { src: source.src, class: source.cls, alt: '', draggable: 'false' });
    img.addEventListener('error', () => { img.remove(); next(); });
    box.append(img);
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
