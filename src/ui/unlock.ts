// The corner card of a new achievement. One at a time; more than three at once are told as one.
import { api, type Achievement } from '../api.ts';
import { conditionOf, ICONS, nameOf, themeOf } from '../achievements.ts';
import { h } from '../dom.ts';
import { icons } from '../icons.ts';
import { lang, t, tn } from '../i18n.ts';
import { prepare, voices } from '../sound.ts';
import { go, render, run, ui } from '../store.ts';
import { RARITIES } from './achievements.ts';
import { button } from './bits.ts';
import { animate, burst, calm, fontsReady, spread } from './fx.ts';
import { medal } from './medal.ts';

const LIFE = 6000;
const out = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
/** Already told: a state that still lists them must not tell them again. */
const told = new Set<string>();
let showing = false;

export const unlocks = () => h('div', { class: 'unlocks', role: 'status', 'aria-live': 'polite' });

/** Called after every redraw; `busy` means wait: a game is starting, a library loading, a window coming. */
export function offer(host: HTMLElement, busy: boolean): void {
  const state = ui.state;
  // What the core no longer lists is forgotten: after the library is cleared it may be earned anew.
  for (const id of told) if (!state?.achievements.fresh.some(a => a.id === id)) told.delete(id);
  if (showing || busy || !state || document.hidden || document.querySelector('dialog')) return;
  const fresh = state.achievements.fresh.filter(a => !told.has(a.id));
  if (!fresh.length) return;
  showing = true;
  const group = fresh.length > 3 ? fresh : [fresh[0]];
  const rich = group.length > 1 || group[0].rarity === 'epic' || group[0].rarity === 'legendary';
  const sound = rich ? 'trophy2' : 'trophy';
  const words = [t('unlock.title'), ...group.map(a => nameOf(a.id, lang))].join(' ');
  void Promise.all([fontsReady(words), prepare(sound)]).then(() => {
    // Something may have opened meanwhile: the next redraw asks again.
    if (document.hidden || document.querySelector('dialog')) { showing = false; return; }
    for (const a of group) told.add(a.id);
    void run(api.achievementsSeen(group.map(a => a.id)));
    open(host, group, sound);
  });
}

function open(host: HTMLElement, group: Achievement[], sound: 'trophy' | 'trophy2'): void {
  const many = group.length > 1;
  // the three rarest, the rarest in the middle of the fan
  const best = [...group].sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity)).slice(0, 3);
  const one = best[0];
  const medals = (many ? [best[1], best[0], best[2]] : [one]).map(a => medal(a.rarity, icons[ICONS[themeOf(a.id)]]));
  if (many) medals.forEach((m, i) => m.classList.add(`fan-${i}`));
  const sparks = h('div', { class: 'sparks' });
  const art = h('span', { class: `unlock-art ${many ? 'trio' : ''}`, 'aria-hidden': 'true' },
    one.rarity === 'legendary' && h('span', { class: 'unlock-rays' }), ...medals, sparks);
  const text = h('span', { class: 'unlock-text' },
    ...(many
      ? [h('span', { class: 'unlock-name' }, tn('unlock.many', group.length)), h('span', { class: 'unlock-how' }, t('unlock.see'))]
      : [h('span', { class: 'unlock-kicker' }, t('unlock.title')),
        h('span', { class: 'unlock-name' }, nameOf(one.id, lang)),
        h('span', { class: 'unlock-how' }, conditionOf(one.id, one.need, lang, ui.state!.achievements.currency)),
        h('span', { class: 'ach-rarity' }, t(`rarity.${one.rarity}`))]));
  const time = h('span', { class: 'unlock-time', 'aria-hidden': 'true' });
  const shine = h('span', { class: 'shine' });
  const sfx = voices();
  const visit = () => {
    close();
    go({ view: 'achievements', query: '', back: [], achRarity: '', achShow: 'all', achNew: many ? group.map(a => a.id) : [], achFlash: many ? '' : one.id });
    document.querySelector<HTMLElement>('[data-k="tab-achievements"]')?.focus({ preventScroll: true });
    reveal(many ? '' : one.id);
  };
  const box = h('div', { class: `unlock r-${one.rarity} ${many ? 'many' : ''}` },
    h('button', { type: 'button', class: 'unlock-open', 'data-k': 'unlock-open', onclick: visit }, art, text),
    button('unlock-close', t('notice.close'), () => close(), { cls: 'ghost square', icon: icons.close, iconOnly: true }),
    shine, time);
  host.append(box);
  sfx.play(sound);

  // Time on screen; it stands still under the pointer, under the focus and while a window covers it.
  const life = animate(time, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: LIFE });
  let hover = false, focus = false, gone = false;
  const hold = () => (hover || focus || document.hidden || document.querySelector('dialog') ? life.pause() : life.play());
  box.addEventListener('pointerenter', () => { hover = true; hold(); });
  box.addEventListener('pointerleave', () => { hover = false; hold(); });
  let from: HTMLElement | null = null; // where the keyboard was before it came here
  box.addEventListener('focusin', e => { if (!box.contains(e.relatedTarget as Node | null)) from = e.relatedTarget as HTMLElement | null; focus = true; hold(); });
  box.addEventListener('focusout', () => { focus = false; hold(); });
  const watch = setInterval(hold, 300);
  life.finished.then(() => close(), () => {});
  function close(): void {
    if (gone) return;
    gone = true;
    clearInterval(watch);
    if (box.contains(document.activeElement)) from?.focus({ preventScroll: true });
    const leave = animate(box, calm() ? [{ opacity: 0 }] : [{ opacity: 0, transform: 'translateX(40px)' }], { duration: 220, easing: 'ease-in' });
    const done = () => { box.remove(); showing = false; render(); };
    leave.finished.then(done, done);
  }

  if (calm()) {
    animate(box, [{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
    return;
  }
  animate(box, [{ opacity: 0, transform: 'translateX(105%)' }, { opacity: 1, transform: 'translateX(-8px)', offset: 0.75 }, { opacity: 1, transform: 'none' }], { duration: 480, easing: out });
  // The medal flies out of the corner, turns over and settles.
  medals.forEach((m, i) => animate(m, [
    { scale: '2.1', transform: 'rotateY(-200deg)', opacity: 0 },
    { opacity: 1, offset: 0.3 },
    { scale: '0.9', transform: 'rotateY(12deg)', offset: 0.78 },
    { scale: '1', transform: 'rotateY(0deg)', opacity: 1 },
  ], { duration: 620, delay: 180 + (many ? (i === 1 ? 160 : i * 40) : 0), easing: out }));
  animate(shine, [{ transform: 'translateX(-160%) skewX(-18deg)' }, { transform: 'translateX(330%) skewX(-18deg)' }], { duration: 900, delay: 700, easing: 'cubic-bezier(0.4, 0, 0.3, 1)' });
  [...text.children].forEach((line, i) => animate(line, [{ opacity: 0, transform: 'translateX(14px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 300 + i * 70, easing: out }));
  const rarity = RARITIES.indexOf(one.rarity);
  burst(sparks, 640, spread(10 + rarity * 5, 40, 70 + rarity * 14));
}

/** The one that was pressed comes into view; after a moment the light on it goes out. */
function reveal(id: string): void {
  const seek = (tries: number) => {
    const card = id ? document.querySelector(`[data-k="ach-${id}"]`) : document.querySelector('.ach-head');
    if (!card) { if (tries) setTimeout(() => seek(tries - 1), 100); return; }
    if (!id) { card.closest('[data-scroll]')!.scrollTop = 0; return; }
    card.scrollIntoView({ block: 'center' });
    setTimeout(() => { ui.achFlash = ''; render(); }, 2400);
  };
  seek(10);
}
