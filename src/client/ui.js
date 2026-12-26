// JA Town: the panels. Each panel is a function that builds DOM from the current world, and it
// is rebuilt a couple of times a second while open so the numbers stay live.
import { CFG, GOODS, GOOD_IDS, TYPES, TYPE_IDS, LOTS, LESSONS, HOUSE_COST, APT_COST, outputsOf, inputsOf } from '../sim/data.js';
import { firmById, firmAt, homeAt, lotFree, landPrice, marketPrice, exportPrice, unitCost, upgradeCost, ownerName, maxStaff, vacancies, qol, PROJECTS, dayOf } from '../sim/sim.js';
import { netWorth, creditLimit, bid, wantsToBuy, buildCost, houseCost, buyPrice, sellPrice, workUnits } from '../sim/actions.js';

let G = null, cur = null, lastHTML = '', pointerDown = false;
const $ = id => document.getElementById(id);
export const money = v => (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = v => (Math.round(v * 10) / 10).toLocaleString('en-US');

// h('div', {class:'row'}, 'text', child, ...) builds an element. Text always goes in as text, never as HTML.
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) { if (k === 'onclick') e.onclick = attrs[k]; else if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k]); }
  for (const k of kids.flat(3)) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}
const btn = (label, fn, cls) => h('button', { class: cls || '', onclick: fn }, label);
const act = (label, type, args, cls) => btn(label, () => G.do(type, args), cls);
const row = (...kids) => h('div', { class: 'row' }, ...kids);
const sec = (title, ...kids) => h('section', null, h('h3', null, title), ...kids);
const good = g => GOODS[g].icon + ' ' + GOODS[g].name;
const lesson = key => LESSONS[key] ? h('button', { class: 'chip', onclick: () => G.say('💡 ' + LESSONS[key][0] + ': ' + LESSONS[key][1], 9000) }, '💡 ' + LESSONS[key][0]) : null;
const kv = (k, v, cls) => h('div', { class: 'kv' + (cls ? ' ' + cls : '') }, h('span', null, k), h('b', null, v));

export function initUI(game) {
  G = game;
  $('pclose').onclick = close;
  $('panel').addEventListener('pointerdown', () => pointerDown = true);
  addEventListener('pointerup', () => pointerDown = false);
  addEventListener('pointercancel', () => pointerDown = false);
}
export const isOpen = () => !$('panel').hidden;
export function open(kind, arg, near) { cur = { kind, arg, near: !!near, tab: cur && cur.kind === kind ? cur.tab : null }; lastHTML = ''; $('panel').hidden = false; refresh(true); $('pbody').scrollTop = 0; }
export function close() { $('panel').hidden = true; cur = null; }
export function refresh(force) {
  if (!cur || !G.W || (pointerDown && !force)) return;
  const W = G.W, view = VIEWS[cur.kind](W, cur);
  if (!view) return close();
  const body = h('div', null, view.body);
  if (body.innerHTML === lastHTML && !force) return;
  lastHTML = body.innerHTML;
  $('ptitle').textContent = view.title;
  const sc = $('pbody').scrollTop;
  $('pbody').replaceChildren(body);
  $('pbody').scrollTop = sc;
  for (const c of body.querySelectorAll('canvas[data-series]')) drawChart(c, JSON.parse(c.dataset.series));
}

// ---------- charts ----------
function chart(series, label, fmt) {
  const last = series.length ? series[series.length - 1] : 0;
  return h('div', { class: 'chart' }, h('div', { class: 'kv' }, h('span', null, label), h('b', null, fmt ? fmt(last) : qty(last))),
    h('canvas', { width: 300, height: 64, 'data-series': JSON.stringify(series) }));
}
function drawChart(c, s) {
  const g = c.getContext('2d'), w = c.width, hh = c.height;
  g.clearRect(0, 0, w, hh);
  if (s.length < 2) return;
  const lo = Math.min(...s), hi = Math.max(...s), span = hi - lo || 1;
  g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--red') || '#b3261e'; g.lineWidth = 2.5; g.lineJoin = 'round';
  g.beginPath();
  s.forEach((v, i) => { const x = 4 + i / (s.length - 1) * (w - 8), y = hh - 6 - (v - lo) / span * (hh - 12); i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.stroke();
}

// ---------- panels ----------
const VIEWS = {
  firm(W, c) {
    const f = firmById(W, c.arg); if (!f) return null;
    const T = TYPES[f.type], me = G.me.pid, mine = f.owner === me, p = W.players[me] || { inv: {}, cash: 0 }, y = f.y, outs = outputsOf(f.type), ins = inputsOf(f.type);
    const recipe = T.resell ? null : Object.keys(ins).length ? 'Makes ' + good(T.out) + ' from ' + Object.keys(ins).map(k => ins[k] + ' ' + GOODS[k].name.toLowerCase()).join(' + ') + '.' : 'Makes ' + good(T.out) + ' with nothing but work.';
    const body = [
      h('p', { class: 'sub' }, T.name + ' · owned by ' + ownerName(W, f.owner) + (mine ? ' (you)' : '') + ' · size ' + f.lvl + ' of 3'),
      h('p', null, T.blurb + (recipe ? ' ' + recipe : '')),
      sec('For sale', outs.map(g => row(h('span', { class: 'grow' }, good(g)), h('b', null, money(f.p[g])), h('span', { class: 'dim' }, qty(Math.floor(f.inv[g] || 0)) + ' in stock'),
        c.near && act('Buy 1', 'buy', { f: f.id, g, n: 1 }), c.near && act('Buy 5', 'buy', { f: f.id, g, n: 5 }))),
        !c.near && h('p', { class: 'dim' }, 'Walk to the front door to buy or sell here.')),
      wantsToBuy(f).length ? sec('Buys from you', wantsToBuy(f).map(g => row(h('span', { class: 'grow' }, good(g)), h('span', null, 'pays ' + money(bid(W, f, g))),
        h('span', { class: 'dim' }, 'you have ' + (p.inv[g] || 0)),
        c.near && p.inv[g] > 0 && act('Sell 1', 'sell', { f: f.id, g, n: 1 }), c.near && p.inv[g] > 1 && act('Sell all', 'sell', { f: f.id, g, n: p.inv[g] })))) : null,
      sec('Work here', f.live
        ? h('p', null, 'Pick a job at the top left of the screen, then serve real customers. The crew shares ' + money(f.wage / GOODS.pizza.prod) + ' for every pizza, and customers tip. ', lesson('labor'))
        : h('p', null, 'Do a round of work at the ' + (T.zone === 'farm' ? 'field' : 'work bench') + ', then carry the crate to the door. Each round pays ' + money(f.wage / 2) + (T.resell ? '' : ' and makes ' + workUnits(W, f) + ' ' + GOODS[T.out].name.toLowerCase()) + '. ', lesson('opportunity'))),
      sec('Yesterday’s books', kv('Sales', money(y.rev || 0)), kv('Ingredients and stock', money(-(y.mat || 0))), kv('Wages', money(-(y.wages || 0))), kv('Upkeep and property tax', money(-(y.fees || 0))),
        kv('Profit', money(y.profit || 0), (y.profit || 0) < 0 ? 'bad' : 'good'), kv('Cash in the business', money(f.cash)),
        kv('Workers', qty(y.hrs || 0) + ' hours hired at ' + money(f.wage) + '/hour'), y.expq ? kv('Sold out of town', qty(y.expq) + ' units') : null, lesson('profit'))
    ];
    if (mine) {
      body.push(sec('Run your business',
        row(h('span', { class: 'grow' }, 'Cash'), act('Put in $50', 'fund', { f: f.id, n: 50 }), act('Take out $50', 'draw', { f: f.id, n: 50 }), f.cash >= 1 && act('Take all', 'draw', { f: f.id, n: Math.floor(f.cash) })),
        outs.map(g => { const uc = unitCost(W, f, g); return [row(h('span', { class: 'grow' }, good(g) + ' price'), act('−', 'price', { f: f.id, g, v: f.p[g] * 0.95 }), h('b', null, money(f.p[g])), act('+', 'price', { f: f.id, g, v: Math.max(f.p[g] + 0.05, f.p[g] * 1.05) })),
          h('p', { class: 'dim' }, 'Costs you about ' + money(uc) + ' each. Others charge ' + money(marketPrice(W, g)) + (GOODS[g].noImport ? '' : ', from out of town ' + money(GOODS[g].imp)) + '.')]; }),
        row(h('span', { class: 'grow' }, 'Wage per hour'), act('−', 'wage', { f: f.id, v: f.wage - 0.25 }), h('b', null, money(f.wage)), act('+', 'wage', { f: f.id, v: f.wage + 0.25 })),
        h('p', { class: 'dim' }, 'Workers can earn ' + money(CFG.outsideWage) + ' out of town, so they come only if you pay more. Up to ' + maxStaff(f) + ' can work here at once.'),
        ['price', 'buy', 'wage'].map(k => row(h('span', { class: 'grow' }, { price: 'Set prices for me', buy: 'Buy ingredients for me', wage: 'Set wages for me' }[k]), act(f.auto[k] ? 'On' : 'Off', 'auto', { f: f.id, k, v: !f.auto[k] }, f.auto[k] ? 'on' : 'off'))),
        wantsToBuy(f).map(g => row(h('span', { class: 'grow' }, good(g)), h('span', { class: 'dim' }, qty(f.inv[g] || 0) + ' on hand'), act('Buy 10', 'restock', { f: f.id, g, n: 10 }))),
        row(f.lvl < 3 && act('Add on: ' + money(upgradeCost(f)), 'upgrade', { f: f.id }), act('Sell for ' + money(sellPrice(W, f)), 'sellfirm', { f: f.id }), !f.live && act('Tear down', 'closefirm', { f: f.id }, 'off')), lesson('invest')));
    } else if (f.owner.startsWith('npc:')) body.push(sec('Own this business', h('p', null, ownerName(W, f.owner) + ' will sell it to you for ' + money(buyPrice(W, f)) + '. You would keep the cash and stock inside it.'), act('Buy ' + f.name, 'buyfirm', { f: f.id })));
    return { title: (T.resell ? '🏪' : GOODS[T.out].icon) + ' ' + f.name, body };
  },

  lot(W, c) {
    const L = LOTS[c.arg]; if (!L || !lotFree(W, L.id)) { const f = firmAt(W, c.arg); if (f) { cur.kind = 'firm'; cur.arg = f.id; return VIEWS.firm(W, cur); } if (homeAt(W, c.arg)) { cur.kind = 'home'; return VIEWS.home(W, cur); } return null; }
    const me = G.me.pid, p = W.players[me] || { cash: 0 };
    if (L.zone === 'home') return { title: '🏡 Empty lot at ' + L.addr, body: [
      h('p', null, 'Build a house here and two families can move in. They pay you rent every day. ', lesson('invest')),
      kv('Land', money(landPrice(W, 'home'))), kv('House', money(HOUSE_COST)), kv('You have', money(p.cash)),
      row(act('Build a house: ' + money(houseCost(W)), 'house', { lot: L.id })),
      W.gov.mayor === me ? row(act('Town builds it: ' + money(HOUSE_COST), 'govhouse', { lot: L.id })) : null] };
    return { title: (L.zone === 'farm' ? '🚜 Empty farm land' : '🏗️ Empty shop lot'), body: [
      h('p', null, 'Land costs ' + money(landPrice(W, L.zone)) + ' here. The price rises as lots fill up. Every new business also starts with $100 in the till. You have ' + money(p.cash) + '. ', lesson('scarcity')),
      TYPE_IDS.filter(t => TYPES[t].zone === L.zone).map(t => {
        const T = TYPES[t], rivals = W.firms.filter(f => f.type === t).length, g = T.out;
        return h('div', { class: 'card' }, row(h('b', { class: 'grow' }, (T.resell ? '🏪' : GOODS[g].icon) + ' ' + T.name), act('Build: ' + money(buildCost(W, t)), 'build', { lot: L.id, type: t })),
          h('p', { class: 'dim' }, T.blurb + ' ' + (g ? GOODS[g].name + ' sells for about ' + money(marketPrice(W, g)) + ' in town. ' : '') + (rivals ? rivals + ' already in town.' : 'None in town yet.')));
      })] };
  },

  home(W, c) {
    const hm = homeAt(W, c.arg), L = LOTS[c.arg]; if (!hm) return null;
    const mine = hm.owner === G.me.pid, n = W.hh.filter(x => x.h === hm.lot).length;
    return { title: (hm.lvl > 1 ? '🏢 ' : '🏡 ') + L.addr, body: [
      h('p', { class: 'sub' }, (hm.lvl > 1 ? 'Apartments' : 'House') + ' · owned by ' + ownerName(W, hm.owner) + (mine ? ' (you)' : '')),
      kv('Families living here', n + ' of ' + hm.cap), kv('Rent per family per day', money(hm.rent)), kv('Repairs per family per day', money(-CFG.homeUpkeep)),
      mine ? sec('Landlord', row(h('span', { class: 'grow' }, 'Rent'), act('−', 'rent', { lot: hm.lot, v: hm.rent - 1 }), h('b', null, money(hm.rent)), act('+', 'rent', { lot: hm.lot, v: hm.rent + 1 })),
        h('p', { class: 'dim' }, 'Families look for the cheapest home. Charge too much and they move out.'),
        hm.lvl < 2 ? row(act('Rebuild as apartments for 6 families: ' + money(APT_COST), 'apt', { lot: hm.lot })) : null, lesson('supply')) : null] };
  },

  bank(W) {
    const me = G.me.pid, p = W.players[me]; if (!p) return null;
    const lim = creditLimit(W, me), room = Math.max(0, Math.floor(lim - p.loan));
    return { title: '🏦 JA Town Bank', body: [
      kv('Cash in your pocket', money(p.cash)), kv('Savings', money(p.bank)), kv('Loan', money(-p.loan), p.loan > 0 ? 'bad' : ''),
      sec('Save', h('p', null, 'Savings earn ' + (CFG.savingsRate * 100).toFixed(1) + '% interest every day. '),
        row(act('Deposit $50', 'dep', { n: 50 }), p.cash >= 1 && act('Deposit all', 'dep', { n: Math.floor(p.cash) }), act('Withdraw $50', 'wd', { n: 50 }), p.bank >= 1 && act('Withdraw all', 'wd', { n: Math.floor(p.bank) }))),
      sec('Borrow', h('p', null, 'A loan costs ' + (CFG.loanRate * 100).toFixed(1) + '% interest every day until you pay it back. The bank will lend you up to ' + money(lim) + ' in all. Owning businesses and houses raises your limit. '),
        row(room >= 100 && act('Borrow $100', 'loan', { n: 100 }), room >= 1 && act('Borrow ' + money(room), 'loan', { n: room }), p.loan > 0 && act('Pay back $100', 'repay', { n: 100 }), p.loan > 0 && act('Pay back all', 'repay', { n: Math.ceil(p.loan) }))),
      lesson('interest')] };
  },

  post(W) {
    const p = W.players[G.me.pid]; if (!p) return null;
    return { title: '🚚 Trading Post', body: [
      h('p', null, 'Trucks here carry goods in and out of town. Buying from out of town costs extra for shipping. Out-of-town buyers pay less, and the more the town ships, the less they pay. ', lesson('trade')),
      kv('Backpack', Object.values(p.inv).reduce((s, v) => s + v, 0) + ' of ' + CFG.backpack), kv('Cash', money(p.cash)),
      GOOD_IDS.filter(g => !GOODS[g].noImport).map(g => row(h('span', { class: 'grow' }, good(g)), h('span', { class: 'dim' }, 'in town ' + money(marketPrice(W, g))),
        act('Buy ' + money(GOODS[g].imp), 'imp', { g, n: 1 }), act('×5', 'imp', { g, n: 5 }),
        p.inv[g] > 0 ? act('Sell ' + (p.inv[g]) + ' at ' + money(exportPrice(W, g)), 'exp', { g, n: p.inv[g] }) : h('span', { class: 'dim' }, 'pays ' + money(exportPrice(W, g)))))] };
  },

  hall(W) {
    const me = G.me.pid, g = W.gov, mayor = g.mayor === me, free = LOTS.filter(l => l.zone !== 'pizza' && l.zone !== 'civic' && lotFree(W, l.id)).length;
    const rank = Object.keys(W.players).map(k => [W.players[k].name, netWorth(W, k), k]).sort((a, b) => b[1] - a[1]).slice(0, 8);
    return { title: '🏛️ Town Hall', body: [
      kv('Mayor', g.mayor ? ownerName(W, g.mayor) + (mayor ? ' (you)' : '') : 'Nobody. The town runs itself.'), kv('Town treasury', money(g.cash)), kv('Sales tax', Math.round(g.tax * 100) + '%'),
      kv('Families', W.hh.length + ' (' + vacancies(W) + ' empty homes)'), kv('Happiness', Math.round(qol(W) * 100) + ' of 100'), kv('Empty lots', free), kv('Parks', g.park + ' of 3'), kv('Schools', g.school + ' of 3'),
      h('p', null, 'The town earns money from the sales tax, property tax, rent on town houses and selling land. It spends it on things everyone shares. ', lesson('tax')),
      mayor ? sec('Mayor’s desk',
        row(h('span', { class: 'grow' }, 'Sales tax'), act('−', 'tax', { v: Math.round(g.tax * 100) - 1 }), h('b', null, Math.round(g.tax * 100) + '%'), act('+', 'tax', { v: Math.round(g.tax * 100) + 1 })),
        Object.keys(PROJECTS).map(k => h('div', { class: 'card' }, row(h('b', { class: 'grow' }, PROJECTS[k].name), g[k] < PROJECTS[k].max ? act('Build: ' + money(PROJECTS[k].cost(g[k])), 'project', { k }) : 'All built'), h('p', { class: 'dim' }, PROJECTS[k].blurb))),
        row(h('span', { class: 'grow' }, 'Let the town build things by itself'), act(g.auto ? 'On' : 'Off', 'govauto', { v: !g.auto }, g.auto ? 'on' : 'off')),
        h('p', { class: 'dim' }, 'To build a town house, walk to an empty home lot.'), row(act('Step down as mayor', 'unmayor', {}, 'off')))
        : row(act(g.mayor ? 'Run for mayor' : 'Become mayor', 'mayor', {})),
      sec('Richest in town', rank.map(([n, v, k], i) => kv((i + 1) + '. ' + n + (k === me ? ' (you)' : ''), money(v))), h('p', { class: 'dim' }, 'Cash, savings, businesses and houses, minus loans.'))] };
  },

  town(W, c) {
    const me = G.me.pid, p = W.players[me] || { cash: 0, bank: 0, loan: 0, inv: {}, earn: 0 }, H = W.hist, tab = c.tab || 'me';
    const tabs = h('div', { class: 'tabs' }, [['me', 'Me'], ['biz', 'Businesses'], ['prices', 'Prices'], ['town', 'Town'], ['news', 'News'], ['learn', 'Learn']].map(([k, n]) =>
      h('button', { class: k === tab ? 'on' : 'off', onclick: () => { cur.tab = k; refresh(true); $('pbody').scrollTop = 0; } }, n)));
    let body;
    if (tab === 'me') {
      const mineF = W.firms.filter(f => f.owner === me), mineH = W.homes.filter(x => x.owner === me), pack = Object.keys(p.inv);
      body = [kv('Cash', money(p.cash)), kv('Savings', money(p.bank)), p.loan > 0 ? kv('Loan', money(-p.loan), 'bad') : null, kv('Worth in all', money(netWorth(W, me))), kv('Earned from work and tips', money(p.earn)),
        sec('Backpack', pack.length ? pack.map(g => kv(good(g), p.inv[g])) : h('p', { class: 'dim' }, 'Empty. Buy goods at a business or the Trading Post and sell them where they are worth more.')),
        sec('Your businesses', mineF.length ? mineF.map(f => row(h('span', { class: 'grow' }, f.name), h('span', { class: (f.y.profit || 0) < 0 ? 'bad' : 'good' }, money(f.y.profit || 0) + ' yesterday'), btn('Open', () => open('firm', f.id)))) : h('p', { class: 'dim' }, 'None yet. Walk up to a FOR SALE sign to start one, or to a business to buy it.')),
        mineH.length ? sec('Your houses', mineH.map(x => row(h('span', { class: 'grow' }, LOTS[x.lot].addr), h('span', { class: 'dim' }, W.hh.filter(q => q.h === x.lot).length + ' of ' + x.cap + ' families · rent ' + money(x.rent)), btn('Open', () => open('home', x.lot))))) : null];
    } else if (tab === 'biz') {
      body = [h('p', { class: 'dim' }, W.firms.length + ' businesses. Yellow on the map is yours.'), W.firms.map(f => { const T = TYPES[f.type], g0 = outputsOf(f.type)[0]; return row(h('span', { class: 'grow' }, (T.resell ? '🏪 ' : GOODS[T.out].icon + ' ') + f.name, h('span', { class: 'dim' }, ' · ' + ownerName(W, f.owner))),
        h('span', null, money(f.p[g0])), h('span', { class: (f.y.profit || 0) < 0 ? 'bad' : 'good' }, money(f.y.profit || 0)), btn('Open', () => open('firm', f.id))); })];
    } else if (tab === 'prices') {
      body = [h('p', null, 'Prices in town move with supply and demand. They stay between what it costs to ship a good in and what out-of-town buyers will pay. ', lesson('supply')),
        GOOD_IDS.map(g => { const s = H.price[g] || [], made = W.firms.some(f => f.p[g] != null && !TYPES[f.type].resell);
          return h('div', { class: 'card' }, row(h('b', { class: 'grow' }, good(g)), h('b', null, money(marketPrice(W, g)))),
            h('div', { class: 'dim' }, (made ? 'Made in town' : 'Not made in town yet') + (GOODS[g].noImport ? '' : ' · ship in ' + money(GOODS[g].imp) + ' · ship out ' + money(exportPrice(W, g)))),
            s.length > 1 ? h('canvas', { width: 300, height: 36, 'data-series': JSON.stringify(s) }) : null); })];
    } else if (tab === 'town') {
      body = [kv('Day', dayOf(W) + 1), chart(H.pop, 'Families'), chart(H.cpi, 'Price level (100 at the start)'), chart(H.gdp, 'Made and sold in a day', money), chart(H.wage, 'Average wage per hour', money), chart(H.jobs, 'Work hours done in town', v => Math.round(v) + '%'), chart(H.qol, 'Happiness'),
        row(lesson('inflation'), lesson('growth'), lesson('labor'))];
    } else if (tab === 'news') {
      body = W.news.length ? W.news.map(n => h('div', { class: 'card' }, h('div', { class: 'dim' }, 'Day ' + (n[0] + 1)), h('p', null, n[1] + ' ', lesson(n[2])))) : [h('p', null, 'Nothing yet.')];
    } else {
      body = [sec('How to play', h('p', null, 'Earn money by working: serve pizza at Tony’s, or do rounds of work at any farm or shop. Save up, or borrow from the bank, and start your own business on a FOR SALE lot. Set your prices and wages, and watch what happens.'),
        h('p', null, 'Everything is connected. Families earn wages and spend them in town. Shops buy from farms. What nobody makes in town gets shipped in at a higher price.')),
        sec('Big ideas', Object.keys(LESSONS).map(k => h('div', { class: 'card' }, h('b', null, LESSONS[k][0]), h('p', null, LESSONS[k][1]))))];
    }
    return { title: '📊 JA Town', body: [tabs, body] };
  }
};
