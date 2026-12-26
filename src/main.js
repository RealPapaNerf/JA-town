// JA Town: the game loop. Moves the player, draws everyone, turns key presses into actions,
// and (on the host's machine) runs the economy and shares it with the other players.
import { T, ren, scene, cam, sun, hemi, person, walk, glide, car, crate, hit, block, box, cyl } from './client/gfx.js';
import { buildTown, syncLots, spots, houses, P, OVX, BOUNDS, drawMap, extinguisher } from './client/town.js';
import * as ui from './client/ui.js';
import { connect } from './net.js';
import { CFG, GOODS, TYPES, LOTS } from './sim/data.js';
import { createWorld, tick, firmById, hourOf, dayOf, slim, fat } from './sim/sim.js';
import { act, ensurePlayer, liveTick, held as heldBy } from './sim/actions.js';

const $ = id => document.getElementById(id);
const TOPS = ['Pepperoni', 'Mushroom', 'Peppers', 'Olives', 'Ham', 'Pineapple'], DRINKS = ['Cola', 'Lemonade', 'Orange soda', 'Water'];
const PIZZA_JOBS = ['order', 'cook', 'drive', 'del', 'phone'];
const num = v => Number.isFinite(v) ? v : 0;
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage may be off */ } } };

buildTown();
const HOME = [-9, -3, 3, 9].map(x => [x, 22, Math.PI]), cars = HOME.map((h, i) => car([0xc0392b, 0x2472b5, 0xe6b32e, 0x2f8a57][i]));
for (const a of [[-6, 12, 0x555b66], [12, 12, 0xffffff]]) { car(a[2]).position.set(a[0], 0, a[1]); block(a[0], a[1], 2.4, 4.4); }

// ---------- state ----------
const me = { x: 0, z: 12, r: Math.PI, car: -1, v: 0, name: 'Player', role: 'off', j: Date.now(), pid: '', acts: [], knock: -1, knockT: 0, honk: 0, y: 0, vy: 0, ext: false, crate: 0 };
me.pid = store.get('jt-pid') || Math.random().toString(36).slice(2, 10); store.set('jt-pid', me.pid);
let W = null, net = null, code = '', playing = false, joinedAt = 0, yaw = 0, pitch = 0.45, seq = Date.now();
let pendingSave = null, nextTick = 0, dirty = false, lastPub = 0, lastSave = 0, lastSlow = null, lastFast = null, work = null, lastNews = null, showMap = true;
const others = new Map(), bots = new Map(), keys = {};
const peers = () => net ? net.peers() : [];
const remote = () => peers().filter(p => !p.sameTab);
function hostPeer() {
  const mine = net && net.me(); let best = [me.j, mine ? mine.peer : ''], who = mine || null;
  for (const p of remote()) { const j = p.presence.j; if (Number.isFinite(j) && (j < best[0] || (j === best[0] && p.peer < best[1]))) { best = [j, p.peer]; who = p; } }
  return who;
}
const isHost = () => !net || ((hostPeer() || {}).sameTab !== false && Date.now() - joinedAt > 2500);
const present = pid => pid === me.pid || remote().some(p => p.presence.pid === pid);
const my = () => (W && W.players[me.pid]) || null;
const held = () => W ? heldBy(W, me.pid) : null;

function say(s, ms = 3200) { $('msg').textContent = s; $('msg').hidden = false; clearTimeout(say.t); say.t = setTimeout(() => $('msg').hidden = true, ms); }
let audio = null;
function beep(f, dur, type = 'square', at = 0) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
  o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
}
const horn = () => { beep(392, 0.6); beep(494, 0.6); }, ding = () => { beep(880, 0.4, 'sine'); beep(1320, 0.7, 'sine', 0.18); }, coin = () => { beep(1568, 0.08, 'sine'); beep(2093, 0.25, 'sine', 0.07); };

// Do something to the world. The host changes it directly; everyone else checks it on a copy
// (to show why it failed, if it would) and then asks the host.
function doAct(type, a) {
  if (!W) return 'The town is still loading.';
  const ctx = { now: Date.now(), present };
  let err;
  if (isHost()) { err = act(W, me.pid, type, a, ctx); if (!err) dirty = true; }
  else { err = act(JSON.parse(JSON.stringify(W)), me.pid, type, a, ctx); if (!err) { me.acts.push([++seq, type, a || {}]); me.acts = me.acts.slice(-6); } }
  if (err) say(err, 4500); else if (['buy', 'sell', 'imp', 'exp', 'build', 'house', 'buyfirm', 'sellfirm', 'loan', 'dep'].includes(type)) coin();
  return err;
}
ui.initUI({ get W() { return W; }, me, do: doAct, say });

// ---------- the host's job ----------
function hostStep(now) {
  if (!W) { W = pendingSave || createWorld((Math.random() * 2 ** 31) | 0); pendingSave = null; nextTick = now + CFG.tickMs; dirty = true; }
  const here = new Set([me.pid]), ctx = { now, present: pid => here.has(pid) };
  if (!W.players[me.pid]) dirty = true;
  ensurePlayer(W, me.pid, me.name);
  let staff = PIZZA_JOBS.includes(me.role) ? 1 : 0;
  for (const p of remote()) {
    const s = p.presence; if (typeof s.pid !== 'string' || !s.pid) continue;
    here.add(s.pid);
    if (!W.players[s.pid]) dirty = true;
    ensurePlayer(W, s.pid, s.n);
    if (PIZZA_JOBS.includes(s.o)) staff++;
    if (Array.isArray(s.a)) for (const a of s.a) if (Array.isArray(a) && a[0] > (W.done[s.pid] || 0)) { W.done[s.pid] = a[0]; act(W, s.pid, a[1], a[2], ctx); dirty = true; }
  }
  W.live.staff = staff;
  liveTick(W, now, pid => here.has(pid));
  for (const k in W.done) if (!here.has(k)) delete W.done[k];
  if (!nextTick) nextTick = now + CFG.tickMs;
  for (let n = 0; now >= nextTick && n < 4; n++) { tick(W); nextTick += CFG.tickMs; dirty = true; }
  if (now >= nextTick) nextTick = now + CFG.tickMs;
  if (net && dirty && now - lastPub > 600) {
    if (net.publish(slim(W))) { lastPub = now; dirty = false; }
    else for (const k in W.hist) { const a = W.hist[k]; if (Array.isArray(a)) a.splice(0, a.length - 12); else for (const g in a) a[g].splice(0, a[g].length - 12); }   // too big to send: keep less history
  }
}
const fast = () => ({ o: W.live.orders, c: W.live.cars, n: W.live.note, d: W.done, t: W.t });
function sync(now) {
  // two tabs of one browser share saved settings; the newer tab becomes a separate player
  if (remote().some(p => p.presence.pid === me.pid && p.presence.j <= me.j)) me.pid = Math.random().toString(36).slice(2, 10);
  const host = isHost();
  if (host && playing) hostStep(now);
  if (net && !host) {
    const hp = hostPeer();
    if (hp && !hp.sameTab) {
      const slow = net.read(hp);
      if (slow && slow !== lastSlow) { lastSlow = slow; W = fat(slow); lastFast = null; nextTick = 0; }
      const f = hp.presence.w;
      if (W && f && f !== lastFast && Array.isArray(f.o)) { lastFast = f; const c = JSON.parse(JSON.stringify(f)); W.live.orders = c.o; W.live.cars = c.c; W.live.note = c.n; W.done = c.d; }
    }
  }
  if (net) net.setPresence(Object.assign({ j: me.j, pid: me.pid, n: me.name, o: me.role, hk: me.honk, kn: me.knock, ex: me.ext, cr: me.crate ? 1 : 0,
    p: [+me.x.toFixed(2), +me.z.toFixed(2), +me.r.toFixed(2)], c: me.car, y: +me.y.toFixed(2), a: me.acts }, host && W ? Object.assign({ w: fast() }, net.stamp()) : { w: null, sn: 0, sv: 0 }));
  if (W && now - lastSave > 20000) { lastSave = now; store.set('jt-save', JSON.stringify({ code, at: now, W })); }
}

// ---------- what the red button does right now ----------
const near = (x, z, d) => Math.hypot(me.x - x, me.z - z) < d;
const desc = o => (o.q > 1 ? o.q + ' pizzas with ' : 'a pizza with ') + TOPS.filter((_, i) => o.top >> i & 1).join(', ') + ' and ' + DRINKS[o.d].toLowerCase();
const addrOf = lot => (LOTS[lot] && LOTS[lot].addr) || 'a house';
function speak(o) { $('speech').textContent = '📞 Caller: “Hi! I’d like ' + desc(o) + '. Please deliver it to ' + addrOf(o.h) + '!”'; $('speech').hidden = false; clearTimeout(speak.t); speak.t = setTimeout(() => $('speech').hidden = true, 7000); }
let sprayK = 0, sprayT = 0;

function action() {
  const R = me.role, O = W.live.orders, find = (s, g) => O.find(o => o.s === s && o.g === g), h = held();
  let o;
  if (me.car >= 0) return ['Get out of the car', () => {
    doAct('park', { k: me.car, x: me.x, z: me.z, r: me.r }); W.live.cars[me.car] = [me.x, me.z, me.r];
    const sx = Math.cos(me.r) * 2, sz = -Math.sin(me.r) * 2, u = hit(me.x + sx, me.z + sz, 0.4) ? -1 : 1; me.x += sx * u; me.z += sz * u; me.car = -1; me.v = 0;
  }];
  if (work) return null;
  // fire!
  if (me.ext) {
    const f = O.find(o => o.g === 'fire' && near(OVX[o.k], -27, 2.4));
    if (f) return ['Put out the fire', () => { doAct('douse', { i: f.i }); me.ext = false; sprayK = f.k; sprayT = Date.now() + 1500; say('Fire’s out! That pizza is burnt and its ingredients are wasted. Make it again.', 5000); }];
    if (near(-15, -24, 2.2)) return ['Put the extinguisher back', () => me.ext = false];
  } else if (!h && !me.crate && near(-15, -24, 2.2)) return ['Grab fire extinguisher', () => me.ext = true];
  // carrying a pizza
  if (h && h.g === 'raw') { const k = OVX.findIndex((x, i) => near(x, -27, 1.9) && !O.some(q => (q.g === 'oven' || q.g === 'baked' || q.g === 'fire') && q.k === i)); if (k >= 0) return ['Put in oven', () => doAct('bake', { i: h.i, k })]; }
  if (h && h.g === 'held') {
    let at = -1; for (const [lot, a] of houses) if (near(a.x, a.z - a.f * 0.5, 2.8)) at = lot;
    if (at >= 0 && h.s === 'h') {
      if (me.knock !== at) return ['Knock on the door', () => { me.knock = at; me.knockT = Date.now(); beep(140, 0.1); beep(140, 0.1, 'square', 0.2); beep(140, 0.1, 'square', 0.4); }];
      if (Date.now() - me.knockT > 900) {
        if (at !== h.h) return ['Ask about the address', () => say('Neighbor: “Wrong house! You want ' + addrOf(h.h) + '.”')];
        return ['Give them the pizza', () => { if (!doAct('give', { i: h.i })) { say('Neighbor: “Thank you so much!”'); coin(); } setTimeout(() => me.knock = -1, 2500); }];
      }
      return null;
    }
    if (h.s === 'c' && near(8, -9.2, 2.2)) return ['Set pizza on the front desk', () => { if (!doAct('give', { i: h.i })) coin(); }];
    if (h.s === 'd' && near(-14.4, -12, 2.6)) return ['Set pizza at the drive-through', () => { if (!doAct('give', { i: h.i })) coin(); }];
    if (near(13, -10.5, 2)) return ['Set on the delivery shelf', () => doAct('shelve', { i: h.i })];
  }
  if (!h && !me.ext && !me.crate) {
    const b = O.find(o => o.g === 'baked' && near(OVX[o.k], -27, 1.9)); if (b) return ['Take pizza out of oven', () => doAct('out', { i: b.i })];
    if ((o = O.find(o => o.g === 'shelf')) && near(13, -10.5, 2)) return ['Pick up order #' + o.i, () => doAct('grab', { i: o.i })];
  }
  // cars
  const k = W.live.cars.findIndex((c, i) => near(c[0], c[1], 3.2) && !remote().some(p => p.presence.c === i));
  if (k >= 0 && !me.crate) return ['Drive this car', () => { const c = W.live.cars[k]; me.car = k; me.x = c[0]; me.z = c[1]; me.r = c[2]; yaw = me.r + Math.PI; }];
  // jobs at the pizza place
  if (R === 'phone' && near(-8, -8, 3.5) && (o = find('h', 'ring'))) return ['Answer the phone', () => { speak(o); doAct('ans', { i: o.i }); }];
  if (R === 'order' && near(0, -10, 7) && (o = find('c', 'new'))) return ['Take order #' + o.i, () => { say('“I’d like ' + desc(o) + ', please!”', 5000); doAct('take', { i: o.i }); }];
  if (R === 'drive' && near(-14, -12, 3.5) && (o = find('d', 'new'))) return ['Take drive-through order #' + o.i, () => { say('“Could I get ' + desc(o) + '?”', 5000); doAct('take', { i: o.i }); }];
  if (R === 'cook' && !h && !me.ext && near(-7, -21, 5.5) && (o = O.find(o => o.g === 'kit'))) return ['Make order #' + o.i, () => openMake(o)];
  const tony = W.firms.find(f => f.live);
  if (tony && near(11, -24, 4)) return ['Use the office computer', () => ui.open('firm', tony.id, true)];
  // anything else you can walk up to
  let best = null, bd = 1e9;
  for (const s of spots) { const d = Math.hypot(me.x - s.x, me.z - s.z); if (d < (s.kind === 'work' ? 2.6 : 3.4) && d < bd) { bd = d; best = s; } }
  if (best) {
    const f = best.id ? firmById(W, best.id) : null;
    if (me.crate) { if (best.kind === 'firm' && best.id === me.crate) return ['Hand in the crate', handIn]; }
    else if (best.kind === 'work' && f && !h && !me.ext) return [TYPES[f.type].verb, () => startWork(f, best)];
    if (best.kind === 'firm' && f) return ['Visit ' + f.name, () => ui.open('firm', f.id, true)];
    if (best.kind === 'lot') return ['Look at this lot', () => ui.open('lot', best.lot, true)];
    if (best.kind === 'home' && !h) return ['Visit ' + addrOf(best.lot), () => ui.open('home', best.lot, true)];
    if (best.kind === 'bank') return ['Go into the bank', () => ui.open('bank')];
    if (best.kind === 'hall') return ['Go into Town Hall', () => ui.open('hall')];
    if (best.kind === 'post') return ['Trade at the Trading Post', () => ui.open('post')];
  }
  if (tony && R === 'off' && near(0, -4, 6)) return ['Look at the menu', () => ui.open('firm', tony.id, true)];
  return null;
}
// A round of work: stand and work for a moment, then carry the crate to the door.
function startWork(f, spot) {
  const err = act(JSON.parse(JSON.stringify(W)), me.pid, 'work', { f: f.id });
  if (err) return say(err, 4500);
  work = { f: f.id, until: Date.now() + 2400, x: me.x, z: me.z, verb: TYPES[f.type].verb };
}
function handIn() {
  const f = firmById(W, me.crate); me.crate = 0;
  if (!f) return;
  if (!doAct('work', { f: f.id })) { say('+$' + (f.wage / 2).toFixed(2) + ' for your work at ' + f.name); coin(); }
}

// ---------- pizza making window ----------
let making = 0;
function openMake(o) { making = o.i; $('ticket').textContent = 'Ticket #' + o.i + ': ' + desc(o); $('tops').querySelectorAll('input').forEach(c => c.checked = false); $('make').hidden = false; }
TOPS.forEach(t => { const l = document.createElement('label'), c = document.createElement('input'); c.type = 'checkbox'; l.append(c, t); $('tops').append(l); });
DRINKS.forEach((d, i) => $('drink').add(new Option(d, i)));
$('close').onclick = () => $('make').hidden = true;
$('bake').onclick = () => {
  const o = W.live.orders.find(o => o.i === making); let m = 0; $('tops').querySelectorAll('input').forEach((c, i) => m |= c.checked << i);
  if (!o) return $('make').hidden = true;
  if (m !== o.top || +$('drink').value !== o.d) return say('That doesn’t match the ticket. Check the toppings and drink.');
  $('make').hidden = true;
  if (!doAct('make', { i: o.i })) say('Now carry it to an oven.');
};

// ---------- controls ----------
const HINT = { off: 'Pick a job to work at Tony’s, or explore the town.', order: 'Take orders behind the counter.', cook: 'Make at the steel table, then carry to an oven.', drive: 'Work the window on the left wall.', del: 'Grab pizzas from the shelf or ovens and drive them out.', phone: 'Answer the phone at the left end of the counter.' };
let current = null;
const modal = () => !$('make').hidden || ui.isOpen();
const use = () => { if (current && !modal()) { current[1](); current = null; } };
$('act').onclick = use;
$('role').onchange = e => { me.role = e.target.value; e.target.blur(); };
$('menu').onclick = () => ui.isOpen() ? ui.close() : ui.open('town');
$('mapbtn').onclick = () => { showMap = !showMap; $('map').hidden = !showMap; };
const jump = () => { if (playing && me.car < 0 && me.y === 0 && !modal()) me.vy = 6; }; $('jump').onpointerdown = e => { e.preventDefault(); jump(); };
const honk = () => { if (me.car >= 0) { me.honk++; horn(); } }; $('horn').onclick = honk;
addEventListener('keydown', e => {
  if (!playing || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase(); keys[k] = 1;
  if (k === 'escape') { ui.close(); $('make').hidden = true; }
  if (k === 'e' && !e.repeat) use(); if (k === 'h' && !e.repeat) honk();
  if (k === 't' && !e.repeat) $('menu').onclick(); if (k === 'm' && !e.repeat) $('mapbtn').onclick();
  if (k === ' ') { e.preventDefault(); document.activeElement.blur(); if (!e.repeat) jump(); }
  if (k.startsWith('arrow') && !modal()) e.preventDefault();
});
addEventListener('keyup', e => keys[e.key.toLowerCase()] = 0); addEventListener('blur', () => { for (const k in keys) keys[k] = 0; });
let drag = null, stick = { x: 0, y: 0 };
ren.domElement.onpointerdown = e => { drag = [e.clientX, e.clientY]; ren.domElement.setPointerCapture(e.pointerId); };
ren.domElement.onpointermove = e => { if (!drag) return; yaw -= (e.clientX - drag[0]) * 0.006; pitch = Math.max(0.15, Math.min(1.2, pitch + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; };
ren.domElement.onpointerup = ren.domElement.onpointercancel = () => drag = null;
const S = $('stick'), sm = e => { const r = S.getBoundingClientRect(); stick = { x: Math.max(-1, Math.min(1, (e.clientX - r.x - 55) / 40)), y: Math.max(-1, Math.min(1, (e.clientY - r.y - 55) / 40)) }; };
S.onpointerdown = e => { S.setPointerCapture(e.pointerId); sm(e); }; S.onpointermove = e => { if (S.hasPointerCapture(e.pointerId)) sm(e); }; S.onpointerup = S.onpointercancel = () => stick = { x: 0, y: 0 };

// ---------- joining ----------
async function start(c, saved) {
  me.name = $('name').value.trim().replace(/[^\x20-\x7e]/g, '').slice(0, 12) || 'Player'; store.set('jt-name', me.name);
  code = c; me.j = Date.now(); pendingSave = saved || null;
  $('start').hidden = true; $('hud').hidden = false; document.activeElement.blur();
  try { audio = new AudioContext(); } catch (e) { /* no sound */ }
  say('Joining town ' + c + '…', 8000);
  net = await connect(c, () => { net = null; say('Connection lost. You’re playing alone now.', 6000); });
  joinedAt = Date.now(); playing = true;
  if (!net) say('Couldn’t connect to other players, so this is a solo town.', 5000);
  else say(net.kind === 'local' ? 'Town ' + c + ' is open. Other tabs in this browser can join with the code.' : 'Town ' + c + ' is open. Share the code so others can join.', 6000);
}
const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join('');
$('name').value = store.get('jt-name') || '';
$('create').onclick = () => start(newCode());
$('join').onclick = () => { const c = $('code').value.trim().toUpperCase(); if (/^[A-Z]{4}$/.test(c)) start(c); else { $('code').value = ''; $('code').placeholder = 'Enter all 4 letters'; } };
let saved = null; try { saved = JSON.parse(store.get('jt-save')); } catch (e) { saved = null; }
if (saved && saved.W && saved.W.v === 1 && /^[A-Z]{4}$/.test(saved.code || '')) {
  $('resume').hidden = false; $('resume').textContent = 'Continue town ' + saved.code + ' (day ' + (dayOf(saved.W) + 1) + ', ' + saved.W.hh.length + ' families)';
  $('resume').onclick = () => start(saved.code, saved.W);
}

// ---------- moving ----------
function move(dt) {
  const up = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) - stick.y, side = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + stick.x;
  if (modal()) return false;
  if (me.car >= 0) {
    me.v += up * 16 * dt; me.v *= 1 - 1.1 * dt; me.v = Math.max(-7, Math.min(19, me.v)); me.r -= side * dt * 1.8 * Math.max(-1, Math.min(1, me.v / 5));
    const x = me.x + Math.sin(me.r) * me.v * dt, z = me.z + Math.cos(me.r) * me.v * dt;
    if (hit(x, z, 1.5) || Math.abs(x) > BOUNDS.x || z > BOUNDS.z1 || z < BOUNDS.z0) me.v *= -0.3; else { me.x = x; me.z = z; }
    if (!drag) { const d = me.r + Math.PI - yaw; yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 3); }
    return false;
  }
  const l = Math.hypot(up, side); if (l < 0.1) return false;
  const s = 6.5 * dt / Math.max(1, l);
  const dx = (-Math.sin(yaw) * up + Math.cos(yaw) * side) * s, dz = (-Math.cos(yaw) * up - Math.sin(yaw) * side) * s;
  if (!hit(me.x + dx, me.z, 0.4) && Math.abs(me.x + dx) < BOUNDS.x) me.x += dx;
  if (!hit(me.x, me.z + dz, 0.4) && me.z + dz < BOUNDS.z1 && me.z + dz > BOUNDS.z0) me.z += dz;
  me.r = Math.atan2(dx, dz);
  return true;
}

// ---------- drawing everyone and everything that moves ----------
const self = person(0xb3261e, true);
function carry(p, what, on) {   // what: 'ext' or 'crate'
  let e = p.userData[what];
  if (!e) { if (!on) return; e = p.userData[what] = what === 'ext' ? extinguisher(p) : crate(p); if (what === 'ext') e.position.set(0, 1.15, 0.6); }
  e.visible = on;
}
const TABLE = o => [[-11, -6, 6, 11][o.i % 4], o.i % 8 < 4 ? -3.5 : 1];
function drawBots(dt, t) {
  let c = 0, d = 0; const live = new Set();
  for (const o of W.live.orders) {
    if (o.s === 'h') continue; live.add(o.i); let b = bots.get(o.i);
    if (o.s === 'c') {
      if (!b) { b = { g: person([0x2472b5, 0x7b4fa3, 0x2f8a57, 0xd9822b][o.i % 4]), way: [[0, 7], [0, 1]] }; b.g.position.set((o.i % 5) - 2, 0, 14); bots.set(o.i, b); }
      const sat = o.g !== 'new' && o.g !== 'kit', [tx, tz] = TABLE(o);
      if (b.way.length) { if (glide(b.g, ...b.way[0], dt, t) < 0.2) b.way.shift(); }
      else { const q = sat ? [tx - 1.4, tz] : [[0, -4, 4][c % 3], -6.6 + Math.floor(c++ / 3) * 1.8]; if (glide(b.g, ...q, dt, t) < 0.2) b.g.rotation.y = sat ? Math.PI / 2 : Math.PI; }
    } else {
      if (!b) { b = { g: car(0x6a5acd) }; b.g.position.set(-20, 0, 28); bots.set(o.i, b); }
      const tz = -12 + d++ * 5, p = b.g.position; b.g.rotation.y = Math.PI; p.z += Math.sign(tz - p.z) * Math.min(Math.abs(tz - p.z), 9 * dt);
    }
  }
  for (const [i, b] of bots) if (!live.has(i)) { scene.remove(b.g); bots.delete(i); }
}
function drawPeers(dt, t) {
  const live = new Set();
  for (const p of remote()) {
    const s = p.presence, q = s.p; if (!Array.isArray(q)) continue;
    live.add(p.peer); let g = others.get(p.peer);
    if (!g) { g = person(0xb3261e, true); g.position.set(num(q[0]), 0, num(q[1])); g.userData.hk = s.hk; others.set(p.peer, g); }
    g.userData.pid = s.pid;
    if (s.hk !== g.userData.hk) { g.userData.hk = s.hk; if (near(num(q[0]), num(q[1]), 60)) horn(); }
    const k = s.c; g.visible = !(k >= 0);
    if (cars[k]) { cars[k].position.set(num(q[0]), 0, num(q[1])); cars[k].rotation.y = num(q[2]); }
    else { glide(g, num(q[0]), num(q[1]), dt * 2, t); g.position.y = num(s.y); if (heldBy(W, s.pid) || s.ex || s.cr) walk(g, false, t, true); carry(g, 'ext', !!s.ex); carry(g, 'crate', !!s.cr); }
  }
  for (const [i, g] of others) if (!live.has(i)) { scene.remove(g); others.delete(i); }
}
function pie(o) {
  const g = new T.Group(); cyl(0.42, 0.08, 0xd9a057, 0, 0, 0, g); cyl(0.36, 0.1, 0xf2c94c, 0, 0.005, 0, g);
  const col = [0xb3261e, 0xd8c3a0, 0x3f7d35, 0x222222, 0xe8908a, 0xffe04a]; let j = 0;
  TOPS.forEach((_, i) => { if (o.top >> i & 1) for (let k = 0; k < 5; k++) { const a = j * 2.4, r = 0.07 + (j % 5) * 0.055; j++; cyl(0.045, 0.03, col[i], Math.cos(a) * r, 0.065, Math.sin(a) * r, g); } });
  for (let n = 1; n < (o.q || 1); n++) box(0.9, 0.09, 0.9, 0xd9b98a, 0, -0.09 * n, 0, g);   // boxes for the rest of the order
  scene.add(g); return g;
}
const pies = new Map();
function drawPies() {
  const live = new Set(); let sh = 0;
  for (const o of W.live.orders) {
    let at = null, tilt = 0, s = 1;
    if (o.g === 'raw' || o.g === 'held') { const c = o.by === me.pid ? self : [...others.values()].find(g => g.userData.pid === o.by); if (c && c.visible) { const r = c.rotation.y; at = [c.position.x + Math.sin(r) * 0.68, 1.3 + c.position.y, c.position.z + Math.cos(r) * 0.68]; } }
    if (o.g === 'oven' || o.g === 'baked' || o.g === 'fire') { at = [OVX[o.k], 1.15, -27.74]; tilt = 1.25; s = 0.85; }
    if (o.g === 'shelf') at = [13, 1.06 + sh++ * 0.12, -10.5];
    if (o.g === 'done' && o.s === 'c') { const [x, z] = TABLE(o); at = [x, 1.06, z]; }
    if (o.g === 'done' && o.s === 'd') at = [-15.6, 1.18, -12];
    if (!at) continue; live.add(o.i); let m = pies.get(o.i); if (!m) { m = pie(o); pies.set(o.i, m); }
    m.position.set(...at); m.rotation.x = tilt; m.scale.setScalar(s);
    if (o.g === 'fire' && !m.userData.burnt) { m.userData.burnt = 1; const black = new T.MeshStandardMaterial({ color: 0x141010 }); m.traverse(c => { if (c.isMesh) c.material = black; }); }
  }
  for (const [i, m] of pies) if (!live.has(i)) { scene.remove(m); pies.delete(i); }
}
// the pizza logo on the delivery cars
const logoTex = (() => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96; const g = c.getContext('2d');
  g.fillStyle = '#fff6e3'; g.fillRect(0, 0, 256, 96); g.fillStyle = '#e0a84a'; g.beginPath(); g.moveTo(12, 14); g.lineTo(76, 22); g.lineTo(30, 86); g.fill();
  g.fillStyle = '#b3261e'; for (const [x, y] of [[32, 32], [50, 36], [34, 55]]) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); }
  g.font = "38px 'Lilita One',sans-serif"; g.fillText('TONY’S', 92, 44); g.fillText('PIZZA', 100, 82);
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t;
})();
{ const m = new T.MeshBasicMaterial({ map: logoTex }); for (const c of cars) for (const s of [-1, 1]) { const p = new T.Mesh(new T.PlaneGeometry(1.7, 0.62), m); p.position.set(s * 1.12, 0.8, 0); p.rotation.y = s * Math.PI / 2; c.add(p); const q = p.clone(); q.position.set(0, 2.15, -0.2 + s * 0.06); q.rotation.y = s > 0 ? 0 : Math.PI; c.add(q); } }

// ---------- alerts ----------
const rang = new Set(), bakedAt = new Map(), burnt = new Set(); let noteN = 0, lastRing = 0;
function notices() {
  if (W.live.note[1] > noteN) { noteN = W.live.note[1]; if (W.live.note[0]) say('Owner: ' + W.live.note[0]); }
  if (me.car >= 0) { me.ext = false; }
  let urgent = 1e9;
  for (const o of W.live.orders) {
    if (o.g !== 'baked' && o.g !== 'fire') { rang.delete(o.i); bakedAt.delete(o.i); burnt.delete(o.i); continue; }
    if (o.g === 'baked') { if (!bakedAt.has(o.i)) bakedAt.set(o.i, Date.now()); if (o.baker === me.pid || me.role === 'cook') urgent = Math.min(urgent, Math.max(0, 10000 - Date.now() + bakedAt.get(o.i))); if (o.baker === me.pid && !rang.has(o.i)) { rang.add(o.i); say('Pizza is done!'); ding(); } }
    else if (!burnt.has(o.i)) { burnt.add(o.i); if (me.role !== 'off' || near(0, -13, 30)) { say('FIRE! Grab the extinguisher in the kitchen!'); for (let j = 0; j < 4; j++) beep(1200, 0.15, 'square', j * 0.25); } }
  }
  const B = $('burn');
  if (work) {
    const left = work.until - Date.now();
    if (!near(work.x, work.z, 1.2) || me.car >= 0) { work = null; say('You stopped working.'); }
    else if (left <= 0) { me.crate = work.f; work = null; say('Carry the crate to the front door.'); beep(660, 0.12, 'sine'); }
    else { B.hidden = false; B.firstChild.textContent = work.verb + '…'; B.lastChild.style.width = (100 - left / 24) + '%'; B.lastChild.style.background = '#2f6b3a'; }
  }
  if (!work) { B.hidden = urgent > 1e8; if (urgent < 1e8) { B.firstChild.textContent = 'Take the pizza out! ' + Math.ceil(urgent / 1000) + 's'; B.lastChild.style.width = urgent / 100 + '%'; B.lastChild.style.background = urgent < 4000 ? '#d01010' : '#e8a020'; } }
  if (me.role === 'phone' && Date.now() - lastRing > 3000 && W.live.orders.some(o => o.g === 'ring')) { lastRing = Date.now(); beep(950, 0.15, 'sine'); beep(950, 0.15, 'sine', 0.25); }
  if (me.knock >= 0 && (!houses.has(me.knock) || !near(houses.get(me.knock).x, houses.get(me.knock).z, 8))) me.knock = -1;
  const n = W.news[0];
  if (n && n[1] !== lastNews) { if (lastNews !== null) { $('news').textContent = '📰 ' + n[1]; $('news').hidden = false; clearTimeout(notices.t); notices.t = setTimeout(() => $('news').hidden = true, 9000); } lastNews = n[1]; }
}

function hud() {
  const p = my(), hr = hourOf(W), firm = W.firms.find(f => f.live);
  $('stat').textContent = 'Day ' + (dayOf(W) + 1) + ', ' + ((hr + 11) % 12 + 1) + (hr < 12 ? ' am' : ' pm') + ' · ' + (p ? ui.money(p.cash) : '…');
  $('sub').textContent = 'Town ' + code + ' · ' + Math.max(1, peers().length) + ' online' + (p && p.loan > 0 ? ' · loan ' + ui.money(p.loan) : '');
  let hint = HINT[me.role];
  if (me.role === 'cook' && firm) hint += ' Stock: ' + Object.keys(GOODS.pizza.in).map(k => GOODS[k].name.toLowerCase() + ' ' + Math.floor(firm.inv[k] || 0)).join(', ') + '.';
  if (me.crate) hint = 'Carry the crate to the front door to get paid.';
  $('hint').textContent = hint;
  const show = me.role !== 'off';
  $('orders').hidden = !show;
  if (show) {
    const NAMES = { ring: 'phone ringing', new: 'waiting to order', kit: 'needs making', raw: 'going to the oven', oven: 'baking', baked: 'done, in the oven', fire: 'ON FIRE!', held: 'being carried', shelf: 'on delivery shelf', done: 'served' };
    $('orders').replaceChildren(...(W.live.orders.length ? W.live.orders.map(o => {
      const e = document.createElement('div');
      e.textContent = `#${o.i} ${o.s === 'c' ? 'Counter' : o.s === 'd' ? 'Drive-thru' : 'Home'}: ${NAMES[o.g]}${o.g !== 'ring' && o.g !== 'new' && o.g !== 'done' ? ' (' + desc(o) + (o.s === 'h' ? ', to ' + addrOf(o.h) : '') + ')' : ''}${o.g === 'done' && o.tip ? ' · tip ' + ui.money(o.tip) : ''}`;
      return e;
    }) : [Object.assign(document.createElement('div'), { textContent: 'No orders yet. Customers come when they want pizza at today’s price (' + (firm ? ui.money(firm.p.pizza) : '') + ').' })]));
  }
}

// ---------- every frame ----------
const SKY = [new T.Color(0x16223d), new T.Color(0x9fd0ee)]; let light = 1;
let last = performance.now(), acc = 0, slow = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000; last = now; requestAnimationFrame(frame);
  const moving = playing && W && move(dt);
  if (W) {
    W.live.cars.forEach((c, i) => { if (!cars[i]) return; if (i === me.car) { cars[i].position.set(me.x, 0, me.z); cars[i].rotation.y = me.r; } else if (!remote().some(p => p.presence.c === i)) { cars[i].position.set(num(c[0]), 0, num(c[1])); cars[i].rotation.y = num(c[2]); } });
    const h = held(); me.vy -= 18 * dt; me.y = Math.max(0, me.y + me.vy * dt); if (!me.y) me.vy = 0;
    self.position.set(me.x, me.y, me.z); self.rotation.y = me.r; self.visible = me.car < 0; walk(self, moving, t, !!h || me.ext || !!me.crate || !!work); carry(self, 'ext', me.ext); carry(self, 'crate', !!me.crate);
    P.puffs.visible = Date.now() < sprayT; P.puffs.position.x = OVX[sprayK]; drawPeers(dt, t); drawBots(dt, t); drawPies();
    P.glows.forEach((m, i) => { const o = W.live.orders.find(o => (o.g === 'oven' || o.g === 'baked' || o.g === 'fire') && o.k === i); const f = !!o && o.g === 'fire'; P.flames[i].visible = f; if (f) P.flames[i].children.forEach((c, j) => c.scale.y = 1 + 0.4 * Math.sin(t * 13 + j * 2)); m.color.setHex(!o ? 0x1a0f0a : f ? 0xff3000 : o.g === 'baked' ? 0x2e9e4f : Math.sin(t * 8) > 0 ? 0xff6a00 : 0xe04800); });
    for (const [lot, a] of houses) { const open = (me.knock === lot && Date.now() - me.knockT > 700) || remote().some(p => p.presence.kn === lot); a.door.rotation.y += ((open ? -a.f * 1.8 : 0) - a.door.rotation.y) * dt * 5; a.bot.visible = Math.abs(a.door.rotation.y) > 0.6; }
    const walkers = [self, ...others.values(), ...[...bots.values()].map(b => b.g)];
    for (const [d, s] of P.door) { const open = walkers.some(g => Math.hypot(g.position.x, g.position.z - 4) < 3.5); d.rotation.y += ((open ? s * 1.6 : 0) - d.rotation.y) * dt * 6; }
    for (const d of P.inDoors) { const open = [self, ...others.values()].some(g => g.visible && Math.hypot(g.position.x - d.position.x - 1.5, g.position.z + 14) < 2.8); d.rotation.y += ((open ? 1.6 : 0) - d.rotation.y) * dt * 6; }
    // day and night
    const hr = hourOf(W), want = hr >= 7 && hr < 19 ? 1 : hr === 6 || hr === 19 ? 0.6 : 0.25; light += (want - light) * Math.min(1, dt * 0.8);
    scene.background.copy(SKY[0]).lerp(SKY[1], light); scene.fog.color.copy(scene.background); hemi.intensity = 0.3 + 0.45 * light; sun.intensity = 0.15 + 0.6 * light;
  }
  const inside = Math.abs(me.x) < 16 && me.z < 4 && me.z > -30; P.roof.visible = !inside;
  const dist = me.car >= 0 ? 11 : inside ? 7.5 : 8, pt = inside ? Math.max(0.7, pitch) : pitch;
  cam.position.set(me.x + Math.sin(yaw) * Math.cos(pt) * dist, 1.6 + Math.sin(pt) * dist, me.z + Math.cos(yaw) * Math.cos(pt) * dist); cam.lookAt(me.x, 1.5, me.z);
  if (!playing || !W) { cam.position.set(Math.sin(t * 0.15) * 26, 16, 44); cam.lookAt(0, 1, 6); }
  sun.position.set(me.x + 20, 40, me.z + 25); sun.target.position.set(me.x, 0, me.z);
  acc += dt;
  if (acc > 0.1 && playing) {
    acc = 0; sync(Date.now());
    if (W) {
      notices(); current = action(); $('act').hidden = !current || modal(); if (current && $('act').textContent !== current[0]) $('act').textContent = current[0];
      $('horn').hidden = me.car < 0;
      const h = held(), show = me.car >= 0 && h && h.s === 'h'; $('addr').hidden = !show; if (show) $('addr').textContent = 'Deliver to: ' + addrOf(h.h);
      hud();
      if (++slow % 5 === 0) { syncLots(W); ui.refresh(); if (showMap) drawMap($('map'), W, me, remote().map(p => ({ x: num((p.presence.p || [])[0]), z: num((p.presence.p || [])[1]) }))); }
    }
  }
  ren.render(scene, cam);
}
requestAnimationFrame(frame);
// keep the town running while the host's tab is in the background
setInterval(() => { if (playing && document.hidden) sync(Date.now()); }, 500);
// handy for tests and for curious players with the console open
window.jaTown = { get W() { return W; }, me, do: doAct, isHost, get net() { return net; } };
