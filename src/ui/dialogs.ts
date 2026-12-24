// Native <dialog>: focus trap and Esc come with it.
import { api, now, type GamePatch, type GameView, type Picked, type SessionView, type Status } from '../api.ts';
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { date, duration, t, time, tn } from '../i18n.ts';
import { errorText, go, goBack, openGame, run, titleOf, toast, ui } from '../store.ts';
import { button } from './bits.ts';
import { openCeremony } from './ceremony.ts';

export function open(title: string, ...body: Node[]): HTMLDialogElement {
  const opener = (document.activeElement as HTMLElement | null)?.dataset.k;
  const dialog = h('dialog', { 'aria-label': title }, h('h2', {}, title), ...body);
  dialog.addEventListener('close', () => {
    dialog.remove();
    // The opener may be gone (timer discarded, game added): then the big key.
    const find = (k: string) => document.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`);
    ((opener && find(opener)) || find('key') || find('first-add'))?.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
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
    t('clear.files'),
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
    go({ view: 'dashboard', back: [], first: 0, day: 0, query: '', filter: 'all' });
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
    [t('delGame.lost', { hours: duration(g.hours), sessions: tn('sessions', sessions.length) }), t('delete.site'), t('delGame.files')],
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

/** A picked file as a JPEG no larger than 600×900 and 150 KB, the site's `coverUrl` field. */
async function toJpeg(file: File): Promise<string> {
  const picture = await createImageBitmap(file);
  let scale = Math.min(1, 600 / picture.width, 900 / picture.height);
  const canvas = document.createElement('canvas');
  for (let quality = 0.86; ; quality > 0.5 ? (quality -= 0.12) : (scale *= 0.8)) {
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= 150 * 1024) return url;
  }
}

/** Link, file or nothing, with a 2:3 preview. `value()` is what to save. */
function coverField(initial: string): { el: HTMLElement; value: () => string } {
  let value = initial;
  const preview = h('div', { class: 'preview' });
  const note = h('p', { class: 'hint', role: 'status' });
  const link = h('input', { type: 'url', 'data-k': 'cover-url', autocomplete: 'off', spellcheck: 'false', maxlength: 2000, placeholder: 'https://', value: initial.startsWith('data:') ? '' : initial });
  const file = h('input', { type: 'file', accept: 'image/*', 'data-k': 'cover-input', hidden: true });
  const remove = button('cover-remove', t('cover.remove'), () => { link.value = ''; set(''); file.value = ''; }, { cls: 'ghost' });

  const set = (next: string) => {
    value = next;
    remove.disabled = !next;
    note.textContent = /^data:image\/(jpeg|png|webp);/.test(next) ? t('cover.fromFile') : '';
    preview.replaceChildren(h('span', {}, t('cover.none')));
    if (!next) return;
    const img = h('img', { src: next, alt: t('cover.preview') });
    img.addEventListener('error', () => {
      if (value !== next) return;
      img.remove();
      note.textContent = t('cover.broken');
    });
    preview.append(img);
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
    el: h('div', { class: 'cover-field' }, preview,
      h('div', {},
        h('label', { class: 'field' }, h('span', {}, t('cover.link')), link),
        h('div', { class: 'actions' }, button('cover-file', t('cover.file'), () => file.click(), { icon: icons.image }), remove),
        file, note)),
    value: () => value,
  };
}

export function addGameDialog(): void {
  let picked: Picked | null = null;
  const name = h('input', { type: 'text', 'data-k': 'add-name', maxlength: 200, autocomplete: 'off', autofocus: true });
  const viaSteam = h('input', { type: 'checkbox', 'data-k': 'add-via-steam', checked: true });
  const steamRow = h('label', { class: 'check', hidden: true }, viaSteam, h('span', {}, t('file.steam')));
  const fileName = h('p', { class: 'muted' }, t('add.fileOptional'));
  const error = h('p', { class: 'error', role: 'alert' });
  const picture = coverField('');
  const choose = button('add-file', t('add.file'), async () => {
    const next = await run(api.pickFile());
    if (!next) return;
    picked = next;
    fileName.textContent = next.launch.path;
    steamRow.hidden = !next.launch.steam;
    if (!name.value.trim()) name.value = next.suggestedTitle;
    name.focus();
  }, { icon: icons.file });
  const save = h('button', { type: 'submit', class: 'btn primary', 'data-k': 'add-save' }, t('add.save'));

  const submit = async (e: Event) => {
    e.preventDefault();
    const title = name.value.trim();
    if (!title) { error.textContent = t('add.needName'); name.focus(); return; }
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

  const dialog: HTMLDialogElement = open(t('add.title'),
    h('form', { onsubmit: submit, novalidate: true },
      h('div', { class: 'field' }, choose, fileName),
      h('label', { class: 'field' }, h('span', {}, t('add.name')), name),
      steamRow, picture.el, error,
      h('div', { class: 'actions end' }, button('add-cancel', t('add.cancel'), () => dialog.close()), save)));
}

export function editGameDialog(g: GameView): void {
  const name = h('input', { type: 'text', 'data-k': 'edit-name', maxlength: 200, autocomplete: 'off', value: g.title, autofocus: true });
  const rating = h('input', { type: 'number', 'data-k': 'edit-rating', min: 0, max: 10, step: 0.1, value: g.rating ?? '', placeholder: '—' });
  const picture = coverField(g.coverUrl);
  const error = h('p', { class: 'error', role: 'alert' });
  const save = h('button', { type: 'submit', class: 'btn primary', 'data-k': 'edit-save' }, t('edit.save'));

  const submit = async (e: Event) => {
    e.preventDefault();
    const title = name.value.trim();
    if (!title) { error.textContent = t('add.needName'); name.focus(); return; }
    // Only what was changed is sent, so the rest stays as the site has it.
    const patch: GamePatch = {};
    if (title !== g.title) patch.title = title;
    if (picture.value() !== g.coverUrl) patch.coverUrl = picture.value();
    const stars = Math.min(10, Math.max(0, Math.round(Number(rating.value) * 10) / 10));
    if (rating.validity.badInput) { error.textContent = t('edit.badRating'); rating.focus(); return; }
    if (stars !== (g.rating ?? 0)) patch.rating = stars;
    if (!Object.keys(patch).length) { dialog.close(); return; }
    save.disabled = true;
    try {
      await api.editGame(g.id, patch);
      dialog.close();
    } catch (err) {
      error.textContent = errorText(err);
      save.disabled = false;
    }
  };

  const dialog: HTMLDialogElement = open(t('edit.title'),
    h('form', { onsubmit: submit, novalidate: true },
      h('label', { class: 'field' }, h('span', {}, t('add.name')), name),
      picture.el,
      h('label', { class: 'field rating' }, h('span', {}, t('edit.rating')), rating),
      error,
      h('div', { class: 'actions end' }, button('edit-cancel', t('add.cancel'), () => dialog.close()), save)));
}
