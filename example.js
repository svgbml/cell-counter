'use strict';
// Two drawn photos for the example button, with a known number of cells. Nothing here comes from a real sample.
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
