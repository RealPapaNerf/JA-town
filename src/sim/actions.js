// JA Town: everything a player can do to the world. act() returns '' when it worked, or a short
// sentence saying why not. The host runs it for real; other players run it on a copy first so
// they can show the reason right away.
import { CFG, GOODS, TYPES, LOTS, HOUSE_COST, APT_COST, NPC_NAMES, outputsOf, inputsOf } from './data.js';
import { pay, r2, rnd, firmById, firmAt, homeAt, lotFree, landPrice, sourcePrice, exportPrice, unitCost, stockTarget, valuation, upgradeCost,
  procure, retail, addFirm, closeFirm, buildHome, upgradeHome, spendOnBuilding, boost, news, refund, PROJECTS, ownerName } from './sim.js';

const money = v => '$' + (Math.round(v * 100) / 100).toFixed(2);
const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)));
const carried = p => Object.values(p.inv).reduce((s, v) => s + v, 0);
const TOPS = 6;

export function ensurePlayer(W, pid, name) {
  let p = W.players[pid];
  if (!p) { p = W.players[pid] = { name: 'Player', cash: 0, bank: 0, loan: 0, inv: {}, earn: 0, wk: [0, 0] }; pay(W, null, p, CFG.startCash); }
  if (name) p.name = String(name).replace(/[^\x20-\x7e]/g, '').replace(/[~"\\<>&]/g, '').slice(0, 12) || 'Player';
  return p;
}
export function netWorth(W, pid) {
  const p = W.players[pid]; if (!p) return 0;
  let v = p.cash + p.bank - p.loan;
  for (const g in p.inv) v += p.inv[g] * GOODS[g].base * 0.6;
  for (const f of W.firms) if (f.owner === pid) v += valuation(W, f);
  for (const h of W.homes) if (h.owner === pid) v += (h.lvl > 1 ? HOUSE_COST + APT_COST : HOUSE_COST) * 0.7;
  return v;
}
export const creditLimit = (W, pid) => Math.round(CFG.loanBase + 0.5 * Math.max(0, netWorth(W, pid) - (W.players[pid] ? W.players[pid].cash + W.players[pid].bank - W.players[pid].loan : 0)));
// What a business will pay a player who walks in with something it uses.
export const bid = (W, f, g) => r2(0.9 * Math.min(sourcePrice(W, g, f), GOODS[g].imp));
export const wantsToBuy = f => TYPES[f.type].resell ? TYPES[f.type].resell : Object.keys(inputsOf(f.type));
export const buildCost = (W, type) => landPrice(W, TYPES[type].zone) + TYPES[type].build + 100;
export const houseCost = W => landPrice(W, 'home') + HOUSE_COST;
export const buyPrice = (W, f) => Math.round(valuation(W, f) * 1.2);
export const sellPrice = (W, f) => Math.round((valuation(W, f) - Math.max(0, f.cash)) * 0.8);
// One round of hands-on work: half an hour of a worker's output, for half an hour of the wage.
export function workUnits(W, f) {
  const T = TYPES[f.type];
  return T.resell ? 4 : Math.max(1, Math.round(GOODS[T.out].prod * boost(W) / 2));
}

export function act(W, pid, type, a, ctx) {
  a = a || {}; ctx = ctx || {};
  const p = W.players[pid];
  if (!p) return 'You are not in this town yet.';
  const f = a.f != null ? firmById(W, a.f) : null, mine = f && f.owner === pid;
  const g = a.g, G = GOODS[g];

  switch (type) {
    // ----- shopping and trading -----
    case 'buy': {
      if (!f || !G || f.p[g] == null) return 'That is not for sale here.';
      const n = int(a.n, 1, 99), cost = f.p[g] * n * (1 + W.gov.tax);
      if ((f.inv[g] || 0) < n) return 'They do not have that many in stock.';
      if (carried(p) + n > CFG.backpack) return 'Your backpack is full. It holds ' + CFG.backpack + '.';
      if (p.cash < cost) return 'You need ' + money(cost) + ' with tax.';
      retail(W, p, f, g, n); p.inv[g] = (p.inv[g] || 0) + n;
      return '';
    }
    case 'sell': {
      if (!f || !G || !wantsToBuy(f).includes(g)) return 'This business does not use that.';
      const n = int(a.n, 1, 99), price = bid(W, f, g);
      if ((p.inv[g] || 0) < n) return 'You are not carrying that many.';
      if ((f.inv[g] || 0) > 80) return 'They have plenty already.';
      if (f.cash < price * n) return 'The business cannot afford that right now.';
      pay(W, f, p, price * n); f.d.mat += price * n;
      const have = Math.max(0, f.inv[g] || 0);
      f.c[g] = ((f.c[g] || price) * have + price * n) / (have + n); f.inv[g] = have + n;
      p.inv[g] -= n; if (!p.inv[g]) delete p.inv[g];
      return '';
    }
    case 'imp': {
      if (!G || G.noImport) return 'That cannot be shipped in.';
      const n = int(a.n, 1, 99), cost = G.imp * n;
      if (carried(p) + n > CFG.backpack) return 'Your backpack is full. It holds ' + CFG.backpack + '.';
      if (p.cash < cost) return 'You need ' + money(cost) + '.';
      pay(W, p, null, cost); W.day.imp += cost; p.inv[g] = (p.inv[g] || 0) + n;
      return '';
    }
    case 'exp': {
      if (!G || G.noImport) return 'Out-of-town buyers do not want that.';
      const n = int(a.n, 1, 99);
      if ((p.inv[g] || 0) < n) return 'You are not carrying that many.';
      pay(W, null, p, exportPrice(W, g) * n); W.day.exp += exportPrice(W, g) * n; W.day.expq[g] = (W.day.expq[g] || 0) + n;
      p.inv[g] -= n; if (!p.inv[g]) delete p.inv[g];
      return '';
    }
    // ----- working for a business -----
    case 'work': {
      if (!f) return 'There is no business here.';
      if (f.live) return 'At the pizza place you work by serving real orders.';
      if (p.wk[0] === W.t && p.wk[1] >= 2) return 'Catch your breath for a moment.';
      const T = TYPES[f.type], wage = f.wage / 2;
      if (f.cash < wage) return 'This business has no money to pay you.';
      if (T.resell) {
        let got = 0;
        for (const k of T.resell) if ((f.inv[k] || 0) < stockTarget(f, k) * 1.5) got += procure(W, f, k, 4, wage);
        if (!got) return 'The shelves are full. With no customers there is no work.';
      } else {
        const out = T.out, O = GOODS[out];
        let q = workUnits(W, f);
        const full = (f.inv[out] || 0) >= stockTarget(f, out) * 3 && !(exportPrice(W, out) > unitCost(W, f, out));
        if (full) return 'The stockroom is full. Until more sells, there is no work here.';
        if (f.auto.buy) for (const k in O.in) if ((f.inv[k] || 0) < q * O.in[k]) procure(W, f, k, q * O.in[k] * 2, wage);
        for (const k in O.in) q = Math.min(q, Math.floor((f.inv[k] || 0) / O.in[k]));
        if (q < 1) return 'This business is out of ' + Object.keys(O.in).filter(k => (f.inv[k] || 0) < O.in[k]).map(k => GOODS[k].name.toLowerCase()).join(' and ') + '.';
        let unit = f.wage / (O.prod * boost(W));
        for (const k in O.in) { unit += O.in[k] * (f.c[k] || GOODS[k].base); f.inv[k] -= q * O.in[k]; }
        const have = Math.max(0, f.inv[out] || 0);
        f.c[out] = ((f.c[out] || unit) * have + unit * q) / (have + q); f.inv[out] = have + q; f.d.made += q;
      }
      pay(W, f, p, wage); f.d.wages += wage; p.earn += wage;
      p.wk = p.wk[0] === W.t ? [W.t, p.wk[1] + 1] : [W.t, 1];
      return '';
    }
    // ----- starting and running a business -----
    case 'build': {
      const T = TYPES[a.type], lot = LOTS[a.lot];
      if (!T || !lot || lot.zone !== T.zone) return 'That cannot be built on this lot.';
      if (!lotFree(W, lot.id)) return 'Someone already built here.';
      const land = landPrice(W, T.zone), cost = land + T.build + 100;
      if (p.cash < cost) return 'You need ' + money(cost) + '. The bank can lend you money.';
      const name = String(a.name || '').replace(/[^\x20-\x7e]/g, '').replace(/[~"\\<>&]/g, '').trim().slice(0, 22) || p.name + '’s ' + T.name;
      pay(W, p, W.gov, land); spendOnBuilding(W, p, T.build); W.day.built += T.build;
      const nf = addFirm(W, a.type, lot.id, pid, name, 0);
      pay(W, p, nf, 100);
      news(W, p.name + ' opened ' + name + ', a new ' + T.name.toLowerCase() + '.', 'invest');
      return '';
    }
    case 'buyfirm': {
      if (!f || !f.owner.startsWith('npc:')) return 'This business is not for sale.';
      const cost = buyPrice(W, f);
      if (p.cash < cost) return 'You need ' + money(cost) + '. The bank can lend you money.';
      pay(W, p, null, cost);
      news(W, p.name + ' bought ' + f.name + ' from ' + ownerName(W, f.owner) + '.', 'invest');
      f.owner = pid; f.bad = 0;
      return '';
    }
    case 'sellfirm': {
      if (!mine) return 'You do not own this business.';
      const who = f.live ? 'Tony' : NPC_NAMES[Math.floor(rnd(W) * NPC_NAMES.length)];
      pay(W, null, p, sellPrice(W, f)); if (f.cash > 0) pay(W, f, p, f.cash);
      pay(W, null, f, 200);
      f.owner = 'npc:' + who; f.auto = { price: 1, buy: 1, wage: 1 };
      news(W, p.name + ' sold ' + f.name + ' to ' + who + '.', 'invest');
      return '';
    }
    case 'price': {
      if (!mine) return 'You do not own this business.';
      if (f.p[g] == null) return 'This business does not sell that.';
      f.p[g] = r2(Math.max(0.05, Math.min(GOODS[g].base * 6, Number(a.v) || 0))); f.auto.price = 0;
      return '';
    }
    case 'wage': {
      if (!mine) return 'You do not own this business.';
      f.wage = r2(Math.max(0, Math.min(CFG.baseWage * 5, Number(a.v) || 0))); f.auto.wage = 0;
      return '';
    }
    case 'auto': {
      if (!mine) return 'You do not own this business.';
      if (!(a.k in f.auto)) return 'Unknown setting.';
      f.auto[a.k] = a.v ? 1 : 0;
      return '';
    }
    case 'fund': {
      if (!mine) return 'You do not own this business.';
      const n = int(a.n, 1, 1e6);
      if (p.cash < n) return 'You do not have that much cash.';
      pay(W, p, f, n);
      return '';
    }
    case 'draw': {
      if (!mine) return 'You do not own this business.';
      const n = int(a.n, 1, 1e6);
      if (f.cash < n) return 'The business does not have that much cash.';
      pay(W, f, p, n);
      return '';
    }
    case 'restock': {
      if (!mine) return 'You do not own this business.';
      if (!wantsToBuy(f).includes(g)) return 'This business does not use that.';
      if (!procure(W, f, g, int(a.n, 1, 200))) return 'Could not buy any. Check the cash in the business.';
      return '';
    }
    case 'upgrade': {
      if (!mine) return 'You do not own this business.';
      if (f.lvl >= 3) return 'This building is as big as it can get.';
      const cost = upgradeCost(f);
      if (p.cash < cost) return 'You need ' + money(cost) + '.';
      spendOnBuilding(W, p, cost); W.day.built += cost; f.lvl++;
      return '';
    }
    case 'closefirm': {
      if (!mine) return 'You do not own this business.';
      if (f.live) return 'The pizza place cannot be torn down. You can sell it.';
      closeFirm(W, f); news(W, p.name + ' closed ' + f.name + '.', 'profit');
      return '';
    }
    // ----- homes -----
    case 'house': {
      const lot = LOTS[a.lot];
      if (!lot || lot.zone !== 'home' || !lotFree(W, lot.id)) return 'A house cannot be built here.';
      const land = landPrice(W, 'home');
      if (p.cash < land + HOUSE_COST) return 'You need ' + money(land + HOUSE_COST) + '. The bank can lend you money.';
      pay(W, p, W.gov, land); buildHome(W, lot.id, pid, p);
      news(W, p.name + ' built a house at ' + lot.addr + ' to rent out.', 'invest');
      return '';
    }
    case 'apt': {
      const h = homeAt(W, a.lot);
      if (!h || h.owner !== pid) return 'You do not own this house.';
      if (h.lvl > 1) return 'This is already an apartment building.';
      if (!upgradeHome(W, h, p)) return 'You need ' + money(APT_COST) + '.';
      return '';
    }
    case 'rent': {
      const h = homeAt(W, a.lot);
      if (!h || h.owner !== pid) return 'You do not own this house.';
      h.rent = int(a.v, 0, 60);
      return '';
    }
    // ----- the bank -----
    case 'dep': { const n = int(a.n, 1, 1e6); if (p.cash < n) return 'You do not have that much cash.'; pay(W, p, null, n); p.bank = r2(p.bank + n); return ''; }
    case 'wd': { const n = int(a.n, 1, 1e6); if (p.bank < n) return 'You do not have that much saved.'; pay(W, null, p, n); p.bank = r2(p.bank - n); return ''; }
    case 'loan': {
      const n = int(a.n, 1, 1e6);
      if (p.loan + n > creditLimit(W, pid)) return 'The bank will lend you up to ' + money(creditLimit(W, pid)) + ' in all.';
      pay(W, null, p, n); p.loan = r2(p.loan + n);
      return '';
    }
    case 'repay': {
      const n = Math.min(int(a.n, 1, 1e6), Math.ceil(p.loan));
      if (n < 1) return 'You do not owe anything.';
      if (p.cash < n) return 'You do not have that much cash.';
      const amt = Math.min(n, p.loan); pay(W, p, null, amt); p.loan = r2(p.loan - amt);
      return '';
    }
    // ----- the mayor -----
    case 'mayor': {
      const cur = W.gov.mayor;
      if (cur && cur !== pid && ctx.present && ctx.present(cur)) return ownerName(W, cur) + ' is already mayor.';
      W.gov.mayor = pid; news(W, p.name + ' is now the mayor of JA Town.', 'tax');
      return '';
    }
    case 'unmayor': { if (W.gov.mayor === pid) { W.gov.mayor = ''; W.gov.auto = 1; } return ''; }
    case 'tax': case 'project': case 'govhouse': case 'govauto': {
      if (W.gov.mayor !== pid) return 'Only the mayor can do that.';
      if (type === 'tax') { W.gov.tax = int(a.v, 0, 20) / 100; news(W, 'Mayor ' + p.name + ' set the sales tax to ' + Math.round(W.gov.tax * 100) + '%.', 'tax'); }
      if (type === 'govauto') W.gov.auto = a.v ? 1 : 0;
      if (type === 'project') {
        const P = PROJECTS[a.k]; if (!P) return 'Unknown project.';
        if (W.gov[a.k] >= P.max) return 'The town has built all of those it can.';
        const cost = P.cost(W.gov[a.k]);
        if (W.gov.cash < cost) return 'The town treasury needs ' + money(cost) + '.';
        pay(W, W.gov, null, cost); W.gov[a.k]++;
        news(W, 'Mayor ' + p.name + ' had the town build a ' + P.name + '. ' + P.blurb, 'tax');
      }
      if (type === 'govhouse') {
        const lot = LOTS[a.lot];
        if (!lot || lot.zone !== 'home' || !lotFree(W, lot.id)) return 'A house cannot be built here.';
        if (!buildHome(W, lot.id, 'town', W.gov)) return 'The town treasury needs ' + money(HOUSE_COST) + '.';
        news(W, 'Mayor ' + p.name + ' had the town build a house at ' + lot.addr + '.', 'tax');
      }
      return '';
    }
    default: return live(W, pid, p, type, a, ctx.now || 0);
  }
}

// ---------- hands-on orders at the pizza place ----------
export const held = (W, pid) => W.live.orders.find(o => o.by === pid && (o.g === 'raw' || o.g === 'held'));
const OVEN = o => o.g === 'oven' || o.g === 'baked' || o.g === 'fire';

function live(W, pid, p, type, a, now) {
  const L = W.live, o = L.orders.find(o => o.i === a.i), mine = o && o.by === pid, has = held(W, pid);
  const f = W.firms.find(f => f.live);
  if (type === 'park') { if (L.cars[a.k]) L.cars[a.k] = [Number(a.x) || 0, Number(a.z) || 0, Number(a.r) || 0]; return ''; }
  if (type === 'note') { if (f && f.owner === pid && typeof a.s === 'string') L.note = [a.s.replace(/[^\x20-\x7e]/g, '').replace(/[~"\\<>&]/g, '').slice(0, 60), ++L.jn]; return ''; }
  if (!o || !f) return 'That order is gone.';
  switch (type) {
    case 'take': if (o.g !== 'new') return 'Someone already took it.'; o.g = 'kit'; o.who[0] = pid; return '';
    case 'ans': if (o.g !== 'ring') return 'Someone already answered.'; o.g = 'kit'; o.who[0] = pid; return '';
    case 'make': {
      if (o.g !== 'kit') return 'That order is not waiting to be made.';
      if (has) return 'Your hands are full.';
      const ins = GOODS.pizza.in;
      if (f.auto.buy) for (const k in ins) if ((f.inv[k] || 0) < o.q * ins[k]) procure(W, f, k, o.q * ins[k] * 3);
      const out = Object.keys(ins).filter(k => (f.inv[k] || 0) < o.q * ins[k]);
      if (out.length) return 'The shop is out of ' + out.map(k => GOODS[k].name.toLowerCase()).join(' and ') + '. The owner has to buy more.';
      for (const k in ins) f.inv[k] -= o.q * ins[k];
      o.g = 'raw'; o.by = pid; o.who[1] = pid;
      return '';
    }
    case 'bake':
      if (o.g !== 'raw' || !mine) return 'You are not carrying that pizza.';
      if (L.orders.some(q => OVEN(q) && q.k === a.k)) return 'That oven is in use.';
      o.g = 'oven'; o.k = int(a.k, 0, 2); o.baker = pid; o.by = ''; o.t = now + 8000;
      return '';
    case 'out': if (o.g !== 'baked' || has) return 'It is not ready.'; o.g = 'held'; o.by = pid; return '';
    case 'douse': if (o.g !== 'fire') return 'Nothing is burning.'; o.g = 'kit'; return '';
    case 'shelve': if (o.g !== 'held' || !mine) return 'You are not carrying that pizza.'; o.g = 'shelf'; o.by = ''; return '';
    case 'grab': if (o.g !== 'shelf' || has) return 'Your hands are full.'; o.g = 'held'; o.by = pid; return '';
    case 'give': {
      if (o.g !== 'held' || !mine) return 'You are not carrying that pizza.';
      o.g = 'done'; o.by = ''; o.who[2] = pid; o.t = now + (o.s === 'h' ? 0 : 12000);
      pay(W, L, f, o.cost); pay(W, L, W.gov, o.tax);
      f.d.rev += o.cost; f.dq.pizza = (f.dq.pizza || 0) + o.q; W.day.cons += o.cost; W.day.tax += o.tax;
      // the shop pays its crew what it would pay staff to do the same work
      const labor = o.q * f.wage / GOODS.pizza.prod, share = [0.2, 0.5, 0.3];
      o.who.forEach((w, i) => { const q = W.players[w]; if (!q) return; const amt = Math.min(labor * share[i], Math.max(0, f.cash)); pay(W, f, q, amt); f.d.wages += amt; q.earn += amt; });
      // and the customer tips whoever handed it over
      const h = W.hh.find(h => h.i === o.hid);
      if (h) { const tip = Math.min(Math.max(0, h.cash), r2(o.cost * 0.12 + (o.s === 'h' ? 2 : 0))); pay(W, h, p, tip); p.earn += tip; o.tip = tip; }
      return '';
    }
  }
  return 'Unknown action.';
}

// Called by the host a few times a second with the real clock: ovens, fires, and players who left.
export function liveTick(W, now, present) {
  const L = W.live, f = W.firms.find(f => f.live);
  for (const o of L.orders) {
    if (o.g === 'oven' && now > o.t) { o.g = 'baked'; o.t = now + 10000; }
    else if (o.g === 'baked' && now > o.t) o.g = 'fire';
    if (o.by && !present(o.by)) {
      if (o.g === 'raw') { o.g = 'kit'; if (f) for (const k in GOODS.pizza.in) f.inv[k] = (f.inv[k] || 0) + o.q * GOODS.pizza.in[k]; } else o.g = 'shelf';
      o.by = '';
    }
  }
  L.orders = L.orders.filter(o => !(o.g === 'done' && now > o.t));
  if (W.gov.mayor && !present(W.gov.mayor)) { W.gov.mayor = ''; W.gov.auto = 1; }
}
