import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack } from '../src/net.js';
import { createWorld, tick, slim, fat } from '../src/sim/sim.js';
import { ensurePlayer } from '../src/sim/actions.js';

test('a big, old town still fits in the side rooms and survives the trip', () => {
  const W = createWorld(1);
  for (let i = 0; i < 30; i++) ensurePlayer(W, 'player' + i, 'Kid ' + i);
  for (let i = 0; i < 24 * 220; i++) tick(W);
  // push the town to its limit: every home an apartment building, every apartment full
  while (W.hh.length < 240) W.hh.push(Object.assign({}, W.hh[W.hh.length % 100], { i: W.nid++ }));
  const chunks = pack(slim(W));
  assert.ok(chunks.length <= 14, 'needs ' + chunks.length + ' rooms');
  for (const c of chunks) {
    // what the platform measures: the JSON text of the whole presence object, in UTF-8 bytes
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 123456, n: chunks.length, i: 13, d: c })).length;
    assert.ok(bytes <= 4096, 'a chunk is ' + bytes + ' bytes');
  }
  const back = fat(unpack(chunks));
  assert.equal(back.hh.length, W.hh.length);
  assert.equal(back.firms.length, W.firms.length);
  assert.equal(back.firms[0].name, W.firms[0].name);
  assert.equal(back.news[0][1], W.news[0][1]);
  // and the copy keeps running as a world of its own (a new host takes over)
  for (let i = 0; i < 48; i++) tick(back);
  assert.ok(Number.isFinite(back.gov.cash));
  console.log('   town of ' + W.hh.length + ' families, ' + W.firms.length + ' businesses, 30 players: ' + chunks.length + ' chunks');
});
