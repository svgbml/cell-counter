'use strict';
// Drawn photos for the example buttons, with a known number of cells. Nothing here comes from a real sample.
const Example = {
  random(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; },
  // Places n cells; touching happens, but never so far over each other that nobody could tell them apart.
  place(n, w, h, size, near, R) {
    const cells = [];
    for (let tries = 0; cells.length < n && tries < 1e5; tries++) {
      const from = cells.length && R() < 0.35 ? cells[Math.floor(R() * cells.length)] : null, turn = R() * 6.283, r = size * (0.85 + 0.3 * R());
      const x = from ? from.x + Math.cos(turn) * (from.r + r) * near : r * 1.3 + R() * (w - 2.6 * r), y = from ? from.y + Math.sin(turn) * (from.r + r) * near : r * 1.3 + R() * (h - 2.6 * r);
      if (x < r * 1.2 || y < r * 1.2 || x > w - r * 1.2 || y > h - r * 1.2 || cells.some((c) => Math.hypot(c.x - x, c.y - y) < (c.r + r) * near * 0.99)) continue;
      cells.push({ x, y, r, long: 1 + 0.25 * R(), turn: R() * 3.14, tone: R() });
    }
    return cells;
  },
  draw(w, h, cells, back, paint, noise, R) {
    const rgba = new Uint8ClampedArray(w * h * 4), pic = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) back(x / w, y / h).forEach((v, k) => { pic[(y * w + x) * 3 + k] = v; });
    for (const c of cells) {
      const far = Math.ceil(c.r * 1.8), cos = Math.cos(c.turn), sin = Math.sin(c.turn);
      for (let y = Math.max(0, Math.floor(c.y - far)); y < Math.min(h, c.y + far); y++) for (let x = Math.max(0, Math.floor(c.x - far)); x < Math.min(w, c.x + far); x++) {
        const u = ((x - c.x) * cos + (y - c.y) * sin) / c.long, v = (y - c.y) * cos - (x - c.x) * sin;
        paint(c, Math.hypot(u, v) / c.r * 1.06, pic, (y * w + x) * 3, x, y);
      }
    }
    for (let i = 0; i < w * h; i++) {
      const n = (R() + R() + R() - 1.5) * noise;
      for (let k = 0; k < 3; k++) rgba[i * 4 + k] = pic[i * 3 + k] + n;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  },
  nuclei() { // nuclei with a blue fluorescent stain, on a background that is brighter in one corner
    const w = 1200, h = 900, R = Example.random(7), cells = Example.place(150, w, h, 20, 0.97, R);
    const rgba = Example.draw(w, h, cells, (x, y) => [6, 8 + 6 * x, 20 + 26 * x * y], (c, d, pic, p, x, y) => {
      const edge = 1 / (1 + Math.exp((d - 1) * 14)), grain = 1 + 0.12 * Math.sin(x * 0.5 + c.tone * 9) * Math.sin(y * 0.6), v = edge * (0.45 + 0.55 * c.tone) * grain;
      pic[p] += 45 * v; pic[p + 1] += 80 * v; pic[p + 2] += 205 * v;
    }, 14, R);
    return { name: 'kernen.png', w, h, rgba, um: 0.5, cells: 150 };
  },
  smear() { // a blood smear: red cells that lie over each other, three white cells and platelets; where two cells overlap, both take away light
    const w = 1200, h = 900, R = Example.random(41), reds = [], whites = [[250, 240], [840, 330], [520, 690]], spots = [];
    const free = (x, y, r) => whites.every(([a, b]) => Math.hypot(a - x, b - y) > 62 + r) && reds.every((c) => Math.hypot(c.x - x, c.y - y) > c.r + r + 6);
    while (reds.length < 100) {
      const x = 45 + R() * (w - 90), y = 45 + R() * (h - 90), r = 33 + 5 * R();
      if (!free(x, y, r)) continue;
      const turn = R() * 6.283, x2 = x + Math.cos(turn) * r * 1.25, y2 = y + Math.sin(turn) * r * 1.25;
      const pair = reds.length % 5 === 0 && x2 > 45 && y2 > 45 && x2 < w - 45 && y2 < h - 45 && free(x2, y2, r);
      reds.push({ x, y, r });
      if (pair && reds.length < 100) reds.push({ x: x2, y: y2, r });
    }
    while (spots.length < 14) { const x = 30 + R() * (w - 60), y = 30 + R() * (h - 60); if (free(x, y, 14) && spots.every((s) => Math.hypot(s.x - x, s.y - y) > 40)) spots.push({ x, y, r: 7 + 2 * R() }); }
    const rgba = new Uint8ClampedArray(w * h * 4), od = new Float32Array(w * h * 3), soft = (d, steep) => 1 / (1 + Math.exp((d - 1) * steep));
    const add = (cx, cy, far, amount) => {
      for (let y = Math.max(0, Math.floor(cy - far)); y < Math.min(h, cy + far); y++) for (let x = Math.max(0, Math.floor(cx - far)); x < Math.min(w, cx + far); x++) amount(x - cx, y - cy).forEach((v, k) => { od[(y * w + x) * 3 + k] += v; });
    };
    for (const c of reds) add(c.x, c.y, c.r * 1.3, (x, y) => { const d = Math.hypot(x, y) / c.r, v = soft(d, 22) * (1 - 0.55 * Math.exp(-((d / 0.42) ** 2))); return [0.05 * v, 0.42 * v, 0.24 * v]; });
    for (const [cx, cy] of whites) add(cx, cy, 80, (x, y) => {
      const body = 0.16 * soft(Math.hypot(x, y) / 56, 25), lobes = Math.max(...[[-22, -14], [18, -20], [4, 20]].map(([a, b]) => soft(Math.hypot(x - a, y - b) / 23, 10)));
      return [body * 0.8 + 0.8 * lobes, body * 1.2 + 1.05 * lobes, body * 0.4 + 0.25 * lobes];
    });
    for (const s of spots) add(s.x, s.y, 20, (x, y) => { const v = soft(Math.hypot(x, y) / s.r, 7); return [0.36 * v, 0.5 * v, 0.1 * v]; });
    for (let i = 0; i < w * h; i++) {
      const n = (R() + R() + R() - 1.5) * 7;
      [232, 230, 222].forEach((v, k) => { rgba[i * 4 + k] = v * Math.exp(-od[i * 3 + k]) + n; });
      rgba[i * 4 + 3] = 255;
    }
    return { name: 'uitstrijkje.png', w, h, rgba, um: 0.105, reds, whites, spots };
  },
  blue() { // a stain that only enters dead cells: living ones stay pale with a dark rim, dead ones turn blue
    const w = 1200, h = 900, R = Example.random(23), cells = Example.place(96, w, h, 24, 1.02, R);
    cells.forEach((c, i) => { c.dead = i % 6 === 0; c.long = 1 + (c.long - 1) * 0.3; });
    const rgba = Example.draw(w, h, cells, (x, y) => [214 - 14 * y, 212 - 14 * y, 206 - 12 * x], (c, d, pic, p) => {
      const edge = 1 / (1 + Math.exp((d - 1) * 18)), rim = Math.exp(-(((d - 0.92) / 0.1) ** 2));
      const [r, g, b] = c.dead ? [128, 104, 52] : [30, 28, 34];
      pic[p] -= edge * r * (0.8 + 0.3 * c.tone) + rim * 45; pic[p + 1] -= edge * g * (0.8 + 0.3 * c.tone) + rim * 45; pic[p + 2] -= edge * b * (0.8 + 0.3 * c.tone) + rim * 40;
    }, 12, R);
    return { name: 'blauwkleuring.png', w, h, rgba, um: 0.65, cells: 96, dead: 16, list: cells };
  },
};
globalThis.Example = Example;
