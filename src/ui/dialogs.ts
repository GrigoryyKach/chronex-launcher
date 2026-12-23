// Native <dialog>: focus trap and Esc come with it.
import { api, type Picked } from '../api.ts';
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { t, type Key } from '../i18n.ts';
import { go, run } from '../store.ts';
import { button } from './bits.ts';

function open(title: string, ...body: Node[]): HTMLDialogElement {
  const opener = (document.activeElement as HTMLElement | null)?.dataset.k;
  const dialog = h('dialog', { 'aria-label': title }, h('h2', {}, title), ...body);
  dialog.addEventListener('close', () => {
    dialog.remove();
    // The opener may be gone (timer discarded, game added): then the big key.
    const find = (k: string) => document.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`);
    ((opener && find(opener)) || find('key'))?.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function confirmDiscard(): void {
  const dialog: HTMLDialogElement = open(t('discard.title'),
    h('p', {}, t('discard.text')),
    h('div', { class: 'actions end' },
      button('discard-no', t('discard.no'), () => dialog.close()),
      button('discard-yes', t('discard.yes'), () => { dialog.close(); void run(api.discardTimer()); }, { cls: 'danger' })));
}

export function addGameDialog(): void {
  let picked: Picked | null = null;
  const name = h('input', { type: 'text', 'data-k': 'add-name', maxlength: 200, autocomplete: 'off', autofocus: true });
  const viaSteam = h('input', { type: 'checkbox', 'data-k': 'add-via-steam', checked: true });
  const steamRow = h('label', { class: 'check', hidden: true }, viaSteam, h('span', {}, t('file.steam')));
  const fileName = h('p', { class: 'muted' }, t('add.fileOptional'));
  const error = h('p', { class: 'error', role: 'alert' });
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
      const id = await api.addGame(title, picked?.token, !!picked?.launch.steam && viaSteam.checked, picked?.steamAppId);
      dialog.close();
      go({ view: 'play', selected: id });
    } catch (err) {
      error.textContent = t(String(err) === 'duplicate' ? 'err.duplicate' : ('err.failed' as Key));
      save.disabled = false;
    }
  };

  const dialog: HTMLDialogElement = open(t('add.title'),
    h('form', { onsubmit: submit, novalidate: true },
      h('div', { class: 'field' }, choose, fileName),
      h('label', { class: 'field' }, h('span', {}, t('add.name')), name),
      steamRow, error,
      h('div', { class: 'actions end' }, button('add-cancel', t('add.cancel'), () => dialog.close()), save)));
}
