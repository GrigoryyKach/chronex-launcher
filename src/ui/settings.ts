// Settings: a sidebar with a search and tabs; the search shows the working settings themselves.
import { api, THEMES, type AppState, type Currency, type Settings, type TimeFormat } from '../api.ts';
import { addFolder, missingFolders, scanPressed } from './scan.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { duration, date, t, time, type Key } from '../i18n.ts';
import { prepare, setSoundPrefs, soundPrefs, voices } from '../sound.ts';
import { errorText, go, importFile, run, signIn, toast, ui } from '../store.ts';
import { button, select, toggle } from './bits.ts';
import { confirmClear } from './dialogs.ts';
import { syncError } from './empty.ts';
import { currentService, exportBackup, integrationItems, serviceTabs } from './integrations.ts';
import { aboutUpdate } from './update.ts';

const preview = voices();

const TABS = [
  ['general', icons.settings], ['games', icons.play], ['appearance', icons.palette], ['sound', icons.volume],
  ['integrations', icons.plug], ['data', icons.drive], ['about', icons.info],
] as const;
type Tab = (typeof TABS)[number][0];

/** `find` names the words this setting is also found by. */
interface Item { tab: Tab; find: Key; title: string; body: (Node | false | null | undefined)[]; after?: Node[]; service?: string } // `after`: under the row, full width

/** On or off, how loud; letting the slider go plays a card. */
function soundControls(): HTMLElement[] {
  const { on, volume } = soundPrefs();
  return [
    toggle('sound-on', on, next => { setSoundPrefs({ on: next }); go({}); }, t('set.soundText')),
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

/** A little window painted with the theme's own tokens. */
const sample = (id: string) => h('span', { class: 'theme-window', 'data-theme': id, 'aria-hidden': 'true' },
  h('span', { class: 'tw-bar' }, h('i', {}), h('i', {}), h('i', {})),
  h('span', { class: 'tw-page' },
    h('span', { class: 'tw-hero' }, h('i', { class: 'tw-title' }), h('i', { class: 'tw-key' })),
    h('span', { class: 'tw-map' }, ...[0, 2, 1, 4, 3, 5, 0, 1, 3, 2, 5, 4].map(n => h('i', { class: `h${n}` }))),
    h('span', { class: 'tw-meter' }, h('i', {}))));

/** `full`: the integrations tab is on screen, so its long lists are built too. */
function items(s: AppState, full: boolean): Item[] {
  // A refused change (the system would not take it) draws the old value back.
  const set = (patch: Partial<Settings>) => void api.setSettings({ ...s.settings, ...patch }).catch(e => { toast(errorText(e), true); go({}); });
  const setting = (k: string, key: 'closeToTray' | 'hideOnPlay' | 'notePrompt' | 'autostart', text: string) => toggle(k, s.settings[key], on => set({ [key]: on }), text);
  const where = (value: Settings['whenPlaying']) => h('button', { type: 'button', class: 'seg', 'data-k': `when-${value}`, 'aria-pressed': String(s.settings.whenPlaying === value), onclick: () => set({ whenPlaying: value }) }, t(`set.${value}`));
  const account = s.sync.account;
  const shown = (value: Settings['playtime']) => h('button', { type: 'button', class: 'seg', 'data-k': `playtime-${value}`, 'aria-pressed': String(s.settings.playtime === value), onclick: () => set({ playtime: value }) }, t(`set.${value}`));

  return [
    { tab: 'general', find: 'find.language', title: t('set.language'), body: [
      select({ 'data-k': 'language', 'aria-label': t('set.language'), onchange: (e: Event) => set({ language: (e.target as HTMLSelectElement).value as Settings['language'] }) },
        ...([['en', 'English'], ['ru', 'Русский'], ['uk', 'Українська']] as const).map(([v, name]) => h('option', { value: v, selected: s.settings.language === v, lang: v }, name)))] },
    { tab: 'general', find: 'find.currency', title: t('set.currency'), body: [
      select({ 'data-k': 'currency', 'aria-label': t('set.currency'), onchange: (e: Event) => void run(api.setSetting('currency', (e.target as HTMLSelectElement).value as Currency)) },
        ...([['USD', 'USD $'], ['UAH', 'UAH ₴'], ['EUR', 'EUR €']] as const).map(([v, name]) => h('option', { value: v, selected: s.currency === v }, name))),
      h('p', { class: 'muted' }, t('set.currencyText'))] },
    { tab: 'general', find: 'find.timeFormat', title: t('set.timeFormat'), body: [
      select({ 'data-k': 'time-format', 'aria-label': t('set.timeFormat'), onchange: (e: Event) => void run(api.setSetting('timeFormat', (e.target as HTMLSelectElement).value as TimeFormat)) },
        ...(['decimal', 'hm'] as const).map(v => h('option', { value: v, selected: s.timeFormat === v }, duration(39.7, v)))),
      h('p', { class: 'muted' }, t('set.timeFormatText'))] },
    { tab: 'general', find: 'find.tray', title: t('set.window'), body: [setting('close-to-tray', 'closeToTray', t('set.closeToTray'))] },
    { tab: 'general', find: 'find.autostart', title: t('set.startup'), body: [setting('autostart', 'autostart', t('set.autostart')), h('p', { class: 'muted' }, t('set.autostartText'))] },
    { tab: 'games', find: 'find.notes', title: t('set.notes'), body: [setting('note-prompt', 'notePrompt', t('set.notePrompt'))] },
    { tab: 'games', find: 'find.games', title: t('set.hide'), body: [
      setting('hide-on-play', 'hideOnPlay', t('set.hideOnPlay')),
      s.settings.hideOnPlay && h('div', { class: 'segmented two', role: 'group', 'aria-label': t('set.hideWhere') }, where('tray'), where('minimize'))] },
    { tab: 'games', find: 'find.folders', title: t('set.folders'), body: [
      h('p', { class: 'muted' }, t('scan.why')),
      s.settings.scanFolders.length ? h('ul', { class: 'folders' }, ...s.settings.scanFolders.map((path, i) => h('li', { 'data-k': `folder-${path}` },
        h('span', { class: 'folder-path', title: path }, path),
        missingFolders.includes(path) ? h('span', { class: 'folder-missing' }, t('scan.gone')) : h('span', {}),
        button(`scan-remove-${i}`, t('block.remove'), () => void run(api.removeScanFolder(path)), { cls: 'ghost' })))) : false,
      h('div', { class: 'actions' },
        button('scan-add', t('scan.add'), () => void addFolder(), { icon: icons.folder }),
        button('scan-run', t('scan.button'), scanPressed, { icon: icons.refresh, disabled: !s.settings.scanFolders.length }))] },
    { tab: 'appearance', find: 'find.theme', title: t('set.theme'), body: [
      h('div', { class: 'themes', role: 'radiogroup', 'aria-label': t('set.theme') }, ...THEMES.map(id => h('label', { class: 'theme' },
        h('input', { type: 'radio', name: 'theme', 'data-k': `theme-${id}`, checked: s.settings.theme === id, onchange: () => set({ theme: id }) }),
        sample(id),
        h('span', { class: 'theme-name' }, h('span', {}, t(`theme.${id}`)), icon(icons.check)))))] },
    { tab: 'appearance', find: 'find.playtime', title: t('set.playtime'), body: [
      h('div', { class: 'segmented two', role: 'group', 'aria-label': t('set.playtime') }, shown('map'), shown('graph'))] },
    { tab: 'sound', find: 'find.sound', title: t('set.sound'), body: soundControls() },
    ...integrationItems(s, full),
    { tab: 'data', find: 'find.drive', title: t('set.drive'), body: [
      !s.sync.configured && h('p', {}, t('set.nokeys')),
      s.sync.configured && !account && h('p', {}, t('set.driveOff')),
      account && h('p', { class: 'account' }, h('strong', {}, account.name), h('span', { class: 'muted' }, account.email)),
      account && h('p', { class: 'muted' }, `${t('set.lastSync')}: ${s.sync.lastSyncAt ? `${date(s.sync.lastSyncAt)}, ${time(s.sync.lastSyncAt)}` : t('set.notYet')}${s.sync.pending ? `. ${t(s.settings.autoBackup ? 'sync.pending' : 'sync.unsent', { n: s.sync.pending })}` : ''}`),
      account && toggle('auto-backup', s.settings.autoBackup, on => set({ autoBackup: on }), t('set.autoBackup')),
      account && h('p', { class: 'muted' }, t('set.autoBackupText')),
      s.sync.phase === 'expired' && h('p', { class: 'error', role: 'alert' }, t('sync.expired')),
      s.sync.phase === 'error' && h('p', { class: 'error', role: 'alert' }, syncError(s.sync.error)),
      h('div', { class: 'actions' },
        s.sync.configured && (!account || s.sync.phase === 'expired') && button('sign-in', ui.signingIn ? t('set.signing') : t('set.signin'), () => void signIn(), { cls: 'primary', icon: icons.login, disabled: ui.signingIn }),
        account && s.sync.phase !== 'expired' && button('sync-now', t('set.syncNow'), () => void run(api.syncNow()), { icon: icons.refresh, disabled: s.sync.phase === 'syncing' }),
        account && button('sign-out', t('set.signout'), () => void run(api.signOut()), { cls: 'ghost', icon: icons.logout }))] },
    { tab: 'data', find: 'find.backup', title: t('set.backup'), body: [
      h('p', {}, t('set.exportText')),
      h('div', { class: 'actions' }, button('export', t('set.export'), () => void exportBackup(), { icon: icons.download, disabled: !s.games.length })),
      h('p', {}, t(account ? 'set.backupDrive' : 'set.backupText')),
      !account && h('div', { class: 'actions' }, button('import', t('set.import'), () => void importFile(), { icon: icons.upload }))] },
    { tab: 'data', find: 'find.data', title: t('set.data'), body: [h('p', {}, t('set.dataText')),
      h('div', { class: 'actions' },
        button('open-data', t('set.openData'), () => void run(api.openDataFolder()), { icon: icons.folder }),
        button('clear', t('set.clear'), () => confirmClear(), { cls: 'danger', icon: icons.trash, disabled: !!s.timer || !s.games.length })),
      !!s.timer && h('p', { class: 'hint' }, t('set.clearBusy'))] },
    { tab: 'about', find: 'find.support', title: t('set.support'), body: [
      h('div', { class: 'support' },
        h('div', {}, h('p', {}, t('set.supportText')),
          h('div', { class: 'actions' }, button('support', t('set.supportButton'), () => void run(api.openSupport()), { cls: 'primary', icon: icons.heart }))),
        h('figure', {},
          h('img', { src: '/support-qr.png', width: 132, height: 132, alt: t('set.qrAlt') }),
          h('figcaption', {}, t('set.scan'))))] },
    { tab: 'about', find: 'find.about', title: t('set.about'), body: [
      ...aboutUpdate(s),
      h('p', { class: 'muted' }, t('set.licenses')),
      h('div', { class: 'actions' }, button('open-site', t('set.site'), () => void run(api.openSite()), { icon: icons.external }))] },
  ];
}

/** Wraps each found word in <mark>; a select's options keep plain text. */
function highlight(root: HTMLElement, words: string[]): void {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  for (const node of texts) {
    if (node.parentElement!.closest('option')) continue;
    const text = node.data, low = text.toLocaleLowerCase();
    const parts: (Node | string)[] = [];
    let from = 0;
    for (;;) {
      let at = -1, length = 0;
      for (const w of words) {
        const i = low.indexOf(w, from);
        if (i >= 0 && (at < 0 || i < at || (i === at && w.length > length))) { at = i; length = w.length; }
      }
      if (at < 0) break;
      parts.push(text.slice(from, at), h('mark', {}, text.slice(at, at + length)));
      from = at + length;
    }
    if (from) node.replaceWith(...parts, text.slice(from));
  }
}

export function settingsView(): HTMLElement {
  const s = ui.state!;
  const tab: Tab = TABS.find(x => x[0] === ui.tab)?.[0] ?? 'general';
  const name = (id: Tab) => t(`set.tab.${id}`);
  const words = ui.find.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const full = !words.length && tab === 'integrations';
  const all = items(s, full);
  // A service's page needs no label beside it: the tab above already names it. The search keeps the labels.
  const row = (item: Item, level: 'h2' | 'h3') => item.service && level === 'h2'
    ? h('section', { class: 'row bare', 'aria-label': item.title }, h('div', { class: 'row-body' }, ...item.body))
    : h('section', { class: 'row' }, h(level, {}, item.title), h('div', { class: 'row-body' }, ...item.body));

  let content: Node[];
  if (!words.length) content = [h('h1', {}, name(tab)), ...(tab === 'integrations' ? [serviceTabs(s)] : []),
    ...all.filter(x => x.tab === tab && (!x.service || x.service === currentService())).flatMap(x => [row(x, 'h2'), ...(x.after ?? [])])];
  else {
    const found = all.flatMap(item => {
      const el = row(item, 'h3');
      const hay = `${el.textContent} ${t(item.find)} ${name(item.tab)}`.toLocaleLowerCase();
      if (!words.every(w => hay.includes(w))) return [];
      highlight(el, words);
      return [{ tab: item.tab, el }];
    });
    content = [h('h1', {}, t('set.found')),
      ...TABS.flatMap(([id]) => {
        const rows = found.filter(f => f.tab === id).map(f => f.el);
        return rows.length ? [h('h2', { class: 'group' }, name(id)), ...rows] : [];
      }),
      ...(found.length ? [] : [h('p', { class: 'hint nothing', role: 'status' }, t('set.nothing', { query: ui.find.trim() }))])];
  }

  return h('div', { class: 'settings' },
    h('aside', { class: 'settings-side' },
      h('label', { class: 'search settings-find' }, icon(icons.search), h('input', {
        type: 'search', 'data-k': 'set-find', autocomplete: 'off', spellcheck: 'false', value: ui.find,
        placeholder: t('set.find'), 'aria-label': t('set.find'),
        oninput: (e: Event) => go({ find: (e.target as HTMLInputElement).value }),
        onkeydown: (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); go({ find: '' }); } },
      })),
      h('nav', { 'aria-label': t('nav.settings') }, ...TABS.map(([id, glyph]) => h('button', {
        type: 'button', class: 'side-tab', 'data-k': `pane-${id}`, 'aria-current': !words.length && tab === id ? 'page' : undefined,
        onclick: () => go({ tab: id, find: '' }),
      }, icon(glyph), h('span', {}, name(id)))))),
    h('div', { class: 'page', 'data-scroll': words.length ? 'found' : `settings-${tab}${tab === 'integrations' ? `-${currentService()}` : ''}` }, h('div', { class: `settings-col ${full ? 'wide' : ''}` }, ...content)));
}
