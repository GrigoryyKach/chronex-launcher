// Year in Review: the button on the Dashboard, the choice of a year, and the show over the whole window.
import '../recap.css';
import { api, type Recap, type RecapYear } from '../api.ts';
import { h } from '../dom.ts';
import { duration, t } from '../i18n.ts';
import { icons } from '../icons.ts';
import { screens, wheelGate, type Screen } from '../recap.ts';
import { prepare, voices, type Sound } from '../sound.ts';
import { cached, errorText, gameOf, run, toast } from '../store.ts';
import { button, select, soundButton } from './bits.ts';
import { open } from './dialogs.ts';
import { animate, calm, fontsReady, parallax } from './fx.ts';
import { drawCard } from './recapCard.ts';
import { fitScene, plural, SCENES, type Stage } from './recapScenes.ts';

const SOUNDS: Sound[] = ['recap', 'turn', 'figure', 'rank', 'wrap'];
/** Where the focus goes back to: the control of the ribbon that opened the show. */
let from = 'recap-open';
const opener = () => document.querySelector<HTMLElement>(`[data-k="${from}"]`);

/** The ribbon on the Dashboard; with no year to show, none. */
export function recapBand(): HTMLElement | false {
  const years = cached<RecapYear[]>('recap-years', api.recapYears);
  if (!Array.isArray(years) || !years.length) return false;
  const last = years[0];
  const facts = [last.hours > 0 && duration(last.hours), last.games > 0 && plural('recap.games', last.games)].filter(Boolean).join(' · ');
  return h('section', {
    class: 'recap-band', 'aria-label': t('recap.title'),
    onclick: (e: Event) => { if (!(e.target as Element).closest('button')) void openRecap(false, 'recap-open'); },
  },
    h('span', { class: 'recap-band-year num' }, last.year),
    h('div', { class: 'recap-band-words' }, h('h2', {}, t('recap.title')), h('p', { class: 'num' }, facts)),
    years.length > 1 && button('recap-other', t('recap.other'), () => void openRecap(true, 'recap-other'), { cls: 'ghost' }),
    button('recap-open', t('recap.watch'), () => void openRecap(false, 'recap-open'), { cls: 'primary big', icon: icons.play }));
}

/** The last year at once, or `choose` one of them. */
async function openRecap(choose: boolean, control: string): Promise<void> {
  const years = await run(api.recapYears());
  if (!years?.length || document.querySelector('dialog')) return;
  from = control;
  if (!choose || years.length === 1) return void show(years, years[0].year);
  const picker: HTMLDialogElement = open(t('recap.pick'),
    h('div', { class: 'recap-years' }, ...years.map(y => h('button', {
      type: 'button', class: 'recap-year', 'data-k': `recap-year-${y.year}`,
      onclick: () => { picker.close(); void show(years, y.year); },
    }, h('strong', { class: 'num' }, String(y.year)), y.hours > 0 && h('span', { class: 'num' }, duration(y.hours)), h('span', {}, plural('recap.games', y.games))))),
    h('div', { class: 'actions end' }, button('recap-cancel', t('add.cancel'), () => picker.close())));
}

function background(): { box: HTMLElement; layers: HTMLElement[] } {
  const blobs = h('div', { class: 'rc-blobs' }, ...[1, 2, 3, 4].map(i => h('div', { class: `rc-blob b${i}` }, h('i'))));
  // The same dust every time: positions from the index.
  const dust = h('div', { class: 'rc-dust' }, ...Array.from({ length: 14 }, (_, i) => {
    const dot = h('i');
    dot.style.left = `${(i * 37.7) % 100}%`;
    dot.style.top = `${(i * 61.3) % 100}%`;
    dot.style.animationDelay = `-${(i * 7) % 23}s`;
    dot.style.animationDuration = `${18 + (i % 7) * 3}s`;
    return dot;
  }));
  return { box: h('div', { class: 'rc-bg', 'aria-hidden': 'true' }, blobs, dust), layers: [blobs, dust] };
}

async function show(years: RecapYear[], year: number): Promise<void> {
  let recap: Recap | undefined;
  let list: Screen[] = [];
  let at = 0;
  let sfx = voices();
  let asked = 0; // the last year asked for wins
  let card: Promise<HTMLCanvasElement | null> | null = null;
  const bg = background();
  const bars = h('div', { class: 'rc-steps' });
  const stage = h('div', { class: 'rc-stage', 'aria-live': 'polite' });
  const counter = h('span', { class: 'rc-counter num', 'aria-hidden': 'true' });
  const back = button('rc-back', t('recap.back'), () => step(-1), { cls: 'ghost', icon: icons.chevronLeft });
  const next = button('rc-next', t('recap.next'), () => step(1), { icon: icons.chevronRight });
  const picker = years.length > 1 && select({ 'data-k': 'rc-year', 'aria-label': t('recap.year'), onchange: (e: Event) => void load(Number((e.target as HTMLSelectElement).value)) },
    ...years.map(y => h('option', { value: y.year, selected: y.year === year }, y.year)));
  const top = h('div', { class: 'rc-top' }, bars, picker, soundButton('rc-sound', 'ghost square'),
    button('rc-close', t('notice.close'), () => dialog.close(), { cls: 'ghost square', icon: icons.close, iconOnly: true }));
  const dialog = h('dialog', { class: 'recap', tabindex: '-1' }, bg.box, top, stage, h('div', { class: 'rc-foot' }, back, counter, next));

  const game = (id: string) => ({ title: gameOf(id)?.title ?? t('recap.unknown'), coverUrl: gameOf(id)?.coverUrl ?? '' });
  const drawn = () => (card ??= drawCard(recap!, game).catch(() => null));

  /** The screen at `at`; whatever the one before was doing stops here. */
  function paint(): void {
    const id = list[at];
    const r = recap!;
    sfx.fade();
    const own = sfx = voices();
    // Sounds are asked for as the screen is built and start together, once the device is awake.
    const queue: [Sound, number, number][] = [];
    const st: Stage = {
      r, game, card: drawn,
      play: (name, ms = 0, rate = 1) => void queue.push([name, ms, rate]),
      save: async () => {
        const canvas = await drawn();
        if (!canvas) throw new Error('no card');
        return api.saveRecap(r.year, canvas.toDataURL('image/png').split(',')[1]);
      },
      reveal: () => void api.revealBackup().catch(e => toast(errorText(e), true)),
      done: () => dialog.close(),
    };
    const held = stage.contains(document.activeElement);
    // Only one leaving screen at a time, however fast the pages turn.
    stage.querySelectorAll('.rc-leaving').forEach(el => el.remove());
    const old = stage.firstElementChild as HTMLElement | null;
    const scene = h('section', { class: `rc-scene rc-on-${id}` }, ...SCENES[id](st));
    if (old) {
      old.classList.add('rc-leaving');
      old.setAttribute('aria-hidden', 'true');
      old.inert = true;
      const leave = animate(old, calm() ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-30px) scale(0.97)' }], { duration: 160, easing: 'ease-in' });
      leave.finished.then(() => old.remove(), () => {});
    }
    stage.append(scene);
    fitScene(scene);
    animate(scene, [{ opacity: 0 }, { opacity: 1 }], { duration: calm() ? 300 : 200 });
    dialog.dataset.scene = id;

    bars.querySelectorAll<HTMLElement>('button').forEach((b, i) => {
      b.classList.toggle('seen', i <= at);
      if (i === at) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    counter.textContent = `${at + 1} / ${list.length}`;
    const focused = document.activeElement;
    back.disabled = at === 0;
    next.disabled = at === list.length - 1;
    // The control that had the focus may be gone or switched off.
    if (held || focused === document.body || (focused as HTMLButtonElement | null)?.disabled) dialog.focus({ preventScroll: true });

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
    // Covers in place before they fly in; the faces before the figures are set.
    const covers = answer.topGames.map(g => game(g.gameId).coverUrl).filter(Boolean).map(src => Object.assign(new Image(), { src }).decode().catch(() => {}));
    await Promise.all([fontsReady(`${y} 0123456789 ${t('recap.title')} ${t('recap.wrap')}`), Promise.race([Promise.all(covers), new Promise(ok => setTimeout(ok, 800))])]);
    if (mine !== asked || !dialog.open) return;
    recap = answer;
    card = null;
    list = screens(answer);
    at = 0;
    dialog.setAttribute('aria-label', `${t('recap.title')} ${y}`);
    bars.replaceChildren(...list.map((_, i) => h('button', {
      type: 'button', 'data-k': `rc-step-${i}`, 'aria-label': t('recap.step', { i: i + 1, n: list.length }),
      onclick: () => { if (i !== at) { at = i; paint(); } },
    })));
    stage.replaceChildren();
    paint();
    // Drawing the card takes a moment: done ahead, so the last screen has it.
    if (answer.sessions) setTimeout(() => { if (dialog.open && mine === asked) void drawn(); }, 2500);
  }

  const gate = wheelGate();
  dialog.addEventListener('wheel', e => {
    e.preventDefault();
    const by = gate(Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX, e.timeStamp);
    if (by && !(e.target as Element).closest('select')) step(by);
  }, { passive: false });
  dialog.addEventListener('keydown', e => {
    const on = e.target as HTMLElement;
    if (e.ctrlKey || e.altKey || e.metaKey || on.closest('select')) return;
    // Space and Enter belong to the button that has the focus.
    const own = !!on.closest('button');
    const by = ['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (!own && (e.key === ' ' || e.key === 'Enter')) ? 1
      : ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key) ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    if (!e.repeat) step(by);
  });
  dialog.addEventListener('click', e => {
    if (!(e.target as Element).closest('button, select, .rc-top, .rc-foot, .rc-card, .rc-status')) step(1);
  });

  // A hidden window turns nothing.
  const hidden = () => {
    dialog.classList.toggle('rc-paused', document.hidden);
    for (const a of dialog.getAnimations({ subtree: true })) if (a.playState !== 'finished') { if (document.hidden) a.pause(); else a.play(); }
  };
  document.addEventListener('visibilitychange', hidden);
  let stop = () => {};
  dialog.addEventListener('close', () => {
    asked++;
    sfx.fade();
    stop();
    document.removeEventListener('visibilitychange', hidden);
    dialog.remove();
    opener()?.focus({ preventScroll: true });
  });

  document.body.append(dialog);
  dialog.showModal();
  dialog.focus();
  stop = parallax(dialog, [{ el: bg.layers[0], shift: -18 }, { el: bg.layers[1], shift: 34 }]);
  animate(dialog, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
  void prepare(...SOUNDS);
  await load(year);
}
