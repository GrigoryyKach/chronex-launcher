// The "Edit profile" window: nickname, avatar and banner, each picture framed before it is taken.
import { api, type AppState } from '../api.ts';
import { h } from '../dom.ts';
import { t, type Key } from '../i18n.ts';
import { icons } from '../icons.ts';
import { cleanName, cropRect, limitName } from '../profileRules.ts';
import { errorText, run, ui } from '../store.ts';
import { button } from './bits.ts';
import { guard, jpeg, open } from './dialogs.ts';
import { avatarFace, bannerFace } from './profile.ts';

type Kind = 'avatar' | 'banner';
/** The result: its size in pixels and the longest data URL it may be. */
const OUTPUT: Record<Kind, { w: number; h: number; max: number }> = {
  avatar: { w: 256, h: 256, max: 60 * 1024 },
  banner: { w: 1200, h: 300, max: 250 * 1024 },
};

/** Drag, the slider and the arrows choose what of the picture stays. Resolves to the JPEG, or null. */
function crop(picture: ImageBitmap, kind: Kind): Promise<string | null> {
  const out = OUTPUT[kind], aspect = out.w / out.h;
  let zoom = 1, cx = picture.width / 2, cy = picture.height / 2;
  const canvas = h('canvas', { class: 'crop-canvas', width: kind === 'avatar' ? 512 : out.w, height: kind === 'avatar' ? 512 : out.h, tabindex: '0', role: 'img', 'data-k': 'crop-frame', 'aria-label': t('crop.help') });
  const part = () => {
    const r = cropRect(picture.width, picture.height, aspect, zoom, cx, cy);
    [cx, cy] = [r.sx + r.sw / 2, r.sy + r.sh / 2]; // no run-up past an edge
    return r;
  };
  const paint = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const r = part();
    // What is see-through gets the panel's colour: a JPEG would make it black.
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--panel-hi');
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, r.sx, r.sy, r.sw, r.sh, 0, 0, width, height);
  };
  const draw = () => paint(canvas.getContext('2d')!, canvas.width, canvas.height);
  /** By pixels of the screen: the picture follows the finger. */
  const move = (dx: number, dy: number) => {
    const per = part().sw / (canvas.getBoundingClientRect().width || 1);
    cx -= dx * per;
    cy -= dy * per;
    draw();
  };
  let from: { x: number; y: number } | null = null;
  canvas.onpointerdown = e => { from = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => {
    if (!from) return;
    move(e.clientX - from.x, e.clientY - from.y);
    from = { x: e.clientX, y: e.clientY };
  };
  canvas.onpointerup = canvas.onpointercancel = () => { from = null; };
  canvas.onkeydown = e => {
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!by) return;
    e.preventDefault();
    const step = e.shiftKey ? 40 : 8;
    move(by[0] * step, by[1] * step);
  };
  const slider = h('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'data-k': 'crop-zoom', oninput: () => { zoom = Number(slider.value); draw(); } });
  return new Promise(done => {
    let result: string | null = null;
    const dialog: HTMLDialogElement = open(t('crop.title'),
      h('div', { class: `crop-stage crop-${kind}` }, canvas),
      h('label', { class: 'crop-zoom' }, h('span', {}, t('crop.zoom')), slider),
      h('p', { class: 'hint' }, t('crop.help')),
      h('div', { class: 'actions end' },
        button('crop-cancel', t('add.cancel'), () => dialog.close()),
        button('crop-apply', t('crop.apply'), () => { result = jpeg(paint, out.w, out.h, out.max); dialog.close(); }, { cls: 'primary', icon: icons.check })));
    dialog.classList.add('crop-window');
    // Escape closes this window alone: left to itself, the webview may close the one under it as well.
    guard(dialog, () => false);
    dialog.addEventListener('close', () => { picture.close(); done(result); });
    draw();
  });
}

export async function editProfile(): Promise<void> {
  const saved = await run(api.profileGet());
  if (!saved || document.querySelector('dialog.profile-edit')) return;
  const next = { name: ui.state!.profile.name, avatar: saved.avatar, banner: saved.banner };
  const before = { ...next };
  const error = h('p', { class: 'error', role: 'alert' });
  const preview = h('div', { class: 'pe-preview' });
  const name = h('input', {
    type: 'text', 'data-k': 'pe-name', autocomplete: 'off', spellcheck: 'false', value: next.name, placeholder: t('profile.player'),
    oninput: (e: InputEvent) => {
      if (!e.isComposing && limitName(name.value) !== name.value) name.value = limitName(name.value);
      next.name = cleanName(name.value);
      drawPreview();
    },
  });
  const drawPreview = () => preview.replaceChildren(bannerFace(next.banner, 'pe-banner'), avatarFace(next.avatar, next.name, 'pe-avatar'));

  const row = (kind: Kind) => {
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, 'data-k': `pe-${kind}-input` });
    const choose = button(`pe-${kind}-choose`, t('profile.choose'), () => file.click(), { icon: icons.image });
    const remove = button(`pe-${kind}-remove`, t('profile.remove'), () => { next[kind] = ''; draw(); choose.focus(); }, { cls: 'ghost', icon: icons.trash });
    const draw = () => {
      choose.querySelector('span:last-child')!.textContent = t(next[kind] ? 'profile.replace' : 'profile.choose');
      choose.setAttribute('aria-label', `${t(`profile.${kind}` as Key)}: ${choose.textContent}`);
      remove.setAttribute('aria-label', `${t(`profile.${kind}` as Key)}: ${t('profile.remove')}`);
      remove.hidden = !next[kind];
      drawPreview();
    };
    file.onchange = async () => {
      const picked = file.files?.[0];
      file.value = ''; // the same file may be chosen again
      if (!picked) return;
      error.textContent = '';
      try {
        // An animation gives its first frame; a photo is turned as its EXIF says.
        const taken = await crop(await createImageBitmap(picked, { imageOrientation: 'from-image' }), kind);
        if (taken) next[kind] = taken;
        draw();
      } catch {
        error.textContent = t('profile.bad');
      }
    };
    draw();
    return h('div', { class: 'pe-row' }, h('span', {}, t(`profile.${kind}` as Key)), h('div', { class: 'pe-keys' }, remove, choose), file);
  };

  const save = h('button', { type: 'submit', class: 'btn primary', 'data-k': 'pe-save' }, t('profile.save'));
  const submit = async (e: Event) => {
    e.preventDefault();
    save.disabled = true;
    try {
      await api.profileSave(cleanName(name.value), next.avatar, next.banner);
      dialog.close();
    } catch (err) {
      error.textContent = errorText(err);
      save.disabled = false;
    }
  };
  const form = h('form', { onsubmit: submit, novalidate: true },
    preview,
    h('label', { class: 'field' }, h('span', {}, t('profile.nick')), name),
    row('avatar'),
    row('banner'),
    h('p', { class: 'hint' }, t('profile.hint')),
    error,
    h('div', { class: 'actions end' }, button('pe-cancel', t('add.cancel'), () => leave()), save));
  const dialog: HTMLDialogElement = open(t('profile.edit'), form);
  dialog.classList.add('profile-edit');
  const leave = guard(dialog, () => next.name !== before.name || next.avatar !== before.avatar || next.banner !== before.banner);
}

let asking: { dialog: HTMLDialogElement; typed: () => boolean } | null = null;
let answered = false; // until the state says so too

/** "What should we call you?": once on a device, while there is no nickname. `may`: nothing else is going on. */
export function askName(s: AppState, may: boolean): void {
  if (!s.profile.ask) answered = false;
  // A name has arrived from another device.
  if (asking && s.profile.name && !asking.typed()) asking.dialog.close();
  if (!s.profile.ask || asking || answered || !may || document.querySelector('dialog')) return;
  const name = h('input', {
    type: 'text', 'data-k': 'name-input', autocomplete: 'off', spellcheck: 'false',
    oninput: (e: InputEvent) => {
      if (!e.isComposing && limitName(name.value) !== name.value) name.value = limitName(name.value);
      save.disabled = !cleanName(name.value);
    },
  });
  // On a phone the keyboard waits for a tap on the field.
  name.autofocus = !document.querySelector('.phone');
  const save = h('button', { type: 'submit', class: 'btn primary', 'data-k': 'name-save', disabled: true }, t('profile.save'));
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!cleanName(name.value)) return;
    save.disabled = true;
    try {
      await api.profileAnswer(cleanName(name.value));
      saved = true;
      dialog.close();
    } catch (err) {
      error.textContent = errorText(err);
      save.disabled = false;
    }
  };
  let saved = false;
  const error = h('p', { class: 'error', role: 'alert' });
  const dialog: HTMLDialogElement = open(t('name.title'), h('form', { onsubmit: submit, novalidate: true },
    h('p', {}, t('name.text')),
    h('label', { class: 'field' }, h('span', {}, t('profile.nick')), name),
    error,
    h('div', { class: 'actions end' }, button('name-later', t('update.later'), () => dialog.close()), save)));
  dialog.classList.add('name-window');
  asking = { dialog, typed: () => name.value !== '' };
  // "Later", Escape and Back are one answer: it does not come again.
  dialog.addEventListener('close', () => {
    asking = null;
    answered = true;
    if (!saved) void run(api.profileAnswer(null));
  });
}
