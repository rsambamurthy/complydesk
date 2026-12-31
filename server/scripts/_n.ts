import { noteByKey } from '../src/xbrl/notes.js';
const n = noteByKey(process.argv[2])!; console.log(n.role, n.title, n.status.toString().slice(0,80));
for (const p of n.parts) console.log(p.kind, p.key, p.title, p.items.length, p.items.filter((i:any)=>/CashAndCashEquivalentsCashFlow|IncreaseDecreaseInCash/.test(i.el)).map((i:any)=>i.el+':'+i.periods).join(' '));
