/**
 * AOC-4 XBRL instance document end to end: statements read onto the filing, XBRL details typed on the form pack,
 * report and XML. Needs the API running (EXTRACT_DRIVER=mock) and a fresh demo seed. Run: npx tsx scripts/smoke-xbrl.ts
 * Writes the XML to XBRL_OUT (default /tmp/smoke-aoc4-xbrl.xml) for scripts/xbrl-schema-check.py.
 */
import { writeFileSync } from 'node:fs';
const BASE = process.env.BASE ?? 'http://localhost:4000/api';
let cookie = '';
async function call(path: string, opts: { method?: string; body?: any; expect?: number; raw?: boolean } = {}) {
  const isForm = opts.body instanceof FormData;
  const r = await fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'fetch', ...(cookie ? { cookie } : {}), ...(opts.body && !isForm ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? (isForm ? opts.body : JSON.stringify(opts.body)) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  if (opts.raw) return { status: r.status, text: await r.text(), type: r.headers.get('content-type'), disposition: r.headers.get('content-disposition') } as any;
  const data: any = await r.json().catch(() => ({}));
  if (opts.expect ? r.status !== opts.expect : !r.ok) throw new Error(`${opts.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('✓', m); };
await call('/auth/login', { body: { workspace: 'demo', email: 'admin@demo.in', password: 'Demo@12345' } });

const [kaveri] = await call('/clients?q=Kaveri');
const detail = await call(`/clients/${kaveri.id}`);
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...detail.client, flags: { ...detail.client.flags, xbrl: true } } });
const xb = (await call(`/obligations?clientId=${kaveri.id}&bucket=all`)).find((o: any) => o.form === 'AOC-4 XBRL');
ok(xb, `AOC-4 XBRL filing (FY ${xb.fy})`);
const aoc = (await call(`/obligations?clientId=${kaveri.id}&bucket=all`)).find((o: any) => o.form === 'AOC-4');
const notXbrl = await call(`/obligations/${aoc.id}/xbrl`, { expect: 400 });
ok(notXbrl.error, 'only for AOC-4 XBRL filings');

// Statements onto the filing (the mock reader's figures), corrected and saved.
const fd = new FormData(); fd.append('docType', 'FIN_STATEMENTS'); fd.append('obligationId', xb.id);
fd.append('file', new Blob([Buffer.from('%PDF-1.4 statements')], { type: 'application/pdf' }), 'Kaveri FS.pdf');
const read = await call('/extract', { body: fd, expect: 201 });
await call(`/extract/${read.id}/apply`, { body: { obligationId: xb.id, figures: { ...read.values.figures, otherExpenses: { cy: 3600000, py: 3080000 } } } });

let r = await call(`/obligations/${xb.id}/xbrl`);
ok(r.fixes > 0 && r.issues.some((i: any) => /Split revenue/.test(i.text)) && r.issues.some((i: any) => /employees/.test(i.text)), `before the XBRL details: ${r.fixes} things to fix, e.g. revenue split, employees`);
ok(r.coverage.some((c: any) => c.status === 'todo'), 'coverage lists the required notes still empty');

// XBRL details typed on the form pack.
const values: Record<string, string> = {
  'xbrl.employees': '42', 'xbrl.boardMeetingDate': `${xb.fy + 1}-08-20`, 'xbrl.rounding': 'Thousands',
  'xbrl.revServices.cy': '9000000', 'xbrl.revServices.py': '8000000', 'xbrl.epsBasic.cy': '4.5', 'xbrl.epsBasic.py': '4', 'xbrl.csr.cy': '0', 'xbrl.csr.py': '0',
  'xbrl.sharesPyOpening': '', 'xbrl.auditorSigner': 'Ramesh Kumar', 'xbrl.auditorMembership': '212345', 'xbrl.auditorPan': 'AAAFR1234K', 'xbrl.auditorAddress': 'Chennai 600002',
  'xbrl.auditReportDate': `${xb.fy + 1}-08-20`, 'xbrl.adt1Srn': 'A12345678',
};
await call(`/obligations/${xb.id}/form`, { method: 'PUT', body: { values } });
// The audit firm's registration number lives on the auditor record (MCA's tool requires it for a firm).
const aud = detail.auditors.find((a: any) => a.current);
const { id: _audId, tenantId: _t, clientId: _c, createdAt: _ca, updatedAt: _ua, ...audRest } = aud;
await call(`/clients/auditors/${aud.id}`, { method: 'PATCH', body: { ...audRest, frn: '012345S' } });
r = await call(`/obligations/${xb.id}/xbrl`);
console.log('  remaining:', r.issues.map((i: any) => `${i.level}: ${i.text}`).join('\n             '));
ok(!r.issues.some((i: any) => /Split revenue|employees|earnings per share|Auditor:/.test(i.text)), 'details typed → those issues are gone');
ok(r.facts > 150, `${r.facts} facts`);

// Notes to accounts: list, the records fill share capital, a note typed and saved, the AI read (mock) proposed and applied.
let notes = await call(`/obligations/${xb.id}/xbrl/notes`);
ok(notes.notes.length > 40 && notes.notes.some((n: any) => n.key === '200100' && n.status === 'required'), `${notes.notes.length} notes; share capital required`);
const share = await call(`/obligations/${xb.id}/xbrl/notes/200100`);
ok(share.facts > 10 && (share.value.classes ?? []).length >= 1, `share capital filled from the register (${share.facts} values)`);
const acc = notes.notes.find((n: any) => n.role === '200800');
const accNote = await call(`/obligations/${xb.id}/xbrl/notes/${acc.key}`);
const fieldsPart = accNote.parts.find((p: any) => p.kind === 'fields');
const tb = fieldsPart.items.find((i: any) => /AccountingPolicies/.test(i.el) && i.type === 'text');
const saved = await call(`/obligations/${xb.id}/xbrl/notes/${acc.key}`, { method: 'PUT', body: { value: { [fieldsPart.key]: { [tb.el]: { CY: 'Prepared under the historical cost convention, on accrual basis, as per AS notified under section 133.' } } } } });
ok(saved.value[fieldsPart.key][tb.el].CY.startsWith('Prepared under'), 'accounting policies note saved');
const bad = await call(`/obligations/${xb.id}/xbrl/notes/300500`, { method: 'PUT', body: { value: { [ (await call(`/obligations/${xb.id}/xbrl/notes/300500`)).parts[0].key ]: { PaymentsToAuditor: { CY: 'lots' } } } }, expect: 400 });
ok(bad.details && Object.values(bad.details).includes('Enter a number'), 'a word in a number field is refused');
const nfd = new FormData(); nfd.append('file', new Blob([Buffer.from('%PDF-1.4 notes')], { type: 'application/pdf' }), 'Kaveri notes.pdf');
const nread = await call(`/obligations/${xb.id}/xbrl/notes/read`, { body: nfd });
ok(nread.kept > 0 && nread.notes.length > 0, `AI read proposed ${nread.kept} values in ${nread.notes.length} notes`);
const applied = await call(`/obligations/${xb.id}/xbrl/notes/apply`, { body: { keys: nread.keys } });
ok(applied.applied > 0, `${applied.applied} values applied`);
notes = await call(`/obligations/${xb.id}/xbrl/notes`);
const exp = notes.notes.find((n: any) => n.role === '300500');
ok(exp && exp.facts > 0, 'other expenses note now has the auditor’s fees and rent');
r = await call(`/obligations/${xb.id}/xbrl`);
ok(r.coverage.some((c: any) => c.status !== 'todo' && /200100/.test(c.section)), 'coverage counts the share capital note');

const x = await call(`/obligations/${xb.id}/xbrl.xml`, { raw: true });
ok(x.status === 200 && x.type.startsWith('application/xml') && /AOC-4_XBRL/.test(decodeURIComponent(x.disposition)), 'XML download');
ok(x.text.includes(`<xbrli:identifier scheme="http://www.mca.gov.in/CIN">${kaveri.cin}</xbrli:identifier>`) && x.text.includes('in-gaap:RevenueFromSaleOfServices'), 'the client’s CIN and figures are in it');
writeFileSync(process.env.XBRL_OUT ?? '/tmp/smoke-aoc4-xbrl.xml', x.text);

// Consolidated: a second instance document on the same AOC-4 XBRL filing (attachment 2), for a group company.
await call(`/obligations/${xb.id}/xbrl?doc=consolidated`, { expect: 400 });
const g0 = await call(`/clients/${kaveri.id}`);
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...g0.client, flags: { ...g0.client.flags, consolidated: true } } });
const packG = await call(`/obligations/${xb.id}/form`);
ok(packG.obligation.consolidated && packG.parts.some((p: any) => /consolidated/.test(p.title) && p.fields.some((f: any) => f.key === 'cfs.minorityInterest.cy')), 'form pack: consolidated statements and splits for a group company');
const fdc = new FormData(); fdc.append('docType', 'FIN_STATEMENTS'); fdc.append('obligationId', xb.id);
fdc.append('file', new Blob([Buffer.from('%PDF-1.4 consolidated statements')], { type: 'application/pdf' }), 'Kaveri CFS.pdf');
const readC = await call('/extract', { body: fdc, expect: 201 });
const gf = { ...readC.values.figures, otherExpenses: { cy: 3600000, py: 3080000 } };
await call(`/extract/${readC.id}/apply`, { body: { obligationId: xb.id, figures: gf, statements: 'consolidated' } });
const afterC = await call(`/obligations/${xb.id}/form`);
const val = (k: string) => afterC.parts.flatMap((p: any) => p.fields).find((f: any) => f.key === k)?.value;
ok(val('cfs.shareCapital.cy') && val('fs.shareCapital.cy'), 'consolidated figures saved beside the standalone ones');
await call(`/obligations/${xb.id}/form`, { method: 'PUT', body: { values: { 'xbrl.cfs.revServices.cy': '9000000', 'xbrl.cfs.revServices.py': '8000000', 'cfs.minorityInterest.cy': '0', 'cfs.minorityInterest.py': '0' } } });
const rc = await call(`/obligations/${xb.id}/xbrl?doc=consolidated`);
ok(rc.nature === 'consolidated' && rc.coverage.some((c: any) => c.section.includes('[202600]')) && !rc.coverage.some((c: any) => /Signatories/.test(c.section)), 'consolidated document: consolidated FS note, no signatories');
const nc = await call(`/obligations/${xb.id}/xbrl/notes?doc=consolidated`);
ok(nc.notes.some((n: any) => n.key === '202600') && !nc.notes.some((n: any) => n.key === '400400'), 'consolidated notes: no directors’ report');
const cn = await call(`/obligations/${xb.id}/xbrl/notes/202600?doc=consolidated`);
const cnField = cn.parts.find((p: any) => p.kind === 'fields');
const cnItem = cnField.items.find((i: any) => i.type === 'textBlock' || /Explanatory|TextBlock/.test(i.el));
await call(`/obligations/${xb.id}/xbrl/notes/202600?doc=consolidated`, { method: 'PUT', body: { value: { [cnField.key]: { [cnItem.el]: { CY: 'The consolidated statements include Kaveri Labs Private Limited (60%).' } } } } });
await call(`/obligations/${xb.id}/xbrl/notes/202600`, { expect: 404 });
const cx = await call(`/obligations/${xb.id}/xbrl.xml?doc=consolidated`, { raw: true });
ok(cx.text.includes('>Consolidated<') && cx.text.includes(':MinorityInterest') && cx.text.includes('Kaveri Labs'), 'consolidated XML: nature, minority interest, the consolidated note');
writeFileSync(process.env.XBRL_OUT_CFS ?? '/tmp/smoke-aoc4-xbrl-cfs.xml', cx.text);
const sx = await call(`/obligations/${xb.id}/xbrl.xml`, { raw: true });
ok(sx.text.includes('>Standalone<') && !sx.text.includes('Kaveri Labs'), 'standalone XML unchanged');

// A group company not filing in XBRL: AOC-4 CFS on the calendar.
const others = (await call('/clients')).filter((c: any) => c.id !== kaveri.id && c.companyType === 'PRIVATE');
const other = others[0];
const od = await call(`/clients/${other.id}`);
await call(`/clients/${other.id}`, { method: 'PATCH', body: { ...od.client, flags: { ...od.client.flags, xbrl: false, consolidated: true } } });
const cfsOb = (await call(`/obligations?clientId=${other.id}&bucket=all`)).find((o: any) => o.form === 'AOC-4 CFS');
ok(cfsOb, `AOC-4 CFS for a group company not in XBRL (${other.name})`);
const cfsPack = await call(`/obligations/${cfsOb.id}/form`);
ok(cfsPack.parts.some((p: any) => p.fields.some((f: any) => f.key === 'cfs.pat.cy')) && !cfsPack.parts.some((p: any) => p.fields.some((f: any) => f.key === 'fs.pat.cy')), 'AOC-4 CFS form pack: consolidated statements only');
await call(`/clients/${other.id}`, { method: 'PATCH', body: { ...od.client } });

// Ind AS: the client's flag switches the filing to the Ind AS taxonomy 2017 — statements become notes.
const now = await call(`/clients/${kaveri.id}`);
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...now.client, flags: { ...now.client.flags, xbrl: true, indAs: true } } });
const ia = await call(`/obligations/${xb.id}/xbrl`);
ok(/Ind AS/.test(ia.taxonomy) && ia.coverage[0].section.startsWith('[700300]'), `Ind AS taxonomy in use (${ia.taxonomy})`);
const iaNotes = await call(`/obligations/${xb.id}/xbrl/notes`);
ok(iaNotes.notes.some((n: any) => n.key === '110000') && !iaNotes.notes.some((n: any) => n.key === '200100'), 'Ind AS notes: the balance sheet is a note');
const bsNote = await call(`/obligations/${xb.id}/xbrl/notes/110000`);
ok(bsNote.defaults && JSON.stringify(bsNote.defaults).includes('EquityShareCapital'), 'balance sheet note filled from the statements read');
const iaXml = await call(`/obligations/${xb.id}/xbrl.xml`, { raw: true });
ok(iaXml.text.includes('Taxonomy/Ind/in-ci-ent-2017-03-31.xsd') && iaXml.text.includes('<ind-as:EquityShareCapital'), 'Ind AS XML: schema and equity share capital');
writeFileSync(process.env.XBRL_OUT_INDAS ?? '/tmp/smoke-aoc4-xbrl-indas.xml', iaXml.text);

// First-time Ind AS adoption (rule 16): the opening balance sheet, at the start of last year.
const iaPack = await call(`/obligations/${xb.id}/form`);
const pyVals = Object.fromEntries(iaPack.parts.flatMap((p: any) => p.fields).filter((f: any) => /^fs\.\w+\.py$/.test(f.key) && f.value !== null && f.value !== '').map((f: any) => [f.key, f.value]));
ok(iaPack.parts.some((p: any) => p.fields.some((f: any) => f.key === 'fs.totalAssets.py0')), 'Ind AS form pack: opening balance sheet column');
const openingVals = Object.fromEntries(Object.entries(pyVals).filter(([k]) => iaPack.parts.flatMap((p: any) => p.fields).some((f: any) => f.key === k.replace(/\.py$/, '.py0'))).map(([k, v]) => [k.replace(/\.py$/, '.py0'), String(v).replace(/,/g, '')]));
await call(`/obligations/${xb.id}/form`, { method: 'PUT', body: { values: openingVals } });
const fta = await call(`/obligations/${xb.id}/xbrl/notes/610900`);
const ftaPart = fta.parts.find((p: any) => p.kind === 'fields');
await call(`/obligations/${xb.id}/xbrl/notes/610900`, { method: 'PUT', body: { value: { [ftaPart.key]: {
  WhetherCompanyHasAdoptedIndAsFirstTime: { CY: 'true' },
  // The reconciliation from Indian GAAP (MCA requires the nine items for the current year).
  EquityAsPerIndianGaap: { CY: '1650000', PY: '1500000' }, IndAsAdjustmentForEquity: { CY: '0' }, EquityAsPerIndAs: { CY: '1650000' },
  ComprehensiveIncomeAsPerIndianGaap: { CY: '200000' }, IndAsAdjustmentForComprehensiveIncome: { CY: '0' }, ComprehensiveIncomeAsPerIndAs: { CY: '200000' },
  ProfitLossForThePeriodAsPerIndianGaap: { CY: '200000' }, IndAsAdjustmentForProfitLossForThePeriod: { CY: '0' }, ProfitLossForThePeriodAsPerIndAs: { CY: '200000' },
} } } });
const bs2 = await call(`/obligations/${xb.id}/xbrl/notes/110000`);
ok(bs2.openingBalanceSheet === true, 'first-time adopter: the balance sheet note shows the opening column');
const iaRep = await call(`/obligations/${xb.id}/xbrl`);
ok(!iaRep.issues.some((i: any) => /rule 16|Indian GAAP/.test(i.text)), 'rule 16 met: opening figures for every balance sheet figure');
const ftaXml = await call(`/obligations/${xb.id}/xbrl.xml`, { raw: true });
ok(ftaXml.text.includes(`<xbrli:instant>${xb.fy - 1}-03-31</xbrli:instant>`) && ftaXml.text.includes('EquityAsPerIndianGaap'), 'Ind AS XML: opening balance sheet context and equity as per Indian GAAP');
writeFileSync(process.env.XBRL_OUT_INDAS_FTA ?? '/tmp/smoke-aoc4-xbrl-indas-fta.xml', ftaXml.text);
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...now.client, flags: { ...now.client.flags, indAs: false } } });
console.log('\nAOC-4 XBRL smoke passed');
