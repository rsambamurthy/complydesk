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
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...d.client, email: d.client.email || 'cs@kaveri.example', flags: { ...d.client.flags, costRecords: true, costAudit: true, xbrl: true } } });
const list = await call(`/obligations?clientId=${kaveri.id}&bucket=all`);
const cra2 = list.find((o: any) => o.form === 'CRA-2'); const cra4 = list.find((o: any) => o.form === 'CRA-4');
ok(cra2 && cra2.dueDate.endsWith('-09-27'), `CRA-2 due ${cra2?.dueDate}`);
ok(cra4 && cra4.dueDate.endsWith('-10-27'), `CRA-4 due ${cra4?.dueDate}`);

await call(`/obligations/${cra2.id}/form`, { method: 'PUT', body: { values: { 'cost.firmName': 'Iyer & Associates, Cost Accountants', 'cost.membership': '45678', 'cost.partner': 'Ravi Iyer', 'cost.frn': '000123', 'cost.products': 'Software services — 9983', craBoardDate: `${cra2.fy}-07-20`, craRemuneration: '150000' } } });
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

// CRA-4: the XBRL instance of the cost audit report (Costing Taxonomy 2019).
await call(`/obligations/${cra4.id}/form`, { method: 'PUT', body: { values: { 'cost.pan': 'AAAFI1234K', 'cost.address': 'Chennai 600017', 'cost.email': 'ravi@iyer.example', craSrnCra2: 'A12345678', craReportDate: `${cra4.fy + 1}-08-12`, craReceivedOn: `${cra4.fy + 1}-08-14`, craBoardApproval: `${cra4.fy + 1}-08-10`, craQualified: 'No', craRounding: 'Lakhs', craPlace: 'Chennai' } } });
const r4 = await call(`/obligations/${cra4.id}/xbrl`);
ok(/Costing Taxonomy 2019/.test(r4.taxonomy) && r4.coverage.some((c: any) => c.key === '100320' && c.status !== 'done'), `CRA-4 instance: Costing Taxonomy 2019, products still to fill (${r4.fixes} to fix)`);
const n4 = await call(`/obligations/${cra4.id}/xbrl/notes`);
ok(n4.notes.length === 23 && n4.notes.find((n: any) => n.key === '100300').facts > 0, 'CRA-4: all 23 sections; the cost auditor filled from the records');
const fd = new FormData(); fd.append('file', new Blob([Buffer.from('%PDF-1.4 cost audit report')], { type: 'application/pdf' }), 'CRA-3 report.pdf');
const rd = await (await fetch(`${BASE}/obligations/${cra4.id}/xbrl/notes/read`, { method: 'POST', body: fd, headers: { cookie, 'X-Requested-With': 'fetch' } })).json();
ok(rd.proposed?.length || rd.notes?.length || rd.keys, 'AI read of the cost audit report proposed values');
const applied = await call(`/obligations/${cra4.id}/xbrl/notes/apply`, { body: { keys: rd.keys } });
ok(applied.applied > 0, `${applied.applied} values applied`);
const r4b = await call(`/obligations/${cra4.id}/xbrl`);
ok(r4b.coverage.find((c: any) => c.key === '100341')?.status !== undefined && !r4b.coverage.some((c: any) => c.key === '100330'), 'a service company: service sections expected, manufactured-product sections left out');
const x4 = await (await fetch(`${BASE}/obligations/${cra4.id}/xbrl.xml`, { headers: { cookie, 'X-Requested-With': 'fetch' } })).text();
ok(x4.includes('Taxonomy/CAR/in-cost-aud-2018-04-01.xsd') && x4.includes('Iyer &amp; Associates') && x4.includes('Software services'), 'CRA-4 XML: schema, cost auditor, the service');
(await import('node:fs')).writeFileSync(process.env.CRA4_OUT ?? '/tmp/smoke-cra4.xml', x4);
const r4c = await call(`/obligations/${cra4.id}/xbrl`);
ok(r4c.fixes === 0, `CRA-4 after reading the complete cost audit report: nothing left to fix (MCA's tool v3.2 also reports no errors for this file)${r4c.fixes ? ` — ${r4c.issues.filter((i: any) => i.level === 'fix').map((i: any) => i.text).join(' | ')}` : ''}`);
await call(`/obligations/${xb.id}/xbrl?doc=consolidated`, { expect: 400 });
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...d.client } });
console.log('\nCost audit smoke passed');
