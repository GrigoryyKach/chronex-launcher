// No games yet: add one, or bring the library from Drive or from a file.
import { api } from '../api.ts';
import { h, icon } from '../dom.ts';
import { t } from '../i18n.ts';
import { icons } from '../icons.ts';
import { importFile, run, signIn, ui } from '../store.ts';
import { button } from '../ui/bits.ts';
import { addGameDialog } from '../ui/dialogs.ts';
import { syncError } from '../ui/empty.ts';
import { p } from './i18n.ts';

export function emptyScreen(): HTMLElement {
  const { sync } = ui.state!;
  const signedIn = !!sync.account && sync.phase !== 'expired';
  const busy = ui.signingIn || sync.phase === 'syncing';
  return h('div', { class: 'ph-scroll', 'data-scroll': 'first' }, h('div', { class: 'first' },
    h('span', { class: 'first-icon' }, icon(icons.timer)),
    h('h1', {}, t('first.title')),
    h('p', {}, p('emptyText')),
    h('div', { class: 'first-actions' },
      button('first-add', t('first.add'), () => addGameDialog(false), { cls: 'primary big', icon: icons.plus }),
      sync.configured && button('first-drive', ui.signingIn ? p('signing') : busy ? t('first.loading') : t('first.drive'),
        () => void (signedIn ? run(api.syncNow()) : signIn()), { cls: 'big', icon: busy ? icons.refresh : icons.cloud, disabled: busy }),
      !signedIn && button('first-import', t('first.import'), () => void importFile(), { cls: 'big', icon: icons.upload })),
    sync.phase === 'error' && h('p', { class: 'error', role: 'alert' }, syncError(sync.error)),
    sync.phase === 'offline' && h('p', { class: 'error', role: 'alert' }, t('syncerr.network'))));
}
