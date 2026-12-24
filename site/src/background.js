// One canvas behind the whole page: the crosses of the mark and lit days float there.
// Whatever comes near text or pictures fades as a whole; nothing is sliced.
// the four arrows of the Chronex mark in a 32 x 32 box, and the way each one opens
const PARTS = [
  ['M16 10.8L12.44 7.25V0H19.56V7.25Z', 0, -1],
  ['M24.75 19.56L21.2 16L24.75 12.44H32V19.56Z', 1, 0],
  ['M12.44 32V24.75L16 21.2L19.56 24.75V32Z', 0, 1],
  ['M0 19.56V12.44H7.25L10.8 16L7.25 19.56Z', -1, 0],
];

export function background() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.createElement('canvas');
  canvas.className = 'backdrop';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  const colour = name => css.getPropertyValue(`--${name}`).trim();
  const heat = [2, 3, 4, 5].map(i => colour(`heat-${i}`));
  const marks = [colour('mark-a'), colour('mark-b')];
  const parts = PARTS.map(([d, x, y]) => [new Path2D(d), x, y]);

  let dpr, width, height, top = 0, margin = 0, bands = [], shapes = [];
  let frame = 0, pointer = null;

  function square(x, y, side, fill, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, side, side, side / 4);
    ctx.fill();
  }

  /** The boxes of text, pictures and controls, in page coordinates. */
  function boxes() {
    const list = [];
    const add = (left, above, right, below) => { if (right - left > 2 && below - above > 2) list.push([left, above, right, below]); };
    const range = document.createRange();
    for (const root of document.querySelectorAll('main, .foot')) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        if (!node.data.trim() || node.parentElement.closest('.hero, script, noscript, .sr')) continue;
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) add(r.left, r.top + scrollY, r.right, r.bottom + scrollY);
      }
      for (const e of root.querySelectorAll('figure, table, .btn, .smart, .cards, .swatches label, .steps li, .facts, .list div, .demo, .chart, .os, .qr, .segs')) {
        if (e.closest('.hero') || !e.offsetParent) continue;
        // by the layout, not by what is painted: a picture that is still rising keeps its final place
        let left = 0, above = 0;
        for (let n = e; n; n = n.offsetParent) { left += n.offsetLeft; above += n.offsetTop; }
        add(left, above, left + e.offsetWidth, above + e.offsetHeight);
      }
    }
    return list;
  }

  /** How far a point is from the nearest of those boxes, up to `limit`. */
  function clearance(x, y, limit) {
    let best = limit;
    for (let b = Math.floor((y - limit) / 200); b <= Math.floor((y + limit) / 200); b++) {
      for (const [l, t, r, d] of bands[b] ?? []) best = Math.min(best, Math.hypot(Math.max(l - x, 0, x - r), Math.max(t - y, 0, y - d)));
    }
    return best;
  }

  function layout() {
    dpr = Math.min(1.5, devicePixelRatio || 1);
    width = document.documentElement.clientWidth;
    height = innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const long = document.documentElement.scrollHeight;
    margin = Math.max(0, document.querySelector('main .wrap').getBoundingClientRect().left);
    top = document.querySelector('.hero')?.offsetHeight ?? 0;
    bands = [];
    for (const box of boxes()) {
      for (let b = Math.floor(box[1] / 200); b <= Math.floor(box[3] / 200); b++) (bands[b] ??= []).push(box);
    }

    // the floating pieces: the same page always gets the same ones
    let seed = 11;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const narrow = width < 900, side = Math.max(margin + 90, width * 0.14);
    const count = Math.round((long - top) / (narrow ? 200 : 85));
    shapes = Array.from({ length: count }, (_, i) => {
      const cross = i % 3 === 0, big = i % 12 === 0;
      // two of three keep to the sides, the rest wander across
      const x = i % 3 === 2 ? random() * width : i % 2 ? random() * side : width - random() * side;
      return {
        cross, x, y: top + 40 + ((i + random()) / count) * (long - top - 80),
        size: (cross ? (big ? 110 + random() * 50 : 40 + random() * 44) : 12 + random() * (big ? 38 : 20)) * (narrow ? 0.7 : 1),
        fill: cross ? marks[i % 2] : heat[1 + ((random() * 3) | 0)],
        phase: random() * 6.28, speed: 0.6 + random() * 0.8, spin: (random() - 0.5) * 0.5, depth: 0.05 + random() * 0.16,
        px: 0, py: 0,
      };
    });
    wake();
  }

  function float(now) {
    const t = still ? 0 : now / 1000, middle = height / 2;
    for (const s of shapes) {
      let y = s.y - scrollY;
      if (!still) y -= (y - middle) * s.depth; // the nearer ones run a little ahead of the page
      if (y < -200 || y > height + 200) continue;
      let x = s.x;
      if (!still) {
        x += Math.sin(t * 0.45 * s.speed + s.phase) * 26;
        y += Math.cos(t * 0.62 * s.speed + s.phase * 2) * 30;
        // gives way to the pointer and comes back
        let wantX = 0, wantY = 0;
        if (pointer) {
          const dx = x - pointer.x, dy = y - pointer.y, far = Math.hypot(dx, dy) || 1;
          if (far < 190) { const push = (1 - far / 190) * 80; wantX = (dx / far) * push; wantY = (dy / far) * push; }
        }
        s.px += (wantX - s.px) * 0.08;
        s.py += (wantY - s.py) * 0.08;
        x += s.px;
        y += s.py;
      }
      // whole pieces fade near words and pictures: nothing is cut in half
      const reach = s.size * 0.7;
      const room = Math.min(1, Math.max(0, (clearance(x, y + scrollY, reach + 40) - reach * 0.6) / 40));
      const shown = 0.1 + 0.9 * room;
      // a day lights up now and then
      const lit = still ? 0 : Math.max(0, Math.sin(t * 0.9 * s.speed + s.phase * 3)) ** 6;
      if (s.cross) {
        const open = still ? 0 : (Math.sin(t * 1.5 * s.speed + s.phase) + 1) * 2.2;
        const k = s.size / 32;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(s.phase + t * s.spin);
        ctx.scale(k, k);
        ctx.translate(-16, -16);
        ctx.fillStyle = s.fill;
        ctx.globalAlpha = (0.5 + 0.3 * lit) * shown;
        for (const [shape, dx, dy] of parts) {
          ctx.translate(dx * open, dy * open);
          ctx.fill(shape);
          ctx.translate(-dx * open, -dy * open);
        }
        ctx.restore();
      } else {
        const side = s.size * (1 + 0.18 * lit);
        if (lit > 0.05) square(x - side, y - side, side * 2, s.fill, 0.14 * lit * shown);
        square(x - side / 2, y - side / 2, side, lit > 0.5 ? heat[3] : s.fill, (0.5 + 0.45 * lit) * shown);
      }
    }
    ctx.globalAlpha = 1;
  }

  function tick(now) {
    frame = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // nothing to draw while the first screen covers the window: it has its own field
    if (scrollY + height <= top) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, Math.max(0, top - scrollY), width, height);
    ctx.clip();
    float(now);
    ctx.restore();
    if (!still && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function wake() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
  }

  let pause = 0;
  const later = () => { clearTimeout(pause); pause = setTimeout(layout, 150); };
  new ResizeObserver(later).observe(document.body);
  addEventListener('resize', later);
  addEventListener('scroll', wake, { passive: true });
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') pointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  document.fonts.ready.then(layout);
}
