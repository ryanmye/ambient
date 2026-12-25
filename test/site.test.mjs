// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// node --test test/site.test.mjs     Needs Playwright with its Chromium: set PLAYWRIGHT to a folder whose node_modules has it, or keep
// the worship-rig checkout beside this one. Nothing is heard: the browser is muted, and the pieces are swapped for short
// noise made here (that Chromium can't read AAC).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { serve } from '../tools/serve.mjs';
import { build } from '../tools/sync.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'test/out');
const { chromium } = createRequire(join(process.env.PLAYWRIGHT || join(ROOT, '../worship-rig'), 'package.json'))('playwright');
const ALL = JSON.parse(readFileSync(join(ROOT, 'moods.json'))).moods, heard = ALL.filter((m) => m.takes?.length), shown = heard.filter((m) => m.cloth);

/** Even noise: a join that isn't at equal power would be heard, and measured, as a hole. */
function noise(sec) {
  const r = 8000, n = sec * r, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(r, 24); b.writeUInt32LE(r * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0, x = 1; i < n; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; b.writeInt16LE(Math.round(((x >>> 8) / 8388608 - 1) * 5000), 44 + i * 2); }
  return b;
}
let site, browser;
before(async () => {
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, 'noise.wav');
  writeFileSync(file, noise(13));
  site = await serve({ swap: (p) => (p.startsWith('audio/') && !p.includes('missing') ? file : null) });
  browser = await chromium.launch({ args: ['--mute-audio'] });
});
after(async () => { await browser?.close(); site?.close(); });

const OVERLAP = 4;   // seconds, for pieces this short
const moodsAs = (change) => (p) => p.route('**/moods.json', async (r) => { const d = await (await r.fetch()).json(); d.overlap = OVERLAP; change?.(d); r.fulfill({ json: d }); });
async function open(o = {}, { url = site.url, route = moodsAs(), ready = 'html[data-ready]' } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...o });
  const page = await context.newPage();
  page.strand = () => page.evaluate(() => ambient.bringStrand());
  page.bad = [];
  page.asked = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) page.bad.push(m.text()); });
  page.on('pageerror', (e) => page.bad.push(e.message));
  page.on('request', (r) => page.asked.push(r.url()));
  if (route) await route(page);
  await page.goto(url);
  await page.waitForSelector(ready);
  return page;
}
const state = (page) => page.evaluate(() => {
  const p = ambient.player, t = p.now();
  return { playing: p.playing, mood: p.mood?.id, rounds: p.rounds || 0, loud: p.decks.filter((d) => d.busy && !d.el.paused).map((d) => [d.url, +p.constructor.value(d.ramp, t).toFixed(3)]), level: p.level(), master: p.constructor.value(p.master, t) };
});

test('shows only the moods that can be heard, asks nobody else for anything, and is light', async () => {
  const page = await open();
  assert.deepEqual(await page.$$eval('.hang', (l) => l.map((e) => e.dataset.mood)), shown.map((m) => m.id));
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(500);
  assert.deepEqual(page.bad, []);
  assert.deepEqual(page.asked.filter((u) => !u.startsWith(site.url) && !u.startsWith('data:')), []);
  assert.equal(await page.title(), JSON.parse(readFileSync(join(ROOT, 'site.json'))).title);
  assert.equal((await page.context().cookies()).length, 0);
  assert.equal(await page.$('audio'), null, 'no audio element on the page, so nothing with a download button');
  const cards = await page.$$eval('.wallrow li', (l) => l.map((e) => ({ name: e.querySelector('h3').textContent, words: [...e.querySelectorAll('h3, .hear')].map((x) => [...x.childNodes].filter((n) => !n.classList?.contains('sr')).map((n) => n.textContent).join('')), all: e.innerText, art: e.querySelector('canvas').getAttribute('aria-label'), hear: e.querySelector('.hear')?.getAttribute('aria-label') || '' })));
  assert.equal(cards.length, 31);
  assert.deepEqual(cards.map((c) => c.name), ALL.map((m) => (m.en ? `${m.label}, ${m.en}` : m.label)), 'the order of the plugin is the order of moods.json');
  assert.deepEqual(cards.map((c) => c.words), ALL.map((m) => (heard.includes(m) ? [m.label, 'Listen'] : [m.label])), 'a card shows a picture, a name and Listen, no more');
  assert.ok(cards.every((c) => c.art.length > 8), 'what the picture shows is said to who can\'t see it');
  for (const [i, c] of cards.entries()) assert.equal(c.all.replace(/\s+/g, ''), `${ALL[i].label}${ALL[i].en ? `, ${ALL[i].en}` : ''}${c.hear ? 'Listen' : ''}`.replace(/\s+/g, ''));
  const seen = await page.evaluate(() => { document.querySelectorAll('.sr').forEach((e) => e.remove()); return document.body.innerText; });
  for (const c of cards) assert.ok(!seen.includes(c.art), c.art);
  for (const m of ALL) if (m.en) assert.ok(!seen.includes(m.en), m.en);
  assert.deepEqual(cards.filter((c) => c.hear).map((c) => c.hear), heard.map((m) => `Listen to ${m.en ? `${m.label}, ${m.en}` : m.label}`));
  assert.equal(await page.$$eval('.wallrow', (l) => l.length), 5);
  for (const gone of ['Elevator', 'Christmas Eve', 'Royal court', 'Fairy tale']) assert.ok(!cards.some((c) => c.name === gone), gone);
  assert.deepEqual(['xianxia', 'immortals'].map((id) => ALL.find((m) => m.id === id).label), ['Wuxia', 'Xianxia']);
  for (const m of heard) for (const f of m.takes) assert.ok(statSync(join(ROOT, f)).size > 3e5, f);
  assert.ok(!(await page.textContent('#wall')).match(/Under the sky|Somewhere|Once upon/), 'the rows stand without names');
  for (const m of ALL) assert.ok(!/[\u4e00-\u9fff]/.test(m.label) || (m.en && /^[ -~]+$/.test(m.en)), `${m.label} says in English what it means, for screen readers`);
  await page.context().close();
});

test('a mood on the wall can be heard, and the page goes to its world', async () => {
  const page = await open();
  const card = page.locator('.wallrow li', { hasText: 'The metro' }), at = () => page.evaluate(() => ambient.player.mood?.id);
  await card.locator('.hear').click();
  await page.waitForFunction(() => ambient.player.playing);
  assert.equal(await at(), 'metro');
  assert.equal(await card.locator('.hear').textContent(), 'Playing');
  assert.equal(await page.textContent('#mood-now'), '地铁, The metro');
  assert.equal(await page.getAttribute('#mood-now span', 'lang'), 'zh-Hans');
  assert.match(await page.title(), /^地铁 · /);
  await page.locator('.wallrow li', { hasText: 'Peaceful beach' }).scrollIntoViewIfNeeded();
  await page.locator('.wallrow li', { hasText: '江湖' }).locator('.hear').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light' && ambient.player.mood.id === 'jianghu');
  assert.equal(await card.locator('.hear').textContent(), 'Listen');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !ambient.player.playing);
  assert.deepEqual(page.bad, []);
  await page.context().close();
  // on a phone one pushes a line along, not the page
  const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  assert.deepEqual(await phone.evaluate(() => { const u = document.querySelector('.wallrow ul'); u.scrollLeft = 400; return [document.documentElement.scrollWidth <= innerWidth, u.scrollLeft > 200]; }), [true, true]);
  await phone.context().close();
});

test('a visitor who only listens gets little to load', async () => {
  const page = await open();
  await page.waitForTimeout(800);
  const got = page.asked.filter((u) => u.startsWith(site.url)).map((u) => u.slice(site.url.length) || 'index.html');
  assert.ok(!got.some((f) => /film[\w-]*\.mp4|ambient-lib|audio\//.test(f)), `too early: ${got}`);
  // as it is sent: GitHub Pages packs text with gzip. The drawings of the cards are the plugin's own, so they are most of it
  const kb = got.filter((f) => f !== 'film.webp').reduce((n, f) => n + gzipSync(readFileSync(join(ROOT, f))).length, 0) / 1024;
  assert.ok(kb < 200, `${kb.toFixed(0)} KB`);
  for (const [f, most] of [['film.mp4', 13e6], ['film-hevc.mp4', 9e6], ['film-small.mp4', 3.5e6], ['film.webp', 15e4]]) assert.ok(statSync(join(ROOT, f)).size < most, f);
  await page.context().close();
});

test('a mood fades in, another crossfades, a round follows a round', async () => {
  const page = await open();
  const [a, b] = shown;
  await page.click(`.hang[data-mood=${a.id}]`);
  await page.waitForFunction(() => ambient.player.playing);
  const early = await state(page);
  assert.ok(early.loud[0][1] < 0.4, 'it starts from nothing');
  await page.waitForTimeout(3000);
  assert.ok((await state(page)).level > 0, 'there is sound');
  await page.click(`.hang[data-mood=${b.id}]`);
  await page.waitForFunction((id) => ambient.player.top?.url && ambient.player.mood.id === id && ambient.player.decks.filter((d) => d.busy).length === 2, b.id);
  await page.waitForTimeout(2500);
  const mid = await state(page);
  assert.equal(mid.loud.length, 2);
  const power = Math.hypot(...mid.loud.map((x) => x[1]));
  assert.ok(power > 0.85 && power < 1.15, `as loud as one: ${power}`);
  assert.equal(await page.getAttribute(`.hang[data-mood=${b.id}]`, 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute(`.hang[data-mood=${a.id}]`, 'aria-pressed'), 'false');
  await page.waitForTimeout(4500);
  const level = await page.evaluate(async () => {
    const x = new Float32Array(2048), seen = [], p = ambient.player, from = p.rounds || 0;
    while ((p.rounds || 0) < from + 2) {
      let e = 0;
      for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 25)); p.meter.getFloatTimeDomainData(x); for (const v of x) e += v * v; }
      seen.push(10 * Math.log10(e / 20480 + 1e-9));
    }
    return seen;
  });
  const usual = [...level].sort((x, y) => x - y)[Math.floor(level.length / 2)];
  assert.ok(Math.min(...level) > usual - 1.5 && Math.max(...level) < usual + 1.5, `one round to the next, against ${usual.toFixed(1)} dB: ${level.map((v) => v.toFixed(1)).join(' ')}`);
  assert.deepEqual(page.bad, []);
  await page.context().close();
});

test('quick changes of mind end on the last one', async () => {
  const page = await open();
  for (const m of [...shown, ...shown]) await page.click(`.hang[data-mood=${m.id}]`, { noWaitAfter: true });
  // on a busy machine the last piece may take seconds to begin: wait for the end, not for a time
  const last = shown.at(-1).id, alone = ([id, change]) => {
    const p = ambient.player, t = p.now(), on = p.decks.filter((d) => d.busy && !d.el.paused);
    return p.playing && !p.waiting && p.mood.id === id && on.length === 1 && on[0] === p.top && t > p.top.ramp.at + change;
  };
  await page.waitForFunction(alone, [last, 1], { timeout: 40000 });
  await page.waitForTimeout(700);
  const s = await state(page);
  assert.deepEqual([s.mood, s.playing, s.loud.length], [last, true, 1], JSON.stringify(s));
  await page.context().close();
});

test('pause, volume and the timer', async () => {
  const page = await open();
  await page.click('#go');
  await page.waitForFunction(() => ambient.player.playing);
  assert.equal((await state(page)).mood, shown[0].id);
  await page.fill('#volume', '30');
  assert.ok(Math.abs(await page.evaluate(() => ambient.player.volume) - 0.3 ** 1.5) < 0.001);
  await page.click('#go');
  await page.waitForTimeout(1200);
  assert.deepEqual((await state(page)).loud, []);
  await page.click('#go');
  await page.selectOption('#timer', '15');
  assert.match(await page.textContent('#mood-state'), /stops in 15 minutes/);
  await page.evaluate(() => ambient.player.setTimer(4));
  await page.waitForTimeout(2900);
  const s = await state(page);
  assert.ok(s.master > 0.05 && s.master < 0.95, `fading: ${s.master}`);
  await page.waitForTimeout(1900);
  assert.deepEqual((await state(page)).loud, []);
  assert.equal(await page.inputValue('#timer'), '0');
  assert.equal(await page.getAttribute('#go', 'aria-label'), 'Play');
  await page.context().close();
});

test('a recording that is missing is said so, and the one that plays goes on', async () => {
  const page = await open({}, { route: moodsAs((d) => { d.moods.filter((m) => m.takes)[1].takes = ['audio/missing.m4a']; }) });
  await page.click(`.hang[data-mood=${shown[0].id}]`);
  await page.waitForFunction(() => ambient.player.playing);
  await page.click(`.hang[data-mood=${shown[1].id}]`);
  await page.waitForFunction(() => /could not/.test(document.querySelector('#mood-state').textContent));
  await page.waitForTimeout(2000);
  const s = await state(page);
  assert.ok(s.playing && s.level > 0 && s.mood === shown[0].id, JSON.stringify(s));
  assert.equal(await page.getAttribute(`.hang[data-mood=${shown[0].id}]`, 'aria-pressed'), 'true');
  await page.context().close();
});

test('everything by keyboard', async () => {
  const page = await open();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.className), 'skip');
  await page.focus('.hang');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.mood), shown[1].id);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => ambient.player.playing);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !ambient.player.playing);
  await page.strand();
  await page.focus('.cord');
  const was = await page.textContent('#chord-name');
  const text = await page.inputValue('#mood-text');
  for (let i = 0; i < 3; i++) await page.keyboard.press((await page.getAttribute('.cord', 'aria-valuenow')) > 32 ? 'PageDown' : 'PageUp');
  assert.notEqual(await page.inputValue('#mood-text'), text, 'the text follows the cord');
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await page.textContent('#chord-name'), was);
  assert.match(await page.getAttribute('.cord', 'aria-valuetext'), /: /);
  await page.context().close();
});

test('a word makes a strand, a cord is pulled, the text is read back', async () => {
  const page = await open();
  await page.strand();
  await page.fill('#word', 'Anna');
  const one = await page.inputValue('#mood-text');
  assert.match(one, /^# Anna\n/);
  assert.equal(await page.textContent('#file-name'), 'anna.md');
  await page.fill('#word', 'Ben');
  assert.notEqual((await page.inputValue('#mood-text')).match(/strand: (.*)/)[1], one.match(/strand: (.*)/)[1]);
  await page.fill('#word', 'Anna');
  assert.equal(await page.inputValue('#mood-text'), one, 'the same word, the same strand');
  await page.locator('#cords').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const box = await page.locator('.cord').nth(2).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 70, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 90, { steps: 5 });
  await page.mouse.up();
  assert.notEqual(await page.inputValue('#mood-text'), one);
  await page.fill('#mood-text', one.replace(/- key: .*/, '- key: F major').replace(/chords: .*/, 'chords: moving') + '\n- shoes: red\n');
  const says = await page.textContent('#reading');
  assert.match(await page.textContent('#chord-name'), /^[A-G]/);
  assert.match(says, /I don't know "shoes"/);
  await page.fill('#mood-text', '<img src=x onerror=alert(1)>');
  assert.equal(await page.$('#reading img'), null);
  assert.deepEqual(page.bad, []);
  await page.context().close();
});

test('the plugin reads the example files without a remark, and they are what they say', () => {
  const read = (f) => readFileSync(join(ROOT, f), 'utf8');
  const MoodText = new Function(`${read('js/ambient-look.js')}${read('js/ambient-lib.js')}${read('js/mood-text.js')};return MoodText;`)();
  for (const id of readdirSync(join(ROOT, 'moods')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3))) {
    const text = read(`moods/${id}.md`), r = MoodText.read(text);
    assert.deepEqual(r.notes, [], id);
    assert.equal(r.chords[0].name, /home chord: (.*)/.exec(text)[1], id);
    assert.equal(r.org.dna, /strand: (.*)/.exec(text)[1].replace(/ /g, ''), id);
    assert.equal(MoodText.withStrand(text, r.org.dna), text, id);
  }
  for (const odd of ['', '#', '|||', '- strand: ACGT', '# A\n- key:', 'x'.repeat(300000)]) assert.ok(MoodText.read(odd));
});

test('reduced motion: nothing moves by itself', async () => {
  const page = await open({ reducedMotion: 'reduce' });
  await page.click(`.hang[data-mood=${shown[0].id}]`);
  await page.waitForTimeout(2600);
  assert.ok(await page.evaluate(() => [...ambient.hero.state.values()].every((x) => x.sheet.z.every((z) => z === 0))), 'no wave');
  const a = await page.locator('#listen').screenshot();
  await page.waitForTimeout(1500);
  assert.ok(a.equals(await page.locator('#listen').screenshot()));
  await page.context().close();
});

test('the cloth waves once when it is chosen, by hand or by keyboard, and comes to rest', async () => {
  const page = await open();
  await page.evaluate(() => { ambient.ease.level = 1; ambient.ease.took = () => {}; });   // a browser without a graphics chip would give up waving
  const read = () => page.evaluate(() => [...ambient.hero.state.values()].map((x) => ({ speed: x.sheet.speed, out: Math.max(...x.sheet.z.map(Math.abs)) })));
  const draws = (ms) => page.evaluate((t) => new Promise((done) => {
    const { cloths } = ambient.hero, was = cloths.draw;
    let n = 0;
    cloths.draw = function (...a) { n++; return was.apply(this, a); };
    setTimeout(() => { cloths.draw = was; done(n); }, t);
  }), ms);
  await page.waitForFunction(() => ambient.hero.tick.pace === '', null, { timeout: 15000 });
  await page.waitForTimeout(500);
  assert.equal(await draws(800), 0, 'nothing is drawn while nothing moves');
  await page.focus('.hang');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  const mid = await read();
  assert.ok(mid[0].out > 3, `a wave runs: ${JSON.stringify(mid)}`);
  assert.ok(mid[1].out < mid[0].out / 2, 'its neighbour only stirs');
  await page.evaluate(() => ambient.player.pause());
  await page.waitForFunction(() => ambient.hero.tick.pace === '', null, { timeout: 15000 });
  assert.ok((await read()).every((x) => x.out < 1));
  await page.context().close();
});

test('a wave is gentle, and over in some four seconds', () => {
  const { Sheet, CLOTHS } = new Function(`${['ambient-look', 'looks', 'air'].map((f) => readFileSync(join(ROOT, `js/${f}.js`), 'utf8')).join('\n')};return { Sheet, CLOTHS };`)();
  for (const [id, look] of Object.entries(CLOTHS)) for (const v of [0.1, 0.5, 0.95]) {
    const s = new Sheet(look.air, 3);
    s.puff(0.4, v, 1);
    let top = 0, fast = 0;
    for (let i = 0; i < 270; i++) { s.move(1 / 60, { weather: 0, swell: 0 }); top = Math.max(top, ...s.z.map(Math.abs)); fast = Math.max(fast, s.speed); }
    const left = Math.max(...s.z.map(Math.abs));
    assert.ok(top > 6 && top < 45, `${id} ${v}: ${top.toFixed(1)} points`);
    assert.ok(fast < 160, `${id} ${v}: ${fast.toFixed(0)} points a second`);
    assert.ok(left * 0.36 < 1.5, `${id} ${v}: ${left.toFixed(1)} of ${top.toFixed(1)} are left after 4.5 s`);   // 0.36 of it is seen: cloth.js
  }
});

test('fits small and large screens, with targets a finger can hit', async () => {
  for (const [width, height] of [[320, 640], [390, 844], [1024, 768], [1440, 900]]) {
    const page = await open({ viewport: { width, height }, hasTouch: width < 500 });
    const r = await page.evaluate(() => {
      const small = [...document.querySelectorAll('button, select, input, .btn, .cord, .top a, summary')].filter((e) => e.offsetWidth).map((e) => [e.id || e.className || e.textContent, e.getBoundingClientRect()])
        .filter(([, b]) => b.height < 43.5 || b.width < (innerWidth < 380 ? 36 : 43.5)).map(([n, b]) => `${n} ${b.width.toFixed(0)}x${b.height.toFixed(0)}`);
      const bar = document.querySelector('#player').getBoundingClientRect().top, now = document.querySelector('.say').getBoundingClientRect().bottom;
      return { wide: document.documentElement.scrollWidth, small, over: now - bar };
    });
    assert.ok(r.wide <= width, `${width}: ${r.wide} wide`);
    assert.deepEqual(r.small, [], String(width));
    if (height > 700) assert.ok(r.over < 2, `${width}: the first words are ${r.over} px under the player`);
    await page.context().close();
  }
});

test('words can be read in every world', () => {
  const { worldOf, lightOf, AmbientLib } = new Function(`${['ambient-look', 'looks'].map((f) => readFileSync(join(ROOT, `js/${f}.js`), 'utf8')).join('\n')};return { worldOf, lightOf, AmbientLib };`)();
  const { contrast, mix, lookOf } = AmbientLib.looks;
  for (const id of [null, ...ALL.map((m) => m.id)]) for (const how of ['mood', 'dark', 'light']) {
    const w = worldOf(id, how);
    if (how !== 'mood') assert.equal(w.dark, how === 'dark', `${id} ${how}`);
    // the ground from top to bottom, with the light of the room at its strongest on it
    for (const g of [w.top, w.ground]) {
      const on = mix(g, w.air, 0.8 * lightOf(w));
      for (const [k, least] of [['ink', 6], ['soft', 4.5]]) assert.ok(contrast(w[k], on) >= least, `${id} ${how}: ${k} ${contrast(w[k], on).toFixed(2)} on ${on}`);
    }
    assert.ok(contrast(w.accent, w.accentInk) >= 4.5);
  }
  for (const m of ALL) { const w = lookOf(m.id); for (const g of [w.top, w.ground]) assert.ok(contrast(w.soft, g) >= 4.5, m.id); }
});

test('the page takes on the world of the mood, or stays as someone wants it', async () => {
  const page = await open();
  const dark = () => page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(await dark(), 'dark');
  await page.click('.hang[data-mood=garden]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.click('#theme');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.match(await page.getAttribute('#theme', 'aria-label'), /^Colours: dark\. Change to light/);
  await page.reload();
  await page.waitForSelector('html[data-ready]');
  await page.click('.hang[data-mood=morning]');
  await page.waitForTimeout(900);
  assert.equal(await dark(), 'dark', 'remembered');
  await page.click('#theme');
  await page.click('#theme');
  assert.equal(await page.evaluate(() => localStorage.getItem('theme')), null, 'and with the mood again nothing is kept');
  assert.deepEqual(page.bad, []);
  await page.context().close();
});

test('the film plays only where it can be seen, can be stopped, and waits for someone who wants no motion', async () => {
  const film = (p) => p.route('**/film*.mp4', (r) => r.abort());   // this Chromium has no H.264
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await open({ reducedMotion }, { route: async (p) => { await film(p); await moodsAs()(p); await p.addInitScript(() => { window.plays = 0; HTMLMediaElement.prototype.play = ((was) => function () { if (this.id === 'film') { window.plays++; return Promise.resolve(); } return was.call(this); })(HTMLMediaElement.prototype.play); }); } });
    assert.equal(await page.evaluate(() => window.plays), 0);
    await page.evaluate(() => document.querySelector('#film').scrollIntoView());
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.plays), reducedMotion === 'reduce' ? 0 : 1);
    await page.click('#film-go');
    assert.ok(await page.evaluate(() => window.plays) >= 1);
    await page.context().close();
  }
});

test('the film for the screen: the small one on a phone, a large one elsewhere', async () => {
  for (const [width, want] of [[390, /^film-small\.mp4$/], [1280, /^film(-hevc)?\.mp4$/]]) {
    const asked = [], page = await open({ viewport: { width, height: 800 } }, { route: async (p) => { await moodsAs()(p); await p.route('**/film*.mp4', (r) => { asked.push(new URL(r.request().url()).pathname.split('/').pop()); r.abort(); }); await p.addInitScript(() => { HTMLMediaElement.prototype.canPlayType = () => 'maybe'; }); } });
    await page.evaluate(() => document.querySelector('#film').scrollIntoView());
    await page.waitForTimeout(700);
    assert.match(asked[0] || '', want, `${width}: ${asked}`);
    await page.context().close();
  }
});

test('opened as a file it plays too', async () => {
  const page = await open({}, { url: pathToFileURL(join(ROOT, 'index.html')).href, route: (p) => p.route('**/audio/*', (r) => r.fulfill({ body: readFileSync(join(OUT, 'noise.wav')), contentType: 'audio/wav' })) });
  await page.click(`.hang[data-mood=${shown[0].id}]`);
  await page.waitForFunction(() => ambient.player.playing);
  const v = [];
  for (let i = 0; i < 6; i++) { v.push(await page.evaluate(() => ambient.player.top.el.volume)); await page.waitForTimeout(800); }
  assert.ok(v[0] < 0.4 && v[5] > 0.7 && v.every((x, i) => !i || x >= v[i - 1]), `fading in: ${v}`);
  assert.deepEqual(page.bad, []);
  await page.context().close();
});

test('index.html and the copy of moods.json are in step', () => {
  for (const [p, text] of Object.entries(build())) assert.equal(readFileSync(join(ROOT, p), 'utf8'), text, `run node tools/sync.mjs (${p})`);
});

test('the install part has three states, and never a link that leads nowhere', () => {
  const zip = 'https://example.org/ambient.zip', older = 'https://example.org/older.zip';
  const states = (o) => { const html = build(o)['index.html']; return { html, on: [...html.matchAll(/<div data-when="(\w+)">/g)].map((m) => m[1]).join(), links: Object.fromEntries([...html.matchAll(/id="(get-(?:it|zip|old))"(?: href="([^"]*)")?/g)].map((m) => [m[1], m[2]])) }; };
  const soon = states({ catalogue: false, download: '' }), folder = states({ catalogue: false, download: zip }), listed = states({ catalogue: true, download: zip, older });
  assert.deepEqual([soon.on, folder.on, listed.on], ['soon', 'folder', 'catalogue']);
  assert.deepEqual(Object.values(soon.links), [undefined, undefined, undefined]);
  assert.deepEqual(folder.links, { 'get-zip': undefined, 'get-old': undefined, 'get-it': zip });
  assert.deepEqual(listed.links, { 'get-zip': zip, 'get-old': older, 'get-it': undefined });
  assert.match(listed.html, /Under Available, press Install/);
  assert.throws(() => build({ download: 'ambient.zip' }));
  assert.throws(() => build({ catalogue: true, download: zip, older: '' }));
});

test('the page of sources names every mood, and a source and a licence for everything', async () => {
  const html = readFileSync(join(ROOT, 'sounds.html'), 'utf8');
  for (const m of ALL) assert.match(html, new RegExp(`<div id="mood-${m.id}"><dt>${m.en ? `<span lang="zh-Hans">${m.label}</span><span class="sr">, ${m.en}</span>` : m.label}</dt><dd><a `), m.id);
  assert.ok((html.match(/<li id="/g) || []).length > 90);
  for (const block of html.split('<section>').slice(1)) {
    const by = block.slice(block.indexOf('<p class="by">'), block.indexOf('</p>')), each = block.split('<li').slice(1);
    assert.ok(/licenses|kogl|publicdomain|polyform|Public domain/.test(by) || each.every((l) => /licenses|publicdomain|nps\.gov|Public domain/.test(l)), block.slice(0, 200));
  }
  for (const words of ['provided courtesy of NASA and The University of Iowa', '공공누리 제1유형', 'does not sponsor or endorse Ambient']) assert.ok(html.includes(words), words);
  const page = await open({ viewport: { width: 390, height: 844 } }, { url: `${site.url}sounds.html`, ready: 'h1' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
  assert.deepEqual(page.bad, []);
  assert.deepEqual(page.asked.filter((u) => !u.startsWith(site.url)), []);
  await page.context().close();
});

test('every path in both pages is relative and there', () => {
  for (const name of ['index.html', 'sounds.html']) {
  const html = readFileSync(join(ROOT, name), 'utf8');
  for (const [, , url] of html.matchAll(/\s(href|src|poster)="([^"]*)"/g)) {
    if (/^(https:|#)/.test(url)) continue;
    assert.ok(!url.startsWith('/') && url, `"${url}"`);
    assert.ok(statSync(join(ROOT, url)).isFile(), url);
  }
  if (name === 'index.html') for (const m of heard) for (const t of m.takes) assert.ok(statSync(join(ROOT, t)).size > 1e5, t);
  for (const [, id] of html.matchAll(/href="#([\w-]+)"/g)) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(!/<(script|link|img|iframe|audio)[^>]+(src|href)="https?:(?![^"]*"[^>]*)/.test(html.replace(/<link rel="canonical"[^>]*>/, '')));
  }
});

// Names that must not be in here (a person outside licences and credits, products, artists), as hashes, so that this file doesn't
// have them either: the first 12 letters of sha256('ambient:' + the words in small letters, one space between).
const NOT_HERE = new Set([
  'fc84fe981a50', '905e47f9ce92', 'c66ae887723c', '9edcef13ede8', '103e7f1fc0ee', 'e44f9efb30b6', '1e902cf6944a', '89ab406d7eca', '6b37b8f871ac',
  '79aa1e51a825', 'f167754da178', '2176740ecf92', 'd90763ac8482', '26e4625ca90b', 'fca873e82104', 'f7488fd4c106', 'd0c2ba723110', '7d755e2ebdd5',
  'a210daf9438a', 'f49f1348885e', 'ec37656053d7', 'e612808d881c', '70642130723e', 'af7fb0b69b3c', 'bd80c21757b7', '1678de1dbcdd', '3facc921008c',
  '63ac65ec1524', '187a06817578', '8bdd78476ab9', 'bd50f36a52b0', '9e54e6d7d15d', 'e9c250dac00b', 'f1e40252d86c', '05aa9b347c44', 'f42b758f7765',
  'bad837895d2c', 'efcece7d1b9f', 'e30b533cb5de', '8650a4809a56', '49add9729dda', 'e671391d092b', '4f34308cd6ec', 'c86bd293871a', '0c11a545f61a',
  'ea32511df650', '9204cc6506e4', 'ba320518eac1', '7ce496a2e81d', 'd0b821ab766e', '6f18615988e7', 'd867c2ad9322', '072cb146609c', '096a27260451',
]);
test('no names, products or places on a disk that don\'t belong in public', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter((f) => !/(^|\/)(LICENSE|OFL-)|\.(m4a|mp4|woff2|jpg|webp)$/.test(f));
  assert.ok(files.length > 20);
  const hash = (x) => createHash('sha256').update(`ambient:${x}`).digest('hex').slice(0, 12);
  for (const f of files) {
    // the owner's name belongs in one place: the link to his own page, top left
    const text = readFileSync(join(ROOT, f), 'utf8').replace(`>${'R'}yan Ye</a>`, '></a>');
    const path = /\/Users\/|\/home\/|\/private\/|\/Volumes\/|Documents\/|\bsk-[a-z]/.exec(f.startsWith('test/') ? '' : text);
    assert.ok(!path, `${f}: ${path}`);
    const w = text.replace(/https:\/\/[^\s"')>]+/g, ' ').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    w.forEach((x, i) => { for (const n of [1, 2, 3]) { const words = w.slice(i, i + n).join(' '); assert.ok(!NOT_HERE.has(hash(words)), `${f}: “${words}”`); } });
  }
  for (const m of heard) for (const t of m.takes) assert.ok(!/\/Users\/|©(nam|ART|cmt|too)/.test(readFileSync(join(ROOT, t), 'latin1').slice(0, 60000).replace(/©too....data/, '')), `${t} carries tags`);
});
