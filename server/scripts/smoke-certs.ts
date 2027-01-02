/**
 * MGT-8 and MR-3 smoke: a listed public company gets MGT-8, MR-3 and the Reg 24A report on its calendar; the MGT-8 and
 * MR-3 packs suggest findings from the records; the answers print as the certificate / report.
 * Needs a running API and a fresh seed (see CLAUDE.md).
 */
const BASE = process.env.API ?? process.env.BASE ?? 'http://localhost:4000/api';
let cookie = '';
async function call(path: string, opts: { method?: string; body?: any; expect?: number } = {}) {
  const r = await fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'fetch', ...(cookie ? { cookie } : {}), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const data: any = await r.json().catch(() => ({}));
  if (opts.expect ? r.status !== opts.expect : !r.ok) throw new Error(`${opts.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('✓', m); };
const field = (p: any, key: string) => p.parts.flatMap((x: any) => x.fields).find((f: any) => f.key === key);
await call('/auth/login', { body: { workspace: 'demo', email: 'admin@demo.in', password: 'Demo@12345' } });

const co = await call('/clients', { body: { cin: 'L40100TN2010PLC071234', name: 'Godavari Power Limited', companyType: 'PUBLIC', smallCompany: false, incorporationDate: '2010-04-01', registeredOffice: 'Chennai', email: 'cs@godavari.in', paidUpCapital: 600000000, authorisedCapital: 1000000000, flags: { listed: true } }, expect: 201 });
for (const p of [
  { name: 'Anita Rao', designation: 'MANAGING_DIRECTOR', din: '01234567', appointedOn: '2010-04-01' },
  { name: 'B Iyer', designation: 'INDEPENDENT_DIRECTOR', din: '02345678', appointedOn: '2015-04-01' },
  { name: 'C Nair', designation: 'DIRECTOR', din: '03456789', appointedOn: '2015-04-01' },
  { name: 'E Shah', designation: 'CS', pan: 'ABCPS1234E', appointedOn: '2012-01-01' },
]) await call(`/clients/${co.id}/people`, { body: p, expect: 201 });
const obs = await call(`/obligations?clientId=${co.id}&bucket=all&fy=2025`);
const code = (c: string) => obs.find((o: any) => o.ruleCode === c);
ok(code('MGT8') && code('MR3') && code('SEBI_SCR'), 'listed company: MGT-8, MR-3 and the Reg 24A report on the calendar');
ok(code('MR3').dueDate === '2026-08-31' && code('SEBI_SCR').dueDate === '2026-05-30', 'MR-3 and Reg 24A due dates');

const p8 = await call(`/obligations/${code('MGT8').id}/form`);
ok(p8.form === 'MGT-8' && /listed company/.test(field(p8, 'applies').value), 'MGT-8 pack says why it applies');
ok(field(p8, 'mgt8.s188.status').value === 'Not applicable' && field(p8, 'mgt8.dividend.status').missing, 'findings suggested from records; judgment items left to the CS');
const answers: Record<string, string> = { 'cert.returnCorrect': 'Yes', 'pcs.name': 'Lakshmi Narayanan', 'pcs.category': 'FCS', 'pcs.membership': '5678', 'pcs.cop': '4321', 'pcs.udin': 'F005678G000123456', 'pcs.place': 'Chennai', 'pcs.date': '2026-11-10' };
for (const f of p8.parts.flatMap((x: any) => x.fields)) if (f.key.endsWith('.status') && !f.value) answers[f.key] = 'Not applicable';
for (const f of p8.parts.flatMap((x: any) => x.fields)) if (f.key.endsWith('.status') && f.value === 'Complied, with observations') answers[f.key.replace('.status', '.remark')] = 'See the records.';
const saved = await call(`/obligations/${code('MGT8').id}/form`, { method: 'PUT', body: { values: answers } });
ok(saved.progress.missing.length === 0, 'MGT-8 answered in full');
const c8 = await call(`/obligations/${code('MGT8').id}/certificate`);
ok(c8.form === 'Form No. MGT-8' && c8.items.length === 18 && c8.missing.length === 0 && c8.signature.cop === '4321', 'MGT-8 certificate text');

const p3 = await call(`/obligations/${code('MR3').id}/form`);
ok(field(p3, 'mr3.lodr.status') && /no CFO/.test(field(p3, 'mr3.board.records').value), 'MR-3 pack: SEBI regulations for a listed company, and the board check');
const c3 = await call(`/obligations/${code('MR3').id}/certificate`);
ok(c3.form === 'Form No. MR-3' && c3.annexure && c3.missing.length > 0, 'MR-3 report prints, listing what is still to answer');
await call(`/obligations/${code('SEBI_SCR').id}/certificate`, { expect: 404 }).catch(async () => call(`/obligations/${code('SEBI_SCR').id}/certificate`, { expect: 400 }));
ok(true, 'only MGT-8 and MR-3 print a certificate');
console.log('Certificates smoke passed');
