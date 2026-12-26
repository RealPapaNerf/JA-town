// Run the economy headless and print a daily report. Usage: node tools/run-sim.mjs [days] [seed]
import { createWorld, tick, moneyInTown, marketPrice, qol, vacancies } from '../src/sim/sim.js';
import { GOODS, TYPES } from '../src/sim/data.js';
const days = +process.argv[2] || 30, seed = +process.argv[3] || 1, every = +process.argv[4] || 5;
const W = createWorld(seed);
const base = moneyInTown(W) - W.out;
for (let d = 0; d < days; d++) {
  while (true) { tick(W); if (W.t % 24 === 0) break; }
  if ((d + 1) % every && d !== days - 1) continue;
  const L = W.last;
  console.log(`\n== Day ${d + 1}: ${W.hh.length} families, ${W.homes.length} homes (${vacancies(W)} free), QoL ${(qol(W) * 100).toFixed(0)}, CPI ${W.hist.cpi.at(-1)}, town $${W.gov.cash.toFixed(0)}, local jobs ${W.hist.jobs.at(-1)}%, wage ${W.hist.wage.at(-1)}`);
  console.log(`   spending ${L.cons.toFixed(0)}  imports ${L.imp.toFixed(0)}  exports ${L.exp.toFixed(0)}  hh cash avg ${(W.hh.reduce((s, h) => s + h.cash, 0) / W.hh.length).toFixed(0)}  drift ${(moneyInTown(W) - W.out - base).toExponential(1)}`);
  for (const f of W.firms) {
    const y = f.y, outs = Object.keys(f.p).map(g => `${g} $${f.p[g].toFixed(2)} sold ${((y.sold || {})[g] || 0).toFixed(0)} inv ${(f.inv[g] || 0).toFixed(0)}${(y.unmet || {})[g] ? ' unmet ' + y.unmet[g] : ''}`).join(' | ');
    console.log(`   ${f.name.padEnd(24)} $${f.cash.toFixed(0).padStart(5)} profit ${(y.profit || 0).toFixed(0).padStart(4)} ema ${f.ema.toFixed(0).padStart(4)} hrs ${y.hrs.toFixed(1)}/${y.want.toFixed(1)} w${f.wage} exp ${y.expq}  ${outs}`);
  }
}
console.log('\nnews:'); for (const n of W.news) console.log(`  d${n[0]} [${n[2]}] ${n[1]}`);
console.log('\nbase prices:', Object.entries(GOODS).map(([k, g]) => `${k} ${g.base}`).join(', '));
