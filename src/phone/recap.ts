// Year in Review on the phone: the window's scenes, recomposed for a tall screen (recap.css), shown as a
// story. A tap on the right goes on, on the left goes back, a swipe does the same, holding pauses.
import '../recap.css';
import './recap.css';
import { api, type Recap, type RecapYear } from '../api.ts';
import { h } from '../dom.ts';
import { duration, t } from '../i18n.ts';
import { icons } from '../icons.ts';
import { screens, type Screen } from '../recap.ts';
import { prepare, voices, type Sound } from '../sound.ts';
import { cached, errorText, gameOf, run, toast } from '../store.ts';
import { button, select, soundButton } from '../ui/bits.ts';
import { open } from '../ui/dialogs.ts';
import { animate, burst, calm, fontsReady, spread } from '../ui/fx.ts';
import { drawCard } from '../ui/recapCard.ts';
import { fitScene, plural, SCENES, type Stage } from '../ui/recapScenes.ts';
import { p } from './i18n.ts';
import { phoneIcons } from './icons.ts';

const SOUNDS: Sound[] = ['recap', 'turn', 'figure', 'rank', 'wrap'];
const LASTS = 7000; // a screen's time; the last one stays
const LONGER: Partial<Record<Screen, number>> = { platformMonths: 11000 }; // twelve cells to read
const HOLD = 250;

/** The card on the first screen; with no year to show, none. */
export function recapBand(): HTMLElement | false {
  const years = cached<RecapYear[]>('recap-years', api.recapYears);
  if (!Array.isArray(years) || !years.length) return false;
  const last = years[0];
  const facts = [last.hours > 0 && duration(last.hours), last.games > 0 && plural('recap.games', last.games)].filter(Boolean).join(' · ');
  return h('section', { class: 'ph-recap-band', 'aria-label': t('recap.title') },
    h('div', { class: 'ph-recap-words' }, h('h2', {}, t('recap.title')), h('span', { class: 'ph-recap-year num' }, last.year), h('p', { class: 'num' }, facts)),
    h('div', { class: 'actions' },
      button('recap-open', t('recap.watch'), () => void openRecap(false), { cls: 'primary big', icon: icons.play }),
      years.length > 1 && button('recap-other', t('recap.other'), () => void openRecap(true), { cls: 'ghost big' })));
}

async function openRecap(choose: boolean): Promise<void> {
  const years = await run(api.recapYears());
  if (!years?.length || document.querySelector('dialog')) return;
  if (!choose || years.length === 1) return void show(years, years[0].year);
  const picker: HTMLDialogElement = open(t('recap.pick'),
    h('div', { class: 'recap-years' }, ...years.map(y => h('button', {
      type: 'button', class: 'recap-year', 'data-k': `recap-year-${y.year}`,
      onclick: () => { picker.close(); void show(years, y.year); },
    }, h('strong', { class: 'num' }, String(y.year)), y.hours > 0 && h('span', { class: 'num' }, duration(y.hours)), h('span', {}, plural('recap.games', y.games))))),
    h('div', { class: 'sheet-foot' }, button('recap-cancel', t('add.cancel'), () => picker.close(), { cls: 'big' })));
  picker.classList.add('sheet');
}

interface PhoneStage extends Stage { share(): Promise<void> }

/** The last screen: the card itself, the same as on a computer, then what to do with it. */
function outro(st: PhoneStage): Node[] {
  const head = h('h2', { class: 'rc-wrap' }, t('recap.wrap'));
  const status = h('div', { class: 'rc-status', role: 'status' });
  const say = (text: string, cls = '') => status.replaceChildren(h('p', { class: cls }, text));
  const act = (k: string, label: string, glyph: string, cls: string, work: () => Promise<void>, failed: string) => {
    const el: HTMLButtonElement = button(k, label, async () => {
      el.disabled = true;
      status.replaceChildren();
      try { await work(); } catch { say(failed, 'error'); }
      el.disabled = false;
    }, { cls, icon: glyph });
    return el;
  };
  const played = st.r.sessions > 0;
  const actions = h('div', { class: 'ph-outro-actions' },
    played && act('rc-share', p('share'), phoneIcons.share, 'primary big', () => st.share(), p('shareFailed')),
    played && act('rc-save', p('savePicture'), icons.download, 'big', async () => say(p('saved', { file: await st.save() })), t('recap.saveFailed')),
    button('rc-done', t('recap.done'), () => st.done(), { cls: `big ${played ? 'ghost' : 'primary'}` }));
  st.play('wrap', 100);
  const sparks = h('div', { class: 'rc-sparks', 'aria-hidden': 'true' });
  if (!calm()) {
    burst(sparks, 300, spread(20, 120, 420));
    animate(head, [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 150, easing: 'cubic-bezier(0.3, 1.4, 0.5, 1)' });
  }
  if (!played) return [sparks, head, h('p', { class: 'rc-text' }, t('recap.thanks')), actions, status];
  const holder = h('div', { class: 'ph-story', role: 'img', 'aria-label': t('recap.preview') });
  void st.card().then(canvas => {
    if (!canvas) return holder.remove();
    holder.append(canvas);
    if (!calm()) animate(canvas, [{ opacity: 0, transform: 'translateY(60px) scale(0.85) rotate(-5deg)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 150, easing: 'cubic-bezier(0.3, 1.3, 0.5, 1)' });
  });
  return [sparks, head, holder, actions, status];
}

function background(): HTMLElement {
  const blobs = h('div', { class: 'rc-blobs' }, ...[1, 2, 3, 4].map(i => h('div', { class: `rc-blob b${i}` }, h('i'))));
  const dust = h('div', { class: 'rc-dust' }, ...Array.from({ length: 10 }, (_, i) => {
    const dot = h('i');
    dot.style.left = `${(i * 37.7) % 100}%`;
    dot.style.top = `${(i * 61.3) % 100}%`;
    dot.style.animationDelay = `-${(i * 7) % 23}s`;
    dot.style.animationDuration = `${18 + (i % 7) * 3}s`;
    return dot;
  }));
  return h('div', { class: 'rc-bg', 'aria-hidden': 'true' }, blobs, dust);
}

async function show(years: RecapYear[], year: number): Promise<void> {
  let recap: Recap | undefined;
  let list: Screen[] = [];
  let at = 0;
  let sfx = voices();
  let asked = 0; // the last year asked for wins
  let card: Promise<HTMLCanvasElement | null> | null = null;
  let clock: Animation | undefined; // fills the current segment; its end turns the page
  let held = false;
  const bars = h('div', { class: 'rc-steps', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'rc-stage', 'aria-live': 'polite' });
  const counter = h('span', { class: 'sr', role: 'status' });
  const picker = years.length > 1 && select({ 'data-k': 'rc-year', 'aria-label': t('recap.year'), onchange: (e: Event) => void load(Number((e.target as HTMLSelectElement).value)), onfocus: () => pause(true), onblur: () => pause(false) },
    ...years.map(y => h('option', { value: y.year, selected: y.year === year }, y.year)));
  const top = h('div', { class: 'rc-top' }, bars,
    h('div', { class: 'ph-rc-tools' }, picker || h('span', {}), h('span', { class: 'ph-rc-gap' }), soundButton('rc-sound', 'ghost square'),
      button('rc-close', t('notice.close'), () => dialog.close(), { cls: 'ghost square', icon: icons.close, iconOnly: true })));
  // For a screen reader and a keyboard: the zones of the screen have no names.
  const keys = h('div', { class: 'ph-rc-keys' }, button('rc-back', t('recap.back'), () => step(-1)), button('rc-next', t('recap.next'), () => step(1)));
  const dialog = h('dialog', { class: 'recap ph-recap', tabindex: '-1' }, background(), top, stage, keys, counter);

  const game = (id: string) => ({ title: gameOf(id)?.title ?? t('recap.unknown'), coverUrl: gameOf(id)?.coverUrl ?? '' });
  const drawn = () => (card ??= drawCard(recap!, game).catch(() => null));
  const png = async () => {
    const canvas = await drawn();
    if (!canvas) throw new Error('no card');
    return canvas.toDataURL('image/png').split(',')[1];
  };

  function pause(on: boolean): void {
    held = on;
    dialog.classList.toggle('rc-paused', on || document.hidden);
    for (const a of dialog.getAnimations({ subtree: true })) if (a.playState !== 'finished') { if (on || document.hidden) a.pause(); else a.play(); }
    if (on) sfx.fade();
  }

  function paint(): void {
    const id = list[at];
    const r = recap!;
    sfx.fade();
    const own = sfx = voices();
    const queue: [Sound, number, number][] = [];
    const st: PhoneStage = {
      r, game, card: drawn,
      play: (name, ms = 0, rate = 1) => void queue.push([name, ms, rate]),
      save: async () => api.saveRecap(r.year, await png()),
      share: async () => api.shareRecap(r.year, await png()),
      reveal: () => {},
      done: () => dialog.close(),
    };
    const old = stage.firstElementChild;
    old?.remove();
    const scene = h('section', { class: `rc-scene rc-on-${id}` }, ...(id === 'outro' ? outro(st) : SCENES[id](st)));
    const hint = scene.querySelector('.rc-hint');
    if (hint) hint.textContent = p('recapStart');
    stage.append(scene);
    fitScene(scene);
    animate(scene, [{ opacity: 0 }, { opacity: 1 }], { duration: calm() ? 300 : 200 });
    dialog.dataset.scene = id;

    bars.querySelectorAll<HTMLElement>('i').forEach((fill, i) => {
      for (const a of fill.getAnimations()) a.cancel();
      fill.style.transform = `scaleX(${i < at || (i === at && (calm() || id === 'outro')) ? 1 : 0})`;
    });
    counter.textContent = t('recap.step', { i: at + 1, n: list.length });
    // With reduced motion the pages wait to be turned.
    clock = undefined;
    if (!calm() && id !== 'outro') {
      const mine = clock = animate(bars.children[at].firstElementChild!, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: LONGER[id] ?? LASTS });
      mine.finished.then(() => { if (clock === mine && dialog.open) step(1); }, () => {});
    }
    if (document.hidden || held) pause(held);

    void prepare(...SOUNDS).then(() => {
      if (sfx !== own || !dialog.open) return;
      if (old) own.play('turn');
      for (const [name, ms, rate] of queue) own.play(name, { at: ms / 1000, rate });
    });
  }

  function step(by: number): void {
    const to = Math.max(0, Math.min(list.length - 1, at + by));
    if (to === at || !recap) return;
    at = to;
    paint();
  }

  async function load(y: number): Promise<void> {
    const mine = ++asked;
    let answer: Recap;
    try {
      answer = await api.recap(y);
    } catch (e) {
      toast(errorText(e), true);
      return dialog.close();
    }
    const covers = answer.topGames.map(g => game(g.gameId).coverUrl).filter(Boolean).map(src => Object.assign(new Image(), { src }).decode().catch(() => {}));
    await Promise.all([fontsReady(`${y} 0123456789 ${t('recap.title')} ${t('recap.wrap')}`), Promise.race([Promise.all(covers), new Promise(ok => setTimeout(ok, 800))])]);
    if (mine !== asked || !dialog.open) return;
    recap = answer;
    card = null;
    held = false;
    list = screens(answer);
    at = 0;
    dialog.setAttribute('aria-label', `${t('recap.title')} ${y}`);
    bars.replaceChildren(...list.map(() => h('span', {}, h('i', {}))));
    stage.replaceChildren();
    paint();
    if (answer.sessions) setTimeout(() => { if (dialog.open && mine === asked) void drawn(); }, 2500);
  }

  // Touch: a tap, a swipe or a hold on the screen itself; its buttons answer for themselves.
  let down: { x: number; y: number; id: number } | null = null;
  let holding = 0;
  const own = (e: Event) => !!(e.target as Element).closest('button, select, label, .rc-top, .rc-status');
  dialog.addEventListener('pointerdown', e => {
    if (own(e) || !e.isPrimary) return;
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    holding = window.setTimeout(() => { down = null; pause(true); }, HOLD);
  });
  const lift = (e: PointerEvent, cancelled: boolean) => {
    clearTimeout(holding);
    const from = down;
    down = null;
    if (held) return pause(false);
    if (!from || from.id !== e.pointerId || cancelled) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) step(e.clientX < innerWidth * 0.33 ? -1 : 1);
  };
  dialog.addEventListener('pointerup', e => lift(e, false));
  dialog.addEventListener('pointercancel', e => lift(e, true));
  dialog.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); });
  dialog.addEventListener('keydown', e => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (by && !(e.target as Element).closest('select')) { e.preventDefault(); step(by); }
  });

  const hidden = () => pause(false);
  document.addEventListener('visibilitychange', hidden);
  dialog.addEventListener('close', () => {
    asked++;
    clock = undefined;
    clearTimeout(holding);
    sfx.fade();
    document.removeEventListener('visibilitychange', hidden);
    dialog.remove();
    document.querySelector<HTMLElement>('[data-k="recap-open"]')?.focus({ preventScroll: true });
  });

  document.body.append(dialog);
  dialog.showModal();
  dialog.focus();
  animate(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
  void prepare(...SOUNDS);
  await load(year);
}
