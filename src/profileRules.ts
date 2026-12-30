// The profile's two rules of its own: what a nickname may be and what a crop takes. Pure: tests/profile.test.ts.

export const NAME_MAX = 24;

/** Characters as the user sees them. An old webview without the segmenter counts code points. */
export const graphemes = (s: string): string[] => (typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter().segment(s)].map(x => x.segment) : [...s]);

const plain = (s: string) => s.replace(/[\p{Cc}\u2028\u2029]/gu, '');

/** While typing: spaces at the end stay. */
export const limitName = (s: string) => graphemes(plain(s)).slice(0, NAME_MAX).join('');

/** As it is saved (`clean_name` of the core). */
export const cleanName = (s: string) => limitName(plain(s).trim()).trim();

/**
 * The part of a picture that a frame of `aspect` shows, `zoom` 1 being the largest with no empty edge,
 * centred as near to `cx`, `cy` as the picture allows.
 */
export function cropRect(width: number, height: number, aspect: number, zoom: number, cx: number, cy: number) {
  const sw = Math.min(width, height * aspect) / zoom, sh = sw / aspect;
  const within = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(max, 0));
  return { sx: within(cx - sw / 2, width - sw), sy: within(cy - sh / 2, height - sh), sw, sh };
}
