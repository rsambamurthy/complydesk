import { pack } from '../src/xbrl/pack.js';
const want = process.argv.slice(2);
const parents = new Set<string>(); for (const a of Object.values(pack().CALC)) for (const [p] of a) parents.add(p);
for (const w of want) for (const [role, arcs] of Object.entries(pack().CALC)) { const ks = arcs.filter(([p]) => p === w); if (ks.length) console.log(w, role, ks.map(([,c,wt]) => (parents.has(c) ? '*' : '') + c + (wt < 0 ? '(-)' : '')).join(' ')); }
