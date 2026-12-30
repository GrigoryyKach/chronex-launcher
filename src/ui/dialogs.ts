// Native <dialog>: focus trap and Esc come with it.
import { api, now, type GameView, type Picked, type SessionView, type Status } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { date, duration, t, time, tn } from '../i18n.ts';
import { errorText, go, goBack, openGame, run, titleOf, toast, ui } from '../store.ts';
import { button, toggle } from './bits.ts';
import { openCeremony } from './ceremony.ts';

/** To a field that needs attention, the cursor after its text (number fields have no cursor to place). */
export function focusEnd(el: HTMLElement | null): void {
  el?.focus();
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|url|search)$/.test(el.type))) el.setSelectionRange(el.value.length, el.value.length);
}

export function open(title: string, ...body: Node[]): HTMLDialogElement {
  const opener = (document.activeElement as HTMLElement | null)?.dataset.k;
  const dialog = h('dialog', { 'aria-label': title }, h('h2', {}, title), ...body);
  dialog.addEventListener('close', () => {
    dialog.remove();
    // The opener may be gone (timer discarded, game added): then the big key.
    const find = (k: string) => document.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`);
    ((opener && find(opener)) || find('key') || find('first-add'))?.focus();
  });
  dialog.tabIndex = -1;
  document.body.append(dialog);
  dialog.showModal();
  // No field takes the cursor by itself: the window has the focus, Tab goes to its first control.
  if (!dialog.querySelector('[autofocus]')) dialog.focus({ preventScroll: true });
  return dialog;
}

/** Escape, and whatever calls the result, asks before throwing away what was typed. */
export function guard(dialog: HTMLDialogElement, changed: () => boolean): () => void {
  const leave = () => {
    if (!changed()) return dialog.close();
    const keep = button('leave-no', t('leave.no'), () => ask.close());
    keep.autofocus = true;
    const ask: HTMLDialogElement = open(t('leave.title'),
      h('div', { class: 'actions end' }, keep, button('leave-yes', t('leave.yes'), () => { ask.close(); dialog.close(); }, { cls: 'danger' })));
  };
  // Handling the key keeps the browser from closing the dialog itself.
  dialog.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); leave(); } });
  return leave;
}

export function confirmDiscard(): void {
  const dialog: HTMLDialogElement = open(t('discard.title'),
    h('p', {}, t('discard.text')),
    h('div', { class: 'actions end' },
      button('discard-no', t('discard.no'), () => dialog.close()),
      button('discard-yes', t('discard.yes'), () => { dialog.close(); void run(api.discardTimer()); }, { cls: 'danger' })));
}

/** Says what goes and what stays before the library is deleted from this computer. */
export function confirmClear(): void {
  const { games, sync } = ui.state!;
  const lines = [
    sync.account ? t('clear.drive') : '',
    ui.state!.platform !== 'android' && t('clear.files'),
    t('clear.snapshot'),
    sync.pending ? tn('clear.pending', sync.pending) : '',
  ].filter(Boolean);
  const cancel = button('clear-no', t('add.cancel'), () => dialog.close());
  cancel.autofocus = true;
  const yes = button('clear-yes', t('clear.yes'), async () => {
    yes.disabled = true;
    try {
      await api.clearLibrary();
    } catch (err) {
      dialog.close();
      toast(errorText(err), true);
      return;
    }
    dialog.close();
    go({ view: 'dashboard', back: [], first: 0, day: 0, query: '', filter: 'all', platforms: [], price: '', platinum: false });
    toast(t('clear.done'));
    document.querySelector<HTMLElement>('[data-k="first-add"]')?.focus();
  }, { cls: 'danger', icon: icons.trash });
  const dialog: HTMLDialogElement = open(t('clear.title'),
    h('p', {}, h('strong', {}, tn('clear.count', games.length))),
    h('ul', { class: 'consequences' }, ...lines.map(line => h('li', {}, line))),
    h('div', { class: 'actions end' }, cancel, yes));
}

/** A deletion: what goes, said plainly, with "Cancel" focused. */
export function confirmDelete(title: string, name: string, lines: string[], yes: string, remove: () => Promise<unknown>): void {
  const cancel = button('delete-no', t('add.cancel'), () => dialog.close());
  cancel.autofocus = true;
  const ok = button('delete-yes', yes, async () => {
    ok.disabled = true;
    try {
      await remove();
    } catch (err) {
      toast(errorText(err), true);
    }
    dialog.close();
  }, { cls: 'danger', icon: icons.trash });
  const dialog: HTMLDialogElement = open(title,
    h('p', {}, h('strong', {}, name)),
    h('ul', { class: 'consequences' }, ...lines.map(line => h('li', {}, line))),
    h('div', { class: 'actions end' }, cancel, ok));
}

export async function confirmDeleteGame(g: GameView): Promise<void> {
  const sessions = await run(api.gameSessions(g.id));
  if (!sessions) return;
  confirmDelete(t('delGame.title'), g.title,
    [t('delGame.lost', { hours: duration(g.hours), sessions: tn('sessions', sessions.length) }), t('delete.site'), ...(ui.state!.platform === 'android' ? [] : [t('delGame.files')])],
    t('delGame.yes'), async () => {
      await api.deleteGame(g.id);
      // Nowhere is left to go back to on this game's account.
      ui.back = ui.back.filter(o => !(o.view === 'game' && o.selected === g.id));
      if (ui.view === 'game' && ui.selected === g.id) goBack();
      else go({});
      toast(t('delGame.done', { title: g.title }));
    });
}

export function confirmDeleteSession(s: SessionView): void {
  const when = s.startedAt !== undefined && s.endedAt !== undefined ? `${date(s.day)}, ${time(s.startedAt)}–${time(s.endedAt)}` : date(s.day);
  confirmDelete(t('delSession.title'), titleOf(s.gameId),
    [`${when} · ${duration(s.hours)}`, t('delete.site')],
    t('delSession.yes'), () => api.deleteSession(s.id));
}

/**
 * A status pressed on the page or in the menu; it belongs to the current month. On a finished game that is
 * not being replayed, Playing and Done add a month that only the site can remove, so they are asked about.
 */
export function pickStatus(g: GameView, status: Status): void {
  // Done for the first time ever gets its ceremony; anything else is just sent.
  const first = status === 'DONE' && g.current !== 'DONE' && !g.doneCount && !g.finishedAt;
  const send = () => void (first ? finish(g) : run(api.setStatus(g.id, status)));
  if (!g.doneBefore || g.replaying || (status !== 'PLAYING' && status !== 'DONE')) {
    // With this game's timer running, Done or Dropped is sent again: it is what keeps the session
    // from turning the month back into Playing.
    if (g.current !== status || (ui.state!.timer?.gameId === g.id && (status === 'DONE' || status === 'DROPPED'))) send();
    return;
  }
  const start = status === 'PLAYING';
  const cancel = button('replay-no', t('add.cancel'), () => dialog.close());
  cancel.autofocus = true;
  const dialog: HTMLDialogElement = open(t(start ? 'replay.title' : 'again.title'),
    h('p', {}, h('strong', {}, g.title)),
    h('ul', { class: 'consequences' }, h('li', {}, t(start ? 'replay.text' : 'again.text'))),
    h('div', { class: 'actions end' }, cancel,
      button('replay-yes', t(start ? 'replay.yes' : 'again.yes'), () => { dialog.close(); send(); }, { cls: 'primary', icon: start ? icons.play : icons.check })));
}

/** Sends the first Done and, if it went through, celebrates it with the game as it was before. */
async function finish(g: GameView): Promise<void> {
  if (ui.finishing) return;
  ui.finishing = true;
  try {
    const timer = ui.state!.timer;
    const asked = api.gameSessions(g.id).catch(() => []);
    if (!(await run(api.setStatus(g.id, 'DONE').then(() => true)))) return;
    await openCeremony(g, await asked, timer, now());
  } finally {
    ui.finishing = false;
  }
}

/** `paint` as a JPEG data URL of at most `max` characters: less quality first, then fewer pixels. */
export function jpeg(paint: (ctx: CanvasRenderingContext2D, width: number, height: number) => void, width: number, height: number, max: number): string {
  const canvas = document.createElement('canvas');
  let scale = 1;
  for (let quality = 0.86; ; quality > 0.5 ? (quality -= 0.12) : (scale *= 0.8)) {
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    paint(canvas.getContext('2d')!, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= max) return url;
  }
}

/** A picked file as a JPEG no larger than 600×900 and 150 KB, the site's `coverUrl` field. */
async function toJpeg(file: File): Promise<string> {
  const picture = await createImageBitmap(file);
  const fit = Math.min(1, 600 / picture.width, 900 / picture.height);
  return jpeg((ctx, width, height) => ctx.drawImage(picture, 0, 0, width, height), picture.width * fit, picture.height * fit, 150 * 1024);
}

/**
 * A 2:3 tile that picks a picture file, with a field for a link. `value()` is what to save; `suggest` shows
 * the picture that will be there if nothing is chosen.
 */
export function coverField(initial: string): { el: HTMLElement; value: () => string; suggest: (url: string) => void } {
  let value = initial;
  let offered = '';
  const art = h('span', { class: 'cover-art' });
  const note = h('p', { class: 'cover-note', role: 'status' });
  const link = h('input', { type: 'url', 'data-k': 'cover-url', autocomplete: 'off', spellcheck: 'false', maxlength: 2000, value: initial.startsWith('data:') ? '' : initial });
  const file = h('input', { type: 'file', accept: 'image/*', 'data-k': 'cover-input', hidden: true });
  const tile = h('button', { type: 'button', class: 'cover-tile', 'data-k': 'cover-file', onclick: () => file.click() }, art);
  const remove = button('cover-remove', t('cover.remove'), () => { link.value = ''; file.value = ''; set(''); tile.focus(); }, { cls: 'square cover-remove', icon: icons.close, iconOnly: true });

  const set = (next: string) => {
    value = next;
    const shown = next || offered;
    remove.hidden = !next;
    note.textContent = '';
    link.placeholder = /^data:image\/(jpeg|png|webp);/.test(next) ? t('cover.fromFile') : 'https://';
    tile.setAttribute('aria-label', t(shown ? 'cover.change' : 'cover.add'));
    art.replaceChildren(icon(icons.image), h('span', {}, t('cover.add')));
    if (!shown) return;
    const img = h('img', { src: shown, alt: '' });
    img.addEventListener('error', () => {
      if ((value || offered) !== shown) return;
      img.remove();
      // a suggested picture that is not there leaves the tile empty, without a word
      if (!value) return;
      art.replaceChildren();
      note.textContent = t('cover.broken');
    });
    art.append(img);
  };
  link.addEventListener('input', () => set(link.value.trim()));
  file.addEventListener('change', async () => {
    const picked = file.files?.[0];
    if (!picked) return;
    try {
      set(await toJpeg(picked));
      link.value = '';
    } catch {
      note.textContent = t('cover.broken');
    }
  });
  set(initial);
  return {
    el: h('div', { class: 'cover-field' },
      h('div', { class: 'cover-slot' }, tile, remove, note),
      h('label', { class: 'field' }, h('span', {}, t('cover.link')), link),
      file),
    value: () => value,
    suggest: url => { offered = url; set(value); },
  };
}

/** `withFile`: the desktop's launch file; a phone launches nothing. */
export function addGameDialog(withFile = true): void {
  let picked: Picked | null = null;
  const name = h('input', { type: 'text', 'data-k': 'add-name', maxlength: 200, autocomplete: 'off', oninput: () => name.removeAttribute('aria-invalid') });
  const steamRow = toggle('add-via-steam', true, () => {}, t('file.steam'));
  const viaSteam = steamRow.querySelector('input')!;
  const error = h('p', { class: 'error', role: 'alert' });
  const picture = coverField('');
  const fileText = h('span', { class: 'file-text' });
  const choose = button('add-file', t('add.choose'), async () => {
    const next = await run(api.pickFile());
    if (!next) return;
    drawFile(next);
    if (!name.value.trim()) name.value = next.suggestedTitle;
    name.removeAttribute('aria-invalid');
    name.focus();
  });
  const unpick = button('add-file-remove', t('add.unpick'), () => { drawFile(null); choose.focus(); }, { cls: 'ghost square', icon: icons.close, iconOnly: true });
  const drawFile = (next: Picked | null) => {
    picked = next;
    const path = next?.launch.path ?? '';
    fileText.title = path;
    fileText.replaceChildren(...(path
      ? [h('strong', {}, path.split(/[\\/]/).pop()!), h('small', {}, path)]
      : [h('span', { class: 'muted' }, t('add.noFile'))]));
    choose.querySelector('span')!.textContent = t(path ? 'file.change' : 'add.choose');
    unpick.hidden = !path;
    steamRow.hidden = !next?.launch.steam;
    // A Steam game gets this cover by itself when none is chosen: shown before saving.
    const steam = next?.steamAppId ?? '';
    picture.suggest(/^\d+$/.test(steam) ? `https://cdn.akamai.steamstatic.com/steam/apps/${steam}/library_600x900.jpg` : '');
  };
  drawFile(null);
  const save = h('button', { type: 'submit', class: 'btn primary', 'data-k': 'add-save' }, t('add.save'));

  const submit = async (e: Event) => {
    e.preventDefault();
    const title = name.value.trim();
    if (!title) {
      error.textContent = t('add.needName');
      name.setAttribute('aria-invalid', 'true');
      focusEnd(name);
      return;
    }
    error.textContent = '';
    save.disabled = true;
    try {
      const id = await api.addGame(title, picked?.token, !!picked?.launch.steam && viaSteam.checked, picked?.steamAppId, picture.value() || undefined);
      dialog.close();
      openGame(id);
    } catch (err) {
      error.textContent = errorText(err);
      save.disabled = false;
    }
  };

  const cancel = button('add-cancel', t('add.cancel'), () => leave());
  const dialog: HTMLDialogElement = open(t('add.title'),
    h('form', { onsubmit: submit, novalidate: true },
      picture.el,
      h('div', { class: 'add-main' },
        h('label', { class: 'field add-title' }, h('span', {}, t('add.name')), name),
        withFile && h('div', { class: 'field', role: 'group', 'aria-label': t('file.title') },
          h('span', {}, t('file.title'), ' ', h('small', { class: 'muted' }, t('add.optional'))),
          h('div', { class: 'add-file' }, icon(icons.file), fileText, unpick, choose)),
        withFile && steamRow),
      h('div', { class: 'actions end' }, error, cancel, save)));
  dialog.classList.add('add-window');
  const leave = guard(dialog, () => !!(name.value.trim() || picked || picture.value()));
}
