// The phone's frame of the coming releases (ui/releases.ts).
import { h } from '../dom.ts';
import { t } from '../i18n.ts';
import { familyFilter, releasesList } from '../ui/releases.ts';

export function releasesScreen(): HTMLElement {
  return h('div', { class: 'ph-screen' },
    h('header', { class: 'ph-bar' },
      h('div', { class: 'ph-title' }, h('h1', {}, t('rel.title'))),
      familyFilter('ph-chips')),
    h('div', { class: 'ph-scroll ph-rel-scroll', 'data-scroll': 'ph-releases' }, ...releasesList('ph-grid')));
}
