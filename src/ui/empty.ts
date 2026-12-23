// No games at all: what the dashboard and the library show instead.
import { api, type SyncView } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { t, type Key } from '../i18n.ts';
import { importFile, run, signIn, ui } from '../store.ts';
import { button } from './bits.ts';
import { addGameDialog } from './dialogs.ts';

/** `SyncView.error` is a code; an unknown one gets the general message. */
export function syncError(code: string | undefined): string {
  const key = `syncerr.${code}` as Key;
  return t(key) === key ? t('sync.error') : t(key);
}

function driveButton(sync: SyncView): HTMLButtonElement {
  const signedIn = !!sync.account && sync.phase !== 'expired';
  const busy = ui.signingIn || sync.phase === 'syncing';
  const label = ui.signingIn ? t('set.signing') : busy ? t('first.loading') : t('first.drive');
  return button('first-drive', label, () => void (signedIn ? run(api.syncNow()) : signIn()), { cls: 'big', icon: busy ? icons.refresh : icons.cloud, disabled: busy });
}

export function emptyView(): HTMLElement {
  const sync = ui.state!.sync;
  return h('div', { class: 'page', 'data-scroll': 'first' }, h('div', { class: 'first' },
    h('span', { class: 'first-icon' }, icon(icons.timer)),
    h('h1', {}, t('first.title')),
    h('p', {}, t('first.text')),
    h('div', { class: 'first-actions' },
      button('first-add', t('first.add'), () => addGameDialog(), { cls: 'primary big', icon: icons.plus }),
      sync.configured ? driveButton(sync) : button('first-import', t('first.import'), () => void importFile(), { cls: 'big', icon: icons.upload })),
    sync.phase === 'error' && h('p', { class: 'error', role: 'alert' }, syncError(sync.error)),
    sync.phase === 'offline' && h('p', { class: 'error', role: 'alert' }, t('syncerr.network')),
    !sync.configured && h('p', { class: 'hint' }, t('set.nokeys'))));
}
