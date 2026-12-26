// JA Town: the place itself. The fixed parts (roads, the pizza place, bank, town hall, trading
// post) are built once. Everything on a lot is rebuilt whenever the economy says it changed.
import { T, scene, tex, speck, brick, checker, M, TM, add, box, cyl, ball, cone, ground, block, unblock, solid, sign, dispose, person } from './gfx.js';
import { LOTS, TYPES, GOODS } from '../sim/data.js';

export const OVX = [-13, -9, -5];                       // oven positions in the pizza kitchen
export const BOUNDS = { x: 198, z0: -104, z1: 196 };    // how far anyone can walk or drive
export const P = { door: [], inDoors: [], glows: [], flames: [] };   // moving parts of the pizza place
export const houses = new Map();                        // lot id -> { addr, x, z, f, door, bot }
export let spots = [];                                  // places you can press E: { kind, x, z, ... }
const DRINK_COLORS = [0x3b1f0f, 0xf7e463, 0xf28c28, 0x9fd8ff];
const hex = c => '#' + c.toString(16).padStart(6, '0');

const roads = TM(tex('#3d4045', speck('#55585e'), 12, 12));
const road = (w, d, x, z, y = 0.012) => ground(w, d, roads, x, y, z);
const tree = (x, z) => { cyl(0.25, 2, 0x6b4226, x, 1, z); ball(1.6, 0x3f7d35, x, 3, z); block(x, z, 0.6, 0.6); };

export function buildTown() {
  ground(560, 460, TM(tex('#5f9c45', speck('#76b556'), 110, 90)), 0, -0.03, 46);
  // roads
  road(396, 10, 0, 36, 0.015); road(396, 8, 0, -48); road(6, 84, -20, -8, 0.02); road(7, 84, 30, -8, 0.02);
  for (const x of [-70, 70]) road(8, 132, x, 100);
  road(356, 9, 0, 100, 0.018); road(356, 9, 0, 160, 0.018);
  for (let x = -190; x < 192; x += 8) ground(3, 0.25, M(0xf2c94c), x, 0.05, 36);
  for (let x = -12; x <= 12; x += 6) ground(0.15, 6, M(0xffffff), x, 0.05, 22);
  for (let x = -182; x <= 182; x += 13) if (LOTS.every(l => Math.abs(l.x - x) > 4 || l.z !== 55) && Math.abs(Math.abs(x) - 70) > 7) tree(x, 43.5);
  for (const [x, z] of [[-190, -20], [190, -20], [-190, 70], [190, 70], [-190, 130], [190, 130], [0, 130], [-30, 130], [30, 130], [0, 188], [-100, 190], [100, 190], [-186, -98], [186, -98]]) tree(x, z);
  sign('MAIN STREET', 5, 0.9, -24, 2.6, 30.5, 0, '#2f6b3a'); sign('FARM ROAD ⬆', 5, 0.9, 34.2, 2.6, 28, -Math.PI / 2, '#2f6b3a');
  sign('HOMES ⬇', 4, 0.9, 65.5, 2.6, 44, Math.PI / 2, '#2f6b3a'); sign('HOMES ⬇', 4, 0.9, -74.5, 2.6, 44, -Math.PI / 2, '#2f6b3a');
  pizzaPlace();
  civic();
}

function pizzaPlace() {
  ground(32, 34, TM(tex('#efe3c8', checker, 10, 10)), 0, 0.02, -13);
  ground(20, 16, TM(tex('#b9bcc0', speck('#999'), 6, 5)), -6, 0.03, -22);
  ground(12, 16, TM(tex('#8a5a35', speck('#6d4527'), 4, 5)), 10, 0.03, -22);
  ground(36, 24, roads, 2, 0.01, 18);
  const bw = TM(tex('#a4432f', brick, 6, 2)), inner = M(0xf3e2bd);
  const wall = (x1, z1, x2, z2, m) => solid(Math.max(x2 - x1, 0.4), 3.6, Math.max(z2 - z1, 0.4), m, (x1 + x2) / 2, (z1 + z2) / 2);
  wall(-16, 4, -2, 4, bw); wall(2, 4, 16, 4, bw); wall(-16, -30, 16, -30, bw); wall(16, -30, 16, 4, bw);
  wall(-16, -30, -16, -13, bw); wall(-16, -11, -16, 4, bw); block(-16, -12, 0.4, 2); box(0.6, 1.1, 2, 0x777777, -16, 0.55, -12); box(0.5, 0.8, 2, bw, -16, 3.2, -12);
  wall(-16, -14, -10, -14, inner); wall(-7, -14, 8, -14, inner); wall(11, -14, 16, -14, inner); wall(4, -30, 4, -14, inner);
  for (const s of [-1, 1]) {
    const h = new T.Group(); h.position.set(s * 2, 0, 4); scene.add(h);
    box(1.95, 2.9, 0.12, new T.MeshStandardMaterial({ color: 0x9fd8e8, transparent: true, opacity: 0.55 }), -s, 1.45, 0, h); box(0.08, 0.5, 0.25, 0xd4af37, -s * 1.75, 1.3, 0, h);
    P.door.push([h, s]);
  }
  box(4.4, 0.7, 0.5, bw, 0, 3.25, 4);
  for (const x of [-12, -7, 7, 12]) { box(3.4, 1.8, 0.5, 0x7fb8d8, x, 1.8, 4); box(3.6, 0.12, 0.7, 0xffffff, x, 0.85, 4); for (let i = 0; i < 6; i++) box(0.6, 0.12, 1.2, i % 2 ? 0xffffff : 0xb3261e, x - 1.5 + i * 0.6, 2.95, 4.7).rotation.x = 0.3; }
  P.roof = new T.Group(); scene.add(P.roof); box(33, 0.4, 35, 0x70352a, 0, 3.85, -13, P.roof);
  sign('TONY’S PIZZA PLACE', 12, 1.8, 0, 4.9, 4.3); sign('DRIVE-THRU ➜', 3, 0.8, -18, 2.8, 2);
  sign('MENU\nPizza with any toppings\nThe price changes with the market\nCola · Lemonade · Orange · Water', 9, 2.4, 0, 2.3, -13.75, 0, '#2b1d14');
  sign('KITCHEN', 2.6, 0.5, -8.5, 3.2, -13.7, 0, '#2f6b3a'); sign('OFFICE', 2.6, 0.5, 9.5, 3.2, -13.7, 0, '#2f6b3a');
  solid(20, 1.05, 1, 0x8f2a22, 0, -8); box(20.3, 0.1, 1.3, 0xeeeeee, 0, 1.1, -8);
  for (const x of [-4, 0, 4]) { box(0.8, 0.35, 0.6, 0x333333, x, 1.33, -8); box(0.6, 0.4, 0.08, 0x66ddaa, x, 1.7, -8.15); }
  box(2, 0.1, 0.8, 0xc0c0c0, 8, 1.2, -8); sign('PICK UP', 2, 0.45, 8, 0.7, -7.45);
  for (const x of [-11, -6, 6, 11]) for (const z of [-3.5, 1]) {
    cyl(0.9, 0.1, 0xc58b52, x, 0.95, z); cyl(0.1, 0.95, 0x333333, x, 0.47, z); block(x, z, 1, 1); cyl(0.07, 0.25, 0xb3261e, x, 1.12, z);
    for (const s of [-1, 1]) { box(0.7, 0.1, 0.7, 0x2f6b3a, x + s * 1.4, 0.55, z); box(0.1, 0.8, 0.7, 0x2f6b3a, x + s * 1.75, 0.95, z); box(0.5, 0.5, 0.5, 0x333333, x + s * 1.4, 0.27, z); }
  }
  for (const x of OVX) { solid(3.2, 2, 1.6, 0x8a8f96, x, -28.7); box(2.2, 0.7, 0.05, new T.MeshStandardMaterial({ color: 0x331100, emissive: 0xff6a00 }), x, 1.15, -27.88); box(2.4, 0.1, 0.15, 0xdddddd, x, 1.65, -27.8); box(0.6, 1.6, 0.6, 0x777777, x, 2.8, -29); }
  solid(8, 1, 1.8, 0xd9dde2, -7, -21);
  for (let i = 0; i < 8; i++) cyl(0.22, 0.18, [0xb3261e, 0xead27a, 0x3f7d35, 0x222222, 0xe8a0a0, 0xf2c94c, 0xfff6e3, 0x8a5a35][i], -10.4 + i * 0.55, 1.1, -21.5);
  for (const x of [-8.5, -5.5]) { cyl(0.55, 0.07, 0xe0b068, x, 1.05, -20.6); cyl(0.45, 0.08, 0xf2c94c, x, 1.07, -20.6); }
  solid(2, 2.8, 1.4, 0xf4f4f4, -14.8, -18); solid(2.4, 1.9, 1, 0x9b1c1c, 1, -15); DRINK_COLORS.forEach((c, i) => box(0.3, 0.3, 0.2, c, 0.1 + i * 0.6, 1.45, -15.55));
  for (let i = 0; i < 12; i++) box(1, 0.18, 1, 0xd9b98a, 2.8, 0.2 + i * 0.19, -27); block(2.8, -27, 1, 1);
  solid(3.6, 0.95, 1.6, 0x6b4226, 11, -24); box(1.2, 0.7, 0.08, 0x222222, 11, 1.4, -24.3); box(0.9, 0.05, 0.4, 0x444444, 11, 1, -23.8);
  for (const z of [-26, -21.8]) { box(0.9, 0.12, 0.9, 0x222222, 11, 0.6, z); box(0.9, 1, 0.12, 0x222222, 11, 1.15, z + (z < -24 ? -0.45 : 0.45)); }
  solid(1, 2.2, 3, 0x777c85, 15.2, -27); cyl(0.4, 0.6, 0x8a5a35, 5, 0.3, -29); ball(0.7, 0x3f7d35, 5, 1.2, -29);
  // oven lights, fire, phone, shelves, extinguisher
  P.glows = OVX.map(x => { const m = new T.MeshBasicMaterial({ color: 0x1a0f0a }); box(2.2, 0.72, 0.04, m, x, 1.15, -27.84); return m; });
  box(0.5, 0.18, 0.4, 0xb3261e, -8, 1.24, -8); box(0.6, 0.1, 0.15, 0x222222, -8, 1.4, -8);
  solid(1.8, 1, 1, 0xc0c0c0, 13, -10.5); sign('DELIVERY SHELF', 2.2, 0.45, 13, 0.6, -9.95);
  sign('PHONE', 1.2, 0.4, -8, 0.7, -7.45); box(1.4, 0.04, 0.8, 0xffdd33, 8, 1.23, -8);
  box(0.8, 0.08, 1.6, 0xffdd33, -15.6, 1.12, -12);
  extinguisher(scene).position.set(-15.55, 1.2, -24); sign('FIRE EXTINGUISHER', 2, 0.4, -15.75, 2.2, -24, Math.PI / 2);
  P.flames = OVX.map(x => {
    const g = new T.Group(); g.position.set(x, 1.5, -27.7);
    for (let j = 0; j < 7; j++) { const c = new T.Mesh(new T.ConeGeometry(0.22, 0.9, 8), new T.MeshBasicMaterial({ color: j % 2 ? 0xffb300 : 0xff4500, transparent: true, opacity: 0.85 })); c.position.set((j - 3) * 0.3, 0.2, (j % 2) * 0.15); g.add(c); }
    g.visible = false; scene.add(g); return g;
  });
  P.puffs = new T.Group(); P.puffs.visible = false; scene.add(P.puffs);
  for (let j = 0; j < 14; j++) ball(0.18 + (j % 3) * 0.08, 0xffffff, Math.sin(j * 2.4) * 0.8, 1.3 + (j % 5) * 0.2, -27.5 + Math.cos(j * 2.4) * 0.3, P.puffs);
  P.inDoors = [-10, 8].map(x => {
    const g = new T.Group(); g.position.set(x, 0, -14); scene.add(g);
    box(2.95, 2.95, 0.12, 0x8a5a35, 1.5, 1.48, 0, g); box(1, 0.8, 0.16, 0x9fd8e8, 1.5, 2.1, 0, g); ball(0.1, 0xd4af37, 2.6, 1.3, 0.14, g); box(3, 0.6, 0.4, 0xf3e2bd, x + 1.5, 3.3, -14);
    return g;
  });
  for (const a of [[-6, 12, 0x555b66], [12, 12, 0xffffff]]) { /* parked customer cars are added by main.js */ }
}
export function extinguisher(parent) {
  const g = new T.Group(); cyl(0.16, 0.7, 0xd01010, 0, 0, 0, g); cyl(0.06, 0.16, 0x222222, 0, 0.43, 0, g); box(0.34, 0.06, 0.08, 0x222222, 0.14, 0.5, 0, g);
  parent.add(g); return g;
}

// The three buildings every town starts with.
const CIVIC = [];
function civic() {
  for (const L of LOTS) if (L.zone === 'civic') {
    const { x, z } = L, fz = z - 6.05;
    if (L.civic === 'bank') {
      solid(18, 5.4, 12, 0xd9d4c7, x, z); box(19, 0.5, 13, 0x9a958a, x, 5.65, z);
      for (const dx of [-7, -3.5, 3.5, 7]) cyl(0.45, 5, 0xf4f1ea, x + dx, 2.5, fz - 0.6);
      box(18.6, 0.5, 2, 0x9a958a, x, 5.2, fz - 0.5); box(2, 2.8, 0.1, 0x2b1d14, x, 1.4, fz);
      sign('BANK', 7, 1.5, x, 6.9, fz - 1.4, Math.PI, '#2f6b3a');
    } else if (L.civic === 'hall') {
      solid(18, 6, 12, 0xc9b08a, x, z); box(19, 0.5, 13, 0x7a5a35, x, 6.25, z);
      box(4, 5, 4, 0xc9b08a, x, 8.5, z); cone(3.4, 3, 4, 0x7a5a35, x, 12.5, z).rotation.y = Math.PI / 4; cyl(1.2, 0.2, 0xfff6e3, x, 9.5, z - 2.05).rotation.x = Math.PI / 2;
      box(2.4, 3, 0.1, 0x2b1d14, x, 1.5, fz); for (const dx of [-6, 6]) box(3, 2, 0.1, 0x7fb8d8, x + dx, 2.4, fz);
      sign('TOWN HALL', 9, 1.5, x, 5, fz - 0.1, Math.PI, '#2b1d14');
    } else {
      solid(18, 5, 12, 0x8f9aa3, x, z); box(18.6, 0.4, 12.6, 0x4e5a63, x, 5.2, z); box(5, 3.6, 0.1, 0x3d4045, x - 4, 1.8, fz);
      for (const [dx, dz, c] of [[5, -8, 0xc58b52], [6.3, -8.2, 0xb07a45], [5.6, -8.1, 0xc58b52]]) box(1.2, 1.2, 1.2, c, x + dx, dx === 5.6 ? 1.8 : 0.6, z + dz);
      block(x + 5.6, z - 8.1, 2.8, 1.6);
      sign('TRADING POST', 9, 1.4, x, 4.2, fz - 0.1, Math.PI, '#2472b5');
      sign('BUY & SELL OUT OF TOWN', 7, 0.7, x + 3.5, 2.8, fz - 0.1, Math.PI, '#2b1d14');
    }
    CIVIC.push({ kind: L.civic, x, z: z - 7.6 });
  }
}

// ---------- lots ----------
const lotGroups = new Map();   // lot id -> { sig, group, spots }
const soil = TM(tex('#7a5a3a', speck('#6a4c2f'), 8, 6)), pad = TM(tex('#b9ae98', speck('#a59a84'), 5, 4));
const front = L => L.zone === 'shop' ? [L.x, L.z + L.f * 7.4] : L.zone === 'farm' ? [L.x - 11, L.z + 17.6] : [L.x, L.z + L.f * 5];

export function syncLots(W) {
  const firms = new Map(W.firms.map(f => [f.lot, f])), homes = new Map(W.homes.map(h => [h.lot, h]));
  let changed = false;
  for (const L of LOTS) {
    if (L.zone === 'pizza' || L.zone === 'civic') continue;
    const f = firms.get(L.id), h = homes.get(L.id);
    const sig = f ? 'f' + f.id + '|' + f.lvl + '|' + f.name : h ? 'h' + h.lvl : 'e';
    const cur = lotGroups.get(L.id);
    if (cur && cur.sig === sig) { if (f) cur.spots.forEach(s => s.id = f.id); continue; }
    if (cur) { dispose(cur.group); unblock('lot' + L.id); houses.delete(L.id); }
    const g = new T.Group(); scene.add(g);
    const sp = f ? (L.zone === 'farm' ? farm(L, f, g) : shop(L, f, g)) : h ? home(L, h, g) : empty(L, g);
    lotGroups.set(L.id, { sig, group: g, spots: sp });
    changed = true;
  }
  if (changed || !spots.length) {
    spots = CIVIC.slice();
    for (const v of lotGroups.values()) spots.push(...v.spots);
  }
}

function empty(L, g) {
  const [fx, fz] = front(L);
  if (L.zone === 'shop') ground(16, 12, pad, L.x, 0.02, L.z, g);
  else if (L.zone === 'farm') ground(38, 40, soil, L.x, 0.02, L.z - 2, g);
  else ground(9, 7, pad, L.x, 0.02, L.z, g);
  const out = L.zone === 'farm' ? 1 : L.f, sx = fx + 2.2, sz = fz - out * 1.2;
  cyl(0.08, 1.6, 0x6b4226, sx, 0.8, sz, g);
  sign('FOR SALE', 2.4, 0.8, sx, 1.7, sz + out * 0.06, out > 0 ? 0 : Math.PI, '#b3261e', g);
  sign('FOR SALE', 2.4, 0.8, sx, 1.7, sz - out * 0.06, out > 0 ? Math.PI : 0, '#b3261e', g);
  return [{ kind: 'lot', lot: L.id, x: fx, z: fz }];
}

function shop(L, f, g) {
  const TT = TYPES[f.type], { x, z, f: d } = L, tag = 'lot' + L.id, h = 4.2 + (f.lvl - 1) * 1.7, fz = z + d * 6.05, ry = d > 0 ? 0 : Math.PI;
  solid(16, h, 12, TT.wall, x, z, g, tag); box(16.6, 0.4, 12.6, TT.trim, x, h + 0.2, z, g);
  box(1.8, 2.6, 0.1, 0x2b1d14, x, 1.3, fz, g);
  for (const dx of [-5, 5]) { box(3.6, 1.7, 0.1, 0x7fb8d8, x + dx, 1.9, fz, g); box(3.8, 0.12, 0.3, 0xffffff, x + dx, 1, fz, g); }
  for (let i = 0; i < 12; i++) box(1.25, 0.12, 1.5, i % 2 ? 0xffffff : TT.trim, x - 6.9 + i * 1.25, 3.1, fz + d * 0.7, g).rotation.x = d * 0.3;
  for (let l = 1; l < f.lvl; l++) for (const dx of [-5, 0, 5]) box(2.6, 1.1, 0.1, 0x7fb8d8, x + dx, 3.4 + l * 1.7, fz, g);
  sign(f.name, 12, 1.3, x, h + 1.15, fz - d * 0.3, ry, hex(TT.trim), g);
  // something on the roof that says what the business makes
  const top = h + 0.4, G = TT.out;
  if (G === 'pizza') { const p = cyl(2.2, 0.3, 0xe0a84a, x + 5, top + 2.3, z, g); p.rotation.x = Math.PI / 2; cyl(1.9, 0.32, 0xf2c94c, x + 5, top + 2.3, z, g).rotation.x = Math.PI / 2; }
  else if (G === 'flour') { cyl(1.7, 6.5, 0xe8e2d0, x - 5.5, top + 3.2, z - d * 2, g); cone(1.9, 1.4, 16, 0x8a5a35, x - 5.5, top + 7.1, z - d * 2, g); }
  else if (G === 'bread') { box(1.2, 2.6, 1.2, 0x8a4a35, x + 5, top + 1.3, z - d * 3, g); cyl(1, 0.9, 0xd9a057, x - 4, top + 0.9, z, g).rotation.z = Math.PI / 2; }
  else if (G === 'cheese') { const w = box(3, 1.6, 2.2, 0xf2c94c, x + 4.5, top + 0.8, z, g); w.rotation.y = 0.4; }
  else if (G === 'sauce') for (const dx of [3.5, 5, 6.5]) cyl(0.6, 1.5, 0xb3261e, x + dx, top + 0.75, z, g);
  else if (G === 'juice') { ball(1.5, 0xf28c28, x + 5, top + 1.5, z, g); cyl(0.08, 1.2, 0x2f6b3a, x + 5.6, top + 3.2, z, g); }
  else if (G === 'toys') [[0xb3261e, 0], [0x2472b5, 1.3], [0xf2c94c, 0.65]].forEach(([c, dx], i) => box(1.2, 1.2, 1.2, c, x + 4.2 + dx, top + 0.6 + (i === 2 ? 1.2 : 0), z, g));
  else for (const [dx, dy] of [[4, 0.5], [5.2, 0.5], [4.6, 1.5]]) box(1.1, 1, 1.1, 0xc58b52, x + dx, top + dy, z, g);
  // the work bench out front, under its own little roof
  const bx = x + 10.4, bz = z + d * 3;
  solid(2.6, 1, 1.3, 0x8a5a35, bx, bz, g, tag); box(2.8, 0.1, 1.5, 0xd9dde2, bx, 1.05, bz, g);
  for (const dx of [-1.3, 1.3]) cyl(0.07, 2.8, 0x333333, bx + dx, 1.4, bz - d * 0.7, g);
  box(3.2, 0.12, 2.4, TT.trim, bx, 2.85, bz + d * 0.2, g).rotation.x = d * 0.12;
  box(0.6, 0.5, 0.5, 0xc58b52, bx - 0.6, 1.35, bz, g);
  sign('WORK HERE', 2.4, 0.5, bx, 2.3, bz - d * 0.72, ry, '#2b1d14', g);
  return [{ kind: 'firm', id: f.id, x, z: z + d * 7.4 }, { kind: 'work', id: f.id, x: bx, z: bz + d * 1.5 }];
}

function farm(L, f, g) {
  const TT = TYPES[f.type], { x, z } = L, tag = 'lot' + L.id, bx = x - 11, bz = z + 12, out = TT.out;
  solid(10, 4.6, 8, 0xa03a2a, bx, bz, g, tag);
  const r = cone(7.6, 3, 4, 0x5a3b32, bx, 6.1, bz, g); r.rotation.y = Math.PI / 4; r.scale.z = 0.82;
  box(3.2, 3.2, 0.1, 0xf3e2bd, bx, 1.6, bz + 4.05, g); box(3.2, 0.2, 0.12, 0xa03a2a, bx, 1.6, bz + 4.08, g); box(0.2, 3.2, 0.12, 0xa03a2a, bx, 1.6, bz + 4.08, g);
  sign(f.name, 8, 1, bx, 4.2, bz + 4.1, 0, '#2b1d14', g);
  for (let l = 1; l < f.lvl; l++) { cyl(1.6, 6, 0xc9ced4, bx - 7.5 + (l - 1) * 3.6, 3, bz - 6, g); ball(1.6, 0xb0b6bd, bx - 7.5 + (l - 1) * 3.6, 6, bz - 6, g); }
  // the field
  const fx = x + 4, fzc = z - 6;
  ground(30, 24, out === 'milk' || out === 'meat' ? TM(tex('#6aa84f', speck('#8fc26b'), 8, 6)) : soil, fx, 0.03, fzc, g);
  for (const [w, dd, px, pz] of [[30.4, 0.2, fx, fzc - 12], [30.4, 0.2, fx, fzc + 12], [0.2, 24, fx - 15, fzc], [0.2, 24, fx + 15, fzc]]) box(w, 0.9, dd, 0xe8dcc0, px, 0.45, pz, g);
  if (out === 'milk' || out === 'meat') {
    for (let i = 0; i < 6; i++) {
      const cx = fx - 11 + (i % 3) * 10 + (i > 2 ? 4 : 0), cz = fzc - 5 + (i > 2 ? 9 : 0), col = out === 'milk' ? 0xf4f4f4 : 0x8a5a35;
      box(1.9, 1, 0.9, col, cx, 1.1, cz, g); box(0.7, 0.7, 0.7, col, cx + 1.2, 1.5, cz, g);
      if (out === 'milk') box(0.7, 0.5, 0.92, 0x222222, cx - 0.3, 1.2, cz, g);
      for (const [lx, lz] of [[-0.7, -0.3], [0.7, -0.3], [-0.7, 0.3], [0.7, 0.3]]) box(0.2, 0.7, 0.2, 0x444444, cx + lx, 0.35, cz + lz, g);
    }
  } else if (out === 'wood' || out === 'fruit') {
    for (let i = 0; i < 12; i++) {
      const cx = fx - 12 + (i % 6) * 4.8, cz = fzc - 6 + Math.floor(i / 6) * 11;
      cyl(0.25, 2, 0x6b4226, cx, 1, cz, g);
      if (out === 'wood') cone(1.5, 4, 8, 0x2f6b3a, cx, 3.6, cz, g);
      else { ball(1.5, 0x3f8f3a, cx, 3, cz, g); for (let k = 0; k < 4; k++) ball(0.22, TT.crop, cx + Math.cos(k * 1.7) * 1.2, 2.7 + (k % 2) * 0.6, cz + Math.sin(k * 1.7) * 1.2, g); }
    }
    if (out === 'wood') for (let i = 0; i < 5; i++) cyl(0.3, 4, 0x8a5a35, fx - 3 + (i % 3) * 0.65 + (i > 2 ? 0.3 : 0), 0.3 + (i > 2 ? 0.55 : 0), fzc + 0.5, g).rotation.x = Math.PI / 2;
  } else {
    for (let r = 0; r < 7; r++) for (let c = 0; c < 13; c++) {
      const cx = fx - 13.2 + c * 2.2, cz = fzc - 9.6 + r * 3.2;
      if (out === 'wheat') box(0.5, 1, 0.5, TT.crop, cx, 0.5, cz, g);
      else { ball(0.45, 0x3f8f3a, cx, 0.4, cz, g); if (out === 'tomato' || c % 2) ball(0.18, TT.crop, cx + 0.25, 0.6, cz + 0.2, g); }
    }
  }
  sign('WORK IN THE FIELD', 4, 0.6, fx, 1.6, fzc + 12.15, 0, '#2b1d14', g);
  const work = [-9, 0, 9].map(dx => ({ kind: 'work', id: f.id, x: fx + dx, z: fzc + (out === 'wheat' ? 1.6 : 1.4) }));
  return [{ kind: 'firm', id: f.id, x: bx, z: bz + 5.4 }, ...work];
}

function home(L, h, g) {
  const { x, z, f, id } = L, tag = 'lot' + id, col = [0xe8d5b0, 0xa9c5d9, 0xd9a4a0, 0xb8d0a8][id % 4];
  if (h.lvl > 1) {
    solid(11, 9, 8, col, x, z, g, tag); box(11.6, 0.4, 8.6, 0x5a3b32, x, 9.2, z, g);
    for (let fl = 0; fl < 3; fl++) for (const i of [-3.6, 3.6]) box(2, 1.4, 0.2, 0x7fb8d8, x + i, 2 + fl * 2.8, z + f * 4.02, g);
    for (let fl = 1; fl < 3; fl++) box(1.6, 1.4, 0.2, 0x7fb8d8, x, 2 + fl * 2.8, z + f * 4.02, g);
  } else {
    solid(9, 3.6, 7, col, x, z, g, tag);
    const r = cone(7, 2.6, 4, 0x5a3b32, x, 4.9, z, g); r.rotation.y = Math.PI / 4; r.scale.z = 0.8;
    for (const i of [-2.7, 2.7]) box(1.8, 1.3, 0.2, 0x7fb8d8, x + i, 1.9, z + f * 3.55, g);
  }
  const dz = z + f * (h.lvl > 1 ? 4.02 : 3.52);
  box(1.3, 2.4, 0.05, 0x1a120d, x, 1.2, dz, g);
  const door = new T.Group(); door.position.set(x - 0.65, 0, dz + f * 0.08); g.add(door);
  box(1.3, 2.4, 0.1, 0x6b4226, 0.65, 1.2, 0, door); ball(0.08, 0xd4af37, 1.05, 1.1, f * 0.1, door);
  const bot = person([0x2472b5, 0x7b4fa3, 0x2f8a57, 0xd9822b][id % 4], false);
  scene.remove(bot); g.add(bot); bot.position.set(x, 0, dz + f * 0.25); bot.rotation.y = f > 0 ? 0 : Math.PI; bot.visible = false;
  ground(1.6, 3.5, M(0xbbbbbb), x, 0.04, z + f * 5.2, g);
  sign(L.addr, 6.5, 1.5, x, h.lvl > 1 ? 10.2 : 4.7, z + f * 4.3, f > 0 ? 0 : Math.PI, '#2b1d14', g);
  houses.set(id, { addr: L.addr, x, z: z + f * 5, f, door, bot });
  return [{ kind: 'home', lot: id, x, z: z + f * 5 }];
}

// ---------- the little map ----------
export function drawMap(cv, W, me, others) {
  const g = cv.getContext('2d'), w = cv.width, hgt = cv.height;
  const sx = v => (v + 200) / 400 * w, sz = v => (v + 106) / 304 * hgt;
  g.fillStyle = '#5f9c45'; g.fillRect(0, 0, w, hgt);
  g.fillStyle = '#4a4d52';
  for (const [x, z, rw, rd] of [[0, 36, 396, 10], [0, -48, 396, 8], [-20, -8, 6, 84], [30, -8, 7, 84], [-70, 100, 8, 132], [70, 100, 8, 132], [0, 100, 356, 9], [0, 160, 356, 9]])
    g.fillRect(sx(x - rw / 2), sz(z - rd / 2), rw / 400 * w, Math.max(2, rd / 304 * hgt));
  const firms = new Map(W.firms.map(f => [f.lot, f])), homes = new Map(W.homes.map(h => [h.lot, h]));
  for (const L of LOTS) {
    const f = firms.get(L.id), h = homes.get(L.id);
    const s = L.zone === 'farm' ? [38, 40] : L.zone === 'home' ? [9, 7] : L.zone === 'pizza' ? [32, 34] : [16, 12];
    g.fillStyle = L.zone === 'pizza' ? '#b3261e' : L.zone === 'civic' ? '#2472b5' : f ? (f.owner === me.pid ? '#f2c94c' : L.zone === 'farm' ? '#8a5a35' : '#e6712e') : h ? (h.owner === me.pid ? '#f2c94c' : '#f3e2bd') : '#ffffff44';
    g.fillRect(sx(L.x - s[0] / 2), sz(L.z - s[1] / 2 - (L.zone === 'farm' ? 2 : 0)), s[0] / 400 * w, s[1] / 304 * hgt);
  }
  g.fillStyle = '#ffffff';
  for (const o of others) { g.beginPath(); g.arc(sx(o.x), sz(o.z), 3, 0, 7); g.fill(); }
  g.fillStyle = '#111'; g.beginPath(); g.arc(sx(me.x), sz(me.z), 5, 0, 7); g.fill();
  g.fillStyle = '#ff3b30'; g.beginPath(); g.arc(sx(me.x), sz(me.z), 3.5, 0, 7); g.fill();
}
