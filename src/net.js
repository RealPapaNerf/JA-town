// JA Town: multiplayer plumbing.
//
// Players share a town through "presence": a small object each player publishes about
// themselves. One player is the host and runs the economy. Presence is capped at 4 KiB, and
// the whole town is bigger than that, so the host cuts the town into chunks and publishes one
// chunk in each of several side rooms. Everyone else joins those rooms and glues the chunks
// back together.
//
// On claude.ai this uses the page's `room` capability. Anywhere else (a plain web server, the
// tests) it falls back to BroadcastChannel, which connects tabs of the same browser.

const CHUNK = 3300;        // bytes of town per side room, safely under the 4 KiB presence cap
const MAX_CHUNKS = 14;

// A stand-in for the claude.ai room, good for tabs in one browser. Same calls, same 4 KiB limit.
function localRoom() {
  if (typeof BroadcastChannel === 'undefined') return null;
  const me = Math.random().toString(36).slice(2, 12);
  const join = async name => {
    const ch = new BroadcastChannel('jt-room-' + name), others = new Map(), subs = new Set();
    let mine = {}, cache = null, closed = false;
    const changed = () => { cache = null; for (const fn of subs) fn({ peers: api.peers() }); };
    const tell = t => { if (!closed) ch.postMessage({ t, peer: me, presence: mine }); };
    ch.onmessage = e => {
      const m = e.data; if (!m || m.peer === me) return;
      if (m.t === 'bye') { if (others.delete(m.peer)) changed(); return; }
      if (m.t === 'hello') tell('state');
      others.set(m.peer, { presence: m.presence || {}, seen: Date.now() });
      changed();
    };
    const beat = setInterval(() => {
      tell('beat');
      for (const [k, v] of others) if (Date.now() - v.seen > 6000) { others.delete(k); changed(); }
    }, 2000);
    addEventListener('pagehide', () => tell('bye'));
    const api = {
      name,
      presence: async patch => {
        const next = Object.assign({}, mine);
        for (const k in patch) if (patch[k] === null) delete next[k]; else next[k] = patch[k];
        if (new TextEncoder().encode(JSON.stringify(next)).length > 4096) { console.error('presence over 4 KiB in room ' + name); throw new Error('invalid_argument'); }
        mine = next; cache = null; tell('state');
      },
      peers: () => cache || (cache = [{ peer: me, sameTab: true, isMe: true, kind: 'viewer', presence: mine },
        ...[...others].map(([peer, v]) => ({ peer, sameTab: false, isMe: false, kind: 'viewer', presence: v.presence }))]),
      onPeers: fn => { subs.add(fn); return () => subs.delete(fn); },
      leave: async () => { closed = true; clearInterval(beat); ch.postMessage({ t: 'bye', peer: me }); ch.close(); }
    };
    tell('hello');
    return api;
  };
  return { join };
}

const round = (k, v) => typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v;
// Pack any JSON value into strings with no quotes or backslashes, so they do not swell when
// they are themselves stored inside JSON.
export function pack(obj) {
  const s = JSON.stringify(obj, round).replace(/[~^]/g, '').replace(/"/g, '~').replace(/\\/g, '^');
  const out = []; let start = 0, bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const b = s.charCodeAt(i) < 128 ? 1 : 3;
    if (bytes + b > CHUNK) { out.push(s.slice(start, i)); start = i; bytes = 0; }
    bytes += b;
  }
  out.push(s.slice(start));
  return out;
}
export const unpack = chunks => JSON.parse(chunks.join('').replace(/~/g, '"').replace(/\^/g, '\\'));

// Join the town with this code. Resolves to null when no connection is possible (solo play).
export async function connect(code, onLost) {
  let root = null, kind = 'claude';
  try {
    if (window.claude && window.claude.use) root = await Promise.race([window.claude.use('room'), new Promise(r => setTimeout(() => r(null), 8000))]);
  } catch (e) { root = null; }
  if (!root) { root = localRoom(); kind = 'local'; }
  if (!root) return null;
  const base = 'jt-' + code.toLowerCase();
  let main;
  try { main = await root.join(base); } catch (e) { return null; }
  let peers = [], lost = false;
  const fail = () => { if (!lost) { lost = true; onLost && onLost(); } };
  const refresh = () => { peers = main.peers().filter(p => p.kind === 'viewer'); };
  main.onPeers(refresh, fail);
  refresh();

  const shards = [];           // side rooms, joined as needed
  const joining = new Set();
  function need(n) {
    for (let i = 0; i < Math.min(n, MAX_CHUNKS); i++) if (!shards[i] && !joining.has(i)) {
      joining.add(i);
      root.join(base + '-s' + i).then(r => { shards[i] = r; r.onPeers(() => {}, () => {}); }, () => {}).finally(() => joining.delete(i));
    }
  }
  let version = 0, sentN = 0, got = { v: -1, value: null };
  return {
    kind,
    peers: () => peers,
    me: () => peers.find(p => p.sameTab),
    setPresence: obj => main.presence(obj).catch(() => {}),
    // host: publish the whole town. Returns false if it is too big to send.
    publish(obj) {
      const chunks = pack(obj);
      if (chunks.length > MAX_CHUNKS) return false;
      need(chunks.length);
      if (chunks.some((_, i) => !shards[i])) return true;      // rooms still opening; try again next time
      version++; sentN = chunks.length;
      chunks.forEach((d, i) => shards[i].presence({ v: version, n: chunks.length, i, d }).catch(() => {}));
      return true;
    },
    stamp: () => ({ sn: sentN, sv: version }),                 // the host puts this in its own presence
    // everyone else: the newest complete town the given host has published, or null
    read(host) {
      const n = host.presence.sn, v = host.presence.sv;
      if (!(n > 0)) return null;
      need(n);
      if (v === got.v) return got.value;
      const parts = [];
      for (let i = 0; i < n; i++) {
        const p = shards[i] && shards[i].peers().find(p => p.peer === host.peer);
        if (!p || p.presence.v !== v || typeof p.presence.d !== 'string') return got.value;
        parts.push(p.presence.d);
      }
      try { got = { v, value: unpack(parts) }; } catch (e) { /* a torn read; wait for the next one */ }
      return got.value;
    },
    leave() { main.leave && main.leave().catch(() => {}); for (const s of shards) s && s.leave().catch(() => {}); }
  };
}
