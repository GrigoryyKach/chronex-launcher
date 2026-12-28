// Small pieces shared by the screens.
import type { GameView } from '../api.ts';
import { h, icon } from '../dom.ts';
import { icons } from '../icons.ts';
import { setSoundPrefs, soundPrefs } from '../sound.ts';
import { t } from '../i18n.ts';

/** Every control gets `data-k`: unique in the window, and what keeps focus across a re-render. */
export function button(k: string, label: string, onclick: () => void, opts: { cls?: string; icon?: string; iconOnly?: boolean; disabled?: boolean } = {}): HTMLButtonElement {
  return h('button', {
    type: 'button', class: `btn ${opts.cls ?? ''}`, 'data-k': k, onclick, disabled: opts.disabled,
    'aria-label': opts.iconOnly ? label : undefined, title: opts.iconOnly ? label : undefined,
  }, opts.icon && icon(opts.icon), !opts.iconOnly && h('span', {}, label));
}

/** A drop-down with the program's own arrow; the list itself is styled in CSS. */
export function select(attrs: Record<string, unknown>, ...options: HTMLOptionElement[]): HTMLElement {
  return h('span', { class: 'select' }, h('select', attrs, ...options), icon(icons.chevron));
}

/** A game's status as the site words it: a replay of a finished game says so, a second finish is counted. */
export const statusText = (g: GameView) => (g.replaying ? t('status.replaying') : g.status === 'DONE' && g.doneCount > 1 ? `${t('status.DONE')} ×${g.doneCount}` : t(`status.${g.status}`));
export const statusClass = (g: GameView) => `s-${g.replaying ? 'PLAYING' : g.status}`;

/** The Chronex mark's outline (site app/icon.svg), in a 32×32 box. */
export const MARK = 'M16 10.8036L12.4444 7.248V0H19.5556V7.248L16 10.8036ZM24.752 19.5556L21.1964 16L24.752 12.4444H32V19.5556H24.752ZM0 19.5556V12.4444H7.248L10.8036 16L7.248 19.5556H0ZM12.4444 32V24.752L16 21.1964L19.5556 24.752V32H12.4444ZM16 8.26667L17.7778 6.48889V1.77778H14.2222V6.48889L16 8.26667ZM14.2222 30.2222H17.7778V25.5111L16 23.7333L14.2222 25.5111V30.2222ZM25.5111 17.7778H30.2222V14.2222H25.5111L23.7333 16L25.5111 17.7778Z';

/**
 * The site's logo (public/images/logo-1.svg, paths unchanged) in its 101×24 box: the mark, then the name.
 * `ink` follows the text colour, the other two the brand's gradient.
 */
export const LOGO: ['mark' | 'ink' | 'name', string][] = [
  ['mark', 'M12 9.077L10 7.077V3H14V7.077L12 9.077ZM16.923 14L14.923 12L16.923 10H21V14H16.923ZM3 14V10H7.077L9.077 12L7.077 14H3ZM10 21V16.923L12 14.923L14 16.923V21H10ZM12 7.65L13 6.65V4H11V6.65L12 7.65ZM11 20H13V17.35L12 16.35L11 17.35V20ZM17.35 13H20V11H17.35L16.35 12L17.35 13Z'],
  ['ink', 'M27.232 16.5C26.944 16.5 26.68 16.432 26.44 16.296C26.208 16.152 26.02 15.964 25.876 15.732C25.74 15.492 25.672 15.228 25.672 14.94V9.42C25.672 9.132 25.74 8.872 25.876 8.64C26.02 8.4 26.208 8.212 26.44 8.076C26.68 7.932 26.944 7.86 27.232 7.86H34.288V9.156H27.412C27.284 9.156 27.176 9.2 27.088 9.288C27.008 9.368 26.968 9.472 26.968 9.6V14.76C26.968 14.888 27.008 14.996 27.088 15.084C27.176 15.164 27.284 15.204 27.412 15.204H34.288V16.5H27.232ZM35.5512 16.5V7.86H36.8472V11.532H43.0872V7.86H44.3952V16.5H43.0872V12.828H36.8472V16.5H35.5512ZM52.8262 16.5L50.1262 13.272H51.8182L54.3382 16.26V16.5H52.8262ZM45.7462 16.5V7.872H52.8142C53.1022 7.872 53.3662 7.944 53.6062 8.088C53.8462 8.232 54.0342 8.424 54.1702 8.664C54.3142 8.896 54.3862 9.152 54.3862 9.432V11.856C54.3862 12.144 54.3142 12.408 54.1702 12.648C54.0342 12.88 53.8462 13.068 53.6062 13.212C53.3662 13.348 53.1022 13.416 52.8142 13.416L47.0422 13.428V16.5H45.7462ZM47.3422 12.108H52.7902C52.8702 12.108 52.9382 12.08 52.9942 12.024C53.0502 11.968 53.0782 11.9 53.0782 11.82V9.468C53.0782 9.388 53.0502 9.32 52.9942 9.264C52.9382 9.2 52.8702 9.168 52.7902 9.168H47.3422C47.2622 9.168 47.1902 9.2 47.1262 9.264C47.0702 9.32 47.0422 9.388 47.0422 9.468V11.82C47.0422 11.9 47.0702 11.968 47.1262 12.024C47.1902 12.08 47.2622 12.108 47.3422 12.108Z'],
  ['ink', 'M59.0624 5.34143C59.0426 5.34143 59.0227 5.34178 59.0029 5.34231C58.5287 5.35505 58.0778 5.52125 57.7029 5.78909C56.703 6.50329 56.222 7.99318 57.1591 9.26721C57.8983 10.2722 57.5762 11.5992 56.8112 12.3406L57.1929 12.7334C58.1375 11.8179 58.5187 10.1916 57.6004 8.9431C56.8325 7.89911 57.2379 6.79467 58.0215 6.23499C58.4133 5.95508 58.8936 5.82454 59.3774 5.92004C59.8418 6.01163 60.3247 6.30999 60.7516 6.94543L58.9974 7.96072L59.7106 9.19939C58.2488 11.0727 57.9825 13.7241 59.2419 15.9121C60.8968 18.7871 64.5598 19.7735 67.4239 18.1149C70.2882 16.4563 71.2688 12.7812 69.6139 9.90621C68.3567 7.72212 65.9398 6.62882 63.5952 6.95642L62.8793 5.71312L61.2258 6.66987C60.7303 5.9201 60.111 5.50637 59.4836 5.38262C59.3449 5.35525 59.2038 5.34145 59.0624 5.34143ZM64.0466 7.71811C66.3874 7.71811 68.2891 9.60328 68.2891 11.9442C68.2891 14.285 66.3874 16.1877 64.0465 16.1877C61.7057 16.1877 59.8205 14.285 59.8205 11.9442C59.8205 9.60336 61.7057 7.71811 64.0465 7.71811H64.0466ZM63.7801 8.45601V11.0397C63.392 11.1625 63.1017 11.5316 63.1017 11.9543C63.1017 12.4736 63.5401 12.8955 64.0594 12.8955C64.5522 12.8955 64.9568 12.5155 64.9969 12.033L67.239 10.4253L66.9195 9.98039L64.8604 11.4572C64.7402 11.2587 64.5516 11.1058 64.3276 11.0369V8.45598H63.7801L63.7801 8.45601ZM62.5442 8.78748L62.0699 9.06123L62.4902 9.78905L62.9645 9.51442L62.5442 8.7875L62.5442 8.78748ZM65.5636 8.78748L65.1434 9.51439L65.6176 9.78905L66.0379 9.06123L65.5636 8.78748ZM61.1654 9.9658L60.8917 10.44L61.6185 10.8602L61.8923 10.386L61.1654 9.96574L61.1654 9.9658ZM64.0594 11.5441C64.2829 11.5441 64.4531 11.7309 64.4531 11.9543C64.4531 12.1777 64.2829 12.348 64.0594 12.348C63.836 12.348 63.6493 12.1777 63.6493 11.9543C63.6493 11.7308 63.836 11.5441 64.0594 11.5441L64.0594 11.5441ZM60.5602 11.676V12.2234H61.3998V11.6759L60.5602 11.676ZM66.7071 11.676V12.2234H67.5475V11.6759H66.7071L66.7071 11.676ZM61.6186 13.0401L60.8917 13.4594L61.1654 13.9336L61.8923 13.5134L61.6186 13.0401ZM66.4892 13.0401L66.2155 13.5134L66.9424 13.9336L67.2161 13.4594L66.4892 13.0401ZM62.4901 14.1112L62.0699 14.8382L62.5442 15.1119L62.9644 14.3849L62.4901 14.1112L62.4901 14.1112ZM65.6176 14.1112L65.1434 14.385L65.5636 15.1119L66.0379 14.8381L65.6176 14.1112L65.6176 14.1112ZM63.7802 14.6038V15.4433H64.3276V14.6038L63.7802 14.6038Z'],
  ['ink', 'M72.672 16.5V7.86H74.22L80.004 14.748V7.86H81.312V16.5H79.764L73.968 9.6V16.5H72.672Z'],
  ['name', 'M82.6804 16.5V7.86H90.6004V9.156H83.9884V11.532H89.3044V12.828H83.9884V15.204H90.6004V16.5H82.6804ZM91.7239 16.5V16.26L95.1559 12.18L91.7239 8.1V7.86H93.2239L96.0079 11.16L98.7799 7.86H100.28V8.1L96.8479 12.18L100.292 16.26V16.5H98.7799L95.9959 13.2L93.2239 16.5H91.7239Z'],
];

/**
 * What stands for a picture that is missing or does not open: the mark, quiet and a little tilted, filling its
 * positioned parent. Give a title only where it is written nowhere near.
 */
export function blankCover(title?: string): HTMLElement {
  const box = h('span', { class: 'blank', 'aria-hidden': 'true' });
  box.innerHTML = `<svg viewBox="0 0 32 32"><path d="${MARK}"/></svg>`;
  if (title) box.append(h('span', { class: 'blank-title' }, title));
  return box;
}

// Addresses that did not open are not asked for again on each redraw; a new one is, and all are once back online.
const broken = new Set<string>();
addEventListener('online', () => broken.clear());

/** An image that removes itself when it cannot be shown, or null if that is already known. */
export function picture(src: string, attrs: Record<string, unknown> = {}, onfail = () => {}): HTMLImageElement | null {
  if (!src || broken.has(src)) return null;
  const img = h('img', { alt: '', draggable: 'false', ...attrs, src });
  img.addEventListener('error', () => { broken.add(src); img.remove(); onfail(); });
  return img;
}

/** The cover, over the blank tile that shows when there is none. */
export function cover(g: GameView, titled = false): HTMLElement {
  const box = h('span', { class: 'cover', 'data-keep': `${g.coverUrl} ${g.title}` }, blankCover(titled ? g.title : undefined));
  const img = picture(g.coverUrl, { loading: 'lazy' });
  if (img) box.append(img);
  return box;
}

/** The cover as a background: a copy a few pixels wide, so no letter of it survives and there is
 *  little to blur (styles.css smooths it). */
function soft(img: HTMLImageElement): HTMLCanvasElement {
  const copy = h('canvas', { class: 'dim', width: '10', height: '15' });
  copy.getContext('2d')?.drawImage(img, 0, 0, 10, 15);
  return copy;
}

/** Picture behind a game: Steam's wide art, else the cover's colours, else the blank tile. */
export function art(g: GameView): HTMLElement {
  const box = h('div', { class: 'art', 'aria-hidden': 'true', 'data-keep': `${g.id} ${g.steamAppId} ${g.coverUrl}` });
  const hero = g.steamAppId && /^\d+$/.test(g.steamAppId) ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.steamAppId}/library_hero.jpg` : '';
  const sources = [{ src: hero, cls: 'hero' }, { src: g.coverUrl, cls: 'dim' }];
  const next = (): void => {
    const source = sources.shift();
    if (!source) return void box.append(blankCover());
    const img = picture(source.src, { class: source.cls }, next);
    if (!img) return next();
    if (source.cls === 'dim') img.addEventListener('load', () => img.replaceWith(soft(img)));
    box.append(img);
  };
  next();
  return box;
}

/** A small cover with a title and one line of detail; opens the game. */
export function gameRow(k: string, g: GameView, detail: string | Node, value: string, open: () => void, menu: (e: MouseEvent) => void, share?: number): HTMLElement {
  const row = h('button', { type: 'button', class: 'row-game', 'data-k': k, onclick: open, oncontextmenu: menu },
    cover(g),
    h('span', { class: 'row-text' }, h('span', { class: 'row-title', title: g.title }, g.title), detail ? h('span', { class: 'row-detail' }, detail) : false,
      share !== undefined && h('span', { class: 'meter', 'aria-hidden': 'true' }, h('span', {}))),
    value ? h('span', { class: 'row-value num' }, value) : false);
  if (share !== undefined) row.querySelector<HTMLElement>('.meter > span')!.style.width = `${Math.max(2, share * 100)}%`;
  return h('li', {}, row);
}

/** The sound switch as one icon button; it redraws itself. */
export function soundButton(key: string, cls: string): HTMLElement {
  const { on } = soundPrefs();
  const el = button(key, t('set.sound'), () => {
    setSoundPrefs({ on: !on });
    const next = soundButton(key, cls);
    el.replaceWith(next);
    next.focus();
  }, { cls, icon: on ? icons.volume : icons.muted, iconOnly: true });
  el.setAttribute('aria-pressed', String(on));
  return el;
}

/** On or off: a real checkbox, drawn as a switch (styles.css). Without a text, give it an `aria-label`. */
export function toggle(k: string, checked: boolean, onchange: (on: boolean) => void, text?: string, attrs: Record<string, unknown> = {}): HTMLElement {
  return h('label', { class: 'switch' },
    h('input', { type: 'checkbox', role: 'switch', 'data-k': k, checked, onchange: (e: Event) => onchange((e.currentTarget as HTMLInputElement).checked), ...attrs }),
    text !== undefined && h('span', {}, text));
}
