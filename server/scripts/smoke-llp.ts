/**
 * LLP filings smoke: an LLP client with partners and their contribution → Form 11 pack totals and certification;
 * a trial balance fills Form 8's Part B heads (checked against Form 11's contribution); a partner change is Form 4.
 * Needs a running API and a fresh seed (see CLAUDE.md).
 */
import ExcelJS from 'exceljs';
const BASE = process.env.API ?? process.env.BASE ?? 'http://localhost:4000/api';
let cookie = '';
async function call(path: string, opts: { method?: string; body?: any; expect?: number } = {}) {
  const r = await fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'fetch', ...(cookie ? { cookie } : {}), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const data: any = await r.json().catch(() => ({}));
  if (opts.expect ? r.status !== opts.expect : !r.ok) throw new Error(`${opts.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
async function upload(path: string, buf: Buffer, name: string, type: string) {
  const fd = new FormData(); fd.append('file', new Blob([buf], { type }), name);
  const r = await fetch(BASE + path, { method: 'POST', body: fd, headers: { cookie, 'X-Requested-With': 'fetch' } });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`POST ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('✓', m); };
const field = (p: any, key: string) => p.parts.flatMap((x: any) => x.fields).find((f: any) => f.key === key);
await call('/auth/login', { body: { workspace: 'demo', email: 'admin@demo.in', password: 'Demo@12345' } });

const llp = await call('/clients', { body: { cin: 'AAC-4321', name: 'Nila Advisors LLP', companyType: 'LLP', smallCompany: false, incorporationDate: '2019-04-01', registeredOffice: 'Chennai', email: 'dp@nila.in', flags: {} }, expect: 201 });
await call(`/clients/${llp.id}/people`, { body: { name: 'Meena Krishnan', designation: 'DESIGNATED_PARTNER', appointedOn: '2019-04-01' }, expect: 400 });
ok(true, 'a designated partner needs a DIN');
await call(`/clients/${llp.id}/people`, { body: { name: 'Meena Krishnan', designation: 'DESIGNATED_PARTNER', din: '07123456', appointedOn: '2019-04-01', contributionAgreed: 1500000, contributionReceived: 1500000 }, expect: 201 });
await call(`/clients/${llp.id}/people`, { body: { name: 'Ravi Shankar', designation: 'DESIGNATED_PARTNER', din: '07234567', appointedOn: '2019-04-01', contributionAgreed: 1500000, contributionReceived: 1300000 }, expect: 201 });
const bc = await call(`/clients/${llp.id}/people`, { body: { name: 'Kaveri Holdings Private Limited', designation: 'PARTNER', bodyCorporate: true, appointedOn: '2025-08-01', contributionAgreed: 500000, contributionReceived: 500000 }, expect: 201 });
ok(bc.bodyCorporate === true && bc.contributionAgreed === '500000', 'partners with their contribution');

const obs = await call(`/obligations?clientId=${llp.id}&bucket=all`);
const f11 = obs.find((o: any) => o.ruleCode === 'LLP11' && o.fy === 2025);
const f8 = obs.find((o: any) => o.ruleCode === 'LLP8' && o.fy === 2025);
ok(f11 && f8, 'Form 11 and Form 8 for FY 2025-26');

await call(`/obligations/${f11.id}/form`, { method: 'PUT', body: { values: { turnover: '9000000' } } });
const p11 = await call(`/obligations/${f11.id}/form`);
ok(field(p11, 'totalObligation').value === '35,00,000' && field(p11, 'totalReceived').value === '33,00,000', 'Form 11 totals from the partners');
ok(field(p11, 'totalPartners').value === '3' && field(p11, 'pBody').value === '1', 'Form 11 partner counts');
ok(/^Designated partner/.test(field(p11, 'certifiedBy').value), 'Form 11 certified by a designated partner (below ₹50 lakh / ₹5 crore)');

// Form 8 from a trial balance
const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Trial Balance');
const rows: (string | number | null)[][] = [
  ['Nila Advisors LLP'], ['Trial Balance'], ['Particulars', 'Debit', 'Credit'],
  ['Capital Account', null, 3300000], ['Meena Krishnan Capital A/c', null, 1500000], ['Ravi Shankar Capital A/c', null, 1300000], ['Kaveri Holdings Capital A/c', null, 500000],
  ['Fixed Assets', 900000, null], ['Computers', 900000, null],
  ['Accumulated depreciation', null, 200000],
  ['Sundry Debtors', 1500000, null], ['Clients receivable', 1500000, null],
  ['Bank Accounts', 3100000, null], ['HDFC Bank', 3100000, null],
  ['Sundry Creditors', null, 300000], ['Vendors', null, 300000],
  ['Sales Accounts', null, 5000000], ['Consultancy income', null, 5000000],
  ['Indirect Expenses', 3300000, null], ['Salaries', 2400000, null], ['Office rent', 600000, null], ['Depreciation', 100000, null], ['Audit fee', 50000, null], ['Electricity charges', 150000, null],
];
rows.forEach((r) => ws.addRow(r));
const buf = Buffer.from(await wb.xlsx.writeBuffer());
const t = await upload(`/obligations/${f8.id}/tb?year=cy`, buf, 'Nila TB.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
ok(t.targets.some((x: any) => x.key === 'accDepreciation') && !t.targets.some((x: any) => x.key === 'shareCapital'), 'Form 8 trial balance offers the Part B heads');
const heads = Object.fromEntries(t.years[0].ledgers.map((l: any) => [l.name, l.line]));
ok(heads['Meena Krishnan Capital A/c'] === 'contribution' && heads['Audit fee'] === 'auditFee' && heads['Electricity charges'] === 'power', 'ledgers suggested to Form 8 heads');
await call(`/obligations/${f8.id}/tb/map`, { method: 'PUT', body: { map: { Vendors: 'shareCapital' } }, expect: 400 });
ok(true, 'a Schedule III line is refused on Form 8');
ok(t.checks.some((c: any) => /Form 11/.test(c.text)) === false, 'contribution matches Form 11 (₹33 lakh)');
const ap = await call(`/obligations/${f8.id}/tb/apply`, { body: {} });
ok(ap.applied.includes('cy') && !ap.checks.some((c: any) => c.level === 'fix'), 'trial balance used as Part B with no fixes');
const p8 = await call(`/obligations/${f8.id}/form`);
ok(field(p8, 'llp.contribution.cy').value === '3300000' && field(p8, 'llp.pat.cy').value === '1700000' && field(p8, 'llp.totalAssets.cy').value === field(p8, 'llp.totalLiab.cy').value, 'Part B filled and balanced');
ok(field(p8, 'turnoverDecl').value === 'exceeds 40 lakh rupees' && /^Auditor/.test(field(p8, 'certifiedBy').value), 'Form 8 declarations and auditor certification');

// Partner change → Form 4
const ev = await call(`/clients/${llp.id}/events`, { body: { ruleCode: 'LLP4', eventDate: '2025-08-01', label: 'Kaveri Holdings admitted as partner', personId: bc.id }, expect: 201 });
const p4 = await call(`/obligations/${ev.id}/form`);
ok(field(p4, 'kind').value === 'Body corporate' && field(p4, 'purpose').value === 'Appointment / admission' && field(p4, 'obligation').value === '5,00,000', 'Form 4 pack for the admitted body corporate partner');
console.log('LLP smoke passed');
