'use strict';
// The screen. kit.js supplies $, el, t, num, download, onFiles, seal and start.
const COLORS = ['#ffd60a', '#22d3ff', '#ff6fb5', '#8dff5a'], MOST = 4096;
const photos = [], names = ['', '', '', ''], typed = [false, false, false, false];
let now = -1, group = 0, tool = 'count', message = null, view = null, drag = null, cursor = null, busy = false;
const photo = () => photos[now];
const say = (...m) => { message = m; $('status').textContent = m[0] ? t(...m) : ''; };
const pause = () => new Promise((r) => setTimeout(r, 30)); // lets the browser show the last change
const isSmear = (p) => p.options.cells === 'smear';
const nameOf = (g) => names[g] || t('group', { n: g + 1 });
const plain = (n, d = 3) => (n === null || !Number.isFinite(n) ? null : Number(n.toPrecision(d + 1)));

// ---------- reading photos ----------
function canvasOf(rgba, w, h) {
  const c = el('canvas', { width: w, height: h });
  c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
  return c;
}
function fitted(source, w, h) { // k: pixels here per pixel in the file
  const k = Math.min(1, MOST / Math.max(w, h)), c = el('canvas', { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(source, 0, 0, c.width, c.height);
  return { pic: c, k };
}
// More than 8 bits: the darkest 0.1% becomes black and the brightest 0.1% white.
async function tiffLayer(tiff, index) {
  const { w, h, channels, data, bits, float } = await Tiff.read(tiff, index), rgba = new Uint8ClampedArray(w * h * 4);
  let low = 0, high = 255;
  if (bits > 8 || float) {
    const some = data.filter((v, i) => i % Math.ceil(data.length / 2e5) === 0 && Number.isFinite(v));
    low = Calc.quantile(some, 0.001); high = Calc.quantile(some, 0.999);
    if (high <= low) high = low + 1;
  }
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = ((data[i * channels + (channels === 3 ? c : 0)] - low) / (high - low)) * 255;
    rgba[i * 4 + 3] = 255;
  }
  return fitted(canvasOf(rgba, w, h), w, h);
}
async function read(file) {
  const buffer = await file.arrayBuffer(), bytes = new Uint8Array(buffer, 0, Math.min(16, buffer.byteLength));
  if (Tiff.isTiff(bytes) || Tiff.isBigTiff(bytes)) {
    const tiff = Tiff.open(buffer);
    return { ...await tiffLayer(tiff, 0), tiff, layer: 0, um: tiff.scale?.um ?? null, from: tiff.scale?.from ?? null };
  }
  let bitmap;
  try { bitmap = await createImageBitmap(new Blob([buffer], { type: file.type })); } catch { throw new TiffError('image'); }
  return { ...fitted(bitmap, bitmap.width, bitmap.height), um: null, from: null };
}
const blank = (name, more) => ({ name, options: { ...Calc.defaults }, edits: [], frame: null, result: null, cells: [], ...more });

// ---------- counting ----------
function count(p) { // finds the cells again, for the settings of this photo
  const { width: w, height: h } = p.pic;
  p.result = Calc.find(p.pic.getContext('2d').getImageData(0, 0, w, h).data, w, h, p.options);
  settle(p);
}
const frameOf = (p) => p.frame ?? [0, 0, p.pic.width, p.pic.height];
function settle(p) { // corrections, counting area and edge rule; quick, so also after every click
  p.all = Calc.correct(p.result.cells, p.edits, p.result.diameter / 2);
  const slack = p.frame ? 0 : 1.01 / p.result.k; // outlines are smoothed, so at the edge of the photo they end just inside it
  p.cells = p.all.filter((c) => Calc.counts(c, frameOf(p), p.options.edge, slack));
}
function sums(p) {
  const [l, t0, r, b] = frameOf(p), px = (r - l) * (b - t0), um = p.um ? p.um / p.k : null; // um: per pixel of the copy
  const per = [0, 1, 2, 3].map((g) => p.cells.filter((c) => c.group === g).length), sized = p.cells.filter((c) => c.area !== null && (!isSmear(p) || !c.group)); // in a smear the size is that of the red cells
  const wide = sized.length ? sized.reduce((a, c) => a + 2 * Math.sqrt(c.area / Math.PI), 0) / sized.length : null;
  return { n: p.cells.length, per, mm2: um ? px * um * um / 1e6 : null, density: um ? p.cells.length / (px * um * um / 1e6) : null,
    wide: wide === null ? null : um ? wide * um : wide / p.k, unit: um ? 'µm' : 'px', cover: p.cells.reduce((a, c) => a + c.area, 0) / px };
}
async function recount(list) {
  if (busy) return false;
  busy = true;
  try {
    for (const p of list) { say('busy'); await pause(); count(p); }
  } finally { busy = false; }
  say();
  render();
  return true;
}
async function open(files) {
  if (busy) return;
  busy = true;
  const failed = [], before = photos.length;
  for (const file of files) {
    say('busy');
    await pause();
    try { const p = blank(file.name, await read(file)); count(p); photos.push(p); } catch (e) { failed.push(`${file.name} (${t('err_' + (e.code && 'err_' + e.code in TEXT.nl ? e.code : 'image'))})`); }
  }
  busy = false;
  const n = photos.length - before;
  if (n) show(before);
  say(failed.length ? 'openedSome' : 'opened', { n: num(n), names: failed.join(', ') });
}
function show(i) { now = i; view = null; cursor = null; render(); }

// ---------- the photo ----------
const canvas = $('photo'), pen = canvas.getContext('2d');
function fit() {
  const { width: w, height: h } = photo().pic, s = Math.min(canvas.clientWidth / w, canvas.clientHeight / h) * 0.98;
  view = { s, x: (canvas.clientWidth - w * s) / 2, y: (canvas.clientHeight - h * s) / 2 };
}
const toPhoto = (e) => { const b = canvas.getBoundingClientRect(); return [(e.clientX - b.left - view.x) / view.s, (e.clientY - b.top - view.y) / view.s]; };
function zoom(f, cx = canvas.clientWidth / 2, cy = canvas.clientHeight / 2) {
  const s = Calc.clamp(view.s * f, 0.02, 40);
  view = { s, x: cx - (cx - view.x) * s / view.s, y: cy - (cy - view.y) * s / view.s };
  draw();
}
// Outlines and marks; s is the scale from photo to drawing, line the width there.
function marks(g, p, s, line) {
  const counted = new Set(p.cells);
  g.lineJoin = 'round';
  for (const c of p.all) {
    const on = counted.has(c), color = COLORS[c.group];
    g.beginPath();
    if (c.outline) { c.outline.forEach(([x, y], i) => (i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s))); g.closePath(); }
    else { const r = p.result.diameter / 2 * s; g.arc(c.x * s, c.y * s, r, 0, 7); g.moveTo(c.x * s - r / 2, c.y * s); g.lineTo(c.x * s + r / 2, c.y * s); g.moveTo(c.x * s, c.y * s - r / 2); g.lineTo(c.x * s, c.y * s + r / 2); }
    if (!on) { g.setLineDash([line * 2, line * 2]); g.strokeStyle = '#9aa3a8'; g.lineWidth = line; g.stroke(); g.setLineDash([]); continue; }
    g.strokeStyle = '#000b'; g.lineWidth = line * 2.2; g.stroke();
    g.strokeStyle = color; g.lineWidth = line; g.stroke();
    if (c.group) { // the number too, so that the colour is not the only difference
      const size = Calc.clamp(p.result.diameter * s * 0.55, line * 6, line * 16);
      g.font = `700 ${size}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.strokeStyle = '#000'; g.lineWidth = line * 2; g.strokeText(c.group + 1, c.x * s, c.y * s); g.fillStyle = color; g.fillText(c.group + 1, c.x * s, c.y * s);
    }
  }
  if (p.frame) {
    const [l, t0, r, b] = p.frame.map((v) => v * s);
    g.strokeStyle = '#000'; g.lineWidth = line * 3; g.strokeRect(l, t0, r - l, b - t0); g.strokeStyle = '#fff'; g.lineWidth = line * 1.4; g.strokeRect(l, t0, r - l, b - t0);
  }
}
function draw() {
  const p = photo();
  if (!p || !canvas.clientWidth) return;
  const d = devicePixelRatio || 1, W = Math.round(canvas.clientWidth * d), H = Math.round(canvas.clientHeight * d);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  if (!view) fit();
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, W, H);
  pen.setTransform(d, 0, 0, d, view.x * d, view.y * d);
  pen.imageSmoothingEnabled = view.s < 3;
  pen.drawImage(p.pic, 0, 0, p.pic.width * view.s, p.pic.height * view.s);
  if ($('lines').checked) marks(pen, p, view.s, 1.5);
  if (drag?.frame) { const [l, t0, r, b] = drag.frame.map((v) => v * view.s); pen.strokeStyle = '#fff'; pen.lineWidth = 2; pen.strokeRect(l, t0, r - l, b - t0); }
  if (cursor && document.activeElement === canvas) {
    const [x, y] = cursor.map((v) => v * view.s);
    for (const [c, w] of [['#000', 5], ['#fff', 2]]) { pen.strokeStyle = c; pen.lineWidth = w; pen.beginPath(); pen.moveTo(x - 14, y); pen.lineTo(x + 14, y); pen.moveTo(x, y - 14); pen.lineTo(x, y + 14); pen.stroke(); }
  }
}
function click(x, y) {
  const p = photo(), reach = p.result.diameter / 2;
  if (busy || x < 0 || y < 0 || x > p.pic.width || y > p.pic.height) return;
  const c = p.all.findLast((o) => !o.outline && Calc.inside(o, x, y, reach)) ?? p.all.find((o) => o.outline && Calc.inside(o, x, y, reach));
  p.edits.push(!c ? { kind: 'add', x, y, group } : { kind: c.group === group ? 'drop' : 'group', x, y, group });
  settle(p);
  render();
}
canvas.onpointerdown = (e) => {
  if (!photo() || busy || e.button > 1) return;
  canvas.setPointerCapture(e.pointerId);
  if (drag) { drag = { ...drag, second: [e.clientX, e.clientY, e.pointerId], moved: true, frame: null }; return; }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: toPhoto(e), view: { ...view }, moved: false, frame: null };
};
canvas.onpointermove = (e) => {
  if (!drag) return;
  if (drag.second) { // two fingers: zoom around the point between them
    const old = Math.hypot(drag.x - drag.second[0], drag.y - drag.second[1]);
    if (e.pointerId === drag.id) { drag.x = e.clientX; drag.y = e.clientY; } else { drag.second[0] = e.clientX; drag.second[1] = e.clientY; }
    const b = canvas.getBoundingClientRect(), wide = Math.hypot(drag.x - drag.second[0], drag.y - drag.second[1]);
    if (old > 0 && wide > 0) zoom(wide / old, (drag.x + drag.second[0]) / 2 - b.left, (drag.y + drag.second[1]) / 2 - b.top);
    return;
  }
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
  drag.moved = true;
  if (tool === 'area') {
    const [x, y] = toPhoto(e), { width: w, height: h } = photo().pic, X = [drag.from[0], x].map((v) => Calc.clamp(v, 0, w)), Y = [drag.from[1], y].map((v) => Calc.clamp(v, 0, h));
    drag.frame = [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)];
  } else view = { s: view.s, x: drag.view.x + e.clientX - drag.x, y: drag.view.y + e.clientY - drag.y };
  draw();
};
canvas.onpointerup = (e) => {
  const d = drag;
  drag = null;
  if (!d) return;
  if (d.frame && d.frame[2] - d.frame[0] > 4 && d.frame[3] - d.frame[1] > 4) { photo().frame = d.frame; tool = 'count'; settle(photo()); render(); }
  else if (!d.moved && tool === 'count') { cursor = null; click(...toPhoto(e)); } else draw();
};
canvas.onpointercancel = () => { drag = null; draw(); };
canvas.addEventListener('wheel', (e) => { if (!photo()) return; e.preventDefault(); const b = canvas.getBoundingClientRect(); zoom(Math.exp(-Calc.clamp(e.deltaY, -200, 200) * 0.002), e.clientX - b.left, e.clientY - b.top); }, { passive: false });
canvas.onkeydown = (e) => {
  const p = photo(), step = (e.shiftKey ? 40 : 8) / view.s, move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (move) {
    cursor ??= [p.pic.width / 2, p.pic.height / 2];
    cursor = [Calc.clamp(cursor[0] + move[0] * step, 0, p.pic.width), Calc.clamp(cursor[1] + move[1] * step, 0, p.pic.height)];
    draw();
  } else if ((e.key === 'Enter' || e.key === ' ') && cursor) click(...cursor);
  else return;
  e.preventDefault();
};
canvas.onblur = () => draw();
addEventListener('keydown', (e) => {
  if (!photo() || /^(INPUT|SELECT)$/.test(document.activeElement.tagName) || $('about').open) return;
  if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.metaKey) { group = e.key - 1; render(); }
  if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); }
});
new ResizeObserver(() => { if (photo()) { view = null; draw(); } }).observe(canvas);

// ---------- the panel ----------
function undo() { const p = photo(); if (p.edits.pop()) { settle(p); render(); } }
const wheels = (n) => String(n).padStart(4, '0').split('').map((x) => el('i', {}, x));
const pick = (id, options, value) => { $(id).replaceChildren(...options.map(([v, label]) => el('option', { value: v }, label))); $(id).value = value; };
const wide = (p, px) => (p.um ? `${num(px / p.k * p.um, 1)} µm` : `${num(px / p.k, 0)} px`);

// The groups of a smear have fixed meanings. A name that the person typed stays, and so do names that other photos use.
function smearNames() {
  const others = photos.some((p) => !isSmear(p));
  ['red', 'white', 'platelet'].forEach((k, g) => { if (!typed[g] && (!names[g] || !others)) names[g] = t(k); });
  render();
}

function renderGroups(s) {
  if (!$('groups').children.length) {
    $('groups').append(...COLORS.map((c, g) => {
      const input = el('input', { type: 'text', maxLength: 30, oninput: () => { names[g] = input.value.trim(); typed[g] = !!names[g]; renderTable(); } });
      const row = el('div', { className: 'group' }, el('button', { type: 'button', onclick: () => { group = g; render(); } }, String(g + 1)), input, el('b'));
      row.style.setProperty('--c', c);
      return row;
    }));
  }
  [...$('groups').children].forEach((row, g) => {
    const [button, input, b] = row.children;
    button.ariaPressed = g === group;
    button.ariaLabel = t('groupPick', { n: g + 1 });
    input.ariaLabel = t('groupName', { n: g + 1 });
    input.placeholder = t('group', { n: g + 1 });
    if (document.activeElement !== input) input.value = names[g];
    b.replaceChildren(num(s.per[g]), el('small', {}, s.n ? ` ${num(100 * s.per[g] / s.n, 1)}%` : ''));
  });
}
function renderTable() {
  const used = [0, 1, 2, 3].filter((g) => names[g] || photos.some((p) => p.cells.some((c) => c.group === g))), show4 = used.length > 1 ? used : [];
  $('heads').replaceChildren(el('tr', {}, ...[t('photo'), t('count'), ...show4.map(nameOf), t('density'), t('size')].map((x) => el('th', { scope: 'col' }, x))));
  const all = photos.map(sums), line = (name, cells) => el('tr', {}, el('th', { scope: 'row' }, name), ...cells.map((x) => el('td', {}, x)));
  $('rows').replaceChildren(...photos.map((p, i) => line(p.name, [num(all[i].n), ...show4.map((g) => num(all[i].per[g])), num(all[i].density, 0), all[i].wide === null ? '' : `${num(all[i].wide, 1)} ${all[i].unit}`])));
  if (photos.length < 2) return $('foot').replaceChildren();
  const cols = [all.map((s) => s.n), ...show4.map((g) => all.map((s) => s.per[g]))], dens = all.map((s) => s.density).filter((x) => x !== null), whole = dens.length === all.length;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  $('foot').replaceChildren(line(t('sum'), [...cols.map((a) => num(a.reduce((x, y) => x + y, 0))), '', '']),
    line(t('mean'), [...cols.map((a) => num(mean(a), 1)), whole ? num(mean(dens), 0) : '', '']), line(t('sd'), [...cols.map((a) => num(Calc.sd(a), 1)), whole ? num(Calc.sd(dens), 0) : '', '']));
}
function renderSlides() {
  $('slides').replaceChildren(...photos.map((p, i) => {
    const thumb = el('canvas', { width: 240, height: 150 }), k = Math.max(240 / p.pic.width, 150 / p.pic.height);
    thumb.getContext('2d').drawImage(p.pic, (240 - p.pic.width * k) / 2, (150 - p.pic.height * k) / 2, p.pic.width * k, p.pic.height * k);
    return el('div', { className: 'slide-item' }, el('button', { type: 'button', ariaPressed: String(i === now), title: p.name, onclick: () => !busy && show(i) }, thumb, el('b', {}, num(p.cells.length)), el('small', {}, p.name)),
      el('button', { type: 'button', className: 'x', ariaLabel: t('remove', { name: p.name }), onclick: () => { if (busy) return; photos.splice(i, 1); show(Math.min(i < now ? now - 1 : now, photos.length - 1)); } }, '×'));
  }));
}
function render() { // called at the start, after a change of language and after every change
  const p = photo();
  $('start').hidden = !!p;
  $('work').hidden = !p;
  $('clear').disabled = !p;
  $('status').textContent = message?.[0] ? t(...message) : '';
  $('how').replaceChildren(...TEXT[lang].how.map((x) => el('li', {}, x)));
  if (!p) return;
  const s = sums(p), o = p.options, r = p.result, found = new Set(r.cells.map((c) => c.id)), left = p.all.filter((c) => found.has(c.id)).length;
  $('total').replaceChildren(...wheels(s.n));
  $('total').ariaLabel = num(s.n);
  $('totalNote').textContent = `${t('total')}${p.edits.some((e) => e.kind !== 'sort' && e.kind !== 'group') ? ` (${t('totalEdits', { found: num(r.cells.length), added: num(p.all.length - left), dropped: num(r.cells.length - left) })})` : ''}`;
  renderGroups(s);
  const ready = !!Calc.examples(p.all);
  $('sort').disabled = !ready;
  $('sortNote').textContent = t(ready ? 'sortReady' : 'sortNeed');
  $('facts').replaceChildren(...[...(isSmear(p) && s.per[0] ? [[t('perWhite'), num(1000 * s.per[1] / s.per[0], 1)], [t('perPlatelet'), num(1000 * s.per[2] / s.per[0], 1)]] : []), [t('density'), s.density === null ? t('densityNeed') : num(s.density, 0)], [t('area'), s.mm2 === null ? '' : `${num(plain(s.mm2), 4)} mm²`], [t(isSmear(p) ? 'sizeRed' : 'size'), s.wide === null ? '' : `${num(s.wide, 1)} ${s.unit}`], [t('surface'), `${num(100 * s.cover, 1)}%`]].flatMap(([a, b]) => (b ? [el('dt', {}, a), el('dd', {}, b)] : [])));
  pick('cells', ['auto', 'light', 'dark', 'outline', 'smear'].map((x) => [x, t('cells_' + x, { x: t('cells_' + r.kind) })]), o.cells);
  pick('source', ['auto', 'grey', 'red', 'green', 'blue'].map((x) => [x, t('source_' + x, { x: t('source_' + r.source) })]), o.source);
  $('sourcePick').hidden = isSmear(p);
  $('smearNote').hidden = !isSmear(p);
  pick('edge', ['all', 'whole', 'two'].map((x) => [x, t('edge_' + x)]), o.edge);
  $('layerPick').hidden = !(p.tiff?.layers.length > 1);
  if (p.tiff) pick('layer', p.tiff.layers.map((_, i) => [i, String(i + 1)]), p.layer);
  // The slider runs from 5 pixels to half the photo, in equal steps of a factor.
  $('diameter').value = 100 * Math.log(r.diameter / 5) / Math.log(Math.max(p.pic.width, p.pic.height) / 10);
  $('diameterOut').textContent = o.diameter ? wide(p, r.diameter) : t('auto', { x: wide(p, r.diameter) });
  $('diameterAuto').disabled = !o.diameter;
  for (const k of ['level', 'split', 'min']) $(k).value = o[k];
  for (const k of ['level', 'split']) $(k + 'Out').textContent = `${o[k] > 0 ? '+' : ''}${num(o[k] * 10, 0)}`;
  $('minOut').textContent = t('minOut', { x: num(o.min * 100, 0) });
  if (document.activeElement !== $('scale')) $('scale').value = p.um ? num(p.um, 5) : '';
  $('scaleNote').textContent = t(p.um ? (p.from === 'resolution' ? 'scaleCheck' : p.from ? 'scaleFile' : 'scaleNone') : 'scaleNone');
  $('toAll').hidden = photos.length < 2;
  $('toolCount').ariaPressed = tool === 'count';
  $('toolArea').ariaPressed = tool === 'area';
  $('areaOff').disabled = !p.frame;
  $('undo').disabled = !p.edits.length;
  $('in').ariaLabel = t('zoomIn');
  $('out').ariaLabel = t('zoomOut');
  $('tip').textContent = tool === 'area' ? t('tipArea') : t('tipCount', { g: names[group] ? `${group + 1} (${names[group]})` : group + 1 });
  canvas.ariaLabel = t('photoLabel', { name: p.name, n: num(s.n) });
  canvas.role = 'img';
  renderSlides();
  renderTable();
  draw();
}
for (const k of ['cells', 'source']) $(k).onchange = async () => { const p = photo(), old = p.options[k]; p.options[k] = $(k).value; if (!await recount([p])) p.options[k] = old; else if (isSmear(p)) smearNames(); };
for (const k of ['level', 'split', 'min', 'diameter']) $(k).onchange = async () => {
  const p = photo(), old = p.options[k], v = Number($(k).value);
  p.options[k] = k === 'diameter' ? Math.max(3, Math.round(5 * (Math.max(p.pic.width, p.pic.height) / 10) ** (v / 100))) : v;
  if (!await recount([p])) p.options[k] = old;
};
$('diameterAuto').onclick = () => { if (busy) return; photo().options.diameter = 0; recount([photo()]); };
$('edge').onchange = () => { const p = photo(); p.options.edge = $('edge').value; settle(p); render(); };
$('layer').onchange = async () => {
  const p = photo(), layer = Number($('layer').value);
  if (busy) return render();
  try { Object.assign(p, await tiffLayer(p.tiff, layer), { layer }); await recount([p]); } catch (e) { say('openedSome', { n: 0, names: t('err_' + (e.code ?? 'image')) }); render(); }
};
$('scale').oninput = () => {
  const raw = $('scale').value.trim(), v = Kit.number(raw), p = photo(), good = v > 0;
  p.um = good ? v : null;
  p.from = null;
  render();
  if (raw && !good) $('scaleNote').textContent = t('scaleBad');
};
$('toAll').onclick = async () => {
  if (busy) return;
  const p = photo(), others = photos.filter((q) => q !== p);
  for (const q of others) { q.options = { ...p.options, diameter: p.options.diameter ? Math.max(3, Math.round(p.options.diameter * q.k / p.k)) : 0 }; if (p.um) { q.um = p.um; q.from = p.from; } }
  await recount(others);
  if (isSmear(p)) smearNames();
  say('toAllDone');
};
$('sort').onclick = () => { const p = photo(); p.edits.push({ kind: 'sort', colours: Calc.examples(p.all) }); settle(p); render(); };
$('undo').onclick = undo;
$('toolCount').onclick = () => { tool = 'count'; render(); };
$('toolArea').onclick = () => { tool = 'area'; render(); };
$('areaOff').onclick = () => { photo().frame = null; settle(photo()); render(); };
$('in').onclick = () => zoom(1.4);
$('out').onclick = () => zoom(1 / 1.4);
$('fit').onclick = () => { fit(); draw(); };
$('lines').onchange = draw;

// ---------- saving ----------
$('saveTable').onclick = () => {
  const all = photos.map(sums), used = [0, 1, 2, 3].filter((g) => names[g] || all.some((s) => s.per[g]));
  download(t('outTable'), Kit.toCsv([[t('photo'), t('count'), ...used.map(nameOf), t('areaMm'), t('density'), t('diameterUm'), t('diameterPx'), t('scale'), t('byFound'), t('byHand')],
    ...photos.map((p, i) => [p.name, all[i].n, ...used.map((g) => all[i].per[g]), plain(all[i].mm2), plain(all[i].density), all[i].unit === 'µm' ? plain(all[i].wide) : null, plain(all[i].unit === 'µm' && all[i].wide !== null ? all[i].wide / p.um : all[i].wide), p.um, p.cells.filter((c) => c.area !== null).length, p.cells.filter((c) => c.area === null).length])], lang));
};
$('saveCells').onclick = () => download(t('outCells'), Kit.toCsv([[t('photo'), t('cell'), 'x (px)', 'y (px)', t('groupHead'), t('areaPx'), t('diameterPx'), t('areaUm'), t('diameterUm'), t('by')],
  ...photos.flatMap((p) => p.cells.map((c, i) => {
    const px = c.area === null ? null : c.area / p.k ** 2, d = px === null ? null : 2 * Math.sqrt(px / Math.PI);
    return [p.name, i + 1, Number((c.x / p.k).toFixed(1)), Number((c.y / p.k).toFixed(1)), nameOf(c.group), plain(px), plain(d), px !== null && p.um ? plain(px * p.um ** 2) : null, d !== null && p.um ? plain(d * p.um) : null, t(c.area === null ? 'byHand' : 'byFound')];
  }))], lang));
$('savePhoto').onclick = () => {
  const p = photo(), { width: w, height: h } = p.pic, c = el('canvas', { width: w, height: h }), g = c.getContext('2d');
  g.drawImage(p.pic, 0, 0);
  marks(g, p, 1, Math.max(1, Math.max(w, h) / 900));
  c.toBlob((b) => download(t('outPhoto', { name: p.name.replace(/\.\w+$/, '') }), b, 'image/png'));
};

$('example').onclick = async () => {
  if (busy) return;
  busy = true;
  say('busy');
  await pause();
  for (const make of [Example.nuclei, Example.blue]) { const e = make(); photos.push(blank(e.name, { pic: fitted(canvasOf(e.rgba, e.w, e.h), e.w, e.h).pic, k: 1, um: e.um, from: null, demo: e })); count(photos.at(-1)); }
  const p = photos.at(-1), of = (dead) => p.demo.list.filter((c) => !!c.dead === dead).slice(0, 2);
  names[0] = t('live'); names[1] = t('dead'); names[2] = t('nuclei');
  photos.at(-2).edits.push({ kind: 'sort', colours: [null, null, [0, 0, 255]] });
  settle(photos.at(-2));
  p.edits.push(...of(false).map((c) => ({ kind: 'group', x: c.x, y: c.y, group: 0 })), ...of(true).map((c) => ({ kind: 'group', x: c.x, y: c.y, group: 1 })));
  settle(p);
  p.edits.push({ kind: 'sort', colours: Calc.examples(p.all) });
  settle(p);
  message = ['opened', { n: 2 }];
  busy = false;
  show(photos.length - 1);
};
$('exampleSmear').onclick = async () => {
  if (busy) return;
  busy = true;
  say('busy');
  await pause();
  const e = Example.smear(), p = blank(e.name, { pic: fitted(canvasOf(e.rgba, e.w, e.h), e.w, e.h).pic, k: 1, um: e.um, from: null });
  p.options.cells = 'smear';
  count(p);
  photos.push(p);
  message = ['opened', { n: 1 }];
  busy = false;
  show(photos.length - 1);
  smearNames();
};
onFiles(open);
start();
