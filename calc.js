'use strict';
// Finds and measures cells, without anything from the screen, so that test.js can run it.
// Steps: one grey picture in which cells are light -> level the background -> threshold -> fill holes ->
// split touching cells on their shape (watershed on the distance to the edge) -> measure.
const Calc = {
  // The settings a photo starts with. diameter 0 = estimate from the photo.
  defaults: { source: 'auto', cells: 'auto', diameter: 0, level: 0, split: 0, min: 0.25, edge: 'all' },

  // ---------- small helpers ----------
  clamp: (x, a, b) => Math.min(b, Math.max(a, x)),
  quantile(list, q) {
    if (!list.length) return 0;
    const s = Float64Array.from(list).sort(), i = (s.length - 1) * q, k = Math.floor(i);
    return s[k] + (s[Math.min(k + 1, s.length - 1)] - s[k]) * (i - k);
  },
  sd(list) {
    if (list.length < 2) return null;
    const m = list.reduce((a, b) => a + b, 0) / list.length;
    return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / (list.length - 1));
  },
  histogram(a, top, bins = 256) {
    const n = new Float64Array(bins), k = (bins - 1) / (top || 1);
    for (let i = 0; i < a.length; i++) n[Calc.clamp(Math.round(a[i] * k), 0, bins - 1)]++;
    return n;
  },
  otsu(n) { // returns the bin that splits the histogram best, and how well (0 to 1)
    let total = 0, sum = 0, sq = 0;
    n.forEach((c, i) => { total += c; sum += c * i; sq += c * i * i; });
    let w = 0, s = 0, best = 0, at = 0, last = 0;
    for (let i = 0; i < n.length - 1; i++) {
      w += n[i]; s += n[i] * i;
      if (!w || w === total) continue;
      const between = w * (total - w) * (s / w - (sum - s) / (total - w)) ** 2;
      if (between > best * (1 + 1e-12)) { best = between; at = last = i; } else if (between >= best * (1 - 1e-12)) last = i;
    }
    const variance = sq * total - sum * sum;
    return { at: (at + last) / 2 + 0.5, quality: variance > 0 ? best / variance : 0 };
  },
  blur(a, w, h, sigma) { // three box blurs, close to a Gaussian
    if (sigma < 0.3) return a;
    const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2)), k = 1 / (2 * r + 1);
    let from = Float32Array.from(a), to = new Float32Array(a.length);
    const sums = new Float64Array(w);
    for (let turn = 0; turn < 3; turn++) {
      for (let y = 0; y < h; y++) {
        const o = y * w, end = o + w - 1;
        let s = from[o] * (r + 1);
        for (let i = 1; i <= r; i++) s += from[Math.min(end, o + i)];
        for (let x = 0; x < w; x++) { to[o + x] = s * k; s += from[Math.min(end, o + x + r + 1)] - from[Math.max(o, o + x - r)]; }
      }
      [from, to] = [to, from];
      for (let x = 0; x < w; x++) { sums[x] = from[x] * (r + 1); for (let i = 1; i <= r; i++) sums[x] += from[Math.min(h - 1, i) * w + x]; }
      for (let y = 0; y < h; y++) {
        const o = y * w, add = Math.min(h - 1, y + r + 1) * w, drop = Math.max(0, y - r) * w;
        for (let x = 0; x < w; x++) { to[o + x] = sums[x] * k; sums[x] += from[add + x] - from[drop + x]; }
      }
      [from, to] = [to, from];
    }
    return from;
  },

  // ---------- 1. one grey picture, cells light ----------
  channel(rgba, name) {
    const n = rgba.length / 4, out = new Float32Array(n), c = { red: 0, green: 1, blue: 2 }[name];
    for (let i = 0, p = 0; i < n; i++, p += 4) out[i] = c === undefined ? 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2] : rgba[p + c];
    return out;
  },
  // The background is the narrow peak in the histogram. A dark one means fluorescence, a light one a stained photo.
  // If the photo goes both clearly lighter and clearly darker than its background, the cells are unstained and show as outlines.
  stained(rgba) { // does the colour itself change over the photo, or is it one tint?
    const list = [];
    for (let p = 0; p < rgba.length; p += 4 * 53) list.push(rgba[p] - rgba[p + 1], 500 + rgba[p + 2] - rgba[p + 1]);
    return Math.max(...[0, 1].map((k) => { const one = list.filter((_, i) => i % 2 === k); return Calc.quantile(one, 0.95) - Calc.quantile(one, 0.05); })) > 16;
  },
  kind(grey, stained = false) {
    const n = Calc.blur(Calc.histogram(grey, 255), 256, 1, 2), at = n.indexOf(n.reduce((a, b) => Math.max(a, b))), some = grey.filter((_, i) => i % 13 === 0);
    const up = Calc.quantile(some, 0.985) - at, down = at - Calc.quantile(some, 0.015);
    if (!stained && at > 60 && at < 215 && Math.min(up, down) > 4 && Math.max(up, down) < 5 * Math.min(up, down)) return 'outline';
    return at < 100 ? 'light' : 'dark';
  },
  signal(rgba, w, h, { source, cells }, diameter = 20) {
    let colour = false;
    for (let p = 0; p < rgba.length && !colour; p += 4 * 97) colour = Math.max(rgba[p], rgba[p + 1], rgba[p + 2]) - Math.min(rgba[p], rgba[p + 1], rgba[p + 2]) > 12;
    const kind = cells === 'auto' ? Calc.kind(Calc.channel(rgba, 'grey'), Calc.stained(rgba)) : cells;
    let name = source;
    if (source === 'auto') {
      name = 'grey';
      if (colour) {
        let best = -1;
        for (const c of ['grey', 'red', 'green', 'blue']) {
          const a = Calc.channel(rgba, c), n = Calc.histogram(a, 255), { quality } = Calc.otsu(n);
          const spread = Calc.quantile(a.filter((_, i) => i % 31 === 0), 0.98) - Calc.quantile(a.filter((_, i) => i % 31 === 0), 0.02);
          if (quality * spread > best) { best = quality * spread; name = c; }
        }
      }
    }
    const s = Calc.channel(rgba, name);
    if (kind === 'dark') for (let i = 0; i < s.length; i++) s[i] = 255 - s[i];
    if (kind !== 'outline') return { s, kind, name };
    // Unstained: how much the brightness varies around each pixel. The background is even, a cell is not.
    const even = Calc.blur(s, w, h, diameter * 1.5), square = s.map((v, i) => (v - even[i]) ** 2), rough = Calc.blur(square, w, h, Math.max(1, diameter * Calc.tune.rough));
    const fine = Calc.blur(s, w, h, diameter * Calc.tune.fineHalo).map((v, i) => v - even[i]), most = Calc.quantile(fine.filter((_, i) => i % 7 === 0), 0.99);
    return { s: rough.map((v) => Math.min(255, 3 * Math.sqrt(v))), kind, name, halo: fine.map((v) => (v > most * Calc.tune.halo ? 1 : 0)) };
  },

  // ---------- 2. level the background ----------
  // The low end of every tile, smoothed over the neighbours; that follows uneven light but not the cells.
  level(s, w, h, size, signed = false) {
    const nx = Math.max(1, Math.round(w / size)), ny = Math.max(1, Math.round(h / size)), low = new Float32Array(nx * ny);
    const stride = Math.max(1, Math.floor(size / 40));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = [];
      for (let y = Math.floor(j * h / ny); y < (j + 1) * h / ny; y += stride) for (let x = Math.floor(i * w / nx); x < (i + 1) * w / nx; x += stride) v.push(s[y * w + x] ?? 0);
      low[j * nx + i] = Calc.quantile(v, 0.1);
    }
    const mid = Calc.quantile(low, 0.5), smooth = new Float32Array(low.length);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const near = [];
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (i + a >= 0 && i + a < nx && j + b >= 0 && j + b < ny) near.push(low[(j + b) * nx + i + a]);
      smooth[j * nx + i] = near.length > 1 ? Calc.quantile(near, 0.4) : mid;
    }
    const out = new Float32Array(s.length);
    for (let y = 0; y < h; y++) {
      const fy = Calc.clamp((y + 0.5) * ny / h - 0.5, 0, ny - 1), j = Math.min(ny - 1, Math.floor(fy)), j2 = Math.min(ny - 1, j + 1), v = fy - j;
      for (let x = 0; x < w; x++) {
        const fx = Calc.clamp((x + 0.5) * nx / w - 0.5, 0, nx - 1), i = Math.min(nx - 1, Math.floor(fx)), i2 = Math.min(nx - 1, i + 1), u = fx - i;
        const bg = (smooth[j * nx + i] * (1 - u) + smooth[j * nx + i2] * u) * (1 - v) + (smooth[j2 * nx + i] * (1 - u) + smooth[j2 * nx + i2] * u) * v;
        out[y * w + x] = signed ? s[y * w + x] - bg : Math.max(0, s[y * w + x] - bg);
      }
    }
    return out;
  },

  // ---------- 3. which pixels are cell ----------
  // level: -1 to 1, from strict to generous. Dim cells next to bright ones count too, so the split is made on the square root.
  threshold(flat, w, h, diameter, level, kind = 'light') {
    const T = Calc.tune[kind];
    // A few very bright cells would push the limit above the pale ones, so brightness is capped at that of an ordinary cell.
    const some = flat.filter((_, i) => i % 7 === 0), high = Calc.quantile(some, 0.998) || 1;
    const first = Calc.otsu(Calc.histogram(some.map((v) => Math.sqrt(Math.min(v, high))), Math.sqrt(high))).at / 255;
    const top = Math.min(high, T.cap * Calc.quantile(some.filter((v) => v > first * first * high), 0.5)) || high;
    const root = Float32Array.from(flat, (v) => Math.sqrt(Math.min(v, top) / top));
    const noise = Calc.noise(flat);
    const global = Math.max(Calc.otsu(Calc.histogram(root, 1)).at / 255, Math.sqrt(Math.min(1, 4 * noise / top)));
    const g = Calc.clamp(global * T.gain * 2 ** (-level * 1.5), 0.02, 0.98);
    // The edge of a cell lies where the brightness is about half that of the cell itself, also next to brighter ones.
    const near = Calc.blur(root, w, h, diameter * Calc.tune.local), mask = new Uint8Array(w * h);
    const peak = Calc.highest(Calc.blur(root, w, h, diameter * 0.1), w, h, Math.round(diameter * Calc.tune.reach));
    for (let i = 0; i < mask.length; i++) mask[i] = root[i] > g && root[i] > near[i] * T.ratio && root[i] > peak[i] * T.half ? 1 : 0;
    return { mask, root, at: g };
  },
  highest(a, w, h, r) { // the highest value within r pixels, horizontally and vertically
    const line = (from, to, o, step, n) => {
      const q = new Int32Array(n);
      let head = 0, tail = 0;
      for (let i = 0; i < n + r; i++) {
        if (i < n) { const v = from[o + i * step]; while (tail > head && from[o + q[tail - 1] * step] <= v) tail--; q[tail++] = i; }
        if (i >= r) { while (q[head] < i - 2 * r) head++; to[o + (i - r) * step] = from[o + q[head] * step]; }
      }
    };
    const one = new Float32Array(a.length), two = new Float32Array(a.length);
    for (let y = 0; y < h; y++) line(a, one, y * w, 1, w);
    for (let x = 0; x < w; x++) line(one, two, x, w, h);
    return two;
  },
  // Set on the training photos of three published collections (see the README), never on the photos used for the final test.
  tune: {
    // cap: how far above an ordinary cell brightness still counts; ratio: least brightness compared with the surroundings;
    // half: least brightness compared with the brightest spot nearby; gain: factor on the global limit; neck: see split().
    light: { cap: 2, ratio: 0.8, half: 0.75, gain: 1, neck: 0.92 },
    dark: { cap: 1.5, ratio: 0, half: 0.6, gain: 0.9, neck: 0.96 },
    outline: { cap: 1.5, ratio: 0, half: 0.4, gain: 1, neck: 0.92 },
    // Parts of a cell width, unless stated otherwise.
    local: 1, reach: 0.4, fine: 0.08, wide: 0.4, smooth: 0.06, rough: 0.08, fineHalo: 0.04,
    halo: 0.28, rim: 2, small: 0.45, // halo: part of the brightest rim; rim: in units of rough; small: part of the radius
    size: 26, begin: 40, mid: 0.35, // size: pixels per cell while working; begin and mid: see estimate()
  },
  noise(a) { // from the lower half: the background without the cells
    const some = a.filter((_, i) => i % 7 === 0), m = Calc.quantile(some, 0.25);
    return 1.4826 * Calc.quantile(some.filter((v) => v <= 2 * m + 1).map((v) => Math.abs(v - m)), 0.5);
  },
  // Opens the mask (removes threads and specks) and fills holes smaller than a cell.
  tidy(mask, w, h, diameter) {
    const r = Math.max(0.8, diameter * 0.08);
    const inside = Calc.distance(mask, w, h), core = Uint8Array.from(inside, (d) => (d > r ? 0 : 1)), back = Calc.distance(core, w, h);
    const out = Uint8Array.from(back, (d) => (d <= r ? 1 : 0));
    const most = diameter * diameter * 0.8, seen = new Uint8Array(w * h), stack = [];
    for (let i = 0; i < out.length; i++) {
      if (out[i] || seen[i]) continue;
      const hole = [];
      let edge = false;
      seen[i] = 1; stack.push(i);
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p - x) / w;
        if (hole.length <= most) hole.push(p);
        if (!x || !y || x === w - 1 || y === h - 1) edge = true;
        if (x && !out[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
        if (x < w - 1 && !out[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
        if (y && !out[p - w] && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
        if (y < h - 1 && !out[p + w] && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
      }
      if (!edge && hole.length <= most) for (const p of hole) out[p] = 1;
    }
    return out;
  },
  // Exact distance from every pixel in the mask to the nearest pixel outside it (Felzenszwalb and Huttenlocher, 2012).
  // The edge of the photo does not count as outside, so a cell that is cut off keeps its shape.
  distance(mask, w, h) {
    const INF = 1e12, d = new Float64Array(w * h), n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
    const line = (o, step, length) => {
      let k = 0;
      for (let q = 0; q < length; q++) f[q] = d[o + q * step];
      v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < length; q++) {
        let s;
        do { s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); } while (s <= z[k] && --k >= 0);
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < length; q++) { while (z[k + 1] < q) k++; d[o + q * step] = (q - v[k]) ** 2 + f[v[k]]; }
    };
    for (let x = 0; x < w; x++) line(x, w, h);
    for (let y = 0; y < h; y++) line(y * w, 1, w);
    return Float32Array.from(d, (x) => Math.min(1e5, Math.sqrt(x)));
  },

  // ---------- 4. split touching cells ----------
  // Fills from the middle of every cell outwards. Where two meet, they stay apart only if the neck between them is clearly
  // narrower than the smaller of the two. split: -1 (hardly ever) to 1 (quickly).
  split(mask, root, w, h, diameter, split, glow = 1, kind = 'light') {
    const far = Calc.distance(mask, w, h), fine = Calc.blur(root, w, h, diameter * Calc.tune.fine), wide = Calc.blur(root, w, h, diameter * Calc.tune.wide);
    for (let i = 0; i < far.length; i++) if (mask[i]) far[i] *= Calc.clamp(fine[i] / (wide[i] + 0.02), 0.5, 2) ** glow;
    const d = Calc.blur(far, w, h, diameter * Calc.tune.smooth);
    const neck = Calc.clamp(Calc.tune[kind].neck + split * 0.14, 0.4, 0.995), small = diameter / 2 * Calc.tune.small;
    const steps = 1024, most = d.reduce((a, b) => Math.max(a, b), 1), bin = (i) => steps - 1 - Math.min(steps - 1, Math.floor(d[i] / most * steps));
    const start = new Uint32Array(steps + 1);
    for (let i = 0; i < d.length; i++) if (mask[i]) start[bin(i) + 1]++;
    for (let i = 0; i < steps; i++) start[i + 1] += start[i];
    const order = new Uint32Array(start[steps]), fill = start.slice();
    for (let i = 0; i < d.length; i++) if (mask[i]) order[fill[bin(i)]++] = i;
    const label = new Int32Array(w * h), parent = [0], peak = [0];
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    for (const p of order) {
      const x = p % w, y = (p - x) / w;
      let mine = 0, near = 0, top = -1;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        if (x + a < 0 || y + b < 0 || x + a >= w || y + b >= h) continue;
        const l = label[p + b * w + a];
        if (!l) continue;
        if (d[p + b * w + a] > top) { top = d[p + b * w + a]; near = l; }
        const other = find(l);
        if (!mine) { mine = other; continue; }
        if (other === mine) continue;
        const [lo, hi] = peak[other] < peak[mine] ? [other, mine] : [mine, other];
        if (d[p] > neck * peak[lo] || peak[lo] < small) { parent[lo] = hi; mine = hi; } else mine = hi;
      }
      if (!mine) { mine = parent.length; parent.push(mine); peak.push(d[p]); }
      label[p] = near || mine;
    }
    const names = new Int32Array(parent.length);
    const peaks = [0];
    for (let i = 0; i < label.length; i++) if (label[i]) { const r = find(label[i]); if (!names[r]) { names[r] = peaks.length; peaks.push(peak[r]); } label[i] = names[r]; }
    return { label, count: peaks.length - 1, peak: peaks };
  },

  // ---------- 5. measure ----------
  measure(label, count, w, h, rgba) {
    const cells = Array.from({ length: count }, () => ({ area: 0, x: 0, y: 0, r: 0, g: 0, b: 0, sides: 0 }));
    for (let i = 0; i < label.length; i++) {
      if (!label[i]) continue;
      const c = cells[label[i] - 1], x = i % w, y = (i - x) / w;
      c.area++; c.x += x; c.y += y; c.r += rgba[i * 4]; c.g += rgba[i * 4 + 1]; c.b += rgba[i * 4 + 2];
      c.sides |= (x ? 0 : 1) | (y ? 0 : 2) | (x < w - 1 ? 0 : 4) | (y < h - 1 ? 0 : 8); // left, top, right, bottom
    }
    cells.forEach((c, i) => { c.id = i + 1; for (const k of ['x', 'y', 'r', 'g', 'b']) c[k] /= c.area; c.x += 0.5; c.y += 0.5; });
    return cells;
  },
  // Gives every cell its outline: walks along the pixel edges from the top left corner, with the cell on the right, then smooths the steps.
  trace(label, w, h, cells, k) {
    const wanted = new Map(cells.map((c) => [c.id, c])), at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : label[y * w + x]);
    for (let i = 0; i < label.length && wanted.size; i++) {
      const c = wanted.get(label[i]);
      if (!c) continue;
      wanted.delete(c.id);
      const x0 = i % w, y0 = (i - x0) / w, pts = [];
      let x = x0, y = y0, dir = 0; // 0 right, 1 down, 2 left, 3 up
      do {
        pts.push([x, y]);
        x += [1, 0, -1, 0][dir]; y += [0, 1, 0, -1][dir];
        const left = [at(x, y - 1), at(x, y), at(x - 1, y), at(x - 1, y - 1)][dir] === c.id, right = [at(x, y), at(x - 1, y), at(x - 1, y - 1), at(x, y - 1)][dir] === c.id;
        if (left) dir = (dir + 3) % 4; else if (!right) dir = (dir + 1) % 4;
      } while (x !== x0 || y !== y0);
      const n = pts.length, r = n > 24 ? 2 : 1;
      c.outline = pts.map((_, j) => {
        let a = 0, b = 0;
        for (let q = -r; q <= r; q++) { const p = pts[(j + q + n) % n]; a += p[0]; b += p[1]; }
        return [a / (2 * r + 1) / k, b / (2 * r + 1) / k];
      }).filter((_, j) => n < 16 || j % 2 === 0);
    }
  },
  // Makes the picture smaller by averaging; k is the new size over the old one.
  shrink(rgba, w, h, k) {
    if (k >= 1) return { rgba, w, h, k: 1 };
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), sum = new Float32Array(W * H * 4), out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < h; y++) {
      const Y = Math.min(H - 1, Math.floor(y * H / h)) * W;
      for (let x = 0; x < w; x++) {
        const q = (Y + Math.min(W - 1, Math.floor(x * W / w))) * 4, p = (y * w + x) * 4;
        sum[q] += rgba[p]; sum[q + 1] += rgba[p + 1]; sum[q + 2] += rgba[p + 2]; sum[q + 3]++;
      }
    }
    for (let q = 0; q < sum.length; q += 4) { for (let c = 0; c < 3; c++) out[q + c] = sum[q + c] / sum[q + 3]; out[q + 3] = 255; }
    return { rgba: out, w: W, h: H, k: W / w };
  },
  pieces({ rgba, w, h }, d, o) {
    const { s, kind, halo } = Calc.signal(rgba, w, h, o, d);
    const soft = Calc.blur(s, w, h, Math.max(0.7, d * 0.04)), flat = Calc.level(soft, w, h, Math.max(48, d * 5, Math.max(w, h) / 8));
    const { mask, root } = Calc.threshold(flat, w, h, d, o.level, kind);
    if (halo) { // the bright rim around an unstained cell keeps it apart from the next one; what lies outside the rim goes too
      const deep = Calc.distance(mask, w, h), rim = Calc.tune.rim * Math.max(1, d * Calc.tune.rough) + 1;
      for (let i = 0; i < mask.length; i++) if (halo[i] || deep[i] < rim) mask[i] = 0;
    }
    const clean = Calc.tidy(mask, w, h, d);
    const { label, count, peak } = Calc.split(clean, root, w, h, d, o.split, halo ? 0 : 1, kind);
    return { label, peak, cells: Calc.measure(label, count, w, h, rgba) };
  },
  // The usual cell width, from the widest circle that fits in each piece; clumps hardly raise that. Weighted by surface, so dust does not count.
  // Starts on a small copy, and takes a larger one if the cells turn out to be tiny.
  estimate(rgba, w, h, o) {
    const size = Math.max(w, h);
    for (let side = 480; ; side *= 2) {
      const pic = Calc.shrink(rgba, w, h, side / size), long = Math.max(pic.w, pic.h);
      let d = Math.max(8, long / Calc.tune.begin);
      for (let turn = 0; turn < 4; turn++) {
        const { cells, peak } = Calc.pieces(pic, d, o);
        const list = cells.filter((c) => c.area >= 12).map((c) => ({ a: Math.min(c.area, 4 * peak[c.id] ** 2), r: peak[c.id] })).sort((a, b) => a.r - b.r);
        const part = list.reduce((a, c) => a + c.a, 0) * Calc.tune.mid;
        let sum = 0;
        const next = list.length ? Calc.clamp(2 * list.find((c) => (sum += c.a) >= part).r, 5, long / 2) : long / 25;
        const done = Math.abs(next - d) < d * 0.07;
        d = next;
        if (done) break;
      }
      if (d >= 13 || pic.k === 1 || side > 3000) return Math.max(3, Math.round(d / pic.k));
    }
  },
  // ---------- which cells count, and corrections ----------
  box(c) {
    if (!c.outline) return [c.x, c.y, c.x, c.y];
    let [a, b, d, e] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of c.outline) { a = Math.min(a, x); b = Math.min(b, y); d = Math.max(d, x); e = Math.max(e, y); }
    return [a, b, d, e];
  },
  // frame: [left, top, right, bottom]. rule: all = the middle of the cell lies in the frame; whole = nothing touches the edge;
  // two = cells on the left and top edge count, cells on the right and bottom edge do not (the usual rule for a counting frame).
  counts(c, [l, t, r, b], rule, slack = 0) {
    const [x0, y0, x1, y1] = Calc.box(c);
    if (rule === 'two') return x1 > l && y1 > t && x1 < r - slack && y1 < b - slack;
    if (rule === 'whole') return x0 > l + slack && y0 > t + slack && x1 < r - slack && y1 < b - slack;
    return c.x >= l && c.x < r && c.y >= t && c.y < b;
  },
  inside(c, x, y, reach) {
    if (!c.outline) return Math.hypot(c.x - x, c.y - y) <= reach;
    let odd = false;
    for (let i = 0, j = c.outline.length - 1; i < c.outline.length; j = i++) {
      const [a, b] = c.outline[i], [d, e] = c.outline[j];
      if (b > y !== e > y && x < (d - a) * (y - b) / (e - b) + a) odd = !odd;
    }
    return odd;
  },
  // Puts the corrections of the person on top of what was found. They are kept by position, so they survive a new count with other settings.
  // group: 0 to 3; in a blood smear the program fills in 0 to 2 itself. A sort gives every cell without a group of its own the group whose colour is nearest.
  correct(found, edits, reach) {
    let cells = found.map((c) => ({ ...c, group: c.group ?? 0, own: false }));
    const hit = (x, y) => cells.findLast((c) => !c.outline && Calc.inside(c, x, y, reach)) ?? cells.find((c) => c.outline && Calc.inside(c, x, y, reach));
    for (const e of edits) {
      if (e.kind === 'add') { if (!hit(e.x, e.y)) cells.push({ x: e.x, y: e.y, area: null, group: e.group, own: true }); }
      else if (e.kind === 'sort') { for (const c of cells) if (!c.own && c.area !== null) c.group = Calc.nearest(c, e.colours); }
      else {
        const c = hit(e.x, e.y);
        if (!c) continue;
        if (e.kind === 'drop') cells = cells.filter((o) => o !== c); else { c.group = e.group; c.own = true; }
      }
    }
    return cells;
  },
  nearest(c, colours) {
    let best = 0, least = Infinity;
    colours.forEach((k, g) => { const d = k ? (k[0] - c.r) ** 2 + (k[1] - c.g) ** 2 + (k[2] - c.b) ** 2 : Infinity; if (d < least) { least = d; best = g; } });
    return best;
  },
  // The mean colour per group, from the cells that the person put in a group. Null if fewer than two groups have an example.
  examples(cells) {
    const colours = [0, 1, 2, 3].map((g) => {
      const own = cells.filter((c) => c.own && c.group === g && c.area !== null);
      return own.length ? ['r', 'g', 'b'].map((k) => own.reduce((a, c) => a + c[k], 0) / own.length) : null;
    });
    return colours.filter(Boolean).length > 1 ? colours : null;
  },

  // Everything together. rgba: the pixels; options: see defaults. The work is done on a copy in which a cell is about 26 pixels wide.
  // Positions and sizes are in pixels of the photo itself; label belongs to the copy, which is k times the size.
  find(rgba, w, h, options = {}) {
    if (options.cells === 'smear') return Calc.smear(rgba, w, h, { ...Calc.defaults, ...options });
    const o = { ...Calc.defaults, ...options }, first = Calc.signal(...Object.values(Calc.shrink(rgba, w, h, 800 / Math.max(w, h))).slice(0, 3), o);
    o.cells = first.kind; o.source = first.name;
    const diameter = o.diameter || Calc.estimate(rgba, w, h, o);
    const pic = Calc.shrink(rgba, w, h, Math.min(Calc.tune.size / diameter, Math.sqrt(4e6 / (w * h)))), { k } = pic, d = diameter * k, { label, cells } = Calc.pieces(pic, d, o);
    const full = Math.PI * d * d / 4, kept = cells.filter((c) => c.area >= full * o.min * (c.sides ? 0.5 : 1));
    Calc.trace(label, pic.w, pic.h, kept, k);
    for (const c of kept) { c.x /= k; c.y /= k; c.area /= k * k; }
    return { cells: kept, label, w: pic.w, h: pic.h, k, diameter, kind: first.kind, source: first.name };
  },
};
globalThis.Calc = Calc;
