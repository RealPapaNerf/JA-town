// Browser smoke test: node test/e2e.mjs  (needs Playwright with Chromium)
// Loads the real page, plays a little as two players in two tabs, and fails on any page error.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = 8123, shots = process.env.SHOTS || '';
const server = spawn(process.execPath, ['tools/serve.mjs', PORT], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 600));
const three = await readFile('node_modules/three/build/three.min.js');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
await ctx.route('**/three.min.js', r => r.fulfill({ body: three, contentType: 'text/javascript' }));
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
const errors = [];
async function player(name) {
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(name + ': ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(name + ' console: ' + m.text()); });
  await page.goto(`http://localhost:${PORT}/`);
  await page.fill('#name', name);
  return page;
}
const shot = async (page, name) => { if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: `${shots}/${name}.png` }); } };
const W = page => page.evaluate(() => window.jaTown.W && JSON.parse(JSON.stringify(window.jaTown.W)));
const wait = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 30000 });

try {
  // --- player one starts a town ---
  const a = await player('Ada');
  await shot(a, '0-start');
  await a.click('#create');
  await wait(a, () => window.jaTown.W && window.jaTown.W.players[window.jaTown.me.pid]);
  const code = await a.evaluate(() => document.getElementById('sub').textContent.match(/Town (\w{4})/)[1]);
  assert.match(code, /^[A-Z]{4}$/);
  let w = await W(a);
  assert.equal(w.firms.length, 3);
  await a.waitForTimeout(1500);
  await shot(a, '1-town');
  // walk forward into the pizza place
  await a.keyboard.down('w'); await a.waitForTimeout(2500); await a.keyboard.up('w');
  const pos = await a.evaluate(() => [window.jaTown.me.x, window.jaTown.me.z]);
  assert.ok(pos[1] < 8, 'the player did not walk: ' + pos);
  await shot(a, '2-inside');
  // open the town book and click through every tab
  await a.keyboard.press('t');
  await a.waitForSelector('#panel:not([hidden])');
  for (const tab of ['Businesses', 'Prices', 'Town', 'News', 'Learn', 'Me']) { await a.click(`.tabs button:text-is("${tab}")`); await a.waitForTimeout(150); if (tab === 'Prices' || tab === 'Town') await shot(a, '3-book-' + tab); }
  await a.keyboard.press('Escape');

  // --- player two joins in another tab ---
  const b = await player('Bo');
  await b.fill('#code', code);
  await b.click('#join');
  await wait(b, () => window.jaTown.W && window.jaTown.W.players[window.jaTown.me.pid] && !window.jaTown.isHost());
  assert.equal(await a.evaluate(() => window.jaTown.isHost()), true);
  w = await W(b);
  assert.equal(Object.keys(w.players).length, 2, 'both players should be in the shared town');
  assert.deepEqual(Object.values(w.players).map(p => p.name).sort(), ['Ada', 'Bo']);

  // Bo (not the host) borrows money and builds a bakery through the real UI flow
  const bo = await b.evaluate(() => window.jaTown.me.pid);
  await b.evaluate(() => window.jaTown.do('loan', { n: 300 }));
  await wait(b, pid => window.jaTown.W.players[pid].loan === 300, bo);
  const lot = (await W(b)) && await b.evaluate(() => 4);   // lot 4 is the first shop lot
  await b.evaluate(() => { const m = window.jaTown.me; m.x = 50; m.z = 26; });   // stand at its FOR SALE sign
  await wait(b, () => !document.getElementById('act').hidden && /lot/i.test(document.getElementById('act').textContent));
  await b.keyboard.press('e');
  await b.waitForSelector('#panel:not([hidden])');
  await shot(b, '4-lot');
  // not enough for a pizza shop: the game should say why
  await b.click('.card:has-text("Pizza Shop") button');
  await wait(b, () => /You need/.test(document.getElementById('msg').textContent));
  await b.evaluate(() => window.jaTown.do('loan', { n: 300 }));   // over the limit
  await a.evaluate(pid => { window.jaTown.W.players[pid].cash += 400; }, bo);   // a gift from the test, so Bo can afford a bakery
  await wait(b, pid => window.jaTown.W.players[pid].cash > 700, bo);
  await b.click('.card:has-text("Bakery") button');
  await wait(a, () => window.jaTown.W.firms.some(f => f.type === 'bakery'));
  await wait(b, () => window.jaTown.W.firms.some(f => f.type === 'bakery'));
  w = await W(a);
  const bakery = w.firms.find(f => f.type === 'bakery');
  assert.equal(bakery.owner, bo); assert.equal(bakery.lot, 4);
  await b.waitForTimeout(1200);
  await wait(b, () => /Bakery/.test(document.getElementById('ptitle').textContent));
  await shot(b, '5-my-bakery');
  // raise the price from the owner panel
  const p0 = bakery.p.bread;
  await b.click('.row:has-text("Bread price") button:text-is("+")');
  await wait(a, p0 => window.jaTown.W.firms.find(f => f.type === 'bakery').p.bread > p0, p0);
  await b.keyboard.press('Escape');
  await b.waitForTimeout(800);
  await shot(b, '6-bakery-outside');
  // a round of hands-on work at the bench: work, carry the crate to the door, get paid
  const earn0 = (await W(a)).players[bo].earn;
  await b.evaluate(() => { const m = window.jaTown.me; m.x = 60.4; m.z = 21.5; });
  await wait(b, () => !document.getElementById('act').hidden && /Bake bread/.test(document.getElementById('act').textContent));
  await b.keyboard.press('e');
  await wait(b, () => window.jaTown.me.crate > 0);
  await shot(b, '6b-crate');
  await b.evaluate(() => { const m = window.jaTown.me; m.x = 50; m.z = 24.4; });
  await wait(b, () => /Hand in/.test(document.getElementById('act').textContent));
  await b.keyboard.press('e');
  await wait(a, ([pid, e0]) => window.jaTown.W.players[pid].earn > e0, [bo, earn0]);
  assert.ok((await W(a)).firms.find(f => f.type === 'bakery').inv.bread >= 3, 'the round of work should have baked bread');

  // Ada works a pizza order end to end as the host
  await a.selectOption('#role', 'cook');
  await wait(a, () => window.jaTown.W.live.staff === 1);
  await a.evaluate(() => { const o = window.jaTown; o.me.x = 0; o.me.z = -10; });
  await wait(a, () => window.jaTown.W.live.orders.length > 0);
  await shot(a, '7-order');
  const cash0 = (await W(a)).players[await a.evaluate(() => window.jaTown.me.pid)].cash;
  await a.evaluate(() => {
    const J = window.jaTown, o = J.W.live.orders[0];
    J.do(o.g === 'ring' ? 'ans' : 'take', { i: o.i }); J.do('make', { i: o.i }); J.do('bake', { i: o.i, k: 0 });
  });
  await wait(a, () => window.jaTown.W.live.orders.some(o => o.g === 'baked'));
  await a.evaluate(() => { const J = window.jaTown, o = J.W.live.orders.find(o => o.g === 'baked'); J.do('out', { i: o.i }); J.do('give', { i: o.i }); });
  const cash1 = (await W(a)).players[await a.evaluate(() => window.jaTown.me.pid)].cash;
  assert.ok(cash1 > cash0, 'serving an order should pay');
  // Bo sees the same order book
  await wait(b, () => window.jaTown.W.live.orders.some(o => o.g === 'done'));

  // the economy keeps ticking and both tabs agree on the day
  await wait(a, () => window.jaTown.W.t > 14);
  await wait(b, () => window.jaTown.W.t > 14);
  // civic buildings open their panels
  for (const [x, label, title] of [[-25, /bank/i, /Bank/], [0, /Town Hall/i, /Town Hall/], [25, /Trading/i, /Trading Post/]]) {
    await b.evaluate(x => { const m = window.jaTown.me; m.x = x; m.z = 45; }, x);
    await wait(b, src => new RegExp(src, 'i').test(document.getElementById('act').textContent) && !document.getElementById('act').hidden, label.source);
    await b.keyboard.press('e');
    await wait(b, src => new RegExp(src).test(document.getElementById('ptitle').textContent), title.source);
    await shot(b, '8-' + title.source.replace(/\W/g, ''));
    await b.keyboard.press('Escape');
  }
  // host leaves: Bo takes over with the whole town intact
  const before = await W(b);
  await a.close();
  await wait(b, () => window.jaTown.isHost());
  await wait(b, t => window.jaTown.W.t > t + 1, before.t);
  const after = await W(b);
  assert.equal(after.firms.length, before.firms.length); assert.equal(after.hh.length, before.hh.length);
  assert.ok(after.players[bo].loan >= 300);
  assert.deepEqual(errors, [], 'page errors');
  console.log('e2e ok: town ' + code + ', day ' + (Math.floor(after.t / 24) + 1) + ', ' + after.firms.length + ' businesses');
} catch (e) {
  console.error(e); console.error('page errors so far:', errors); process.exitCode = 1;
} finally {
  await browser.close(); server.kill();
}
