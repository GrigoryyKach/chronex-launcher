import { api, type Settings } from '../api.ts';
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { date, t, time } from '../i18n.ts';
import { prepare, setSoundPrefs, soundPrefs, voices } from '../sound.ts';
import { go, importFile, run, signIn, ui } from '../store.ts';
import { button, select } from './bits.ts';
import { confirmClear } from './dialogs.ts';
import { syncError } from './empty.ts';

const preview = voices();

/** On or off, how loud; letting the slider go plays a card. */
function soundControls(): HTMLElement[] {
  const { on, volume } = soundPrefs();
  return [
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', 'data-k': 'sound-on', checked: on, onchange: (e: Event) => { setSoundPrefs({ on: (e.target as HTMLInputElement).checked }); go({}); } }),
      h('span', {}, t('set.soundText'))),
    h('label', { class: 'volume' },
      h('span', {}, t('set.volume')),
      h('input', {
        type: 'range', 'data-k': 'sound-volume', min: '0', max: '100', step: '5', value: String(volume), disabled: !on,
        oninput: (e: Event) => { setSoundPrefs({ volume: Number((e.target as HTMLInputElement).value) }); go({}); },
        onchange: () => void prepare('card').then(() => { preview.fade(); preview.play('card'); }),
      }),
      h('span', { class: 'num' }, String(volume))),
  ];
}

export function settingsView(): HTMLElement {
  const s = ui.state!;
  const set = (patch: Partial<Settings>) => void run(api.setSettings({ ...s.settings, ...patch }));
  const row = (title: string, ...body: (Node | false | null | undefined)[]) =>
    h('section', { class: 'row' }, h('h2', {}, title), h('div', { class: 'row-body' }, ...body));
  const radio = (value: Settings['whenPlaying']) => h('label', { class: 'check' },
    h('input', { type: 'radio', name: 'whenPlaying', 'data-k': `when-${value}`, checked: s.settings.whenPlaying === value, onchange: () => set({ whenPlaying: value }) }),
    h('span', {}, t(`set.${value}`)));
  const account = s.sync.account;

  return h('div', { class: 'page', 'data-scroll': 'settings' }, h('div', { class: 'settings-col' },
    h('h1', {}, t('nav.settings')),
    row(t('set.drive'),
      !s.sync.configured && h('p', {}, t('set.nokeys')),
      s.sync.configured && !account && h('p', {}, t('set.driveOff')),
      account && h('p', { class: 'account' }, h('strong', {}, account.name), h('span', { class: 'muted' }, account.email)),
      account && h('p', { class: 'muted' }, `${t('set.lastSync')}: ${s.sync.lastSyncAt ? `${date(s.sync.lastSyncAt)}, ${time(s.sync.lastSyncAt)}` : t('set.notYet')}${s.sync.pending ? `. ${t('sync.pending', { n: s.sync.pending })}` : ''}`),
      s.sync.phase === 'expired' && h('p', { class: 'error', role: 'alert' }, t('sync.expired')),
      s.sync.phase === 'error' && h('p', { class: 'error', role: 'alert' }, syncError(s.sync.error)),
      h('div', { class: 'actions' },
        s.sync.configured && (!account || s.sync.phase === 'expired') && button('sign-in', ui.signingIn ? t('set.signing') : t('set.signin'), () => void signIn(), { cls: 'primary', icon: icons.login, disabled: ui.signingIn }),
        account && s.sync.phase !== 'expired' && button('sync-now', t('set.syncNow'), () => void run(api.syncNow()), { icon: icons.refresh, disabled: s.sync.phase === 'syncing' }),
        account && button('sign-out', t('set.signout'), () => void run(api.signOut()), { cls: 'ghost', icon: icons.logout }))),
    row(t('set.backup'), ...(account
      ? [h('p', {}, t('set.backupDrive'))]
      : [h('p', {}, t('set.backupText')),
        h('div', { class: 'actions' }, button('import', t('set.import'), () => void importFile(), { icon: icons.upload }))])),
    row(t('set.behaviour'),
      h('div', { class: 'choices', role: 'radiogroup', 'aria-label': t('set.behaviour') }, radio('tray'), radio('minimize'), radio('stay')),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', 'data-k': 'close-to-tray', checked: s.settings.closeToTray, onchange: (e: Event) => set({ closeToTray: (e.target as HTMLInputElement).checked }) }),
        h('span', {}, t('set.closeToTray')))),
    row(t('set.sound'), ...soundControls()),
    row(t('set.language'),
      select({ 'data-k': 'language', 'aria-label': t('set.language'), onchange: (e: Event) => set({ language: (e.target as HTMLSelectElement).value as Settings['language'] }) },
        ...([['en', 'English'], ['ru', 'Русский'], ['uk', 'Українська']] as const).map(([v, name]) => h('option', { value: v, selected: s.settings.language === v, lang: v }, name)))),
    row(t('set.data'), h('p', {}, t('set.dataText')),
      h('div', { class: 'actions' },
        button('open-data', t('set.openData'), () => void run(api.openDataFolder()), { icon: icons.folder }),
        button('clear', t('set.clear'), () => confirmClear(), { cls: 'danger', icon: icons.trash, disabled: !!s.timer || !s.games.length })),
      !!s.timer && h('p', { class: 'hint' }, t('set.clearBusy'))),
    row(t('set.support'),
      h('div', { class: 'support' },
        h('div', {}, h('p', {}, t('set.supportText')),
          h('div', { class: 'actions' }, button('support', t('set.supportButton'), () => void run(api.openSupport()), { cls: 'primary', icon: icons.heart }))),
        h('figure', {},
          h('img', { src: '/support-qr.png', width: 132, height: 132, alt: t('set.qrAlt') }),
          h('figcaption', {}, t('set.scan'))))),
    row(t('set.about'),
      h('p', {}, t('set.version', { version: s.version })),
      h('p', { class: 'muted' }, t('set.licenses')),
      h('div', { class: 'actions' }, button('open-site', t('set.site'), () => void run(api.openSite()), { icon: icons.external })))));
}
