import { pack } from '../src/xbrl/pack.js';
const arcs = pack().CALC['CashFlowStatementIndirect'];
const kids = new Map<string, [string, number][]>(); for (const [p, c, w] of arcs) kids.set(p, [...(kids.get(p) ?? []), [c, w]]);
const roots = [...kids.keys()].filter((p) => !arcs.some(([, c]) => c === p));
const show = (el: string, d: number, w = 1) => { console.log('  '.repeat(d) + (w < 0 ? '- ' : '') + el); if (d < 4) for (const [c, x] of kids.get(el) ?? []) show(c, d + 1, x); };
roots.forEach((r) => show(r, 0));
