/**
 * Cost audit smoke: a client under cost audit gets CRA-2 and CRA-4 on the calendar; the form packs carry the cost
 * auditor (client profile, reused) and the year's details; AOC-4 XBRL answers the cost records questions from the flags.
 * Needs a running API and a fresh seed (see CLAUDE.md).
 */
const BASE = process.env.API ?? 'http://localhost:4000/api';
let cookie = '';
async function call(path: string, opts: { method?: string; body?: any; expect?: number } = {}) {
  const r = await fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'fetch', ...(cookie ? { cookie } : {}), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const data: any = await r.json().catch(() => ({}));
  if (opts.expect ? r.status !== opts.expect : !r.ok) throw new Error(`${opts.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('✓', m); };
await call('/auth/login', { body: { workspace: 'demo', email: 'admin@demo.in', password: 'Demo@12345' } });

const [kaveri] = await call('/clients?q=Kaveri');
const d = await call(`/clients/${kaveri.id}`);
const list0 = await call(`/obligations?clientId=${kaveri.id}&bucket=all`);
ok(!list0.some((o: any) => o.form === 'CRA-2'), 'no cost audit filings before the flag');
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...d.client, flags: { ...d.client.flags, costRecords: true, costAudit: true, xbrl: true } } });
const list = await call(`/obligations?clientId=${kaveri.id}&bucket=all`);
const cra2 = list.find((o: any) => o.form === 'CRA-2'); const cra4 = list.find((o: any) => o.form === 'CRA-4');
ok(cra2 && cra2.dueDate.endsWith('-09-27'), `CRA-2 due ${cra2?.dueDate}`);
ok(cra4 && cra4.dueDate.endsWith('-10-27'), `CRA-4 due ${cra4?.dueDate}`);

await call(`/obligations/${cra2.id}/form`, { method: 'PUT', body: { values: { 'cost.firmName': 'Iyer & Associates, Cost Accountants', 'cost.membership': '45678', 'cost.partner': 'Ravi Iyer', 'cost.products': 'Software services — 9983', craBoardDate: `${cra2.fy}-07-20`, craRemuneration: '150000' } } });
const p4 = await call(`/obligations/${cra4.id}/form`);
const field = (p: any, k: string) => p.parts.flatMap((x: any) => x.fields).find((f: any) => f.key === k);
ok(field(p4, 'cost.firmName')?.value === 'Iyer & Associates, Cost Accountants', 'CRA-4 reuses the cost auditor from the client profile');
ok(field(p4, 'craReceivedOn') && p4.attachments.some((a: any) => /XBRL instance document/.test(a.name)), 'CRA-4 form pack: report dates and the XBRL attachment');

const xb = list.find((o: any) => o.form === 'AOC-4 XBRL');
const notes = await call(`/obligations/${xb.id}/xbrl/notes`);
const withCost = notes.notes.find((n: any) => n.key === '400200' || n.key === '300500' || n.key === '200700');
ok(withCost, 'AOC-4 XBRL notes listed');
const xml = await (await fetch(`${BASE}/obligations/${xb.id}/xbrl.xml`, { headers: { cookie, 'X-Requested-With': 'fetch' } })).text();
ok(/WhetherMaintenanceOfCostRecordsByCompanyHasBeenMandatedUnderCompaniesCostRecordsAndAuditRules2014[^>]*>true</.test(xml) && xml.includes('Software services'), 'AOC-4 XBRL: cost records and cost audit answered Yes, with the products');
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...d.client } });
console.log('\nCost audit smoke passed');
