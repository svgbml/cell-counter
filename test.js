// node --test    (only invented data)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
for (const f of ['kit-text', 'kit', 'tiff', 'calc', 'smear', 'example', 'text']) require(`./${f}.js`);
const read = (f) => fs.readFileSync(`${__dirname}/${f}`, 'utf8');

const found = {};
const find = (k) => (found[k] ??= (() => { const e = Example[k](); return { e, r: Calc.find(e.rgba, e.w, e.h) }; })());
const flat = (w, h, v) => { const a = new Uint8ClampedArray(w * h * 4).fill(255); for (let i = 0; i < w * h; i++) a.fill(v, i * 4, i * 4 + 3); return a; };
const disc = (a, w, x, y, r, v) => { for (let b = Math.floor(y - r); b <= y + r; b++) for (let c = Math.floor(x - r); c <= x + r; c++) if (Math.hypot(c + 0.5 - x, b + 0.5 - y) <= r) a.fill(v, (b * w + c) * 4, (b * w + c) * 4 + 3); };

test('the drawn photos: number of cells, kind and positions', () => {
  for (const [k, kind] of [['nuclei', 'light'], ['blue', 'dark']]) {
    const { e, r } = find(k);
    assert.equal(r.kind, kind);
    assert.ok(Math.abs(r.cells.length - e.cells) <= 2, `${k}: ${r.cells.length} of ${e.cells}`);
  }
  const { e, r } = find('blue');
  for (const c of e.list) assert.ok(r.cells.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < c.r / 2), `${c.x}, ${c.y}`);
});

test('size, place and outline of a cell, also after working on a smaller copy', () => {
  for (const radius of [9, 30, 75]) {
    const a = flat(700, 500, 20);
    for (const [x, y] of [[150, 130], [400, 130], [150, 370], [400, 370]]) disc(a, 700, x, y, radius, 200);
    const { cells, k } = Calc.find(a, 700, 500);
    assert.equal(cells.length, 4);
    for (const c of cells) {
      assert.ok(Math.abs(2 * Math.sqrt(c.area / Math.PI) - 2 * radius) < 0.09 * 2 * radius + 1 / k, `${radius}: ${2 * Math.sqrt(c.area / Math.PI)}`);
      assert.ok([150, 400].some((x) => Math.abs(c.x - x) < 1.5 / k) && [130, 370].some((y) => Math.abs(c.y - y) < 1.5 / k), `${c.x}, ${c.y}`);
      assert.ok(Calc.inside(c, c.x, c.y) && !Calc.inside(c, c.x + radius * 1.3, c.y));
    }
  }
});

test('touching cells are split, an oval cell is not, a rod only with a lower setting', () => {
  const a = flat(300, 200, 230);
  disc(a, 300, 80, 100, 20, 60); disc(a, 300, 117, 100, 20, 60);
  for (let x = 190; x < 215; x++) disc(a, 300, x, 60, 14, 60);
  assert.equal(Calc.find(a, 300, 200, { diameter: 38 }).cells.length, 3);
  const rod = flat(300, 200, 230);
  for (let x = 110; x < 190; x++) disc(rod, 300, x, 60, 14, 60);
  assert.equal(Calc.find(rod, 300, 200, { diameter: 38, split: -1 }).cells.length, 1);
});

test('blood smear: red cells, also over each other, white cells and platelets', () => {
  const e = Example.smear(), { cells, kind, diameter } = Calc.find(e.rgba, e.w, e.h, { cells: 'smear' }), of = (g) => cells.filter((c) => c.group === g);
  assert.equal(kind, 'smear');
  assert.ok(Math.abs(diameter - 71) < 6, `${diameter}`);
  assert.ok(Math.abs(of(0).length - e.reds.length) <= 2, `${of(0).length} red`);
  assert.equal(of(1).length, 3);
  assert.equal(of(2).length, e.spots.length);
  assert.ok(e.reds.filter((c) => of(0).some((o) => Math.hypot(o.x - c.x, o.y - c.y) < c.r * 0.6)).length >= 98);
  for (const [x, y] of e.whites) assert.ok(of(1).some((o) => Math.hypot(o.x - x, o.y - y) < 20));
  assert.equal(Calc.correct(cells, [], 30).filter((c) => c.group === 1).length, 3); // the groups come along to the screen
  assert.ok(cells.every((c) => c.outline.length > 3));
});

test('an empty photo has no cells', () => {
  assert.equal(Calc.find(flat(400, 300, 230), 400, 300, { cells: 'smear' }).cells.length, 0);
  assert.equal(Calc.find(flat(400, 300, 230), 400, 300).cells.length, 0);
  assert.equal(Calc.find(flat(400, 300, 0), 400, 300).cells.length, 0);
});

test('counting area and the three edge rules', () => {
  const square = (x, y) => ({ x, y, outline: [[x - 5, y - 5], [x + 5, y - 5], [x + 5, y + 5], [x - 5, y + 5]] });
  const frame = [0, 0, 100, 100], cells = [square(50, 50), square(-2, 50), square(2, 50), square(98, 50), square(102, 50), square(50, 2), square(50, 98), square(200, 200)];
  const which = (rule) => cells.flatMap((c, i) => (Calc.counts(c, frame, rule) ? [i] : []));
  assert.deepEqual(which('all'), [0, 2, 3, 5, 6]);
  assert.deepEqual(which('whole'), [0]);
  assert.deepEqual(which('two'), [0, 1, 2, 5]);
});

test('corrections stay with a new count, and groups follow the examples', () => {
  const { e, r } = find('blue'), reach = r.diameter / 2, live = e.list.filter((c) => !c.dead), dead = e.list.filter((c) => c.dead);
  const edits = [{ kind: 'group', ...live[0], group: 0 }, { kind: 'group', ...dead[0], group: 1 }];
  edits.push({ kind: 'sort', colours: Calc.examples(Calc.correct(r.cells, edits, reach)) });
  assert.equal(Calc.correct(r.cells, edits, reach).filter((c) => c.group === 1).length, e.dead);
  edits.push({ kind: 'drop', ...live[1] }, { kind: 'add', x: 5, y: 5, group: 2 }, { kind: 'add', x: 6, y: 6, group: 2 });
  for (const min of [0.25, 0.4]) {
    const again = Calc.correct(Calc.find(e.rgba, e.w, e.h, { min }).cells, edits, reach);
    assert.equal(again.length, r.cells.length); // one gone, one added; the second click at the same place adds nothing
    assert.equal(again.filter((c) => c.group === 2).length, 1);
  }
  assert.equal(Calc.examples(r.cells.map((c) => ({ ...c, group: 0, own: true }))), null);
});

test('statistics', () => {
  assert.equal(Calc.quantile([4, 1, 3, 2], 0.5), 2.5);
  assert.ok(Math.abs(Calc.sd([2, 4, 4, 4, 5, 5, 7, 9]) - 2.13809) < 1e-4);
  assert.equal(Calc.sd([3]), null);
});

test('TIFF: writes and reads back', async () => {
  const a = flat(6, 4, 100), tiff = Tiff.open(Tiff.write(a, 6, 4, 300)), { w, h, channels, data } = await Tiff.read(tiff, 0);
  assert.deepEqual([w, h, channels, data[0]], [6, 4, 3, 100]);
});

// ---------- the same in every tool: keep these ----------

test('tables: separators, quotes and numbers', () => {
  assert.deepEqual(Kit.parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n\r\n'), [['a', 'b'], ['x;1', 'say "hi"']]);
  assert.deepEqual(Kit.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(['12,4', '1.234,5', '1,234.5', '1.234.567', '-0.5', '1e-3', 'A1', '', '1,2,3'].map(Kit.number), [12.4, 1234.5, 1234.5, 1234567, -0.5, 0.001, null, null, null]);
  assert.equal(Kit.toCsv([['a;b', 1.5, '=1+1', '-3', null]], 'nl'), `\uFEFF"a;b";1,5;'=1+1;-3;\r\n`);
  assert.ok(Kit.isNewer('1.10.0', '1.9.3') && !Kit.isNewer('1.0.0', '1.0.0') && !Kit.isNewer('0.9.9', '1.0.0'));
});

test('Dutch and English have the same texts, and every text that is used exists', () => {
  const gaps = (s) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const T of [TEXT, KIT_TEXT]) {
    assert.deepEqual(Object.keys(T.nl).sort(), Object.keys(T.en).sort());
    for (const k of Object.keys(T.nl)) {
      assert.deepEqual(gaps(T.nl[k]), gaps(T.en[k]), k);
      assert.equal(Array.isArray(T.nl[k]) && T.nl[k].length, Array.isArray(T.en[k]) && T.en[k].length, k);
    }
  }
  const source = read('index.html') + read('app.js') + read('kit.js');
  for (const [, k] of source.matchAll(/(?:data-t="|\bt\(')(\w+)["']/g)) if (!k.endsWith('_')) assert.ok(k in TEXT.nl || k in KIT_TEXT.nl, k);
});

test('every element that the code asks for is on the page', () => {
  const html = read('index.html');
  for (const [, id] of (read('app.js') + read('kit.js')).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('the build is one file that loads nothing from elsewhere', () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const html = read(`dist/${TOOL.file}`);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!data:)|@import/);
});
