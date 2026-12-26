import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, tick, moneyInTown, firmAt, marketPrice, rnd } from '../src/sim/sim.js';
import { act, ensurePlayer, liveTick, netWorth, buildCost, held } from '../src/sim/actions.js';
import { GOODS, TYPES, LOTS, CFG } from '../src/sim/data.js';

const runDays = (W, n) => { for (let i = 0; i < n * 24; i++) tick(W); };
const ledger = W => moneyInTown(W) - W.out;
function sane(W) {
  const walk = (v, path) => {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), 'not finite: ' + path);
    else if (v && typeof v === 'object') for (const k in v) walk(v[k], path + '.' + k);
  };
  walk(W, 'W');
  for (const f of W.firms) for (const g in f.inv) assert.ok(f.inv[g] > -1e-6, `${f.name} has negative ${g}`);
  for (const h of W.hh) assert.ok(h.cash > -1e-6, 'a household is in debt');
}

test('base prices are derived from costs and cover them', () => {
  for (const id in GOODS) {
    const g = GOODS[id];
    let cost = CFG.baseWage / g.prod;
    for (const k in g.in) cost += g.in[k] * GOODS[k].base;
    assert.ok(g.base > cost, id + ' sells below cost');
    assert.ok(g.imp > g.base && g.exp < g.base, id + ' import/export out of order');
  }
});

test('money is never created or destroyed inside town', () => {
  for (const seed of [1, 2, 3]) {
    const W = createWorld(seed), start = ledger(W);
    runDays(W, 80);
    assert.ok(Math.abs(ledger(W) - start) < 1e-4, 'ledger drifted by ' + (ledger(W) - start));
    sane(W);
  }
});

test('the same seed replays the same history', () => {
  const a = createWorld(7), b = createWorld(7);
  runDays(a, 25); runDays(b, 25);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('a saved world keeps running after a JSON round trip', () => {
  const a = createWorld(5); runDays(a, 10);
  const b = JSON.parse(JSON.stringify(a));
  runDays(a, 10); runDays(b, 10);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('the town grows and local supply chains bring prices down', () => {
  const W = createWorld(1), p0 = W.hh.length;
  runDays(W, 120);
  assert.ok(W.hh.length > p0 * 2, 'population only reached ' + W.hh.length);
  assert.ok(W.firms.length > 6, 'only ' + W.firms.length + ' businesses');
  assert.ok(W.hist.cpi.at(-1) < 95, 'price level is ' + W.hist.cpi.at(-1));
  assert.ok(W.firms.find(f => f.live), 'the pizza place is gone');
});

test('with no NPC entrepreneurs the starting town still runs', () => {
  const W = createWorld(4); W.npcEntry = 0;
  runDays(W, 60);
  assert.equal(W.firms.length, 3);
  for (const f of W.firms) assert.ok(f.cash > 0, f.name + ' is broke');
  sane(W);
});

test('a player can work, trade, borrow, build and run a business', () => {
  const W = createWorld(2), start = ledger(W);
  W.npcEntry = 0;   // no rival bakeries in this test
  const p = ensurePlayer(W, 'p1', 'Ada');
  assert.equal(p.cash, CFG.startCash);
  const farm = W.firms.find(f => f.type === 'veggiefarm'), store = W.firms.find(f => f.type === 'store');
  // work
  assert.equal(act(W, 'p1', 'work', { f: farm.id }), '');
  assert.equal(act(W, 'p1', 'work', { f: farm.id }), '');
  assert.match(act(W, 'p1', 'work', { f: farm.id }), /breath/);
  assert.equal(p.cash, CFG.startCash + farm.wage);
  // buy from the farm, sell to the store
  runDays(W, 1);
  while ((farm.inv.veggies || 0) < 10) tick(W);
  assert.equal(act(W, 'p1', 'buy', { f: farm.id, g: 'veggies', n: 10 }), '');
  assert.equal(p.inv.veggies, 10);
  assert.equal(act(W, 'p1', 'sell', { f: store.id, g: 'veggies', n: 10 }), '');
  assert.equal(p.inv.veggies, undefined);
  assert.match(act(W, 'p1', 'sell', { f: farm.id, g: 'veggies', n: 1 }), /does not use/);
  // cannot afford a mill yet; borrow, then build
  const lot = LOTS.find(l => l.zone === 'shop' && !firmAt(W, l.id));
  assert.match(act(W, 'p1', 'build', { type: 'mill', lot: lot.id }), /You need/);
  assert.match(act(W, 'p1', 'loan', { n: 99999 }), /lend you up to/);
  assert.equal(act(W, 'p1', 'loan', { n: 400 }), '');
  while (p.cash < buildCost(W, 'bakery')) { pay(W, p); }
  assert.match(act(W, 'p1', 'build', { type: 'bakery', lot: LOTS.find(l => l.zone === 'farm').id }), /cannot be built/);
  assert.equal(act(W, 'p1', 'build', { type: 'bakery', lot: lot.id, name: 'Ada <b>Bakes</b>' }), '');
  const mine = firmAt(W, lot.id);
  assert.equal(mine.owner, 'p1'); assert.equal(mine.name, 'Ada bBakes/b'); assert.equal(mine.cash, 100);
  // manage it
  assert.equal(act(W, 'p1', 'price', { f: mine.id, g: 'bread', v: 4.5 }), '');
  assert.equal(mine.p.bread, 4.5); assert.equal(mine.auto.price, 0);
  assert.match(act(W, 'p1', 'price', { f: store.id, g: 'bread', v: 1 }), /do not own/);
  assert.equal(act(W, 'p1', 'draw', { f: mine.id, n: 50 }), '');
  assert.equal(act(W, 'p1', 'fund', { f: mine.id, n: 50 }), '');
  assert.match(act(W, 'p1', 'fund', { f: mine.id, n: 99999 }), /do not have/);
  runDays(W, 20);
  assert.ok(mine.y.sold.bread > 0, 'the bakery sold no bread');
  assert.ok(netWorth(W, 'p1') > 0);
  // bank
  const cash = Math.floor(p.cash);
  if (cash > 0) { assert.equal(act(W, 'p1', 'dep', { n: cash }), ''); assert.equal(act(W, 'p1', 'wd', { n: cash }), ''); }
  assert.ok(p.loan > 400, 'loan interest did not accrue');
  assert.ok(Math.abs(ledger(W) - start) < 1e-4, 'ledger drifted by ' + (ledger(W) - start));
  sane(W);
  function pay(W, p) { const f = W.firms.find(f => f.type === 'veggiefarm'); tick(W); act(W, 'p1', 'work', { f: f.id }); act(W, 'p1', 'work', { f: f.id }); }
});

test('hands-on pizza orders pay the shop, the crew and the town', () => {
  const W = createWorld(3), start = ledger(W);
  const p = ensurePlayer(W, 'p1', 'Bo');
  W.live.staff = 1;
  while (!W.live.orders.length) tick(W);
  const o = W.live.orders[0], tony = W.firms.find(f => f.live);
  assert.ok(W.live.cash > 0, 'the customer did not pay up front');
  const cash0 = p.cash, rev0 = tony.d.rev;
  assert.equal(act(W, 'p1', o.g === 'ring' ? 'ans' : 'take', { i: o.i }), '');
  assert.equal(act(W, 'p1', 'make', { i: o.i }), '');
  assert.equal(held(W, 'p1'), o);
  assert.equal(act(W, 'p1', 'bake', { i: o.i, k: 1 }, { now: 1000 }), '');
  liveTick(W, 5000, () => true); assert.equal(o.g, 'oven');
  liveTick(W, 9500, () => true); assert.equal(o.g, 'baked');
  assert.equal(act(W, 'p1', 'out', { i: o.i }), '');
  assert.equal(act(W, 'p1', 'give', { i: o.i }, { now: 12000 }), '');
  assert.equal(o.g, 'done');
  assert.ok(p.cash > cash0, 'the crew was not paid');
  assert.equal(tony.d.rev - rev0, o.cost);
  // a burnt pizza and a player who leaves
  W.live.orders.push({ i: 99, s: 'c', g: 'baked', t: 0, by: '', q: 1, cost: 0, tax: 0, hid: -1, who: ['', '', ''], k: 2, born: W.t });
  liveTick(W, 99999, () => true);
  assert.equal(W.live.orders.find(o => o.i === 99).g, 'fire');
  assert.ok(Math.abs(ledger(W) - start) < 1e-4);
});

test('random players hammering every action cannot break the books', () => {
  const W = createWorld(9), start = ledger(W);
  for (const k of ['a', 'b', 'c']) ensurePlayer(W, k, 'P' + k);
  const types = ['buy', 'sell', 'imp', 'exp', 'work', 'build', 'buyfirm', 'sellfirm', 'price', 'wage', 'auto', 'fund', 'draw', 'restock', 'upgrade', 'closefirm',
    'house', 'apt', 'rent', 'dep', 'wd', 'loan', 'repay', 'mayor', 'unmayor', 'tax', 'project', 'govhouse', 'govauto', 'take', 'ans', 'make', 'bake', 'out', 'douse', 'shelve', 'grab', 'give', 'park', 'note', 'nonsense'];
  const R = { rs: 123 }, r = n => Math.floor(rnd(R) * n), goods = Object.keys(GOODS), kinds = Object.keys(TYPES);
  W.live.staff = 2;
  for (let i = 0; i < 24 * 40; i++) {
    tick(W);
    for (let j = 0; j < 12; j++) {
      const f = W.firms[r(W.firms.length)], o = W.live.orders[r(W.live.orders.length || 1)];
      const a = { f: r(5) ? f.id : 999, g: r(8) ? goods[r(goods.length)] : 'gold', n: r(4) ? r(40) : -5, v: r(30) - 2, k: ['price', 'buy', 'wage', 'park', 'school', 0, 1, 2][r(8)],
        lot: r(LOTS.length + 2) - 1, type: kinds[r(kinds.length)], i: o ? o.i : 5, x: 1, z: 1, r: 0, s: 'hi', name: 'T' };
      act(W, 'abc'[r(3)], types[r(types.length)], a, { now: i * 3000, present: () => true });
    }
    liveTick(W, i * 3000, () => true);
  }
  assert.ok(Math.abs(ledger(W) - start) < 1e-3, 'ledger drifted by ' + (ledger(W) - start));
  sane(W);
  for (const k in W.players) assert.ok(W.players[k].cash > -1e-6 && W.players[k].bank >= 0, 'player ' + k + ' went negative');
});
