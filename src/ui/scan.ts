// Looking for games in the watched folders: the run, and the window with what was found.
import { api, type Found, type GameView, type Scan } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { t } from '../i18n.ts';
import { gameDir, plain, suggest } from '../scan.ts';
import { errorText, render, toast, ui } from '../store.ts';
import { button, cover, toggle } from './bits.ts';
import { open } from './dialogs.ts';

export let scanning = false;
/** The folders of the last search that were not there. */
export let missingFolders: string[] = [];

/** The title bar's button: it starts a search and, pressed again, stops it. */
export const scanPressed = () => void (scanning ? api.stopScan() : startScan());

export async function startScan(): Promise<void> {
  if (scanning) return;
  if (!ui.state!.settings.scanFolders.length) return noFolders();
  scanning = true;
  render();
  try {
    // A search left over from a window that was closed and opened again is stopped, not waited for.
    const result = await api.scan().catch(async e => {
      if (e !== 'busy') throw e;
      await api.stopScan();
      await new Promise(ok => setTimeout(ok, 300));
      return api.scan();
    });
    missingFolders = result.missing;
    whenFree(() => results(result));
  } catch (e) {
    if (e === 'no_folders') noFolders();
    else if (e !== 'stopped' && e !== 'busy') toast(errorText(e), true);
  } finally {
    scanning = false;
    render();
  }
}

/** A window that is open is not covered: the results wait for it to close. */
function whenFree(then: () => void): void {
  if (!document.querySelector('dialog[open]')) return then();
  document.addEventListener('close', () => setTimeout(() => whenFree(then)), { capture: true, once: true });
}

export async function addFolder(): Promise<boolean> {
  try {
    return await api.addScanFolder();
  } catch (e) {
    toast(errorText(e), true);
    return false;
  }
}

function noFolders(): void {
  const dialog: HTMLDialogElement = open(t('scan.title'),
    h('p', {}, t('scan.why')),
    h('div', { class: 'actions end' },
      button('scan-later', t('add.cancel'), () => dialog.close()),
      button('scan-choose', t('scan.choose'), async () => {
        if (!(await addFolder())) return;
        dialog.close();
        void startScan();
      }, { cls: 'primary', icon: icons.folder })));
}

const fileOf = (g: GameView) => g.launch?.name ?? '';

interface Row { item: Found; el: HTMLElement; done: boolean }
const STEP = 60;

function results(scan: Scan): void {
  if (!scan.found.length) {
    return toast(scan.missing.length ? `${t('scan.nothing')} ${t('scan.missing', { list: scan.missing.join(', ') })}` : t('scan.nothing'));
  }
  let limit = STEP, extras = false, query = '';
  const rows: Row[] = scan.found.map(item => ({ item, done: false, el: h('li', { 'data-k': `scan-${item.token}` }) }));
  const count = h('p', { role: 'status' });
  const list = h('div', { class: 'scan-list' });

  // The one list of suggestions: outside the scroller, which would cut it off.
  const popup = h('ul', { class: 'scan-popup', role: 'listbox', id: 'scan-popup', hidden: true });
  let options: GameView[] = [], at = 0, field: HTMLInputElement | null = null, choose: (g: GameView) => void = () => {};
  const closePopup = () => {
    popup.hidden = true;
    field?.setAttribute('aria-expanded', 'false');
    field = null;
  };
  const mark = () => {
    [...popup.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === at)));
    field?.setAttribute('aria-activedescendant', `scan-opt-${at}`);
  };
  const openPopup = (input: HTMLInputElement, pick: (g: GameView) => void) => {
    field = input;
    choose = pick;
    options = suggest(ui.state!.games, input.value);
    at = 0;
    if (!options.length) return closePopup();
    popup.replaceChildren(...options.map((g, i) => h('li', {
      role: 'option', id: `scan-opt-${i}`, 'data-k': `scan-opt-${g.id}`,
      // Before the field loses the focus.
      onmousedown: (e: Event) => e.preventDefault(), onclick: () => choose(g),
    }, cover(g), h('span', { class: 'text' }, h('span', { class: 'name' }, g.title), g.launch && h('span', { class: 'muted' }, t('scan.replaces', { file: fileOf(g) }))))));
    popup.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    const r = input.getBoundingClientRect(), height = popup.offsetHeight;
    popup.style.left = `${r.left}px`;
    popup.style.width = `${r.width}px`;
    popup.style.top = `${r.bottom + 4 + height <= innerHeight ? r.bottom + 4 : r.top - 4 - height}px`;
    mark();
  };

  const finish = (row: Row, message: string) => {
    const top = row.el.getBoundingClientRect().top;
    row.done = true;
    // The rest of the game's folder is not offered any more.
    const dir = gameDir(row.item);
    if (dir !== null) for (const other of rows) if (other !== row && !other.done && gameDir(other.item) === dir) other.item.extra = true;
    fill(row, message);
    draw();
    // The row that was acted on stays where it was.
    list.scrollTop += row.el.getBoundingClientRect().top - top;
    row.el.querySelector<HTMLElement>('.scan-done')?.focus({ preventScroll: true });
  };

  const fill = (row: Row, done?: string) => {
    const { item } = row;
    const k = item.token;
    const head = h('div', { class: 'scan-file' },
      h('strong', { title: item.launch.path }, item.launch.name),
      h('span', { class: 'muted', title: item.launch.path }, item.folder || item.launch.path));
    if (done !== undefined) {
      row.el.replaceChildren(head, h('p', { class: 'scan-done', tabindex: '-1' }, icon(icons.check), h('span', {}, done)));
      return;
    }
    const error = h('p', { class: 'error', role: 'alert' });
    const extra = h('div', { class: 'scan-extra' });
    const act = async (work: () => Promise<unknown>, message: string) => {
      closePopup();
      error.textContent = '';
      try {
        await work();
        finish(row, message);
      } catch (e) {
        error.textContent = errorText(e);
      }
    };
    const bind = (g: GameView) => void act(() => api.bindFile(g.id, k, item.launch.steam), t('scan.bound', { title: g.title }));
    const input = h('input', {
      type: 'text', 'data-k': `scan-link-${k}`, role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'scan-popup', 'aria-autocomplete': 'list',
      'aria-label': `${t('scan.link')}: ${item.launch.name}`, placeholder: t('scan.link'), autocomplete: 'off', spellcheck: 'false',
      oninput: () => openPopup(input, bind), onblur: closePopup,
      onkeydown: (e: KeyboardEvent) => {
        if (popup.hidden || field !== input) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') at = (at + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
        else if (e.key === 'Enter') bind(options[at]);
        // Handled here, the key does not close the window as well.
        else if (e.key === 'Escape') closePopup();
        else return;
        e.preventDefault();
        mark();
      },
    });
    const like = ui.state!.games.find(g => plain(g.title) === plain(item.suggestedTitle));
    const fresh = () => {
      const name = h('input', { type: 'text', 'data-k': `scan-title-${k}`, maxlength: 200, autocomplete: 'off', 'aria-label': t('add.name') });
      name.value = item.suggestedTitle;
      const add = () => {
        const title = name.value.trim();
        if (!title) { error.textContent = t('add.needName'); return; }
        const taken = ui.state!.games.find(g => g.title.toLocaleLowerCase() === title.toLocaleLowerCase());
        if (taken) {
          error.textContent = t('err.duplicate');
          extra.querySelector('.scan-taken')?.remove();
          extra.append(button(`scan-bindit-${k}`, t('scan.bindIt'), () => bind(taken), { cls: 'scan-taken' }));
          return;
        }
        void act(() => api.addGame(title, k, item.launch.steam, item.steamAppId, undefined), t('scan.added', { title }));
      };
      name.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
      extra.replaceChildren(name, button(`scan-add-go-${k}`, t('add.save'), add, { cls: 'primary' }));
      name.focus();
    };
    // A game of this name that has no file is the likely answer: it leads the row. Replacing a file stays quiet.
    const best = !!like && !like.launch;
    const label = like ? t('scan.bindTo', { title: like.title }) : '';
    const offer = like ? button(`scan-suggest-${k}`, label, () => bind(like), { cls: best ? 'primary' : 'ghost', icon: icons.check }) : false;
    if (offer) offer.title = label;
    const more = h('div', { class: 'scan-more' }, offer, like?.launch ? h('span', { class: 'muted' }, t('scan.replaces', { file: fileOf(like) })) : false);
    const ways = h('div', { class: 'scan-act' }, input, button(`scan-new-${k}`, t('scan.new'), fresh, { icon: icons.plus }));
    row.el.replaceChildren(head, ...(best ? [more, ways] : [ways, more]), extra, error);
  };

  const built = new Set<Row>();
  const draw = () => {
    closePopup();
    const q = query.trim().toLocaleLowerCase();
    const chosen = rows.filter(r => (r.done || extras || !r.item.extra)
      && (!q || [r.item.launch.name, r.item.launch.path, r.item.group, r.item.suggestedTitle].some(x => x.toLocaleLowerCase().includes(q))));
    count.textContent = t('scan.count', { n: chosen.length });
    const nodes: HTMLElement[] = [];
    let group: string | null = null, ul: HTMLElement | null = null;
    for (const row of chosen.slice(0, limit)) {
      // A row is built once and moved after that, so what was typed in it stays.
      if (!built.has(row)) { built.add(row); fill(row); }
      if (row.item.group !== group) {
        group = row.item.group;
        ul = h('ul', {});
        nodes.push(h('section', {}, h('h3', {}, group), ul));
      }
      ul!.append(row.el);
    }
    const tools = rows.filter(r => !r.done && r.item.extra).length;
    switchRow.hidden = !tools;
    switchRow.querySelector('span')!.textContent = t('scan.extras', { n: tools });
    const top = list.scrollTop;
    list.replaceChildren(...(nodes.length ? nodes : [h('p', { class: 'hint' }, !q && tools ? t('scan.onlyTools', { n: tools }) : t('lib.none'))]));
    list.scrollTop = top;
  };
  list.addEventListener('scroll', () => {
    closePopup();
    if (limit < rows.length && list.scrollTop + list.clientHeight > list.scrollHeight - 400) { limit += STEP; draw(); }
  });

  const switchRow = toggle('scan-extras', false, on => { extras = on; limit = STEP; list.scrollTop = 0; draw(); }, '');
  const find = h('input', {
    type: 'search', 'data-k': 'scan-find', autocomplete: 'off', spellcheck: 'false', placeholder: t('steam.find'), 'aria-label': t('scan.find'),
    oninput: () => { query = find.value; limit = STEP; list.scrollTop = 0; draw(); },
  });
  const dialog: HTMLDialogElement = open(t('scan.title'),
    h('div', { class: 'scan-head' },
      count,
      h('label', { class: 'search' }, icon(icons.search), find),
      switchRow),
    scan.missing.length ? h('p', { class: 'scan-missing' }, icon(icons.alert), h('span', {}, t('scan.missing', { list: scan.missing.join(', ') }))) : h('span', {}),
    list,
    h('div', { class: 'actions end' }, button('scan-close', t('win.close'), () => dialog.close())),
    popup);
  dialog.classList.add('scan-window');
  draw();
}
