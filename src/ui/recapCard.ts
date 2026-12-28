// The picture that is saved: the site's share card (1080×1350 at 1.5) in the colours of the current theme.
import { api, type Recap } from '../api.ts';
import { duration, t } from '../i18n.ts';
import { fontsReady } from './fx.ts';
import { LOGO, MARK } from './bits.ts';
import { monthName, PERIOD_COLORS, PERIODS } from './recapScenes.ts';

const W = 1080, H = 1350, SCALE = 1.5, PAD = 72, INNER = W - PAD * 2;
const HERO_Y = 150, STATS_H = 116, FACTS_H = 70, LABEL_H = 48, ROW_H = 60, MIN_GAP = 40;

type Game = (id: string) => { title: string };

async function picture(gameId: string): Promise<HTMLImageElement | null> {
  try {
    const url = await api.coverImage(gameId);
    if (!url) return null;
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

export async function drawCard(r: Recap, game: Game): Promise<HTMLCanvasElement | null> {
  const heroId = r.mostPlayed?.gameId ?? r.topGames[0]?.gameId;
  if (!heroId) return null;
  const top = r.topGames.filter(g => g.gameId !== heroId).slice(0, 4);
  const ids = [heroId, ...top.map(g => g.gameId)];
  const words = [t('recap.title'), t('recap.card.gameOfYear'), t('recap.card.topGames'), t('recap.card.favoriteTime'), ...ids.map(id => game(id).title), '0123456789·%',
    duration(r.hours), duration(r.hours), monthName(r.bestMonth?.month ?? 1), ...PERIODS.map(p => t(`recap.${p}`)), ...r.topPlatforms.map(p => p.name)].join(' ');
  const [images] = await Promise.all([Promise.all(ids.map(picture)), fontsReady(words)]);

  const css = getComputedStyle(document.documentElement);
  const c = (name: string) => css.getPropertyValue(`--${name}`).trim();
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);
  ctx.imageSmoothingQuality = 'high';

  const font = (weight: number, size: number) => { ctx.font = `${weight} ${size}px 'Tektur', 'Onest', sans-serif`; };
  const fit = (text: string, weight: number, size: number, max: number, min = 14) => {
    for (font(weight, size); size > min && ctx.measureText(text).width > max; font(weight, --size));
    return size;
  };
  const cut = (text: string, max: number) => {
    if (ctx.measureText(text).width <= max) return text;
    while (text.length > 1 && ctx.measureText(`${text}…`).width > max) text = text.slice(0, -1);
    return `${text.trimEnd()}…`;
  };
  const write = (text: string, x: number, y: number, color: string | CanvasGradient, align: CanvasTextAlign = 'left') => {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
  };
  const across = (x: number, w: number) => {
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, c('mark-a'));
    g.addColorStop(1, c('mark-b'));
    return g;
  };
  const box = (x: number, y: number, w: number, hh: number, radius: number) => { ctx.beginPath(); ctx.roundRect(x, y, w, hh, radius); };
  const glow = (x: number, y: number, radius: number, color: string, alpha: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, 'transparent');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  };
  const art = (img: HTMLImageElement | null, x: number, y: number, w: number, hh: number, radius: number) => {
    ctx.save();
    box(x, y, w, hh, radius);
    ctx.clip();
    if (img) {
      // as `object-fit: cover`
      const k = Math.max(w / img.width, hh / img.height);
      ctx.drawImage(img, x + (w - img.width * k) / 2, y + (hh - img.height * k) / 2, img.width * k, img.height * k);
    } else {
      // no picture: the program's mark, tilted and grey (the title is always written beside it)
      ctx.fillStyle = c('panel-hi');
      ctx.fillRect(x, y, w, hh);
      ctx.translate(x + w / 2, y + hh / 2);
      ctx.rotate((-12 * Math.PI) / 180);
      ctx.scale((w * 0.56) / 32, (w * 0.56) / 32);
      ctx.translate(-16, -16);
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = c('ink-2');
      ctx.fill(new Path2D(MARK));
    }
    ctx.restore();
    box(x, y, w, hh, radius);
    ctx.strokeStyle = '#ffffff24';
    ctx.lineWidth = 1;
    ctx.stroke();
  };

  // background
  const base = ctx.createLinearGradient(0, 0, W * 0.4, H);
  base.addColorStop(0, c('stage-hi'));
  base.addColorStop(0.75, c('stage-lo'));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  glow(60, 120, 760, c('mark-a'), 0.2);
  glow(W - 40, 900, 760, c('mark-b'), 0.26);
  // As the site's layout(): the cover grows when the list is short, and what is left is shared out evenly.
  const listH = top.length ? LABEL_H + top.length * ROW_H : 0;
  const avail = H - PAD - HERO_Y;
  const rest = STATS_H + listH + FACTS_H;
  const gaps = top.length ? 3 : 2;
  const heroH = Math.round(Math.max(540, Math.min(660, avail - rest - gaps * MIN_GAP)));
  const gap = (avail - heroH - rest) / gaps;
  const heroW = Math.round((heroH * 2) / 3), heroY = HERO_Y, heroX = W - PAD - heroW;
  if (images[0]) {
    // The cover's colour round the cover: a tiny copy blown up is as good as a blur, and costs nothing.
    const small = document.createElement('canvas');
    small.width = small.height = 12;
    small.getContext('2d')?.drawImage(images[0], 1, 1, 10, 10);
    ctx.globalAlpha = 0.35;
    ctx.drawImage(small, heroX - 190, heroY - 140, heroW + 380, heroH + 280);
    ctx.globalAlpha = 1;
  }

  // header: the site's logo, 101×24 drawn 2.4 times as large
  ctx.save();
  ctx.translate(PAD - 7, PAD + 21 - 29);
  ctx.scale(2.4, 2.4);
  const brand = (x0: number, y0: number, x1: number, y1: number, from: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(from, c('brand-a'));
    g.addColorStop(1, c('brand-b'));
    return g;
  };
  const fills = { mark: brand(12, 3, 12, 21, 0), name: brand(72, 12, 101, 12, 0.6), ink: c('ink') };
  for (const [kind, d] of LOGO) {
    ctx.fillStyle = fills[kind];
    ctx.fill(new Path2D(d));
  }
  ctx.restore();
  font(500, 28);
  write(t('recap.title'), W - PAD, PAD + 31, c('ink-2'), 'right');

  // the year, the favourite time of day, the game of the year and its cover
  art(images[0], heroX, heroY, heroW, heroH, 24);
  const col = heroX - 48 - PAD;
  font(800, 200);
  const year = String(r.year);
  const yearSize = Math.min(240, Math.floor((200 * col) / ctx.measureText(year).width));
  font(800, yearSize);
  ctx.save();
  ctx.shadowColor = c('mark-a');
  ctx.shadowBlur = 40;
  write(year, PAD - 4, heroY + yearSize * 0.72, across(PAD, col));
  ctx.restore();

  const bottom = heroY + heroH;
  const hero = duration(r.mostPlayed?.hours ?? r.topGames[0].hours);
  const size = fit(hero, 800, 80, col, 36);
  write(hero, PAD - 2, bottom, c('ink'));
  font(800, 46);
  const lines: string[] = [];
  for (const word of game(heroId).title.split(/\s+/)) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && ctx.measureText(joined).width <= col) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  if (lines.length > 2) lines.splice(1, lines.length - 1, lines.slice(1).join(' '));
  const first = bottom - size - 26 - (lines.length - 1) * 54;
  lines.forEach((line, i) => write(cut(line, col), PAD, first + i * 54, c('ink')));
  const labelY = first - 58;
  font(500, 26);
  write(t('recap.card.gameOfYear'), PAD, labelY, c('time-ink'));

  if (r.clock.top !== null) {
    const best = r.clock.top;
    const max = Math.max(...r.clock.percents);
    const radius = 46, cx = PAD + radius, cy = (heroY + yearSize * 0.72 + labelY - 26) / 2;
    r.clock.percents.forEach((p, i) => {
      const from = (i * Math.PI) / 2 - Math.PI / 2;
      const wedge = (rr: number) => { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, rr, from, from + Math.PI / 2); ctx.closePath(); };
      wedge(radius);
      ctx.fillStyle = c('line');
      ctx.fill();
      if (p <= 0) return;
      wedge(radius * Math.max(0.1, p / max));
      ctx.fillStyle = PERIOD_COLORS[i];
      ctx.globalAlpha = i === best ? 1 : 0.55;
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    const x = cx + radius + 24;
    font(500, 24);
    write(t('recap.card.favoriteTime'), x, cy - 10, c('ink-2'));
    const name = `${t(`recap.${PERIODS[best]}`)} · ${r.clock.percents[best]}%`;
    fit(name, 800, 38, PAD + col - x, 20);
    write(name, x, cy + 34, c('ink'));
  }

  // numbers
  const done = r.firstDone + r.replayed;
  const cells = [
    { value: duration(r.hours), label: t('recap.card.totalHours'), wide: 1.8 },
    { value: String(r.sessions), label: t('recap.card.sessions'), wide: 1 },
    { value: String(r.games), label: t('recap.card.games'), wide: 1 },
    ...(done ? [{ value: String(done), label: t('recap.card.completed'), wide: 1 }] : []),
    ...(r.platinums ? [{ value: String(r.platinums), label: t('recap.card.platinums'), wide: 1 }] : []),
  ];
  const factsY = H - PAD - FACTS_H;
  const statsY = bottom + gap;
  const unit = INNER / cells.reduce((n, x) => n + x.wide, 0);
  let widths = cells.map(x => unit * x.wide);
  // "2 514 h 12 min" (the only plain space in a length of play) takes the width it needs and a clear gap
  // after it; the others keep room for their words and share the rest.
  const spelled = cells[0].value.includes(' ');
  if (spelled) {
    const width = (text: string, weight: number, px: number) => (font(weight, px), ctx.measureText(text).width);
    const least = cells.slice(1).map(c => Math.max(width(c.value, 800, 56), width(c.label, 500, 24)) + 20);
    const sum = least.reduce((n, w) => n + w, 0);
    const first = Math.min(Math.max(widths[0], width(cells[0].value, 800, 68) + 48), INNER - sum);
    widths = [first, ...least.map(w => w + (INNER - first - sum) / least.length)];
  }
  let x = PAD;
  for (const [i, cell] of cells.entries()) {
    const w = widths[i];
    fit(cell.value, 800, cell.wide > 1 ? 68 : 56, w - (spelled && cell.wide > 1 ? 48 : 18), 24);
    write(cell.value, x, statsY + 66, cell.wide > 1 ? across(x, w) : c('ink'));
    fit(cell.label, 500, 24, w - 18);
    write(cell.label, x, statsY + 108, c('ink-2'));
    x += w;
  }

  // the other top games
  if (top.length) {
    const y = statsY + STATS_H + gap;
    font(500, 24);
    write(t('recap.card.topGames'), PAD, y + 22, c('ink-2'));
    const textX = PAD + 98, right = W - PAD;
    const max = r.mostPlayed?.hours || r.topGames[0].hours || 1;
    top.forEach((g, i) => {
      const row = y + LABEL_H + i * ROW_H;
      font(700, 28);
      write(String(i + 2), PAD, row + 36, c('ink-2'));
      art(images[i + 1], PAD + 44, row + 2, 36, 54, 8);
      const hours = duration(g.hours);
      font(700, 28);
      write(hours, right, row + 26, c('ink'), 'right');
      const room = right - ctx.measureText(hours).width - 28 - textX;
      write(cut(game(g.gameId).title, room), textX, row + 26, c('ink'));
      box(textX, row + 40, right - textX, 4, 2);
      ctx.fillStyle = c('line');
      ctx.fill();
      box(textX, row + 40, Math.max(6, (right - textX) * Math.min(1, g.hours / max)), 4, 2);
      ctx.fillStyle = across(textX, right - textX);
      ctx.fill();
    });
  }

  // facts
  const facts = [
    r.bestMonth && { label: t('recap.card.bestMonth'), value: monthName(r.bestMonth.month).replace(/^./, m => m.toUpperCase()), extra: duration(r.bestMonth.hours) },
    r.longestSession && { label: t('recap.card.longest'), value: duration(r.longestSession.hours), extra: game(r.longestSession.gameId).title },
    r.topPlatforms[0] && { label: t('recap.card.platform'), value: r.topPlatforms[0].name, extra: '' },
  ].filter(f => !!f);
  // Each column is as wide as its words; the longest session names its game, which can be cut, so it
  // takes what the others leave.
  const width = (text: string, weight: number, px: number) => (font(weight, px), ctx.measureText(text).width);
  const natural = facts.map(f => Math.ceil(Math.max(width(f.label, 500, 22),
    width(f.value, 700, 32) + (f.extra ? 12 + width(`· ${f.extra}`, 500, 24) : 0))) + 1);
  const long = facts.findIndex(f => f.label === t('recap.card.longest'));
  const spare = INNER - 24 * (facts.length - 1) - natural.reduce((n, w, i) => n + (i === long ? 0 : w), 0);
  let at = PAD;
  facts.forEach((f, i) => {
    const max = i === long ? spare : natural[i];
    fit(f.label, 500, 22, max, 13);
    write(f.label, at, factsY + 20, c('ink-2'));
    const vs = fit(f.value, 700, 32, max, 16);
    write(f.value, at, factsY + 62, c('ink'));
    font(700, vs);
    const used = ctx.measureText(f.value).width + 12;
    if (f.extra && max - used >= 60) {
      font(500, 24);
      write(cut(`· ${f.extra}`, max - used), at + used, factsY + 62, c('ink-2'));
    }
    at += max + 24;
  });
  return canvas;
}
