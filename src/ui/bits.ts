// Small pieces shared by the screens.
import type { GameView } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { t } from '../i18n.ts';

/** Every control gets `data-k`: unique in the window, and what keeps focus across a re-render. */
export function button(k: string, label: string, onclick: () => void, opts: { cls?: string; icon?: string; iconOnly?: boolean; disabled?: boolean } = {}): HTMLButtonElement {
  return h('button', {
    type: 'button', class: `btn ${opts.cls ?? ''}`, 'data-k': k, onclick, disabled: opts.disabled,
    'aria-label': opts.iconOnly ? label : undefined, title: opts.iconOnly ? label : undefined,
  }, opts.icon && icon(opts.icon), !opts.iconOnly && h('span', {}, label));
}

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

export function statusTag(g: GameView): HTMLElement {
  return h('span', { class: 'tags' },
    h('span', { class: `tag s-${g.status}` }, t(`status.${g.status}`)),
    g.hasPlatinum && h('span', { class: 'tag platinum' }, icon(icons.trophy), t('platinum')));
}
