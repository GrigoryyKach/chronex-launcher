// The picture that is shared from a phone: a story's 1080×1920, in the colours of the current theme.
import type { Recap } from '../api.ts';
import { duration, hoursShort, t } from '../i18n.ts';
import { fontsReady } from '../ui/fx.ts';
import { painter, picture } from '../ui/recapCard.ts';
import { monthName, PERIODS } from '../ui/recapScenes.ts';

const W = 1080, H = 1920, PAD = 72, INNER = W - PAD * 2, MID = W / 2, ROW = 66;

export async function drawStory(r: Recap, game: (id: string) => { title: string }): Promise<HTMLCanvasElement | null> {
  const heroId = r.mostPlayed?.gameId ?? r.topGames[0]?.gameId;
  if (!heroId) return null;
  const top = r.topGames.filter(g => g.gameId !== heroId).slice(0, 3);
  const ids = [heroId, ...top.map(g => g.gameId)];
  const words = [t('recap.title'), t('recap.card.gameOfYear'), t('recap.card.topGames'), t('recap.card.favoriteTime'), ...ids.map(id => game(id).title), '0123456789·%',
    hoursShort(r.hours), duration(r.hours), monthName(r.bestMonth?.month ?? 1), ...PERIODS.map(p => t(`recap.${p}`))].join(' ');
  const [images] = await Promise.all([Promise.all(ids.map(picture)), fontsReady(words)]);

  const css = getComputedStyle(document.documentElement);
  const c = (name: string) => css.getPropertyValue(`--${name}`).trim();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  const { font, fit, cut, write, across, box, glow, art, logo } = painter(ctx, c, W, H);

  const base = ctx.createLinearGradient(0, 0, W * 0.4, H);
  base.addColorStop(0, c('stage-hi'));
  base.addColorStop(0.75, c('stage-lo'));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  glow(60, 160, 900, c('mark-a'), 0.24);
  glow(W - 40, 1300, 900, c('mark-b'), 0.3);

  logo(PAD - 9, 60, 3);
  font(500, 34);
  write(t('recap.title'), W - PAD, 108, c('ink-2'), 'right');

  font(800, 280);
  ctx.save();
  ctx.shadowColor = c('mark-a');
  ctx.shadowBlur = 44;
  write(String(r.year), MID, 390, across(MID - 360, 720), 'center');
  ctx.restore();

  // Fewer games in the list leave their room to the cover.
  const heroH = 640 + (3 - top.length) * ROW + (top.length ? 0 : 50);
  const heroW = Math.round((heroH * 2) / 3), heroX = MID - heroW / 2, heroY = 440;
  if (images[0]) {
    const small = document.createElement('canvas');
    small.width = small.height = 12;
    small.getContext('2d')?.drawImage(images[0], 1, 1, 10, 10);
    ctx.globalAlpha = 0.4;
    ctx.drawImage(small, heroX - 220, heroY - 140, heroW + 440, heroH + 280);
    ctx.globalAlpha = 1;
  }
  art(images[0], heroX, heroY, heroW, heroH, 28);

  let y = heroY + heroH + 58;
  font(500, 30);
  write(t('recap.card.gameOfYear'), MID, y, c('time-ink'), 'center');
  font(800, 54);
  const lines: string[] = [];
  for (const word of game(heroId).title.split(/\s+/)) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && ctx.measureText(joined).width <= INNER) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  if (lines.length > 2) lines.splice(1, lines.length - 1, lines.slice(1).join(' '));
  for (const text of lines) write(cut(text, INNER), MID, (y += 64), c('ink'), 'center');
  font(700, 40);
  write(hoursShort(r.mostPlayed?.hours ?? r.topGames[0].hours), MID, (y += 58), c('time-ink'), 'center');

  // The lower part stands on the bottom edge, whatever the title took.
  const done = r.firstDone + r.replayed;
  const cells = [
    { value: hoursShort(r.hours), label: t('recap.card.totalHours'), wide: 1.7 },
    { value: String(r.sessions), label: t('recap.card.sessions'), wide: 1 },
    { value: String(r.games), label: t('recap.card.games'), wide: 1 },
    ...(done ? [{ value: String(done), label: t('recap.card.completed'), wide: 1 }] : []),
    ...(r.platinums ? [{ value: String(r.platinums), label: t('recap.card.platinums'), wide: 1 }] : []),
  ];
  const factsY = H - 60 - 76;
  const listY = factsY - (top.length ? top.length * ROW + 84 : 0);
  const statsY = listY - 150;
  const unit = INNER / cells.reduce((n, x) => n + x.wide, 0);
  let x = PAD;
  for (const cell of cells) {
    const w = unit * cell.wide;
    fit(cell.value, 800, cell.wide > 1 ? 68 : 56, w - 16, 24);
    write(cell.value, x + w / 2, statsY + 66, cell.wide > 1 ? across(x, w) : c('ink'), 'center');
    fit(cell.label, 500, 24, w - 12, 15);
    write(cell.label, x + w / 2, statsY + 108, c('ink-2'), 'center');
    x += w;
  }

  if (top.length) {
    font(500, 26);
    write(t('recap.card.topGames'), PAD, listY + 24, c('ink-2'));
    const textX = PAD + 104, right = W - PAD;
    const max = r.mostPlayed?.hours || r.topGames[0].hours || 1;
    top.forEach((g, i) => {
      const row = listY + 44 + i * ROW;
      font(700, 30);
      write(String(i + 2), PAD, row + 40, c('ink-2'));
      art(images[i + 1], PAD + 46, row + 2, 39, 58, 8);
      const hours = hoursShort(g.hours);
      write(hours, right, row + 28, c('ink'), 'right');
      const room = right - ctx.measureText(hours).width - 28 - textX;
      write(cut(game(g.gameId).title, room), textX, row + 28, c('ink'));
      box(textX, row + 46, right - textX, 5, 2);
      ctx.fillStyle = c('line');
      ctx.fill();
      box(textX, row + 46, Math.max(8, (right - textX) * Math.min(1, g.hours / max)), 5, 2);
      ctx.fillStyle = across(textX, right - textX);
      ctx.fill();
    });
  }

  const facts = [
    r.bestMonth && { label: t('recap.card.bestMonth'), value: monthName(r.bestMonth.month).replace(/^./, m => m.toUpperCase()) },
    r.longestSession && { label: t('recap.card.longest'), value: duration(r.longestSession.hours) },
    r.clock.top !== null && { label: t('recap.card.favoriteTime'), value: t(`recap.${PERIODS[r.clock.top]}`) },
  ].filter(f => !!f);
  const share = INNER / facts.length;
  facts.forEach((f, i) => {
    const mid = PAD + share * (i + 0.5);
    fit(f.label, 500, 24, share - 16, 14);
    write(f.label, mid, factsY + 30, c('ink-2'), 'center');
    fit(f.value, 700, 36, share - 16, 18);
    write(f.value, mid, factsY + 74, c('ink'), 'center');
  });
  return canvas;
}
