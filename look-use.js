// node look-use.js    (needs Playwright, which is not part of the tool)
// Uses the finished program like a person would: opens files, clicks, draws an area, changes settings and reads the saved files.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const TOOL = require('./tool.js');
for (const f of ['tiff', 'calc', 'smear', 'example']) require(`./${f}.js`);
(async () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cells-')), e = Example.nuclei(), tif = path.join(dir, 'kernen.tif'), bad = path.join(dir, 'kapot.png');
  fs.writeFileSync(tif, Buffer.from(Tiff.write(e.rgba, e.w, e.h, 300)));
  fs.writeFileSync(bad, 'no photo');
  const browser = await chromium.launch(), context = await browser.newContext({ locale: 'nl-NL', viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  await context.route(/^https?:/, (r) => r.abort());
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (x) => errors.push(x.message));
  await page.goto(`file://${__dirname}/dist/${TOOL.file}`);
  const idle = () => page.waitForFunction(() => photos.length && !busy);
  const n = () => page.evaluate(() => photo().cells.length), at = (x, y) => page.evaluate(([a, b]) => { const r = canvas.getBoundingClientRect(); return [r.left + view.x + a * view.s, r.top + view.y + b * view.s]; }, [x, y]);
  const save = async (id) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(id)]); return { name: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) }; };

  await page.setInputFiles('#files', [tif, bad]);
  await idle();
  assert.match(await page.textContent('#status'), /1 geopend\. Niet gelukt: kapot\.png/);
  const first = await n();
  assert.ok(Math.abs(first - e.cells) <= 2, `${first}`);

  const free = await page.evaluate(() => { for (let y = 40; ; y += 20) for (let x = 40; x < 1160; x += 20) if (!photo().all.some((c) => Math.hypot(c.x - x, c.y - y) < 60)) return [x, y]; });
  await page.mouse.click(...await at(...free)); assert.equal(await n(), first + 1);
  await page.mouse.click(...await at(...free)); assert.equal(await n(), first);
  await page.keyboard.press('Control+z'); assert.equal(await n(), first + 1);
  await page.keyboard.press('Control+z'); assert.equal(await n(), first);
  const cell = await page.evaluate(() => [photo().all[5].x, photo().all[5].y]);
  await page.keyboard.press('2');
  await page.mouse.click(...await at(...cell));
  assert.deepEqual(await page.evaluate(() => sums(photo()).per), [first - 1, 1, 0, 0]);
  await page.focus('#photo'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter');
  assert.equal((await page.evaluate(() => photo().edits.length)), 2, 'keyboard');
  await page.keyboard.press('Control+z');

  await page.mouse.move(...await at(600, 450)); await page.mouse.wheel(0, -400);
  const here = await at(600, 450); await page.mouse.down(); await page.mouse.move(here[0] + 60, here[1] + 40, { steps: 4 }); await page.mouse.up();
  assert.equal((await page.evaluate(() => photo().edits.length)), 1, 'moving the photo must not count as a click');
  await page.click('#fit');

  await page.click('#toolArea');
  await page.mouse.move(...await at(300, 200)); await page.mouse.down(); await page.mouse.move(...await at(900, 700), { steps: 4 }); await page.mouse.up();
  const part = await n(), want = await page.evaluate(() => photo().all.filter((c) => c.x > 300 && c.x < 900 && c.y > 200 && c.y < 700).length);
  assert.ok(Math.abs(part - want) <= 1 && part < first, `${part} ${want}`);
  await page.fill('#scale', '0,5');
  assert.match(await page.textContent('#facts'), /0,07[45]\d? mm²/);
  await page.selectOption('#edge', 'two');
  await page.click('#areaOff');
  await page.selectOption('#edge', 'all');
  await page.evaluate(() => { $('level').value = -0.5; $('level').onchange(); });
  await idle();
  assert.equal((await page.evaluate(() => sums(photo()).per[1])), 1, 'a group must survive a new count');

  const table = (await save('#saveTable')).bytes.toString(), cells = (await save('#saveCells')).bytes.toString(), png = await save('#savePhoto');
  assert.ok(table.startsWith('\uFEFFFoto;Cellen;') && table.includes('kernen.tif;'));
  assert.equal(cells.trim().split('\r\n').length, await n() + 1);
  assert.equal(png.name, 'kernen-geteld.png');
  assert.ok(png.bytes.length > 1e5);
  assert.equal(await page.evaluate(() => fetch('https://raw.githubusercontent.com/').then(() => 'open', () => 'blocked')), 'blocked');
  await page.click('.x');
  assert.ok(await page.isVisible('#start'));

  // a blood smear, opened as a file: choose the mode, check the groups, correct one and save
  const s = Example.smear(), smear = path.join(dir, 'bloed.tif');
  fs.writeFileSync(smear, Buffer.from(Tiff.write(s.rgba, s.w, s.h, 300)));
  await page.setInputFiles('#files', [smear]);
  await idle();
  await page.selectOption('#cells', 'smear');
  await page.waitForFunction(() => !busy && names[2]);
  const per = await page.evaluate(() => sums(photo()).per);
  assert.ok(Math.abs(per[0] - s.reds.length) <= 2 && per[1] === 3 && per[2] === s.spots.length, `${per}`);
  assert.ok(await page.isVisible('#smearNote') && !await page.isVisible('#sourcePick'));
  assert.match(await page.textContent('#facts'), /Witte per 1000 rode/);
  await page.click('#groups .group:nth-child(2) button');
  await page.mouse.click(...await at(...s.whites[0]));
  assert.equal((await page.evaluate(() => sums(photo()).per[1])), 2, 'a white cell can be taken away');
  const blood = (await save('#saveTable')).bytes.toString();
  assert.ok(blood.includes('Rode cellen;Witte cellen;Bloedplaatjes'), blood);
  await page.selectOption('#cells', 'dark');
  await idle();
  assert.ok(!await page.isVisible('#smearNote'));
  assert.deepEqual(errors, []);
  await browser.close();
  fs.rmSync(dir, { recursive: true });
  console.log(`Everything worked. ${first} of ${e.cells} drawn cells found; smear ${per}.\n${table}\n${cells.split('\r\n').slice(0, 3).join('\n')}`);
})().catch((x) => { console.error(x); process.exit(1); });
