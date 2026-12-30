// The phone's settings: one page of cards. What a phone has no use for (window, tray, autostart, game
// folders, Steam and IGDB keys, the data folder) is not here at all.
import { api, THEMES, type AppState, type Currency, type Settings, type TimeFormat } from '../api.ts';
import { h, icon } from '../dom.ts';
import { duration, date, t, time } from '../i18n.ts';
import { icons } from '../icons.ts';
import { prepare, setSoundPrefs, soundPrefs, voices } from '../sound.ts';
import { errorText, go, importFile, run, signIn, toast, ui } from '../store.ts';
import { button, select, toggle } from '../ui/bits.ts';
import { confirmClear } from '../ui/dialogs.ts';
import { syncError } from '../ui/empty.ts';
import { aboutUpdate } from '../ui/update.ts';
import { p } from './i18n.ts';

const preview = voices();

const card = (k: string, title: string, ...body: (Node | false | null | undefined)[]) =>
  h('section', { class: 'ph-set', 'data-k': `set-${k}` }, h('h2', {}, title), ...body);
const line = (label: string, control: HTMLElement) => h('label', { class: 'ph-line' }, h('span', {}, label), control);

async function exportFile(): Promise<void> {
  const name = await run(api.exportBackup()); // the system's own "save as"; nothing when it is left
  if (name) toast(p('exported', { name }));
}

function sound(): HTMLElement[] {
  const { on, volume } = soundPrefs();
  return [
    toggle('sound-on', on, next => { setSoundPrefs({ on: next }); go({}); }, p('soundText')),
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

const save = (s: AppState, patch: Partial<Settings>) => void api.setSettings({ ...s.settings, ...patch }).catch(e => { toast(errorText(e), true); go({}); });

function drive(s: AppState): HTMLElement {
  const set = (patch: Partial<Settings>) => save(s, patch);
  const { sync } = s;
  const account = sync.account;
  return card('drive', t('set.drive'),
    !sync.configured && h('p', {}, t('set.nokeys')),
    sync.configured && !account && h('p', {}, t('set.driveOff')),
    account && h('p', { class: 'account' }, h('strong', {}, account.name), h('span', { class: 'muted' }, account.email)),
    account && h('p', { class: 'muted' }, `${t('set.lastSync')}: ${sync.lastSyncAt ? `${date(sync.lastSyncAt)}, ${time(sync.lastSyncAt)}` : t('set.notYet')}${sync.pending ? `. ${t(s.settings.autoBackup ? 'sync.pending' : 'sync.unsent', { n: sync.pending })}` : ''}`),
    sync.phase === 'expired' && h('p', { class: 'error', role: 'alert' }, t('sync.expired')),
    sync.phase === 'error' && h('p', { class: 'error', role: 'alert' }, syncError(sync.error)),
    sync.phase === 'offline' && h('p', { class: 'error', role: 'alert' }, t('syncerr.network')),
    account && toggle('auto-backup', s.settings.autoBackup, on => set({ autoBackup: on }), t('set.autoBackup')),
    account && h('p', { class: 'hint' }, t('set.autoBackupText')),
    h('div', { class: 'actions' },
      sync.configured && (!account || sync.phase === 'expired') && button('sign-in', ui.signingIn ? p('signing') : t('set.signin'), () => void signIn(), { cls: 'primary big', icon: icons.login, disabled: ui.signingIn }),
      account && sync.phase !== 'expired' && button('sync-now', t('set.syncNow'), () => void run(api.syncNow()), { cls: 'primary big', icon: icons.refresh, disabled: sync.phase === 'syncing' }),
      account && button('sign-out', t('set.signout'), () => void run(api.signOut()), { cls: 'ghost big', icon: icons.logout })));
}

export function settingsScreen(): HTMLElement {
  const s = ui.state!;
  const set = (patch: Partial<Settings>) => save(s, patch);
  return h('div', { class: 'ph-screen' }, h('div', { class: 'ph-scroll', 'data-scroll': 'settings' },
    h('header', { class: 'ph-title ph-sub' }, button('settings-back', p('back'), () => go({ view: ui.from }), { cls: 'ghost square', icon: icons.back, iconOnly: true }), h('h1', {}, t('nav.settings'))),
    h('div', { class: 'ph-col' },
      drive(s),
      card('general', t('set.tab.general'),
        line(t('set.language'), select({ 'data-k': 'language', onchange: (e: Event) => set({ language: (e.target as HTMLSelectElement).value as Settings['language'] }) },
          ...([['en', 'English'], ['ru', 'Русский'], ['uk', 'Українська']] as const).map(([v, name]) => h('option', { value: v, selected: s.settings.language === v, lang: v }, name)))),
        line(t('set.currency'), select({ 'data-k': 'currency', onchange: (e: Event) => void run(api.setSetting('currency', (e.target as HTMLSelectElement).value as Currency)) },
          ...([['USD', 'USD $'], ['UAH', 'UAH ₴'], ['EUR', 'EUR €']] as const).map(([v, name]) => h('option', { value: v, selected: s.currency === v }, name)))),
        h('p', { class: 'hint' }, t('set.currencyText')),
        line(t('set.timeFormat'), select({ 'data-k': 'time-format', onchange: (e: Event) => void run(api.setSetting('timeFormat', (e.target as HTMLSelectElement).value as TimeFormat)) },
          ...(['decimal', 'hm'] as const).map(v => h('option', { value: v, selected: s.timeFormat === v }, duration(39.7, v))))),
        h('p', { class: 'hint' }, t('set.timeFormatText')),
        toggle('note-prompt', s.settings.notePrompt, on => set({ notePrompt: on }), t('set.notePrompt')),
        // A phone has no map, so here the choice is the graph or nothing.
        toggle('playtime-graph', s.settings.playtime === 'graph', on => set({ playtime: on ? 'graph' : 'map' }), t('set.playtimeGraph'))),
      card('theme', t('set.theme'), h('div', { class: 'ph-themes', role: 'radiogroup', 'aria-label': t('set.theme') }, ...THEMES.map(id => h('label', { class: 'ph-theme' },
        h('input', { type: 'radio', name: 'theme', 'data-k': `theme-${id}`, checked: s.settings.theme === id, onchange: () => set({ theme: id }) }),
        h('span', { class: 'ph-swatch', 'data-theme': id, 'aria-hidden': 'true' }, h('i', {}), h('i', {}), h('i', {})),
        h('span', {}, t(`theme.${id}`)))))),
      card('sound', t('set.sound'), ...sound()),
      card('backup', t('set.backup'),
        h('p', {}, p('exportText')),
        h('div', { class: 'actions' }, button('export', p('exportButton'), () => void exportFile(), { cls: 'big', icon: icons.download, disabled: !s.games.length })),
        h('p', {}, t(s.sync.account ? 'set.backupDrive' : 'set.backupText')),
        !s.sync.account && h('div', { class: 'actions' }, button('import', t('set.import'), () => void importFile(), { cls: 'big', icon: icons.upload }))),
      card('data', t('set.tab.data'),
        h('p', {}, p('clearText')),
        h('div', { class: 'actions' }, button('clear', t('set.clear'), () => confirmClear(), { cls: 'danger big', icon: icons.trash, disabled: !!s.timer || !s.games.length })),
        !!s.timer && h('p', { class: 'hint' }, t('set.clearBusy'))),
      card('support', t('set.support'),
        h('p', {}, t('set.supportText')),
        h('div', { class: 'actions' }, button('support', t('set.supportButton'), () => void run(api.openSupport()), { cls: 'primary big', icon: icons.heart })),
        h('figure', { class: 'ph-qr' },
          h('img', { src: '/support-qr.png', width: 176, height: 176, alt: t('set.qrAlt') }),
          h('figcaption', {}, icon(icons.heart), h('span', {}, 'donatello.to/MicsGame')))),
      card('about', t('set.about'),
        ...aboutUpdate(s),
        h('p', { class: 'muted' }, t('set.licenses')),
        h('div', { class: 'actions' }, button('open-site', t('set.site'), () => void run(api.openSite()), { cls: 'big', icon: icons.external }))))));
}
