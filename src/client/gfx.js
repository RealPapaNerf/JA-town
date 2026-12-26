// JA Town: drawing helpers. Thin wrappers over three.js for the blocky look of the town,
// plus the list of solid rectangles used for collisions.
const T = window.THREE;
export { T };

export const ren = new T.WebGLRenderer({ antialias: true });
ren.setPixelRatio(Math.min(devicePixelRatio, 1.75));
ren.shadowMap.enabled = true; ren.shadowMap.type = T.PCFSoftShadowMap; ren.outputEncoding = T.sRGBEncoding;
document.body.prepend(ren.domElement);
export const scene = new T.Scene();
scene.background = new T.Color(0x9fd0ee); scene.fog = new T.Fog(0x9fd0ee, 110, 300);
export const cam = new T.PerspectiveCamera(60, 1, 0.1, 500);
const fit = () => { ren.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
addEventListener('resize', fit); fit();
export const hemi = new T.HemisphereLight(0xdcefff, 0x6b5a45, 0.75);
export const sun = new T.DirectionalLight(0xfff0d0, 0.75);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, far: 160 }); sun.shadow.bias = -0.0005;
scene.add(hemi, sun, sun.target);

// ---------- textures and materials ----------
export function tex(base, draw, rx, ry) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 128, 128); draw(g);
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.encoding = T.sRGBEncoding;
  return t;
}
export const speck = col => g => { g.fillStyle = col; for (let i = 0; i < 500; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); };
export const brick = g => { g.fillStyle = '#d8c7b0'; for (let y = 0; y < 128; y += 16) { g.fillRect(0, y, 128, 2); for (let x = (y / 16 % 2) * 16; x < 128; x += 32) g.fillRect(x, y, 2, 16); } };
export const checker = g => { g.fillStyle = '#8f2a22'; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64); };
const mats = {};
export const M = c => typeof c === 'object' ? c : mats[c] || (mats[c] = new T.MeshStandardMaterial({ color: c, roughness: 0.75 }));
export const TM = t => new T.MeshStandardMaterial({ map: t, roughness: 0.85 });

// ---------- shapes ----------
export function add(geo, c, x, y, z, p = scene) {
  const m = new T.Mesh(geo, M(c)); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; p.add(m);
  return m;
}
export const box = (w, h, d, c, x, y, z, p) => add(new T.BoxGeometry(w, h, d), c, x, y, z, p);
export const cyl = (r, h, c, x, y, z, p) => add(new T.CylinderGeometry(r, r, h, 16), c, x, y, z, p);
export const ball = (r, c, x, y, z, p) => add(new T.SphereGeometry(r, 14, 10), c, x, y, z, p);
export const cone = (r, h, n, c, x, y, z, p) => add(new T.ConeGeometry(r, h, n), c, x, y, z, p);
export const ground = (w, d, m, x, y, z, p) => { const g = box(w, 0.1, d, m, x, y - 0.05, z, p); g.castShadow = false; return g; };

// ---------- collisions ----------
// Each solid is [minX, minZ, maxX, maxZ, tag]. Buildings on lots carry a tag so they can be removed.
export const solids = [];
export const block = (x, z, w, d, tag) => solids.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2, tag]);
export const unblock = tag => { for (let i = solids.length - 1; i >= 0; i--) if (solids[i][4] === tag) solids.splice(i, 1); };
export const hit = (x, z, r) => solids.some(s => x > s[0] - r && x < s[2] + r && z > s[1] - r && z < s[3] + r);
export function solid(w, h, d, c, x, z, p, tag) { block(x, z, w, d, tag); return box(w, h, d, c, x, h / 2, z, p); }

// ---------- signs ----------
export function sign(text, w, h, x, y, z, ry = 0, bg = '#b3261e', p = scene) {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
  const g = c.getContext('2d');
  const paint = () => {
    g.fillStyle = bg; g.fillRect(0, 0, 512, c.height); g.fillStyle = '#fff6e3'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const L = String(text).split('\n');
    L.forEach((s, i) => { g.font = `${Math.min(52, c.height / L.length * 0.7)}px 'Lilita One',sans-serif`; g.fillText(s, 256, c.height * (i + 0.5) / L.length, 490); });
  };
  paint();
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding;
  const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: t })); m.position.set(x, y, z); m.rotation.y = ry; p.add(m);
  if (document.fonts && !document.fonts.check("20px 'Lilita One'")) document.fonts.load("20px 'Lilita One'").then(() => { paint(); t.needsUpdate = true; }, () => {});
  return m;
}

// Throw away a group and everything drawn in it.
export function dispose(group) {
  scene.remove(group);
  group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) { o.material.map.dispose(); o.material.dispose(); } });
}

// ---------- people and cars ----------
export function person(shirt, worker) {
  const g = new T.Group(), skin = [0xf1c9a5, 0xc68642, 0x8d5524, 0xffdbac][Math.random() * 4 | 0], limbs = [];
  const limb = (x, y, w, c, len) => { const p = new T.Group(); p.position.set(x, y, 0); g.add(p); box(w, len, w, c, 0, -len / 2, 0, p); limbs.push(p); return p; };
  for (const s of [-1, 1]) box(0.28, 0.12, 0.4, 0x222222, 0, -0.75, 0.06, limb(s * 0.18, 0.81, 0.27, 0x2e3a55, 0.8));
  for (const s of [-1, 1]) ball(0.11, skin, 0, -0.72, 0, limb(s * 0.46, 1.55, 0.19, shirt, 0.68));
  box(0.72, 0.82, 0.42, shirt, 0, 1.2, 0, g); box(0.7, 0.14, 0.4, 0x2e3a55, 0, 0.82, 0, g); cyl(0.11, 0.16, skin, 0, 1.66, 0, g); ball(0.31, skin, 0, 1.93, 0, g);
  for (const s of [-1, 1]) ball(0.04, 0x222222, s * 0.11, 1.98, 0.29, g);
  box(0.15, 0.035, 0.05, 0x9b3b3b, 0, 1.82, 0.3, g);
  ball(0.31, 0x3b2314, 0, 1.99, -0.08, g);
  if (worker) { box(0.52, 0.75, 0.05, 0xffffff, 0, 1.05, 0.23, g); ball(0.08, 0xb3261e, 0, 1.25, 0.26, g); cyl(0.32, 0.18, 0xb3261e, 0, 2.22, 0, g); box(0.4, 0.05, 0.3, 0xb3261e, 0, 2.15, 0.34, g); box(0.5, 0.08, 0.05, 0xffffff, 0, 2.22, 0.31, g); }
  g.userData = { limbs }; scene.add(g);
  return g;
}
export function walk(g, moving, t, carry) {
  g.userData.limbs.forEach((l, i) => l.rotation.x = carry && i > 1 ? -1.25 : moving ? Math.sin(t * 9) * (i === 1 || i === 2 ? -0.7 : 0.7) : 0);
}
export function glide(g, x, z, dt, t, speed = 4) {
  const dx = x - g.position.x, dz = z - g.position.z, d = Math.hypot(dx, dz);
  if (d > 0.1) { const s = Math.min(d, speed * dt); g.position.x += dx / d * s; g.position.z += dz / d * s; g.rotation.y = Math.atan2(dx, dz); }
  walk(g, d > 0.1, t);
  return d;
}
export function car(col) {
  const g = new T.Group();
  box(2.2, 0.7, 4.2, col, 0, 0.75, 0, g); box(2, 0.7, 2.1, col, 0, 1.4, -0.2, g); box(2.04, 0.5, 1.8, 0x26333f, 0, 1.45, -0.2, g); box(2.05, 0.12, 2.15, col, 0, 1.8, -0.2, g);
  for (const x of [-1.1, 1.1]) for (const z of [-1.35, 1.35]) { cyl(0.45, 0.3, 0x151515, x, 0.45, z, g).rotation.z = Math.PI / 2; cyl(0.2, 0.32, 0xcccccc, x, 0.45, z, g).rotation.z = Math.PI / 2; }
  for (const x of [-0.7, 0.7]) { box(0.4, 0.2, 0.05, 0xfff3b0, x, 0.85, 2.12, g); box(0.4, 0.2, 0.05, 0xd01010, x, 0.85, -2.12, g); }
  scene.add(g);
  return g;
}
export function crate(p) {
  const g = new T.Group(); box(0.6, 0.45, 0.5, 0xc58b52, 0, 0, 0, g); box(0.64, 0.06, 0.54, 0x8a5a35, 0, 0.1, 0, g);
  p.add(g); g.position.set(0, 1.2, 0.6);
  return g;
}
