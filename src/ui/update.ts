// A newer version: the notice in the lower left corner and the lines under Settings > About. The core
// looks for it, downloads and installs; this only says so and passes the presses on. Every modal window
// lies above the notice by itself, being in the top layer.
import { api, type AppState, type Update } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { t } from '../i18n.ts';
import { errorText, render, run } from '../store.ts';
import { button } from './bits.ts';

let later = false; // "Later": the notice stays away until the next launch
let checking = false;
let answer = ''; // what the last "Check for updates" came to, when there is nothing to offer

const playing = (s: AppState) => !!s.timer;
const install = () => { later = false; render(); void run(api.installUpdate()); };
const openPage = () => void run(api.openRelease());

async function check(): Promise<void> {
  checking = true;
  answer = '';
  render();
  try {
    if (!(await api.checkUpdate())) answer = t('update.latest');
    else later = false;
  } catch (e) {
    answer = `${t('update.notChecked')} ${errorText(e)}`;
  }
  checking = false;
  render();
}

const mb = (s: AppState, bytes: number) => (bytes / 1048576).toLocaleString(s.settings.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The line under the version: what is going on, how far it got, and what can be pressed. */
function parts(s: AppState, u: Update, at: 'update' | 'about') {
  const busy = u.phase !== 'ready' && !u.error;
  const said = u.error ? errorText(u.error)
    : u.phase === 'installing' ? t('update.installing')
    : u.phase === 'downloading' ? t(u.total ? 'update.loading' : 'update.loadingSome', { done: mb(s, u.received), total: mb(s, u.total) })
    : t('update.ready', { version: u.version });
  const bar = busy && h('div', {
    class: `update-bar ${u.phase === 'installing' || !u.total ? 'unknown' : ''}`, 'data-k': `${at}-bar`, role: 'progressbar', 'aria-label': t('update.progress'),
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': u.total && u.phase === 'downloading' ? String(Math.round(u.received / u.total * 100)) : undefined,
  }, h('i', { style: u.total && u.phase === 'downloading' ? `transform: scaleX(${u.received / u.total})` : '' }));
  const page = u.mode === 'page';
  const wait = !busy && !page && playing(s);
  const actions = busy ? [] : u.error ? [
    button(`${at}-go`, t('update.again'), install, { cls: 'primary', disabled: wait }),
    button(`${at}-manual`, t('update.manual'), openPage),
  ] : [button(`${at}-go`, t(page ? 'update.download' : 'update.go'), page ? openPage : install, { cls: 'primary', disabled: wait })];
  return { said, bar, wait: wait && h('p', { class: 'muted' }, t('update.afterGame')), actions };
}

export function updatePlate(s: AppState): HTMLElement | null {
  const u = s.update;
  if (!u || later) return null;
  const { said, bar, wait, actions } = parts(s, u, 'update');
  return h('aside', { class: 'update-plate', 'data-k': 'update-plate', 'aria-label': t('update.label') },
    icon(u.error ? icons.alert : icons.download),
    h('div', { class: 'update-text' }, h('p', { role: 'status' }, said), bar, wait),
    actions.length > 0 && h('div', { class: 'update-actions' }, ...actions,
      button('update-later', t('update.later'), () => { later = true; render(); }, { cls: 'ghost' })));
}

export function aboutUpdate(s: AppState): (Node | false)[] {
  const u = s.update;
  const found = u && parts(s, u, 'about');
  return [
    h('div', { class: 'about-version' },
      h('p', {}, t('set.version', { version: s.version })),
      button('about-check', t(checking ? 'update.checking' : 'update.check'), () => void check(), { icon: icons.refresh, disabled: checking || (!!u && u.phase !== 'ready') })),
    !found && h('p', { class: 'muted', role: 'status' }, answer),
    !!found && h('div', { class: 'about-update' }, h('p', { role: 'status' }, found.said), found.bar, found.wait, found.actions.length > 0 && h('div', { class: 'actions' }, ...found.actions)),
  ];
}
