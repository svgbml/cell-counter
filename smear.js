'use strict';
// Blood smears: red cells, white cells and platelets, each counted on its own.
// Red cells lie over each other in a smear, which a watershed can't take apart. But every red cell keeps its own round edge, also where it lies
// under another one. So here the edge is what counts: a circle is a red cell if enough of its edge can be seen in the photo.
// White cells and platelets are found on colour: Giemsa-like stains make them take up red light, which red cells hardly do.
Object.assign(Calc, {
  smearTune: {
    size: 36, cap: 1.2, begin: 0.8, gain: 0.6, half: 0.5, nuclear: 0.2, black: 0.4, // size: pixels per red cell while working; cap and gain: see smearPieces()
    purple: 0.45, faint: 0.3, least: 0.1, // how purple a nucleus and a platelet must be, as part of the darkness of a red cell; least: in density
    nucleus: 0.16, body: 0.25, gap: 0.3, // least surface of a nucleus, how far the cell reaches beyond it, and how far the lobes may lie apart
    plateletMin: 0.012, plateletMax: 0.2, ring: 0.75, // surfaces compared with a red cell; ring: see platelets
    neck: 0.75, solid: 0.93, single: 1.35, // an outline without dents and not much larger than one cell is one cell
    radii: [0.62, 0.7, 0.78, 0.87, 0.97, 1.08, 1.2, 1.33], rays: 36, window: 0.07, edge: 0.6, keep: 0.4, inside: 0.75, apart: 0.5, close: 0.33, doubt: 0.15, rest: 0.3, reach: 1.12, prior: 0.35, deep: 0.2, take: 0.2, own: 0.4, sure: 0.65, pale: 0.55, blue: 0.35, light: 0.25, deepest: 0.25, slim: 0.3, pink: 0.62, rose: 0.22,
  },
  // Optical density per colour, with the glass at 0: how much light of that colour the cell takes away (Lambert-Beer).
  density(rgba, w, h, d) {
    return ['red', 'green', 'blue'].map((c) => {
      const a = Calc.blur(Calc.channel(rgba, c), w, h, Math.max(0.5, d * 0.02)), od = a.map((v) => -100 * Math.log((v + 2) / 257));
      return Calc.level(od, w, h, Math.max(48, d * 5, Math.max(w, h) / 6), true).map((v) => v / 100);
    });
  },
  pieceList(mask, w, h) { // the separate pieces of a mask, each as a list of pixels
    const seen = new Uint8Array(mask.length), out = [];
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || seen[i]) continue;
      const list = [i];
      seen[i] = 1;
      for (let n = 0; n < list.length; n++) {
        const p = list[n], x = p % w;
        for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < mask.length && mask[q] && !seen[q]) { seen[q] = 1; list.push(q); }
      }
      out.push(list);
    }
    return out;
  },
  // Sharing out the pixels can leave a few loose ones; every cell keeps only its largest piece.
  whole(label, w, h) {
    const seen = new Uint8Array(label.length), best = new Map();
    for (let i = 0; i < label.length; i++) {
      const l = label[i];
      if (!l || seen[i]) continue;
      const list = [i];
      seen[i] = 1;
      for (let n = 0; n < list.length; n++) {
        const p = list[n], x = p % w;
        for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < label.length && label[q] === l && !seen[q]) { seen[q] = 1; list.push(q); }
      }
      const old = best.get(l), lose = !old || old.length < list.length ? old : list;
      if (lose !== list) best.set(l, list);
      for (const p of lose ?? []) label[p] = 0;
    }
  },
  // Surface of the piece compared with a rubber band around it: 1 = no dents.
  solidity(list, w) {
    const rows = new Map();
    for (const p of list) { const x = p % w, y = (p - x) / w, r = rows.get(y); if (!r) rows.set(y, [x, x + 1]); else { if (x < r[0]) r[0] = x; if (x + 1 > r[1]) r[1] = x + 1; } }
    const pts = [];
    for (const [y, [a, b]] of [...rows].sort((p, q) => p[0] - q[0])) pts.push([a, y], [a, y + 1], [b, y], [b, y + 1]);
    pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), hull = [];
    for (const way of [pts, pts.slice().reverse()]) {
      const from = hull.length;
      for (const p of way) { while (hull.length >= from + 2 && turn(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop(); hull.push(p); }
      hull.pop();
    }
    let area = 0;
    hull.forEach((p, i) => { const q = hull[(i + 1) % hull.length]; area += p[0] * q[1] - p[1] * q[0]; });
    return list.length / Math.max(1, Math.abs(area) / 2);
  },
  fat(mask, w, h, r) { return Uint8Array.from(Calc.distance(Uint8Array.from(mask, (v) => (v ? 0 : 1)), w, h), (v) => (v <= r ? 1 : 0)); },
  thin(mask, w, h, r) { return Uint8Array.from(Calc.distance(mask, w, h), (v) => (v > r ? 1 : 0)); },

  // How dark a red cell is at least. Dark nuclei may not pull the limit up, so everything is cut off just above the darkness of an ordinary red cell first.
  smearLimit([R, G, B], level, gain) {
    const T = Calc.smearTune, sample = G.filter((_, i) => i % 5 === 0 && R[i] - B[i] < T.nuclear);
    let limit = 0, cap = Calc.quantile(sample, 0.995);
    for (let turn = 0; turn < 3; turn++) {
      limit = Calc.otsu(Calc.histogram(sample.map((v) => Calc.clamp(v, 0, cap)), cap)).at / 255 * cap;
      cap = Math.min(cap, T.cap * Calc.quantile(sample.filter((v) => v > limit), 0.4));
    }
    return limit * gain * 2 ** (-level * 1.5);
  },
  // The width of a red cell, from the widest circle that fits in each piece.
  smearSize(rgba, w, h, o) {
    for (let side = 400; ; side *= 2) {
      const pic = Calc.shrink(rgba, w, h, side / Math.max(w, h)), long = Math.max(pic.w, pic.h), ones = new Float32Array(pic.w * pic.h).fill(1);
      let d = long / 10;
      for (let turn = 0; turn < 5; turn++) {
        const [R, G, B] = Calc.density(pic.rgba, pic.w, pic.h, d), limit = Calc.smearLimit([R, G, B], o.level, Calc.smearTune.begin);
        const mask = Calc.tidy(Uint8Array.from(G, (v, i) => (v > limit && R[i] - B[i] < Calc.smearTune.nuclear ? 1 : 0)), pic.w, pic.h, d), { label, peak } = Calc.split(mask, ones, pic.w, pic.h, d, 0, 0, 'dark');
        const area = new Float64Array(peak.length);
        for (const l of label) if (l) area[l]++;
        const list = [...area].map((v, i) => ({ a: Math.min(v, 4 * peak[i] ** 2), r: peak[i] })).filter((c) => c.a > 12).sort((p, q) => p.r - q.r), half = list.reduce((s, c) => s + c.a, 0) * Calc.smearTune.half;
        let sum = 0;
        const next = list.length ? Calc.clamp(2 * list.find((c) => (sum += c.a) >= half).r, 5, long / 2) : long / 20, done = Math.abs(next / d - 1) < 0.07;
        d = next;
        if (done) break;
      }
      if (d >= 13 || pic.k === 1 || side > 3000) return Math.max(5, 1.12 * d / pic.k);
    }
  },

  smearPieces({ rgba, w, h }, d, o) {
    const T = Calc.smearTune, [R, G, B] = Calc.density(rgba, w, h, d), full = Math.PI * d * d / 4;
    // --- where is something? ---
    const limitG = Calc.smearLimit([R, G, B], o.level, T.gain);
    const soft = Calc.blur(G, w, h, d * 0.025), raw = Uint8Array.from(soft, (v) => (v > limitG ? 1 : 0)), mask = Calc.tidy(raw, w, h, d);
    // --- purple: the part of the colour that a red cell of the same darkness would not have ---
    const some = [];
    for (let i = 0; i < mask.length; i += 5) if (raw[i]) some.push(i);
    const strong = Calc.quantile(some.map((i) => G[i]), 0.5) || 1, slope = Calc.quantile(some.filter((i) => G[i] > strong * 0.5).map((i) => (R[i] - B[i]) / G[i]), 0.4);
    const purple = Calc.blur(R.map((v, i) => v - B[i] - slope * Math.max(0, G[i])), w, h, d * 0.03);
    const middle = Calc.quantile(some.map((i) => purple[i]), 0.4), spread = 1.4826 * Calc.quantile(some.filter((i) => purple[i] < middle).map((i) => middle - purple[i]), 0.5), limit = Math.max(T.least, 4 * spread, strong * T.faint);
    const high = Math.max(limit * 1.3, strong * T.purple, T.deepest);
    // Black dirt takes away blue light as well; stain does not.
    const blue = (p) => { let r = 0, g = 0, b = 0; for (const i of p) { r += R[i]; g += G[i]; b += B[i]; } return r - b > T.blue * r || (r < T.pink * g && r > T.rose * g); };
    // --- white cells: large purple nuclei; lobes that lie close together belong to one cell ---
    const nuclei = new Uint8Array(w * h), big = Uint8Array.from(purple, (v) => (v > high ? 1 : 0));
    for (const p of Calc.pieceList(Calc.fat(Calc.thin(big, w, h, d * 0.05), w, h, d * 0.05), w, h)) if (p.length > full * T.nucleus * 0.4) for (const i of p) nuclei[i] = 1;
    const joined = Calc.thin(Calc.fat(nuclei, w, h, d * T.gap / 2), w, h, d * T.gap / 2), white = new Int32Array(w * h), whites = [];
    for (const p of Calc.pieceList(joined, w, h)) { const own = p.filter((i) => nuclei[i]).length; if (own >= full * T.nucleus && blue(p)) { whites.push(p); for (const i of p) white[i] = whites.length; } }
    if (whites.length) {
      const far = Calc.distance(Uint8Array.from(white, (v) => (v ? 0 : 1)), w, h);
      const around = Uint8Array.from(far, (v, i) => (v <= d * T.body && (white[i] || (G[i] > strong * 0.12 && purple[i] > limit * 0.35)) ? 1 : 0));
      let edge = whites.flat();
      while (edge.length) { // grows from the nucleus through the cytoplasm
        const next = [];
        for (const p of edge) { const x = p % w; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < white.length && around[q] && !white[q]) { white[q] = white[p]; next.push(q); } }
        edge = next;
      }
    }
    // --- platelets: small purple spots that do not lie inside a red cell ---
    const spots = [], spot = new Uint8Array(w * h);
    const stained = Calc.pieceList(Uint8Array.from(purple, (v, i) => (v > limit && !white[i] ? 1 : 0)), w, h);
    // A small spot that lies on its own needs less colour.
    const alone = Calc.pieceList(raw, w, h).filter((p) => p.length <= full * T.plateletMax && !p.some((i) => white[i]) && p.reduce((a, i) => a + purple[i], 0) / p.length > limit * T.light);
    for (const p of [...alone, ...stained]) {
      if (p.some((i) => spot[i])) continue;
      if (p.length < full * T.plateletMin || p.length > full * T.plateletMax) continue;
      const box = p.reduce((b, i) => { const x = i % w, y = (i - x) / w; return [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; }, [w, h, 0, 0]);
      if (Math.max(box[2] - box[0], box[3] - box[1]) > d * 0.75 || p.length < T.slim * Math.max(box[2] - box[0] + 1, box[3] - box[1] + 1) ** 2 || Calc.solidity(p, w) < 0.6 || !blue(p)) continue;
      const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, r = Math.max(box[2] - box[0], box[3] - box[1]) / 2 + d * 0.12;
      let red = 0, pale = 0, n = 0;
      for (let a = 0; a < 24; a++) { const x = Math.round(cx + r * Math.cos(a * Math.PI / 12)), y = Math.round(cy + r * Math.sin(a * Math.PI / 12)); if (x < 0 || y < 0 || x >= w || y >= h) continue; n++; if (white[y * w + x]) pale++; else if (mask[y * w + x]) red++; }
      if (!n || red / n > T.ring || pale / n > 0.3) continue;
      spots.push(p); for (const i of p) spot[i] = 1;
    }
    // --- red cells: what is left ---
    // Black dirt, such as the needle in an eyepiece, takes away as much red light as green; a red cell does not.
    const share = Calc.quantile(some.filter((i) => G[i] > strong * 0.5).map((i) => R[i] / G[i]), 0.4);
    const black = Calc.thin(Uint8Array.from(R, (v, i) => (v - share * G[i] > T.black * strong && !white[i] && v - B[i] < T.blue * v && v > T.pink * G[i] ? 1 : 0)), w, h, d * 0.06);
    const near = Calc.fat(Uint8Array.from(spot, (v, i) => v | black[i]), w, h, d * 0.06), redMask = Uint8Array.from(mask, (v, i) => (v && !white[i] && !near[i] ? 1 : 0));
    const label = new Int32Array(w * h), kinds = [];
    const circles = Calc.redCells(Calc.tidy(redMask, w, h, d), G, w, h, d, o, label, kinds);
    whites.forEach((_, n) => { kinds.push(1); for (let i = 0; i < white.length; i++) if (white[i] === n + 1) label[i] = kinds.length; });
    spots.forEach((p) => { kinds.push(2); for (const i of p) label[i] = kinds.length; });
    Calc.whole(label, w, h);
    const cells = Calc.measure(label, kinds.length, w, h, rgba);
    cells.forEach((c, i) => { c.group = kinds[i]; });
    return { label, cells: cells.filter((c) => c.area), alone: circles.alone };
  },

  redCells(mask, G, w, h, d, o, label, kinds) {
    const T = { ...Calc.smearTune, keep: Calc.smearTune.keep - 0.15 * o.split }, full = Math.PI * d * d / 4, all = [];
    const s = Calc.blur(G, w, h, Math.max(0.6, d * 0.03)), gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; gx[i] = (s[i + 1] - s[i - 1]) / 2; gy[i] = (s[i + w] - s[i - w]) / 2; }
    const rim = Calc.distance(mask, w, h), steep = [];
    for (let i = 0; i < mask.length; i += 3) if (mask[i] && rim[i] < 2) steep.push(Math.hypot(gx[i], gy[i]));
    const usual = (Calc.quantile(steep, 0.5) || 1) * T.edge;
    const rays = Array.from({ length: T.rays }, (_, a) => [Math.cos(2 * Math.PI * a / T.rays), Math.sin(2 * Math.PI * a / T.rays)]);
    const used = new Uint8Array(w * h);
    // Part of the circle on which the photo gets lighter outwards, as at the edge of a cell. Rays that leave the photo are left out.
    const look = (cx, cy, r, take) => {
      let sum = 0, n = 0;
      const wide = Math.max(1, r * T.window);
      for (const [a, b] of rays) {
        let best = 0, at = -1, out = false;
        for (let t = -wide; t <= wide + 0.01; t += 1) {
          const x = Math.round(cx + a * (r + t)), y = Math.round(cy + b * (r + t));
          if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) { out = true; continue; }
          const i = y * w + x, v = used[i] ? 0 : -(gx[i] * a + gy[i] * b);
          if (v > best) { best = v; at = i; }
        }
        if (out && at < 0) continue;
        n++; sum += Math.min(1, best / usual);
        if (take) {
          for (let t = -r * T.take; t <= r * T.take; t++) for (const v of [-0.33, 0, 0.33]) {
            const [p, q] = [a - b * v * 2 * Math.PI / T.rays, b + a * v * 2 * Math.PI / T.rays], x = Math.round(cx + p * (r + t)), y = Math.round(cy + q * (r + t));
            if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
            const i = y * w + x, g = Math.hypot(gx[i], gy[i]);
            if (g && -(gx[i] * a + gy[i] * b) / g > 0.7) used[i] = 1;
          }
        }
      }
      return n < T.rays * 0.45 ? 0 : sum / n;
    };
    const name = (list) => { kinds.push(0); for (const i of list) label[i] = kinds.length; };
    const prior = (r) => 1 - T.prior * Math.abs(Math.log(2 * r / d));
    const rest = new Uint8Array(w * h), owner = new Map();
    const near = (kept, i, reach) => {
      const x = i % w, y = (i - x) / w;
      let best = null, least = reach;
      for (const c of kept) { const v = Math.hypot(c.x - x, c.y - y) / c.r; if (v < least) { least = v; best = c; } }
      return best;
    };
    const rimOf = (list) => list.some((i) => i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1);
    all.alone = [];
    // Cells that only just touch are cut apart first: there the neck is much narrower than the cells.
    const loose = Calc.split(mask, G, w, h, d, (T.neck - Calc.tune.dark.neck) / 0.14, 0, 'dark'), lists = Array.from({ length: loose.count }, () => []);
    for (let i = 0; i < mask.length; i++) if (loose.label[i]) lists[loose.label[i] - 1].push(i);
    for (const list of lists) {
      if (list.length < full * 0.08) continue;
      if (list.length < full * T.single && Calc.solidity(list, w) > T.solid) { name(list); const e = rimOf(list); if (!e && list.length > full * 0.25) all.alone.push(list.length); continue; }
      const found = [], step = d > 24 ? 2 : 1;
      for (const i of list) {
        const x = i % w, y = (i - x) / w;
        if (x % step || y % step || rim[i] < d * T.deep) continue;
        let top = 0, best = 0;
        for (const f of T.radii) { const v = look(x, y, f * d / 2, false) * prior(f * d / 2); if (v > top) { top = v; best = f * d / 2; } }
        if (top > T.keep) found.push({ x, y, r: best, v: top });
      }
      found.sort((a, b) => b.v - a.v);
      const kept = [];
      while (found.length) {
        const c = found.shift(), gap = Math.min(...kept.map((k) => Math.hypot(k.x - c.x, k.y - c.y))) / d;
        if (gap < T.close || (gap < T.apart && c.v < T.keep + T.doubt)) continue; // two cells almost on top of each other: only if the edge is clear
        if (kept.length) { // the edge that an earlier circle took does not count again
          const v = look(c.x, c.y, c.r, false) * prior(c.r);
          if (v < T.keep + (gap < T.apart ? T.doubt : 0)) continue;
          if (v < c.v - 0.02) { c.v = v; let i = found.findIndex((q) => q.v <= v); if (i < 0) i = found.length; if (i) { found.splice(i, 0, c); continue; } }
        }
        let inside = 0, n = 0; // the disc has to lie on the cells
        for (let y = -c.r; y <= c.r; y += 2) for (let x = -c.r; x <= c.r; x += 2) { if (x * x + y * y > c.r * c.r) continue; const X = Math.round(c.x + x), Y = Math.round(c.y + y); if (X < 0 || Y < 0 || X >= w || Y >= h) continue; n++; inside += mask[Y * w + X]; }
        if (inside / n < (c.v > T.sure ? T.pale : T.inside)) continue; // a cell with a round edge all around may be pale in the middle
        c.seen = n * 4;
        kept.push(c); look(c.x, c.y, c.r, true);
      }
      // A circle that adds hardly any surface of its own is not a cell but a bulge of its neighbour.
      for (let again = true; again && kept.length > 1;) {
        again = false;
        const own = new Map(kept.map((c) => [c, 0]));
        for (const i of list) { const c = near(kept, i, 1); if (c) own.set(c, own.get(c) + 1); }
        const [c, v] = [...own].map(([c, v]) => [c, v / c.seen]).sort((a, b) => a[1] - b[1])[0];
        if (v < T.own) { kept.splice(kept.indexOf(c), 1); again = true; }
      }
      for (const c of kept) {
        kinds.push(0); c.id = kinds.length;
        for (let y = -Math.floor(c.r); y <= c.r; y++) for (let x = -Math.floor(c.r); x <= c.r; x++) { const X = c.x + x, Y = c.y + y; if (x * x + y * y < c.r * c.r * 0.6 && X >= 0 && Y >= 0 && X < w && Y < h && !mask[Y * w + X] && !label[Y * w + X]) label[Y * w + X] = c.id; }
      }
      all.push(...kept);
      owner.set(list, kept);
      // Every pixel goes to the circle it lies deepest in.
      for (const i of list) { const c = near(kept, i, T.reach); if (c) label[i] = c.id; else rest[i] = 1; }
    }
    // What no circle covers is a cell too, if it is large enough.
    const cores = Calc.fat(Calc.thin(rest, w, h, d * 0.12), w, h, d * 0.12).map((v, i) => (v && rest[i] ? 1 : 0));
    for (const p of Calc.pieceList(cores, w, h)) if (p.length > full * T.rest) name(p);
    for (const [list, kept] of owner) for (const i of list) if (!label[i]) { const c = near(kept, i, 1.35); if (c) label[i] = c.id; }
    return all;
  },
  smear(rgba, w, h, o) {
    const T = Calc.smearTune;
    let diameter = o.diameter || Calc.smearSize(rgba, w, h, o);
    const run = () => {
      const pic = Calc.shrink(rgba, w, h, Math.min(T.size / diameter, Math.sqrt(4e6 / (w * h))));
      return { pic, d: diameter * pic.k, ...Calc.smearPieces(pic, diameter * pic.k, o) };
    };
    let r = run();
    if (!o.diameter) { // better than the first guess: the size of the red cells that lie on their own
      const alone = r.alone.map((a) => 2 * Math.sqrt(a / Math.PI) / r.pic.k);
      const next = alone.length >= 4 ? Calc.quantile(alone, 0.5) : diameter;
      if (Math.abs(next / diameter - 1) > 0.08) { diameter = next; r = run(); }
      diameter = Math.round(diameter);
    }
    const { pic, d, label } = r, { k } = pic, full = Math.PI * d * d / 4;
    const kept = r.cells.filter((c) => c.group || c.area >= full * o.min * (c.sides ? 0.5 : 1));
    Calc.trace(label, pic.w, pic.h, kept, k);
    for (const c of kept) { c.x /= k; c.y /= k; c.area /= k * k; }
    return { cells: kept, label, w: pic.w, h: pic.h, k, diameter, kind: 'smear', source: 'green' };
  },
});
