// Time to beat, from IGDB: the block on a game's page, the choice by hand, and the keys in "Integrations".
import { api, type AppState, type BeatFound, type GameView, type IgdbAccount } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { hoursShort, t, type Key } from '../i18n.ts';
import { errorText, go, run, ui } from '../store.ts';
import { button } from './bits.ts';
import { open } from './dialogs.ts';

const redraw = () => go({});
const focusOn = (k: string) => document.querySelector<HTMLElement>(`[data-k="${k}"]`)?.focus({ preventScroll: true });
const MARKS = [['main', 'beat.main'], ['extra', 'beat.extra'], ['full', 'beat.full']] as const;
const value = (n: number | undefined) => (n ? hoursShort(n) : '—');

const finding = new Set<string>();
async function find(gameId: string): Promise<void> {
  finding.add(gameId);
  redraw();
  await run(api.beatFind(gameId));
  finding.delete(gameId);
  redraw();
  focusOn('beat-find');
}

/** How far the played hours are on the way to the marks; past the last one the bar is simply full. */
function scale(g: GameView): HTMLElement | false {
  const top = Math.max(0, ...MARKS.map(([k]) => g.beat?.[k] ?? 0));
  if (!top) return false;
  const percent = (n: number) => `${Math.min(100, (n / top) * 100)}%`;
  return h('div', { class: 'beat-scale', role: 'img', 'aria-label': t('beat.played', { hours: hoursShort(g.hours), of: hoursShort(top) }) },
    h('span', { class: 'beat-fill', style: `width:${percent(g.hours)}` }),
    ...MARKS.filter(([k]) => g.beat![k] && g.beat![k]! < top).map(([k]) => h('span', { class: 'beat-tick', 'data-k': `tick-${k}`, style: `left:${percent(g.beat![k]!)}` })));
}

function toKeys(): void {
  go({ view: 'settings', tab: 'integrations', service: 'igdb', find: '' });
  focusOn('igdb-id');
}

export function beatBlock(g: GameView): HTMLElement {
  const { ready, busy } = ui.state!.beat;
  const beat = g.beat;
  const looking = finding.has(g.id) || (beat === undefined && busy);
  const choose = (label: Key) => button('beat-choose', t(label), () => chooseBeat(g), { cls: 'link' });
  const again = (label: Key) => button('beat-find', t(label), () => void find(g.id), { cls: 'link', disabled: looking });
  const body = beat
    ? [
      h('dl', { class: 'beat-values' }, ...MARKS.map(([k, label]) => h('div', { 'data-k': `beat-${k}` }, h('dt', {}, t(label)), h('dd', { class: beat[k] ? 'num' : 'muted' }, value(beat[k]))))),
      scale(g),
      button('beat-source', `IGDB: ${beat.name}${beat.year ? `, ${beat.year}` : ''}`, () => void run(api.openIgdb(g.id)), { cls: 'link beat-source', icon: icons.external }),
      looking && h('p', { class: 'hint', role: 'status' }, t('beat.looking')),
      ready && h('div', { class: 'file-actions' }, again('beat.again'), choose('beat.other')),
    ]
    : looking ? [h('p', { class: 'hint', role: 'status' }, t('beat.looking'))]
      : !ready ? [h('p', { class: 'hint' }, t('beat.noKeys'), ' ', button('beat-setup', t('beat.setup'), toKeys, { cls: 'link' }))]
        : [h('p', { class: 'hint', role: 'status' }, t(beat === null ? 'beat.none' : 'beat.notYet')),
          h('div', { class: 'file-actions' }, again(beat === null ? 'beat.again' : 'beat.find'), choose('beat.manual'))];
  return h('section', { class: 'beat', 'data-k': `beat-${g.id}` }, h('h2', {}, t('beat.title')), ...body);
}

/** The choice by hand: searches as one types, and on Enter. */
function chooseBeat(g: GameView): void {
  let asked = 0, timer = 0;
  const box = h('div', { class: 'beat-found', 'aria-live': 'polite' });
  const show = (...nodes: Node[]) => box.replaceChildren(...nodes);
  const say = (text: string, cls = 'hint') => show(h('p', { class: cls }, text));
  const choose = async (igdbId: number | null) => {
    try {
      await api.beatChoose(g.id, igdbId);
      dialog.close();
    } catch (e) {
      say(errorText(e), 'error');
    }
  };
  const search = async (query: string) => {
    clearTimeout(timer);
    const n = ++asked;
    if (!query.trim()) return show();
    say(t('beat.looking'));
    let found: BeatFound[];
    try {
      found = await api.beatSearch(query.trim());
    } catch (e) {
      if (n === asked) say(errorText(e), 'error');
      return;
    }
    if (n !== asked) return;
    if (!found.length) return say(t('lib.none'));
    show(h('ul', {}, ...found.map(f => h('li', { 'data-k': `found-${f.igdbId}` },
      h('button', { type: 'button', class: 'btn beat-pick', 'data-k': `beat-pick-${f.igdbId}`, onclick: () => void choose(f.igdbId) },
        h('span', {}, f.name, f.year ? h('span', { class: 'muted' }, ` ${f.year}`) : false),
        h('span', { class: 'muted num' }, MARKS.map(([k]) => value(f[k])).join(' · ')))))));
  };
  const input = h('input', {
    type: 'search', 'data-k': 'beat-query', autocomplete: 'off', spellcheck: 'false', 'aria-label': t('beat.query'),
    oninput: () => { clearTimeout(timer); timer = window.setTimeout(() => void search(input.value), 500); },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); void search(input.value); } },
  });
  input.value = g.title;
  input.autofocus = true;
  const dialog: HTMLDialogElement = open(t('beat.chooseTitle'),
    h('label', { class: 'search' }, icon(icons.search), input),
    h('p', { class: 'hint beat-legend' }, t('beat.legend')),
    box,
    h('div', { class: 'actions end' },
      ...(g.beat ? [button('beat-remove', t('beat.remove'), () => void choose(null), { cls: 'danger', icon: icons.trash })] : []),
      button('beat-cancel', t('add.cancel'), () => dialog.close())));
  dialog.addEventListener('close', () => { asked++; clearTimeout(timer); });
  void search(g.title);
}

// The keys. The secret is typed here and never comes back.
const keys = { id: null as string | null, secret: '', replacing: false, saving: false, error: '' };
let account: IgdbAccount | 'asking' | undefined;
function savedAccount(): IgdbAccount {
  if (account === undefined) {
    account = 'asking';
    void api.igdbAccount().catch(() => ({ clientId: '', hasSecret: false })).then(a => { account = a; redraw(); });
  }
  return typeof account === 'object' ? account : { clientId: '', hasSecret: false };
}

export function forgetTypedSecret(): void {
  Object.assign(keys, { secret: '', replacing: false, error: '' });
}

async function save(clientId: string): Promise<void> {
  if (keys.saving) return;
  keys.saving = true;
  keys.error = '';
  redraw();
  try {
    await api.igdbSave(clientId.trim(), keys.secret.trim() || undefined);
    Object.assign(keys, { id: null, secret: '', replacing: false });
    account = undefined;
  } catch (e) {
    keys.error = String(e);
  }
  keys.saving = false;
  redraw();
  focusOn(keys.error ? 'igdb-save' : 'igdb-forget');
}

async function forget(): Promise<void> {
  await run(api.igdbForget());
  Object.assign(keys, { id: null, secret: '', replacing: false, error: '' });
  account = undefined;
  redraw();
  focusOn('igdb-id');
}

export function beatSettings(s: AppState): Node[] {
  const saved = savedAccount();
  const id = keys.id ?? saved.clientId;
  const keep = saved.hasSecret && !keys.replacing;
  const onEnter = (e: KeyboardEvent) => { if (e.key === 'Enter') void save(id); };
  const field = (k: string, label: string, type: string, current: string, set: (v: string) => void) => {
    const input = h('input', { type, 'data-k': k, autocomplete: 'off', spellcheck: 'false', disabled: keys.saving, onkeydown: onEnter, oninput: (e: Event) => { set((e.target as HTMLInputElement).value); redraw(); } });
    input.value = current; // a property, not an attribute: a typed secret is not written into the page
    return h('label', { class: 'field' }, h('span', {}, label), input);
  };
  const { busy, done, total, error } = s.beat;
  const steps = [
    h('ol', { class: 'steps' }, h('li', {}, t('igdb.step1')), h('li', {}, t('igdb.step2')), h('li', {}, t('igdb.step3'))),
    button('igdb-help', t('igdb.open'), () => void run(api.openIgdbHelp()), { cls: 'link', icon: icons.external }),
  ];
  const form = h('div', { class: 'igdb-keys' },
    h('div', { class: 'steam-fields' },
    field('igdb-id', 'Client ID', 'text', id, v => { keys.id = v; }),
    keep
      ? h('div', { class: 'field' }, h('span', {}, 'Client Secret'), h('div', { class: 'saved-key' }, icon(icons.key), h('span', { class: 'dots', 'aria-hidden': 'true' }, '••••••••'), h('span', {}, t('steam.keySaved')),
        button('igdb-replace', t('steam.replace'), () => { keys.replacing = true; redraw(); focusOn('igdb-secret'); })))
      : field('igdb-secret', 'Client Secret', 'password', keys.secret, v => { keys.secret = v; })),
    h('p', { class: 'muted' }, t('igdb.privacy')),
    ...(keys.error ? [h('p', { class: 'error', role: 'alert' }, errorText(keys.error))] : []),
    h('div', { class: 'actions' },
      button('igdb-save', t(keys.saving ? 'igdb.saving' : 'igdb.save'), () => void save(id), { cls: s.beat.ready ? '' : 'primary', icon: icons.check, disabled: keys.saving || !id.trim() || (!keep && !keys.secret.trim()) }),
      (saved.hasSecret || !!saved.clientId) && button('igdb-forget', t('igdb.forget'), () => void forget(), { cls: 'ghost', icon: icons.trash, disabled: keys.saving })),
    // With the keys saved the steps are out of the way.
    saved.hasSecret && h('details', { class: 'how', 'data-keep': `how-${s.settings.language}` }, h('summary', { 'data-k': 'igdb-how' }, t('igdb.how')), ...steps));
  return [
    h('p', {}, t('igdb.about')),
    h('div', { class: 'igdb' }, form, !saved.hasSecret && h('div', { class: 'igdb-how' }, h('h3', {}, t('igdb.how')), ...steps)),
    ...(s.beat.ready ? [h('div', { class: 'igdb-state' },
      h('p', {}, t('igdb.have', { n: s.games.filter(g => g.beat).length, total: s.games.length })),
      h('progress', { max: String((busy ? total : s.games.length) || 1), value: String(busy ? done : s.games.filter(g => g.beat).length), 'aria-label': busy ? t('igdb.progress', { done, total }) : t('igdb.have', { n: s.games.filter(g => g.beat).length, total: s.games.length }) }),
      busy
        ? h('div', { class: 'beat-progress' },
          h('p', { role: 'status' }, t('igdb.progress', { done, total })),
          button('beat-stop', t('igdb.stop'), () => void run(api.beatStop()), { icon: icons.square }))
        : h('div', { class: 'actions' }, button('beat-all', t('igdb.findAll'), () => void run(api.beatFindAll()), { icon: icons.search, disabled: s.games.every(g => g.beat) })),
      !!error && !busy && h('p', { class: 'error' }, errorText(error)))] : []),
  ];
}
