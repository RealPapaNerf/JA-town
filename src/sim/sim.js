// JA Town: the economy. Pure functions over one plain JSON world object (W), so the same
// code runs in the browser (on the host player's machine) and headless in tests.
//
// One tick is one game hour. Every dollar moves through pay(), so money is never created
// or destroyed by accident: it only enters or leaves town through the "outside" account.
import { CFG, GOODS, GOOD_IDS, TYPES, TYPE_IDS, LOTS, HOME_LOTS, LAND, HOUSE_COST, APT_COST, NPC_NAMES, outputsOf, inputsOf } from './data.js';

export const r2 = v => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const CONSUMER = GOOD_IDS.filter(g => GOODS[g].need);

// ---------- random numbers (seeded, state lives in the world so saves replay exactly) ----------
export function rnd(W) {
  let t = (W.rs = (W.rs + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const gauss = W => Math.sqrt(-2 * Math.log(1 - rnd(W))) * Math.cos(6.2831853 * rnd(W));
const pick = (W, a) => a[Math.floor(rnd(W) * a.length)];
function hash01(a, b) {
  let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// How much one household likes one good. Fixed for life, different for every family.
function taste(hid, gi) {
  const z = Math.sqrt(-2 * Math.log(1 - hash01(hid, gi * 2 + 1))) * Math.cos(6.2831853 * hash01(hid, gi * 2 + 2));
  return Math.exp(0.4 * z);
}

// ---------- money ----------
// from/to are anything with a cash field. null means the world outside town.
export function pay(W, from, to, amt) {
  if (!(amt > 0)) return 0;
  if (from) from.cash -= amt; else W.out += amt;
  if (to) to.cash += amt; else W.out -= amt;
  return amt;
}
// Every dollar in town. moneyInTown(W) - W.out stays constant forever (see the tests).
export function moneyInTown(W) {
  let s = W.gov.cash + W.live.cash;
  for (const f of W.firms) s += f.cash;
  for (const h of W.hh) s += h.cash;
  for (const k in W.players) s += W.players[k].cash;
  return s;
}

// ---------- world setup ----------
const newDay = () => ({ rev: 0, mat: 0, wages: 0, fees: 0, hrs: 0, want: 0, short: 0, made: 0, expq: 0 });
const newTotals = () => ({ cons: 0, imp: 0, exp: 0, tax: 0, wages: 0, hrs: 0, impq: {}, expq: {}, built: 0 });

export function createWorld(seed = 1) {
  const W = {
    v: 1, seed, rs: seed | 0, t: CFG.workStart, out: 0, nid: 1,
    gov: { cash: 0, tax: 0.05, mayor: '', park: 0, school: 0, auto: 1 },
    firms: [], homes: [], hh: [], players: {},
    day: newTotals(), last: newTotals(),
    hist: { pop: [], cpi: [], gdp: [], wage: [], qol: [], jobs: [], price: {} },
    cpi0: 0, news: [], xm: {},
    live: { cash: 0, orders: [], id: 1, staff: 0, cars: [[-9, 22, Math.PI], [-3, 22, Math.PI], [3, 22, Math.PI], [9, 22, Math.PI]], note: ['', 0], jn: 0 },
    done: {}
  };
  pay(W, null, W.gov, 400);
  for (const l of HOME_LOTS) if (l.row < 2 && Math.abs(l.x) < 60) {
    W.homes.push({ lot: l.id, owner: 'town', cap: CFG.houseCap, rent: CFG.rent, lvl: 1 });
    for (let i = 0; i < CFG.houseCap; i++) addHousehold(W, l.id);
  }
  const at = (zone, x) => LOTS.find(l => l.zone === zone && l.x === x).id;
  addFirm(W, 'pizzeria', 0, 'npc:Tony', 'Tony’s Pizza Place', 500).live = 1;
  addFirm(W, 'store', at('shop', -50), 'npc:Rosa', 'Corner Store', 400);
  addFirm(W, 'veggiefarm', at('farm', 15), 'npc:Sam', 'Green Acres', 300);
  W.cpi0 = basket(W);
  recordHistory(W);
  news(W, 'Welcome to JA Town! Tony’s Pizza Place buys most of its ingredients from out of town, which costs extra.', 'trade');
  return W;
}

function addHousehold(W, lot) {
  const h = { i: W.nid++, cash: 0, h: lot, q: 0.6, w: CFG.workersPerHome * 8 * CFG.outsideWage, m: 0, g: 0 };
  pay(W, null, h, 80);
  W.hh.push(h);
  return h;
}

export function addFirm(W, type, lot, owner, name, cash) {
  const T = TYPES[type];
  const f = { id: W.nid++, type, lot, name, owner, cash: 0, wage: CFG.baseWage, lvl: 1, p: {}, inv: {}, c: {}, s: {}, dq: {}, du: {},
    auto: { price: 1, buy: 1, wage: 1 }, d: newDay(), y: newDay(), ema: 0, bad: 0, age: 0 };
  // open with a price that covers today's costs, so a new owner does not lose money on every sale
  for (const g of outputsOf(type)) f.p[g] = r2(T.resell ? GOODS[g].imp * 1.3 : Math.max(GOODS[g].base * 1.1, unitCost(W, f, g) * 1.15));
  if (cash) pay(W, null, f, cash);
  W.firms.push(f);
  return f;
}

// Households are most of a big town's data. slim() packs them as short lists for sending; fat() undoes it.
const HH_KEYS = ['i', 'cash', 'h', 'q', 'w', 'm', 'g', 'e'];
export const slim = W => Object.assign({}, W, { hh: W.hh.map(h => HH_KEYS.map(k => h[k] || 0)) });
export function fat(W) {
  if (W.hh.length && Array.isArray(W.hh[0])) W.hh = W.hh.map(a => Object.fromEntries(HH_KEYS.map((k, i) => [k, a[i]])));
  return W;
}

// ---------- lookups ----------
export const firmById = (W, id) => W.firms.find(f => f.id === id);
export const firmAt = (W, lot) => W.firms.find(f => f.lot === lot);
export const homeAt = (W, lot) => W.homes.find(h => h.lot === lot);
export const lotFree = (W, lot) => !firmAt(W, lot) && !homeAt(W, lot);
export const boost = W => 1 + 0.15 * W.gov.school;
export const maxStaff = f => f.lvl * CFG.staffPerLevel;
export const hourOf = W => W.t % CFG.dayHours;
export const dayOf = W => Math.floor(W.t / CFG.dayHours);
export const ownerName = (W, o) => o === 'town' ? 'the Town' : o.startsWith('npc:') ? o.slice(4) : (W.players[o] ? W.players[o].name : 'someone');

export function landPrice(W, zone) {
  const all = LOTS.filter(l => l.zone === zone), used = all.filter(l => !lotFree(W, l.id)).length;
  return Math.round(LAND[zone] * (1 + 1.5 * used / all.length));
}

// Cheapest local seller of a good that has some in stock right now.
// Farms sell to businesses; shops sell to families. retail = only shops a family can walk into.
export const isRetail = f => TYPES[f.type].zone !== 'farm';
export function cheapest(W, g, except, noisy, retail) {
  let best = null, bp = Infinity;
  for (const f of W.firms) {
    if (f === except || f.p[g] == null || !(f.inv[g] >= 1) || (retail && !isRetail(f))) continue;
    const p = f.p[g] * (noisy ? 1 + 0.08 * rnd(W) : 1);
    if (p < bp) { bp = p; best = f; }
  }
  return best;
}
// What it would cost a business to get one unit right now: the cheapest local seller, or importing.
export function sourcePrice(W, g, except) {
  const f = cheapest(W, g, except);
  const imp = GOODS[g].noImport ? Infinity : GOODS[g].imp;
  return f && f.p[g] <= imp ? f.p[g] : imp;
}
// What one unit costs this business to make (or, for a store, to buy in).
export function unitCost(W, f, g) {
  if (TYPES[f.type].resell) return Math.min(f.c[g] || Infinity, sourcePrice(W, g, f));
  let c = f.wage / (GOODS[g].prod * boost(W));
  const ins = GOODS[g].in;
  for (const k in ins) c += ins[k] * (f.inv[k] > 0.01 && f.c[k] ? f.c[k] : sourcePrice(W, k, f));
  return c;
}
export const upgradeCost = f => Math.round(TYPES[f.type].build * 0.7 * f.lvl);
// Out-of-town buyers only want so much. The more the town ships out, the less they pay for the next crate.
export const exportPrice = (W, g) => GOODS[g].noImport ? 0 : r2(GOODS[g].exp * (W.xm[g] == null ? 1 : W.xm[g]));
export function stockTarget(f, g) {
  const s = f.s[g];
  return Math.max(TYPES[f.type].resell ? 4 : 3, (s == null ? 6 : s) * 0.75);
}
export function valuation(W, f) {
  let v = TYPES[f.type].build * 0.6 + Math.max(0, f.cash) + 6 * Math.max(0, f.ema);
  for (const g in f.inv) v += f.inv[g] * GOODS[g].base * 0.6;
  return Math.max(100, Math.round(v));
}

function addStock(f, g, q, unit) {
  const have = Math.max(0, f.inv[g] || 0);
  f.c[g] = have + q > 0 ? ((f.c[g] || unit) * have + unit * q) / (have + q) : unit;
  f.inv[g] = have + q;
}

// A business buys q units of g from wherever is cheapest. Returns how many it got.
export function procure(W, f, g, q, reserve = 0) {
  let got = 0;
  for (let guard = 0; guard < 8 && q - got > 0.01; guard++) {
    const s = cheapest(W, g, f), imp = GOODS[g].noImport ? Infinity : GOODS[g].imp;
    const local = s && s.p[g] <= imp, price = local ? s.p[g] : imp;
    if (!isFinite(price)) break;
    const n = Math.min(q - got, local ? s.inv[g] : Infinity, Math.floor(Math.max(0, f.cash - reserve) / price * 100) / 100);
    if (!(n > 0.01)) break;
    if (local) { s.inv[g] -= n; s.d.rev += price * n; s.dq[g] = (s.dq[g] || 0) + n; pay(W, f, s, price * n); }
    else { pay(W, f, null, price * n); W.day.imp += price * n; W.day.impq[g] = (W.day.impq[g] || 0) + n; }
    f.d.mat += price * n;
    addStock(f, g, n, price);
    got += n;
  }
  return got;
}

// A family or a player buys from a shop. Sales tax goes to the town.
export function retail(W, buyer, f, g, q) {
  q = Math.min(q, Math.floor(f.inv[g] || 0));
  if (!(q > 0)) return 0;
  const cost = f.p[g] * q, tax = cost * W.gov.tax;
  f.inv[g] -= q; f.d.rev += cost; f.dq[g] = (f.dq[g] || 0) + q;
  pay(W, buyer, f, cost); pay(W, buyer, W.gov, tax);
  W.day.cons += cost; W.day.tax += tax;
  return q;
}

export function news(W, text, lesson) {
  W.news.unshift([dayOf(W), text, lesson || '']);
  W.news.length = Math.min(W.news.length, 14);
}

// ---------- the hourly tick ----------
export function tick(W) {
  const hr = hourOf(W);
  if (hr >= CFG.workStart && hr < CFG.workEnd) workHour(W);
  if (hr === 8 || hr === 12 || hr === 18) for (const h of W.hh) meal(W, h, 'meal', CFG.mealQty);
  if (hr === 15) for (const h of W.hh) meal(W, h, 'treat', 2);
  if (hr === 17) { for (const h of W.hh) if (h.cash > 90) meal(W, h, 'fun', 1); exportSurplus(W); }
  expireOrders(W);
  if (hr === CFG.dayHours - 1) endDay(W);
  W.t++;
}

// Businesses decide how much to make, hire workers by the hour, and produce.
function workHour(W) {
  const pool = W.hh.length * CFG.workersPerHome, b = boost(W);
  let left = pool;
  const asks = [];
  for (const f of W.firms) {
    const T = TYPES[f.type];
    if (T.resell) {
      if (f.auto.buy) for (const g of T.resell) {
        const tgt = stockTarget(f, g) * 1.5, have = f.inv[g] || 0;
        if (have < tgt * 0.5) procure(W, f, g, Math.ceil(tgt - have), 30);
      }
      asks.push({ f, hours: 1, q: 0 });
      continue;
    }
    const g = T.out, G = GOODS[g], cap = maxStaff(f) * G.prod * b;
    const exportPays = exportPrice(W, g) > unitCost(W, f, g) * 1.03;
    let q = exportPays ? cap : clamp(stockTarget(f, g) * 1.5 - (f.inv[g] || 0), 0, cap);
    if (q > 0 && f.auto.buy) for (const k in G.in) {
      const perHour = q * G.in[k], have = f.inv[k] || 0;
      if (have < perHour) procure(W, f, k, perHour * 3 - have, f.wage * 4);
    }
    for (const k in G.in) q = Math.min(q, (f.inv[k] || 0) / G.in[k]);
    if (q > 0.01) asks.push({ f, hours: q / (G.prod * b), q });
  }
  asks.sort((a, c) => c.f.wage - a.f.wage || a.f.id - c.f.id);
  for (const a of asks) {
    const f = a.f, willing = f.wage >= CFG.outsideWage * 1.05;
    const h = willing ? Math.min(a.hours, left, Math.max(0, f.cash) / Math.max(0.01, f.wage)) : 0;
    f.d.want += a.hours; f.d.hrs += h;
    if (h < a.hours - 0.01 && (left < a.hours || !willing)) f.d.short += a.hours - h;
    if (!(h > 0)) continue;
    left -= h;
    if (a.q > 0) {
      const g = TYPES[f.type].out, G = GOODS[g], q = a.q * h / a.hours;
      let unit = f.wage / (G.prod * b);
      for (const k in G.in) { unit += G.in[k] * (f.c[k] || GOODS[k].base); f.inv[k] -= q * G.in[k]; }
      addStock(f, g, q, unit);
      f.d.made += q;
    }
    // pay the workers: whole hours to random workers
    let owed = h * f.wage;
    f.d.wages += owed; W.day.wages += owed; W.day.hrs += h;
    while (owed > 0.001) { const amt = Math.min(owed, f.wage); const w = pick(W, W.hh); pay(W, f, w, amt); w.e = (w.e || 0) + amt; owed -= amt; }
  }
  // everyone not hired in town this hour works out of town
  if (W.hh.length) { const each = left / W.hh.length * CFG.outsideWage; for (const h of W.hh) { pay(W, null, h, each); h.e = (h.e || 0) + each; } }
}

// One household decides what to buy. It weighs how much it wants each thing against the price.
function meal(W, h, need, qty) {
  // families with higher pay or more savings are willing to spend more
  const taxm = 1 + W.gov.tax, incF = clamp(Math.sqrt(h.w / 64), 0.7, 1.6) * clamp(0.8 + h.cash / 500, 0.8, 1.4);
  let best = null, bestS = 0, wish = null, wishS = 0;
  for (const g of CONSUMER) {
    const G = GOODS[g];
    if (G.need !== need) continue;
    const wtp = G.value * taste(h.i, GOOD_IDS.indexOf(g)) * Math.exp(0.3 * gauss(W)) * incF;
    const f = cheapest(W, g, null, true, true);
    if (f) {
      const s = wtp - f.p[g] * taxm;
      if (s > bestS && f.p[g] * taxm * qty <= h.cash * 0.45) { bestS = s; best = [f, g]; }
    } else {
      // nobody has it in stock: remember the cheapest shop that lists it, to count a missed sale
      let l = null; for (const x of W.firms) if (x.p[g] != null && isRetail(x) && (!l || x.p[g] < l.p[g])) l = x;
      if (l) { const s = wtp - l.p[g] * taxm; if (s > wishS && l.p[g] * taxm * qty <= h.cash * 0.45) { wishS = s; wish = [l, g]; } }
    }
  }
  if (wish && wishS > bestS) wish[0].du[wish[1]] = (wish[0].du[wish[1]] || 0) + qty;
  if (!best) return;
  const [f, g] = best;
  if (f.live && g === 'pizza' && W.live.staff > 0 && W.live.orders.length < Math.min(8, 2 + 2 * W.live.staff)) { liveOrder(W, h, f, qty); h.m += qty; h.g += 0.5; return; }
  const got = retail(W, h, f, g, qty);
  if (need === 'meal') { h.m += got; if (bestS > 3) h.g += 0.5; } else h.g += 1;
}

// A hands-on order at the pizza place: the family pays up front and the money waits until a player serves it.
function liveOrder(W, h, f, qty) {
  const L = W.live, cost = f.p.pizza * qty, tax = cost * W.gov.tax;
  const src = pick(W, ['c', 'c', 'd', 'h', 'h']);
  pay(W, h, L, cost + tax);
  L.orders.push({ i: L.id++, s: src, g: src === 'h' ? 'ring' : 'new', top: (Math.floor(rnd(W) * 64) & Math.floor(rnd(W) * 64)) | (1 << Math.floor(rnd(W) * 6)),
    d: Math.floor(rnd(W) * 4), h: h.h, t: 0, born: W.t, by: '', baker: '', k: 0, q: qty, cost, tax, hid: h.i, who: ['', '', ''] });
}
function expireOrders(W) {
  const L = W.live;
  L.orders = L.orders.filter(o => {
    if ((o.g === 'new' || o.g === 'ring') && W.t - o.born > 40) { refund(W, o); return false; }
    return true;
  });
}
export function refund(W, o) {
  const h = W.hh.find(h => h.i === o.hid);
  pay(W, W.live, h || null, o.cost + o.tax);
  const f = W.firms.find(f => f.live); if (f) f.du.pizza = (f.du.pizza || 0) + o.q;
}

function exportSurplus(W) {
  for (const f of W.firms) {
    const T = TYPES[f.type]; if (T.resell) continue;
    const g = T.out, extra = (f.inv[g] || 0) - stockTarget(f, g) * 1.5;
    if (extra < 1 || GOODS[g].noImport) continue;
    const q = Math.floor(extra), amt = q * exportPrice(W, g);
    f.inv[g] -= q; f.d.rev += amt; f.d.expq += q;
    pay(W, null, f, amt); W.day.exp += amt; W.day.expq[g] = (W.day.expq[g] || 0) + q;
  }
}

// ---------- end of day ----------
function endDay(W) {
  const day = dayOf(W);
  // households: rent, mood, savings
  for (const h of W.hh) {
    const home = homeAt(W, h.h), rent = home ? Math.min(home.rent, Math.max(0, h.cash)) : 0;
    if (home) {
      const owner = home.owner === 'town' ? W.gov : W.players[home.owner] || W.gov;
      pay(W, h, owner, rent); pay(W, owner, null, Math.min(CFG.homeUpkeep, rent));   // repairs
    }
    // a good day: enough to eat, a few things they love, and rent they can afford
    const fed = Math.min(1, h.m / (3 * CFG.mealQty)), strain = home && home.rent > 0.3 * h.w ? 0 : 1;
    h.q = 0.7 * h.q + 0.3 * (0.45 * fed + 0.35 * Math.min(1, h.g / 3) + 0.2 * strain);
    h.w = 0.7 * h.w + 0.3 * (h.e || 0);
    h.m = 0; h.g = 0; h.e = 0;
    if (h.cash > 400) pay(W, h, null, (h.cash - 400) * 0.15);   // savings and trips out of town
  }
  // businesses: upkeep, then the manager's daily decisions
  for (const f of W.firms.slice()) {
    const T = TYPES[f.type], up = T.upkeep * f.lvl;
    pay(W, f, W.gov, up * 0.4); pay(W, f, null, up * 0.6); f.d.fees += up;
    const profit = f.d.rev - f.d.mat - f.d.wages - f.d.fees;
    f.ema = f.age ? 0.7 * f.ema + 0.3 * profit : profit;
    f.age++;
    for (const g of outputsOf(f.type)) {
      const sold = f.dq[g] || 0, unmet = f.du[g] || 0, inv = f.inv[g] || 0, tgt = stockTarget(f, g), G = GOODS[g];
      if (f.auto.price) {
        const uc = unitCost(W, f, g);
        const lo = Math.max(T.resell ? 0 : exportPrice(W, g) * 1.02, uc * (T.resell ? 1.12 : 1.08));
        const hi = G.noImport ? G.base * 2.2 : G.imp * 1.45;
        let p = f.p[g];
        // a rival selling the same thing for less is taking the customers
        const rival = W.firms.some(x => x !== f && x.p[g] < p * 0.98 && x.inv[g] >= 1 && isRetail(x) === isRetail(f));
        if (unmet > 0.15 * (sold + 1)) p *= 1.05;
        else if (f.d.expq > 0 || inv > 2 * tgt + 2) p *= 0.96;
        else if (rival) p *= 0.97;
        f.p[g] = r2(Math.min(Math.max(p, lo), Math.max(hi, lo)));
      }
      f.s[g] = f.s[g] == null ? sold : 0.6 * f.s[g] + 0.4 * sold;
    }
    if (f.auto.wage) {
      if (f.d.short > 0.15 * f.d.want && f.d.want > 0.5) f.wage = r2(Math.min(f.wage * 1.06, CFG.baseWage * 3));
      else f.wage = r2(Math.max(CFG.baseWage, f.wage * 0.98));
    }
    const busy = f.d.want > 0 && f.d.hrs >= 0.95 * maxStaff(f) * (CFG.workEnd - CFG.workStart);
    f.y = Object.assign(f.d, { profit, sold: f.dq, unmet: f.du });
    f.d = newDay(); f.dq = {}; f.du = {};
    f.loss = profit < 0 ? (f.loss || 0) + 1 : 0;
    const npc = f.owner.startsWith('npc:');
    if (npc) {
      // a busy, profitable shop adds on; spare profit goes home with the owner
      const up = upgradeCost(f);
      if (busy && f.lvl < 3 && f.ema > 40 && f.cash > up + 300) { spendOnBuilding(W, f, up); f.lvl++; W.day.built += up; news(W, f.name + ' was so busy it built an addition and can now use more workers.', 'invest'); }
      if (f.cash > 600) pay(W, f, null, (f.cash - 600) * 0.25);
    }
    // out of money, or losing for too long?
    f.bad = f.cash < 25 ? f.bad + 1 : 0;
    if (f.bad >= 3) bankrupt(W, f);
    else if (npc && !f.live && f.loss >= 8 && f.age > 10) { closeFirm(W, f); news(W, f.name + ' kept losing money and closed. Its lot is for sale again.', 'competition'); }
  }
  // players: bank interest
  for (const k in W.players) {
    const p = W.players[k];
    p.bank = r2(p.bank * (1 + CFG.savingsRate)); p.loan = r2(p.loan * (1 + CFG.loanRate));
  }
  for (const g of GOOD_IDS) {
    const want = clamp(1 - 0.5 * (W.day.expq[g] || 0) * GOODS[g].base / 1500, 0.5, 1);
    W.xm[g] = r2(0.7 * (W.xm[g] == null ? 1 : W.xm[g]) + 0.3 * want);
  }
  migrate(W);
  townHall(W);
  if (day >= 4 && W.npcEntry !== 0) entrepreneurs(W);
  dailyNews(W);
  W.last = W.day; W.day = newTotals();
  recordHistory(W);
}

function bankrupt(W, f) {
  if (f.live) {   // the pizza place never closes: Tony steps back in with his savings
    if (!f.owner.startsWith('npc:')) news(W, f.name + ' ran out of money. Tony took the shop back.', 'profit');
    f.owner = 'npc:Tony'; f.bad = 0; f.auto = { price: 1, buy: 1, wage: 1 };
    pay(W, null, f, 300 - Math.min(f.cash, 0));
    return;
  }
  closeFirm(W, f);
  news(W, f.name + ' ran out of money and closed. Its lot is for sale again.', 'profit');
}
export function closeFirm(W, f) {
  for (const g in f.inv) if (f.inv[g] > 0) pay(W, null, f, f.inv[g] * exportPrice(W, g) * 0.8);
  const o = W.players[f.owner];
  if (f.cash > 0) pay(W, f, o || null, f.cash); else pay(W, null, f, -f.cash);
  W.firms.splice(W.firms.indexOf(f), 1);
}

export const vacancies = W => W.homes.reduce((s, h) => s + h.cap, 0) - W.hh.length;
export const qol = W => Math.min(1, (W.hh.length ? W.hh.reduce((s, h) => s + h.q, 0) / W.hh.length : 0.5) + 0.04 * W.gov.park);

function migrate(W) {
  // unhappy families may leave
  for (const h of W.hh.slice()) if (h.q < 0.3 && rnd(W) < 0.3 && W.hh.length > 4) {
    pay(W, h, null, h.cash); W.hh.splice(W.hh.indexOf(h), 1);
  }
  // families move to a cheaper home if one is open
  const count = lot => W.hh.filter(h => h.h === lot).length;
  const open = () => W.homes.filter(h => count(h.lot) < h.cap).sort((a, b) => a.rent - b.rent);
  for (const h of W.hh) {
    const cur = homeAt(W, h.h), o = open()[0];
    if (o && (!cur || o.rent < cur.rent * 0.8) && rnd(W) < 0.5) h.h = o.lot;
  }
  // new families arrive when there is room and the town is a good place to live
  const free = vacancies(W), q = qol(W);
  if (free > 0) {
    const chance = clamp(0.1 + (q - 0.6) * 1.5, 0.03, 0.6);
    let moved = 0;
    for (let i = 0; i < 1 + Math.floor(free / 6); i++) if (rnd(W) < chance) {
      const o = open()[0]; if (!o || o.rent > 40) break;
      addHousehold(W, o.lot); moved++;
    }
    if (moved) W.day.movedIn = moved;
  }
}

export const PROJECTS = {
  park: { name: 'Park', cost: n => 500 * (n + 1), max: 3, blurb: 'Makes the town a nicer place to live, so more families move in.' },
  school: { name: 'School', cost: n => 800 * (n + 1), max: 3, blurb: 'Teaches workers new skills. Every worker in town makes 15% more per hour.' }
};
export function buildHome(W, lot, owner, payer) {
  const cost = HOUSE_COST;
  if (payer.cash < cost) return false;
  spendOnBuilding(W, payer, cost);
  W.homes.push({ lot, owner, cap: CFG.houseCap, rent: CFG.rent, lvl: 1 });
  W.day.built += cost;
  return true;
}
export function upgradeHome(W, home, payer) {
  if (home.lvl > 1 || payer.cash < APT_COST) return false;
  spendOnBuilding(W, payer, APT_COST);
  home.lvl = 2; home.cap = CFG.aptCap; W.day.built += APT_COST;
  return true;
}
// Building needs wood. Local lumber yards get the business if they have stock; the rest comes from out of town.
export function spendOnBuilding(W, payer, cost) {
  let woodBudget = cost * 0.25;
  for (let i = 0; i < 4 && woodBudget > 1; i++) {
    const s = cheapest(W, 'wood');
    if (!s) break;
    const n = Math.min(Math.floor(s.inv.wood), Math.floor(woodBudget / s.p.wood));
    if (n < 1) break;
    s.inv.wood -= n; s.d.rev += n * s.p.wood; s.dq.wood = (s.dq.wood || 0) + n;
    pay(W, payer, s, n * s.p.wood); woodBudget -= n * s.p.wood; cost -= n * s.p.wood;
  }
  pay(W, payer, null, cost);
}
function townHall(W) {
  const g = W.gov;
  if (!g.auto) return;
  const freeLot = HOME_LOTS.find(l => lotFree(W, l.id));
  const small = W.homes.find(h => h.owner === 'town' && h.lvl === 1);
  // a town with far more money than it needs gives some back with a lower sales tax, and raises it when broke
  if (g.cash > 4000 && g.tax > 0.02) { g.tax = r2(g.tax - 0.01); news(W, 'The town has plenty saved, so it cut the sales tax to ' + Math.round(g.tax * 100) + '%.', 'tax'); }
  else if (g.cash > 6000) { let cut = 0; for (const h of W.homes) if (h.owner === 'town' && h.rent > CFG.homeUpkeep) { h.rent--; cut = 1; } if (cut) news(W, 'The town has more money than it needs, so it lowered the rent on town houses.', 'tax'); }
  else if (g.cash < 100 && g.tax < 0.08) { g.tax = r2(g.tax + 0.01); news(W, 'The town is short of money, so it raised the sales tax to ' + Math.round(g.tax * 100) + '%.', 'tax'); }
  if (vacancies(W) <= 0 && freeLot && g.cash >= HOUSE_COST + 250) {
    buildHome(W, freeLot.id, 'town', g);
    news(W, 'The town built a new house at ' + freeLot.addr + ' with tax money.', 'tax');
  } else if (vacancies(W) <= 0 && !freeLot && small && g.cash >= APT_COST + 250) {
    upgradeHome(W, small, g);
    news(W, 'The town is out of empty lots, so it replaced a house with apartments. Land is scarce!', 'scarcity');
  } else for (const k in PROJECTS) {
    const P = PROJECTS[k];
    if (g[k] < P.max && g.cash >= P.cost(g[k]) + 500) {
      pay(W, g, null, P.cost(g[k])); g[k]++;
      news(W, 'The town built a ' + P.name + ' with tax money. ' + P.blurb, 'tax');
      break;
    }
  }
}

// Now and then a townsperson spots a good that is expensive or imported and opens a business to make it.
function entrepreneurs(W) {
  if (rnd(W) > 0.15) return;
  let best = null, bestProfit = 0;
  for (const type of TYPE_IDS) {
    const T = TYPES[type];
    const same = W.firms.filter(f => f.type === type);
    const lot = LOTS.find(l => l.zone === T.zone && lotFree(W, l.id));
    if (!lot || same.length >= 3) continue;
    if (T.resell) {   // a second store opens when the first is earning a lot
      const rich = same.reduce((m, f) => Math.max(m, f.ema), 0) / (same.length + 1);
      if (rich > bestProfit && rich > 60) { bestProfit = rich; best = [type, lot]; }
      continue;
    }
    const g = T.out, G = GOODS[g];
    let uc = CFG.baseWage / (G.prod * boost(W));
    for (const k in G.in) uc += G.in[k] * sourcePrice(W, k);
    const local = W.firms.filter(f => f.p[g] != null && !TYPES[f.type].resell);
    const price = local.length ? Math.min(...local.map(f => f.p[g])) * 0.95 : Math.min(G.imp * 0.95, G.base * 2);
    // how much could it sell? what the town imported yesterday, plus what shoppers could not get
    let demand = W.last.impq[g] || 0;
    for (const f of W.firms) if (f.y.unmet && f.y.unmet[g]) demand += f.y.unmet[g];
    if (G.need && !local.length) for (const f of W.firms) if (TYPES[f.type].resell && f.y.sold) demand += f.y.sold[g] || 0;
    for (const f of local) if (f.p[g] > unitCost(W, f, g) * 1.4 && f.y.sold) demand += 0.3 * (f.y.sold[g] || 0);   // fat margins invite a rival
    const sell = Math.min(demand, CFG.staffPerLevel * G.prod * 8);
    const profit = (price - uc) * sell - T.upkeep;
    if (profit > bestProfit && profit > 20) { bestProfit = profit; best = [type, lot]; }
  }
  if (!best) return;
  const [type, lot] = best, who = pick(W, NPC_NAMES), T = TYPES[type];
  const f = addFirm(W, type, lot.id, 'npc:' + who, who + '’s ' + T.name, 350);
  if (T.resell) { for (const g of T.resell) f.p[g] = r2(marketPrice(W, g) * 0.95); news(W, who + ' opened ' + f.name + ' to compete for shoppers.', 'competition'); return; }
  f.p[T.out] = r2(Math.min(GOODS[T.out].noImport ? Infinity : GOODS[T.out].imp * 0.95, marketPrice(W, T.out) * 0.95));
  news(W, who + ' opened ' + f.name + '. ' + GOODS[T.out].name + ' was costly or came from out of town, and ' + who + ' saw a chance to earn a profit.', 'invest');
}

// ---------- measuring the economy ----------
const BASKET = { pizza: 1, bread: 1, veggies: 2, fruit: 2, juice: 1, toys: 0.2 };
export function marketPrice(W, g) {
  let p = Infinity;
  for (const f of W.firms) if (f.p[g] != null && f.p[g] < p) p = f.p[g];
  return isFinite(p) ? p : GOODS[g].imp;
}
function basket(W) { let s = 0; for (const g in BASKET) s += BASKET[g] * marketPrice(W, g); return s; }

function recordHistory(W) {
  const H = W.hist, d = W.last, push = (a, v) => { a.push(r2(v)); if (a.length > 40) a.shift(); };
  push(H.pop, W.hh.length);
  push(H.cpi, 100 * basket(W) / W.cpi0);
  push(H.gdp, d.cons + d.exp - d.imp + d.built);
  push(H.wage, d.hrs > 0 ? d.wages / d.hrs : CFG.baseWage);
  push(H.qol, 100 * qol(W));
  push(H.jobs, W.hh.length ? 100 * d.hrs / (W.hh.length * CFG.workersPerHome * 8) : 0);
  for (const g of GOOD_IDS) push(H.price[g] || (H.price[g] = []), marketPrice(W, g));
}

function dailyNews(W) {
  const H = W.hist.price;
  // the biggest price move among things families buy, with the reason
  let top = null, mv = 0.045;
  for (const g of CONSUMER) {
    const a = H[g], now = marketPrice(W, g), was = a && a.length ? a[a.length - 1] : now, ch = (now - was) / was;
    if (Math.abs(ch) > mv) { mv = Math.abs(ch); top = [g, ch, now]; }
  }
  if (top) {
    const [g, ch, now] = top, G = GOODS[g];
    news(W, ch > 0
      ? G.name + ' went up to $' + now.toFixed(2) + '. More people wanted it than shops had.'
      : G.name + ' dropped to $' + now.toFixed(2) + '. Shops had more than people were buying.', ch > 0 ? 'scarcity' : 'supply');
  }
  if (W.day.movedIn) news(W, W.day.movedIn + (W.day.movedIn > 1 ? ' new families' : ' new family') + ' moved to town. Population is now ' + W.hh.length + ' families.', 'growth');
  const short = W.firms.find(f => f.y.short > 2 && f.y.short > 0.3 * f.y.want);
  if (short) news(W, short.name + ' could not find enough workers, so it is raising its wage to $' + short.wage.toFixed(2) + ' an hour.', 'labor');
}
