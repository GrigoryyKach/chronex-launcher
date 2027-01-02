// Settings, "Integrations": the Steam import and its blocklist, IGDB, Discord; and saving the backup file.
import { api, type AppState, type Blocked, type Status, type SteamAccount, type SteamItem, type SteamReview } from '../api.ts';
import { h, icon, morph } from '../dom.ts';
import { icons } from '../icons.ts';
import { date, duration, t, tn, type Key } from '../i18n.ts';
import { pageSlots } from '../pages.ts';
import { allIncluded, change, choices, included, named, result, shared, start, unplayedSkipped, type Pick } from '../steam.ts';
import { cached, errorText, go, run, toast, ui } from '../store.ts';
import { beatSettings, forgetTypedSecret } from './beat.ts';
import { blankCover, button, picture, select, toggle } from './bits.ts';
import { confirmDelete, open } from './dialogs.ts';

const STATUSES: Status[] = ['PLANS', 'PLAYING', 'DONE', 'DROPPED'];
const PAGE = 32;

// Kept until the window closes: the list survives leaving the settings.
const steam = {
  id: null as string | null, // null: not typed, the saved one is shown
  key: '', replacing: false,
  busy: '' as '' | 'fetch' | 'import',
  error: '',
  review: null as SteamReview | null,
  picks: new Map<number, Pick>(),
  query: '',
  pages: { conflicts: 0, fresh: 0 },
};

const redraw = () => go({});
const focusOn = (k: string) => document.querySelector<HTMLElement>(`[data-k="${k}"]`)?.focus({ preventScroll: true });
const capsule = (appid: number) => `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/capsule_231x87.jpg`;

export async function exportBackup(): Promise<void> {
  const name = await run(api.exportBackup());
  if (name) toast(t('set.exported', { name }), false, { label: t('set.reveal'), run: () => void api.revealBackup().catch(e => toast(e === 'missing' ? t('set.savedGone') : errorOf(e), true)) });
}

const errorOf = (e: unknown) => (e === 'busy' ? t('steam.busy') : errorText(e));

async function fetchGames(steamId: string): Promise<void> {
  if (steam.busy) return;
  steam.busy = 'fetch';
  steam.error = '';
  redraw();
  try {
    const review = await api.steamFetch(steamId.trim(), steam.key.trim() || undefined);
    Object.assign(steam, { review, picks: start(review.items), key: '', id: null, replacing: false, query: '', pages: { conflicts: 0, fresh: 0 } });
    account = undefined;
  } catch (e) {
    steam.error = String(e);
  }
  steam.busy = '';
  redraw();
  // The pressed button was disabled meanwhile.
  focusOn('steam-fetch');
}

async function importGames(): Promise<void> {
  const { review, picks } = steam;
  if (!review || steam.busy) return;
  steam.busy = 'import';
  redraw();
  try {
    const done = await api.steamImport(choices(review.items, picks));
    steam.review = null;
    toast(t('steam.imported', done));
  } catch (e) {
    toast(errorOf(e), true);
  }
  steam.busy = '';
  redraw();
  focusOn('steam-fetch');
}

// Asked for once, and again after what changes it.
let account: SteamAccount | 'asking' | undefined;
function savedAccount(): SteamAccount {
  if (account === undefined) {
    account = 'asking';
    void api.steamAccount().catch(() => ({ steamId: '', hasKey: false })).then(a => { account = a; redraw(); });
  }
  return typeof account === 'object' ? account : { steamId: '', hasKey: false };
}

async function forget(): Promise<void> {
  await run(api.steamForget());
  Object.assign(steam, { id: null, key: '', replacing: false, error: '' });
  account = undefined;
  redraw();
  focusOn('steam-id');
}

function credentials(): Node[] {
  const saved = savedAccount();
  const id = steam.id ?? saved.steamId;
  const keep = saved.hasKey && !steam.replacing;
  const busy = !!steam.busy;
  const onEnter = (e: KeyboardEvent) => { if (e.key === 'Enter') void fetchGames(id); };
  const field = (k: string, label: string, type: string, value: string, set: (v: string) => void, placeholder: string) => {
    const input = h('input', { type, 'data-k': k, autocomplete: 'off', spellcheck: 'false', placeholder, disabled: busy, onkeydown: onEnter, oninput: (e: Event) => { set((e.target as HTMLInputElement).value); redraw(); } });
    input.value = value; // a property, not an attribute: a typed key is not written into the page
    return h('label', { class: 'field' }, h('span', {}, label), input);
  };
  const help = (which: 'id' | 'key', text: string) => button(`steam-help-${which}`, text, () => void run(api.openSteamHelp(which)), { cls: 'link', icon: icons.external });
  const hidden = blockedList();
  return [
    h('div', { class: 'steam-fields' },
      h('div', { class: 'steam-field' }, field('steam-id', t('steam.id'), 'text', id, v => { steam.id = v; }, '76561198000000000'), help('id', t('steam.helpId'))),
      h('div', { class: 'steam-field' },
        keep
          ? h('div', { class: 'field' }, h('span', {}, t('steam.key')), h('div', { class: 'saved-key' }, icon(icons.key), h('span', { class: 'dots', 'aria-hidden': 'true' }, '••••••••'), h('span', {}, t('steam.keySaved')),
            button('steam-replace', t('steam.replace'), () => { steam.replacing = true; redraw(); focusOn('steam-key'); }, { disabled: busy })))
          : field('steam-key', t('steam.key'), 'password', steam.key, v => { steam.key = v; }, t('steam.keyPlaceholder')),
        help('key', t('steam.helpKey')))),
    h('p', { class: 'muted' }, t('steam.privacy')),
    ...(steam.error ? [h('p', { class: 'error', role: 'alert' }, errorOf(steam.error))] : []),
    h('div', { class: 'actions' },
      button('steam-fetch', t(steam.busy === 'fetch' ? 'steam.fetching' : 'steam.fetch'), () => void fetchGames(id), { cls: steam.review ? '' : 'primary', icon: icons.download, disabled: busy }),
      button('steam-blocklist', `${t('block.title')}${Array.isArray(hidden) ? ` (${hidden.length})` : ''}`, openBlocklist, { icon: icons.ban }),
      (saved.hasKey || !!saved.steamId) && button('steam-forget', t('steam.forget'), () => void forget(), { cls: 'ghost', icon: icons.trash, disabled: busy })),
  ];
}

const blockedList = () => cached<Blocked[]>('blocklist', api.blocklist);

const pickOf = (i: SteamItem) => steam.picks.get(i.appid)!;
function set(appid: number, patch: Partial<Pick>): void {
  steam.picks.set(appid, { ...steam.picks.get(appid)!, ...patch });
  redraw();
}

/** The game leaves the list at once; "Undo" brings it back where it stood. */
async function block(item: SteamItem): Promise<void> {
  const review = steam.review!;
  const at = review.items.indexOf(item);
  const list = review.items.filter(i => !i.local === !item.local);
  const next = list[list.indexOf(item) + 1] ?? list[list.indexOf(item) - 1];
  try {
    await api.steamBlock(item.appid, item.name);
  } catch (e) {
    toast(errorOf(e), true);
    return;
  }
  review.items = review.items.filter(i => i !== item);
  review.blocked++;
  redraw();
  focusOn(next ? `block-${next.appid}` : 'steam-fetch');
  toast(t('steam.blockedOne', { name: item.name }), false, {
    label: t('steam.undo'),
    run: () => void run(api.steamUnblock(item.appid)).then(() => {
      if (steam.review !== review) return;
      review.items = [...review.items.slice(0, at), item, ...review.items.slice(at)];
      review.blocked--;
      redraw();
    }),
  });
}

function art(appid: number): HTMLElement {
  const box = h('span', { class: 'capsule', 'data-keep': `capsule-${appid}` });
  box.append(blankCover()); // many a beta has no picture
  const img = picture(capsule(appid), { loading: 'lazy' });
  if (img) box.append(img);
  return box;
}

function blockButton(item: SteamItem): HTMLElement {
  const b = button(`block-${item.appid}`, t('steam.block'), () => void block(item), { cls: 'ghost square steam-block', icon: icons.ban, iconOnly: true });
  b.setAttribute('aria-label', `${t('steam.block')}: ${item.name}`);
  return b;
}

function card(item: SteamItem): HTMLElement {
  const p = pickOf(item), id = item.appid, local = item.local;
  const resolve = (r: Pick['resolution']) => h('button', {
    type: 'button', class: 'filter', 'data-k': `res-${r}-${id}`, 'aria-pressed': String(p.resolution === r), onclick: () => set(id, { resolution: r }),
  }, t(`steam.${r}`));
  return h('li', { class: `steam-card ${p.excluded ? 'off' : ''}`, 'data-k': `steam-${id}` },
    h('label', { class: 'steam-pick' },
      h('input', { type: 'checkbox', 'data-k': `inc-${id}`, checked: !p.excluded, onchange: (e: Event) => set(id, { excluded: !(e.target as HTMLInputElement).checked }) }),
      art(id),
      h('span', { class: 'steam-name' },
        h('span', { title: item.name }, item.name),
        h('span', { class: 'muted' }, local
          ? t('steam.compare', { local: duration(local.hours), steam: duration(item.hours) })
          : [duration(item.hours), item.lastPlayedAt ? date(item.lastPlayedAt) : ''].filter(Boolean).join(' · ')))),
    local && h('p', { class: 'steam-result' }, t('steam.result', { hours: duration(result(item, p)) })),
    local?.byTitle && h('p', { class: 'hint' }, t('steam.byTitle')),
    h('div', { class: 'steam-foot' },
      select({ 'data-k': `st-${id}`, 'aria-label': t('steam.statusOf', { name: item.name }), onchange: (e: Event) => set(id, { status: (e.target as HTMLSelectElement).value as Status }) },
        ...STATUSES.map(s => h('option', { value: s, selected: p.status === s }, t(`status.${s}`)))),
      local && h('span', { class: 'choice', role: 'group', 'aria-label': t('steam.hoursOf', { name: item.name }) }, resolve('replace'), resolve('add')),
    ),
    blockButton(item));
}

function section(kind: 'conflicts' | 'fresh', title: string, list: SteamItem[]): HTMLElement | false {
  if (!list.length) return false;
  const pages = Math.ceil(list.length / PAGE);
  const page = steam.pages[kind] = Math.min(steam.pages[kind], pages - 1);
  const to = (n: number) => {
    steam.pages[kind] = n;
    redraw();
    document.querySelector(`.steam-${kind}`)?.scrollIntoView({ block: 'start' });
  };
  return h('section', { class: `steam-list steam-${kind}`, 'aria-label': title },
    h('h3', {}, title, h('span', { class: 'count' }, list.length)),
    h('ul', { class: `steam-grid ${kind}` }, ...list.slice(page * PAGE, (page + 1) * PAGE).map(card)),
    pages > 1 && h('nav', { class: 'pages', 'aria-label': `${title}: ${t('page.label')}` },
      button(`${kind}-prev`, t('page.prev'), () => to(page - 1), { cls: 'ghost square', icon: icons.chevronLeft, iconOnly: true, disabled: page === 0 }),
      ...pageSlots(page + 1, pages).map((n, i) => n
        ? h('button', { type: 'button', class: 'page-n num', 'data-k': `${kind}-page-${n}`, 'aria-current': n === page + 1 ? 'page' : undefined, onclick: () => to(n - 1) }, n)
        : h('span', { class: 'page-gap', 'data-k': `${kind}-gap-${i}`, 'aria-hidden': 'true' }, '…')),
      button(`${kind}-next`, t('page.next'), () => to(page + 1), { cls: 'ghost square', icon: icons.chevronRight, iconOnly: true, disabled: page === pages - 1 })));
}

function review(): HTMLElement | null {
  const r = steam.review;
  if (!r) return null;
  const { picks } = steam;
  const hidden = r.blocked > 0 && h('p', { class: 'hint' }, t('steam.hidden', { n: r.blocked }), ' ',
    button('steam-to-blocklist', t('steam.toBlocklist'), openBlocklist, { cls: 'link' }));
  if (!r.items.length) return h('div', { class: 'steam-review empty' }, h('p', { role: 'status' }, icon(icons.circleCheck), t('steam.match')), hidden);
  const chosen = included(r.items, picks);
  const found = named(r.items, steam.query);
  const all = shared(r.items, picks);
  const check = (k: string, label: string, checked: boolean, onchange: (on: boolean) => void) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', 'data-k': k, checked, onchange: (e: Event) => { onchange((e.target as HTMLInputElement).checked); redraw(); } }),
    h('span', {}, label));
  const list = h('div', { class: 'steam-review' },
    h('div', { class: 'steam-head' },
      h('div', { class: 'steam-line' },
        h('p', { role: 'status' }, h('strong', { class: 'num' }, t('steam.selected', { n: chosen.length, total: r.items.length })),
          h('span', { class: 'muted' }, ` · ${t('steam.conflicts', { n: chosen.filter(i => i.local).length })} · ${t('steam.fresh', { n: chosen.filter(i => !i.local).length })}`)),
        button('steam-import', t(steam.busy === 'import' ? 'steam.importing' : 'steam.import', { n: chosen.length }), () => void importGames(), { cls: 'primary', icon: icons.check, disabled: !chosen.length || !!steam.busy })),
      h('div', { class: 'steam-line' },
        check('steam-all', t('steam.all'), allIncluded(r.items, picks), on => change(r.items, picks, { excluded: !on })),
        toggle('steam-unplayed', unplayedSkipped(r.items, picks), on => { change(r.items, picks, { excluded: on }, i => i.hours === 0); redraw(); }, t('steam.unplayed')),
        h('div', { class: 'choice', role: 'group', 'aria-label': t('steam.statusAll') }, h('span', { class: 'muted' }, t('steam.statusAll')),
          ...STATUSES.map(s => h('button', {
            type: 'button', class: 'filter', 'data-k': `all-${s}`, 'aria-pressed': String(all === s), disabled: !chosen.length,
            onclick: () => { change(r.items, picks, { status: s }, (_, p) => !p.excluded); redraw(); },
          }, t(`status.${s}`)))),
        h('label', { class: 'search steam-find' }, icon(icons.search), h('input', {
          type: 'search', 'data-k': 'steam-find', autocomplete: 'off', spellcheck: 'false', value: steam.query, placeholder: t('steam.find'), 'aria-label': t('steam.find'),
          oninput: (e: Event) => { steam.query = (e.target as HTMLInputElement).value; steam.pages = { conflicts: 0, fresh: 0 }; redraw(); },
        })))),
    hidden,
    !found.length && h('p', { class: 'hint' }, t('lib.none')),
    section('conflicts', t('steam.conflictsTitle'), found.filter(i => i.local)),
    section('fresh', t('steam.freshTitle'), found.filter(i => !i.local)));
  list.inert = steam.busy === 'import';
  return list;
}

/** The blocklist in a window of its own; it redraws itself, being outside what `render` draws. */
function openBlocklist(): void {
  let list: Blocked[] | 'error' | null = null, query = '';
  const count = h('p', { class: 'muted', role: 'status' });
  const box = h('div', { class: 'blocked-box' });
  const clear = button('block-clear', t('block.clear'), () => confirmDelete(t('block.clearTitle'), tn('block.count', (list as Blocked[]).length), [t('block.clearText')], t('block.clear'),
    () => api.clearBlocklist().then(() => { if (steam.review) steam.review.blocked = 0; return load(); })), { cls: 'danger', icon: icons.trash });
  const input = h('input', {
    type: 'search', 'data-k': 'block-find', autocomplete: 'off', spellcheck: 'false', placeholder: t('steam.find'), 'aria-label': t('block.find'),
    oninput: () => { query = input.value; draw(); },
  });
  const draw = () => {
    if (!Array.isArray(list)) {
      count.textContent = t(list === 'error' ? 'err.failed' : 'load.label');
      clear.hidden = true;
      return;
    }
    const found = named(list, query);
    count.textContent = list.length ? tn('block.count', list.length) : t('block.empty');
    clear.hidden = !list.length;
    morph(box, h('div', {}, found.length
      ? h('ul', { class: 'blocked', 'data-scroll': 'blocked' }, ...found.map(item => h('li', { 'data-k': `blocked-${item.appid}` },
        h('span', { title: item.name }, item.name),
        button(`unblock-${item.appid}`, t('block.remove'), () => void unblock(item, found), { cls: 'ghost' }))))
      : !!list.length && h('p', { class: 'hint' }, t('lib.none'))));
  };
  const load = async () => {
    list = await api.blocklist().catch(() => 'error' as const);
    draw();
  };
  const unblock = async (item: Blocked, found: Blocked[]) => {
    const next = found[found.indexOf(item) + 1] ?? found[found.indexOf(item) - 1];
    await run(api.steamUnblock(item.appid));
    if (steam.review) steam.review.blocked = Math.max(0, steam.review.blocked - 1);
    await load();
    redraw();
    focusOn(next ? `unblock-${next.appid}` : 'block-find');
  };
  const dialog: HTMLDialogElement = open(t('block.title'), count,
    h('label', { class: 'search' }, icon(icons.search), input), box,
    h('div', { class: 'actions end' }, clear, button('block-close', t('win.close'), () => dialog.close())));
  dialog.classList.add('blocklist');
  draw();
  void load();
}

interface Service {
  id: 'steam' | 'igdb' | 'discord'; name: string; note?: Key;
  there?: (s: AppState) => boolean; // absent: always
  notOn?: Key; // the word of the tab when not connected; absent: "not set up"
  connected: (s: AppState) => boolean | undefined; // undefined: not known yet
  rows: (s: AppState, shown: boolean, onPage: boolean) => { find: Key; title: string; body: Node[]; after?: Node[] }[];
}

/** The pages of "Integrations". A new service is one more entry here. */
const SERVICES: Service[] = [
  {
    id: 'steam', name: 'Steam',
    connected: () => { const a = savedAccount(); return account === 'asking' ? undefined : a.hasKey; },
    // The blocklist belongs to the Steam import only.
    rows: (_, shown, onPage) => {
      const list = onPage ? review() : null;
      return [
        { find: 'find.steam', title: 'Steam', body: shown ? credentials() : [], after: list ? [list] : [] },
        // The search names it as a thing of its own; on the page it is one of the buttons above.
        ...(shown && !onPage ? [{ find: 'find.blocklist' as Key, title: t('block.title'), body: [button('block-open', t('steam.toBlocklist'), openBlocklist, { icon: icons.ban })] }] : []),
      ];
    },
  },
  {
    id: 'igdb', name: 'IGDB', note: 'beat.title',
    connected: s => s.beat.ready,
    rows: (s, shown) => [{ find: 'find.igdb', title: t('igdb.title'), body: shown ? beatSettings(s) : [] }],
  },
  {
    id: 'discord', name: 'Discord',
    there: s => s.discord !== undefined,
    notOn: 'discord.off',
    connected: s => (s.discord === 'on' ? true : s.discord === 'off' ? false : undefined),
    rows: (s, shown) => [{ find: 'find.discord', title: 'Discord', body: shown ? discordSettings(s) : [] }],
  },
];

function discordSettings(s: AppState): Node[] {
  const set = (discord: boolean) => void api.setSettings({ ...s.settings, discord }).catch(e => { toast(errorText(e), true); go({}); });
  return [
    toggle('discord', s.settings.discord, set, t('discord.show')),
    h('p', { class: 'muted' }, t('discord.what')),
    h('p', { role: 'status' }, t(`discord.${s.discord!}`)),
    h('p', { class: 'hint' }, t('discord.hint')),
  ];
}

// Before the first state all are kept: the first draw asks which page is open.
const services = () => SERVICES.filter(x => (ui.state && x.there?.(ui.state)) ?? true);

export const currentService = () => (services().find(x => x.id === ui.service) ?? SERVICES[0]).id;

export function serviceTabs(s: AppState): HTMLElement {
  return h('nav', { class: 'services', 'aria-label': t('svc.label') }, ...services().map(x => {
    const on = x.connected(s);
    return h('button', {
      type: 'button', class: 'filter', 'data-k': `svc-${x.id}`, 'aria-current': currentService() === x.id ? 'page' : undefined,
      onclick: () => go({ service: x.id }),
    }, h('span', {}, x.name), x.note ? h('span', { class: 'muted' }, t(x.note)) : false,
    on === undefined ? false : h('span', { class: `svc-state ${on ? 'on' : ''}` }, t(on ? 'svc.on' : x.notOn ?? 'svc.off')));
  }));
}

/** A key typed but not saved does not outlive its fields; `visible` names the page on screen, 'all' for the search. */
export function forgetTypedKeys(visible: string): void {
  if (visible === 'all') return;
  if (visible !== 'steam') Object.assign(steam, { key: '', replacing: false, error: '' });
  if (visible !== 'igdb') forgetTypedSecret();
}

/** `full`: the integrations tab itself is on screen. Nothing is asked of the core for a row that is not. */
export function integrationItems(s: AppState, full: boolean) {
  return services().flatMap(x => {
    const onPage = full && currentService() === x.id;
    return x.rows(s, onPage || !!ui.find, onPage).map(row => ({ ...row, tab: 'integrations' as const, service: x.id }));
  });
}
