/**
 * Excel / Word import smoke: a trial balance (Tally-style Excel) fills an AOC-4 XBRL filing's statements through the
 * ledger mapping (kept for the client); the XBRL workbook downloads prefilled and uploads back (checked, all or nothing);
 * the AI readers take Excel and Word files. Needs a running API and a fresh seed (see CLAUDE.md).
 */
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
const BASE = process.env.API ?? 'http://localhost:4000/api';
let cookie = '';
async function call(path: string, opts: { method?: string; body?: any; expect?: number } = {}) {
  const r = await fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'fetch', ...(cookie ? { cookie } : {}), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const data: any = await r.json().catch(() => ({}));
  if (opts.expect ? r.status !== opts.expect : !r.ok) throw new Error(`${opts.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
async function upload(path: string, buf: Buffer, name: string, type: string, expect?: number) {
  const fd = new FormData(); fd.append('file', new Blob([buf], { type }), name);
  const r = await fetch(BASE + path, { method: 'POST', body: fd, headers: { cookie, 'X-Requested-With': 'fetch' } });
  const data: any = await r.json().catch(() => ({}));
  if (expect ? r.status !== expect : !r.ok) throw new Error(`POST ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('✓', m); };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
await call('/auth/login', { body: { workspace: 'demo', email: 'admin@demo.in', password: 'Demo@12345' } });

const [kaveri] = await call('/clients?q=Kaveri');
const d = await call(`/clients/${kaveri.id}`);
await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...d.client, flags: { ...d.client.flags, xbrl: true } } });
const list = await call(`/obligations?clientId=${kaveri.id}&bucket=all`);
const xb = list.find((o: any) => o.form === 'AOC-4 XBRL');
ok(xb, 'AOC-4 XBRL filing');

// ------------------------------------------------------------------------------------------------ trial balance
const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Trial Balance');
const rows: (string | number | null)[][] = [
  ['Kaveri Textiles Pvt Ltd'], ['Trial Balance'], ['Particulars', 'Closing Balance', null], [null, 'Debit', 'Credit'],
  ['Capital Account', null, 500000], ['Equity Share Capital', null, 500000],
  ['Reserves & Surplus', null, 975000], ['Profit & Loss A/c', null, 975000],
  ['Loans (Liability)', null, 300000], ['HDFC Term Loan', null, 300000],
  ['Current Liabilities', null, 1000000], ['Sundry Creditors', null, 600000], ['Duties & Taxes', null, 250000], ['GST Payable', null, 250000], ['Provisions', null, 150000],
  ['Fixed Assets', 800000, null], ['Looms', 800000, null],
  ['Current Assets', 2200000, null], ['Sundry Debtors', 1100000, null], ['Bank Accounts', 700000, null], ['SBI Current A/c', 700000, null], ['Loans & Advances (Asset)', 400000, null],
  ['Sales Accounts', null, 9000000], ['Fabric Sales', null, 9000000], ['Indirect Incomes', null, 100000], ['Interest on FD', null, 100000],
  ['Indirect Expenses', 8875000, null], ['Wages', 5000000, null], ['Interest on Term Loan', 50000, null], ['Depreciation', 150000, null], ['Mystery adjustment', 3600000, null], ['Income Tax Expense', 75000, null],
  ['Grand Total', 11875000, 11875000],
];
rows.forEach((r) => ws.addRow(r));
const tbBuf = Buffer.from(await wb.xlsx.writeBuffer());
const t1 = await upload(`/obligations/${xb.id}/tb?year=cy`, tbBuf, 'Kaveri TB FY.xlsx', XLSX);
const y = t1.years.find((x: any) => x.year === 'cy');
ok(y.ledgers.length === 17 && Math.abs(y.difference) < 1, `trial balance read: ${y.ledgers.length} ledgers, balances (${t1.read.headings} group headings)`);
const mystery = y.ledgers.find((l: any) => l.name === 'Mystery adjustment');
ok(mystery.line === 'otherExpenses' || mystery.line === null, `unknown ledger suggested from its group: ${mystery.line}`);
await call(`/obligations/${xb.id}/tb/map`, { method: 'PUT', body: { map: { 'Mystery adjustment': 'otherExpenses' } } });
await call(`/obligations/${xb.id}/tb/map`, { method: 'PUT', body: { map: { Wages: 'notALine' } }, expect: 400 });
const t2 = await call(`/obligations/${xb.id}/tb`);
const line = (k: string) => t2.lines.find((l: any) => l.key === k);
ok(line('pat').cy === 225000 && line('reserves').cy === 1200000 && line('totalAssets').cy === 3000000 && line('totalEqLiab').cy === 3000000, 'figures: profit ₹2,25,000 closed into reserves; balance sheet ₹30,00,000 both sides');
ok(!t2.checks.some((c: any) => c.level === 'fix'), 'no fixes in the statements from the trial balance');
// Note items (AOC-4 XBRL): suggested from the ledger names on the note lines, kept per client like the lines.
const led = (v: any, n: string) => v.years[0].ledgers.find((l: any) => l.name === n);
ok(t2.noteItems?.employee?.some((i: any) => i.key === 'salaries'), 'note items offered for the XBRL break-ups');
ok(led(t2, 'Wages').noteItem === 'salaries' && led(t2, 'Interest on FD').noteItem === 'interestFd' && led(t2, 'Interest on Term Loan').noteItem === 'interestTermLoanBank', 'note items suggested: wages, FD interest, term loan interest');
await call(`/obligations/${xb.id}/tb/map`, { method: 'PUT', body: { notes: { Wages: 'rent' } }, expect: 400 });
const t3 = await call(`/obligations/${xb.id}/tb/map`, { method: 'PUT', body: { notes: { 'Mystery adjustment': 'legal' } } });
ok(led(t3, 'Mystery adjustment').noteItem === 'legal' && led(t3, 'Mystery adjustment').noteSaved, 'note item chosen and kept for the client');
const ap = await call(`/obligations/${xb.id}/tb/apply`, { body: {} });
ok(ap.applied.includes('cy'), 'used as the financial statements');
ok(ap.notes && ['employee', 'finance', 'otherExpenses', 'otherIncome'].every((l) => ap.notes.lines.includes(l)) && ap.notes.written === 4, `notes' break-ups from the ledgers: ${ap.notes?.written} values on ${ap.notes?.lines.length} lines`);
const pack = await call(`/obligations/${xb.id}/form`);
const fsv = (k: string) => pack.parts.flatMap((p: any) => p.fields).find((f: any) => f.key === k)?.value;
ok(fsv('fs.revenue.cy') === '9000000' && fsv('fs.reserves.cy') === '1200000', 'AOC-4 form pack carries the figures');
await upload(`/obligations/${xb.id}/tb?year=cy`, Buffer.from('not a spreadsheet'), 'tb.xls', 'application/vnd.ms-excel', 400);

// ------------------------------------------------------------------------------------------------ XBRL workbook
const dl = await fetch(`${BASE}/obligations/${xb.id}/xbrl/workbook.xlsx`, { headers: { cookie, 'X-Requested-With': 'fetch' } });
ok(dl.ok && dl.headers.get('content-type')?.includes('spreadsheetml'), 'workbook downloads');
const wbBuf = Buffer.from(await dl.arrayBuffer());
const book = new ExcelJS.Workbook(); await book.xlsx.load(wbBuf as any);
const st = book.worksheets.find((s) => String(s.getCell(1, 1).value).startsWith('#statements'))!;
ok(st && book.worksheets.filter((s) => String(s.getCell(1, 1).value ?? '').startsWith('#note:')).length > 20, 'workbook: statements sheet and a sheet per note');
// Fill a text field on the first note with a plain fields part, and break a number on the statements.
let filled = '';
for (const s of book.worksheets) {
  if (!String(s.getCell(1, 1).value ?? '').startsWith('#note:') || filled) continue;
  let codes: string[] = [];
  s.eachRow((r) => {
    const a = String(r.getCell(1).value ?? '');
    if (a === '#cols') { codes = []; r.eachCell({ includeEmpty: true }, (c, col) => { codes[col] = String(c.value ?? ''); }); return; }
    if (filled || !a.startsWith('el:') || !/^el:(NameOfCompany|DescriptionOf|Details)/.test(a)) return;
    const col = codes.indexOf('p:CY');
    if (col > 0 && !r.getCell(col).value && !r.getCell(col).dataValidation?.type && r.getCell(col).fill === undefined) { r.getCell(col).value = 'Typed in Excel'; filled = `${s.name}:${a}`; }
  });
}
ok(filled, `typed a value in the workbook (${filled})`);
const revRow = (() => { let n = 0; st.eachRow((r, rn) => { if (r.getCell(1).value === 'line:revenue') n = rn; }); return n; })();
st.getRow(revRow).getCell(3).value = 'nine million';
const bad = await upload(`/obligations/${xb.id}/xbrl/workbook`, Buffer.from(await book.xlsx.writeBuffer()), 'filled.xlsx', XLSX, 400);
ok(/cell.* to fix/.test(bad.error) && Object.keys(bad.details ?? {}).some((k) => k.includes('!C')), `bad cell reported by address: ${Object.keys(bad.details)[0]}`);
st.getRow(revRow).getCell(3).value = 9100000;
const good = await upload(`/obligations/${xb.id}/xbrl/workbook`, Buffer.from(await book.xlsx.writeBuffer()), 'filled.xlsx', XLSX);
ok(good.statements >= 1 && good.notes.length > 20, `workbook uploaded: ${good.values} values in ${good.notes.length} notes, ${good.statements} statement figure changed`);
const pack2 = await call(`/obligations/${xb.id}/form`);
ok(pack2.parts.flatMap((p: any) => p.fields).find((f: any) => f.key === 'fs.revenue.cy')?.value === '9100000', 'statement figure changed from the workbook');
const xml = await (await fetch(`${BASE}/obligations/${xb.id}/xbrl.xml`, { headers: { cookie, 'X-Requested-With': 'fetch' } })).text();
ok(xml.includes('Typed in Excel'), 'the typed value reaches the XBRL file');
// A workbook from another filing is refused.
const other = list.find((o: any) => o.id !== xb.id && /AOC-4/.test(o.form)) ?? null;
if (other) {
  const meta = book.getWorksheet('_meta')!; meta.eachRow((r) => { if (r.getCell(1).value === 'obligationId') r.getCell(2).value = 'someone-else'; });
  await upload(`/obligations/${xb.id}/xbrl/workbook`, Buffer.from(await book.xlsx.writeBuffer()), 'filled.xlsx', XLSX, 400);
  console.log('✓ a workbook for another filing is refused');
}

// ------------------------------------------------------------------------------------------------ AI readers take Excel / Word
const zip = new JSZip(); zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Notes to accounts</w:t></w:r></w:p></w:body></w:document>');
const docx = await zip.generateAsync({ type: 'nodebuffer' });
const rd = await upload(`/obligations/${xb.id}/xbrl/notes/read`, docx, 'Notes.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
ok(rd.kept > 0, `notes read from a Word file (${rd.kept} values proposed)`);
const rx = await upload(`/obligations/${xb.id}/xbrl/notes/read`, tbBuf, 'Accounts.xlsx', XLSX);
ok(rx.kept > 0, 'notes read from an Excel file');
const old = await upload(`/obligations/${xb.id}/xbrl/notes/read`, Buffer.from('x'), 'Notes.doc', 'application/msword', 400);
ok(/save it as \.docx/.test(old.error), 'old .doc refused with the fix');
const ff = new FormData(); ff.append('docType', 'FIN_STATEMENTS'); ff.append('obligationId', xb.id); ff.append('file', new Blob([tbBuf], { type: XLSX }), 'FS.xlsx');
const fs = await (await fetch(`${BASE}/extract`, { method: 'POST', body: ff, headers: { cookie, 'X-Requested-With': 'fetch' } })).json();
ok(fs.docType === 'FIN_STATEMENTS', 'financial statements read from an Excel file');

await call(`/clients/${kaveri.id}`, { method: 'PATCH', body: { ...d.client } });
console.log('\nImport smoke passed');
