/**
 * MCA Watch end to end: the extension sends an MCA listing page and a PDF, Integrata adds one by hand, reads them
 * (EXTRACT_DRIVER=mock → stand-in reading), applies a draft regulatory update, applies and checks a rule change,
 * dismisses a proposal; firm staff can't see the console. Needs the API running with PLATFORM_ADMINS=admin@demo.in,
 * EXTRACT_DRIVER=mock, JOBS=off is fine, and a fresh demo seed. Run: npx tsx scripts/smoke-watch.ts
 */
const BASE = process.env.BASE ?? 'http://localhost:4000/api';
class Agent {
  cookie = ''; bearer = '';
  async call(path: string, opts: { method?: string; body?: any; expect?: number } = {}) {
    const form = opts.body instanceof FormData;
    const r = await fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'fetch', ...(this.cookie ? { cookie: this.cookie } : {}), ...(this.bearer ? { Authorization: `Bearer ${this.bearer}` } : {}), ...(opts.body && !form ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? (form ? opts.body : JSON.stringify(opts.body)) : undefined });
    const set = r.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0];
    const data: any = await r.json().catch(() => ({}));
    if (opts.expect ? r.status !== opts.expect : !r.ok) throw new Error(`${opts.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(data)}`);
    return data;
  }
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('✓', m); };

const admin = new Agent(); await admin.call('/auth/login', { body: { workspace: 'demo', email: 'admin@demo.in', password: 'Demo@12345' } });
const staff = new Agent(); await staff.call('/auth/login', { body: { workspace: 'demo', email: 'karthik@demo.in', password: 'Demo@12345' } });
await staff.call('/platform/watch', { expect: 403 });
ok(true, 'firm staff can’t open MCA Watch');

// 1. The extension on an MCA circulars page.
const ext = new Agent();
ext.bearer = (await staff.call('/auth/extension-tokens', { body: { name: 'Watch test' } })).token;
const page = 'https://www.mca.gov.in/content/mca/global/en/acts-rules/ebooks/circulars.html';
const links = [
  { text: 'Home', href: 'https://www.mca.gov.in/content/mca/global/en/home.html', row: 'Home Contact Us' },
  { text: 'Download', href: 'https://www.mca.gov.in/content/dam/mca/pdf/GC_05_2026.pdf', row: '1 General Circular No. 05/2026 — Relaxation of additional fees for DPT-3 for FY 2025-26 20/06/2026 Download' },
  { text: 'Clarification on holding AGM through video conferencing', href: 'https://www.mca.gov.in/content/dam/mca/pdf/GC_06_2026.pdf', row: '2 Clarification on holding AGM through video conferencing 01/07/2026' },
  { text: 'Some site', href: 'https://example.com/notice.pdf', row: 'Notification on another site' },
];
let sent = await ext.call('/ext/mca-watch', { body: { pageUrl: page, links } });
ok(sent.found === 2 && sent.added === 2 && sent.needDocument.length === 2, `extension: ${sent.found} documents found, ${sent.added} new, ${sent.needDocument.length} PDFs wanted`);
const again = await ext.call('/ext/mca-watch', { body: { pageUrl: page, links } });
ok(again.added === 0, 'sending the same page again adds nothing');
await ext.call('/ext/mca-watch', { body: { pageUrl: 'https://example.com/list.html', links }, expect: 400 });
ok(true, 'pages from other sites are refused');
const pdf = (s: string) => new Blob([Buffer.from(`%PDF-1.4\n${s}\n%%EOF`)], { type: 'application/pdf' });
const fd = new FormData(); fd.append('file', pdf('General Circular 05/2026'), 'GC_05_2026.pdf');
await ext.call(`/ext/mca-watch/${sent.needDocument[0].id}/document`, { body: fd });
const fd2 = new FormData(); fd2.append('file', pdf('replacement'), 'x.pdf');
await ext.call(`/ext/mca-watch/${sent.needDocument[0].id}/document`, { body: fd2, expect: 409 });
ok(true, 'the extension uploads a PDF once; it can’t replace it');

// 2. Integrata's list, and a document added by hand.
let list = await admin.call('/platform/watch');
ok(list.items.length >= 2 && list.mcaPages.length >= 3 && list.items.some((i: any) => i.status === 'READY' && i.hasDocument), 'console lists the items; the one with its PDF is ready to read');
const add = new FormData();
add.append('title', 'Revised business rules for XBRL C&I taxonomy 2016 v1.4 and validation tool');
add.append('text', 'MCA has released revised business rules for companies filing AOC-4 XBRL under the C&I taxonomy, with an updated validation tool, effective 2026-04-01.');
const manual = await admin.call('/platform/watch', { body: add, expect: 201 });
ok(manual.status === 'READY' && manual.via === 'MANUAL', 'added by hand with pasted text');

// 3. Read with the stand-in, apply and dismiss.
const read = await admin.call(`/platform/watch/${manual.id}/read`, { body: {} });
ok(read.status === 'ANALYSED' && read.model === 'stand-in' && read.proposals.map((p: any) => p.kind).join() === 'REG_UPDATE,TAXONOMY', `stand-in reading: ${read.proposals.map((p: any) => p.kind).join(', ')}`);
const applied = await admin.call(`/platform/watch/${manual.id}/apply`, { body: { index: 0 } });
const draftId = applied.proposals[0].action.ref;
const updates = await admin.call('/platform/reg-updates');
ok(updates.some((u: any) => u.id === draftId && u.status === 'DRAFT'), 'a draft regulatory update was created (not published)');
await admin.call(`/platform/watch/${manual.id}/apply`, { body: { index: 0 }, expect: 400 });
ok(true, 'a proposal is applied once');
const brief = await admin.call(`/platform/watch/${manual.id}/apply`, { body: { index: 1 } });
ok(brief.status === 'DONE' && /xbrl-notes-taxonomy\.py/.test(brief.proposals[1].action.note), 'XBRL change → developer brief; item done');

// A rule change, as the AI would propose it, applied through the rules service with history.
const rules = await admin.call('/platform/rules');
const dpt = rules.find((r: any) => r.code === 'DPT3');
ok(dpt, 'DPT-3 rule exists');
const pg = await import('pg');
const db = new pg.default.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const circular = sent.needDocument[0].id;
await db.query(`update watch_items set status = 'ANALYSED', model = 'test', analysis = $2 where id = $1`, [circular, JSON.stringify({
  reading: { relevant: true, why: 'Extends DPT-3', title: 'DPT-3 extended', summary: 'DPT-3 for FY 2025-26 may be filed by 31 July 2026.', impact: 'HIGH' },
  proposals: [
    { kind: 'RULE_CHANGE', label: 'Rule DPT3: due 31 July', code: 'DPT3', what: 'due 31 July', patch: { due: { kind: 'FIXED', date: { month: 7, day: 31, yearOffset: 1 } } } },
    { kind: 'RULE_CHANGE', label: 'Rule DPT3: nonsense', code: 'DPT3', what: 'nonsense', patch: { due: { kind: 'FIXED', date: { month: 2, day: 30, yearOffset: 1 } } } },
  ],
})]);
const bad = await admin.call(`/platform/watch/${circular}/apply`, { body: { index: 1 }, expect: 400 });
ok(/isn’t a valid rule/.test(bad.error), 'an invalid rule change is refused by the rule validator');
await admin.call(`/platform/watch/${circular}/apply`, { body: { index: 0 } });
const after = (await admin.call('/platform/rules')).find((r: any) => r.code === 'DPT3');
ok(after.due.date.month === 7 && after.due.date.day === 31 && after.source === 'PLATFORM' && /MCA Watch/.test(after.notes ?? ''), 'rule changed for every firm, noted as from MCA Watch');
const done = await admin.call(`/platform/watch/${circular}/dismiss`, { body: { index: 1, note: 'Not in the circular' } });
ok(done.status === 'DONE', 'other proposal dismissed → item done');
const other = sent.needDocument[1].id;
const ign = await admin.call(`/platform/watch/${other}/status`, { body: { status: 'IGNORED' } });
ok(ign.status === 'IGNORED', 'an item can be ignored');
await db.end();

list = await admin.call('/platform/watch?status=DONE');
ok(list.items.length === 2, 'done filter shows the two finished items');
console.log('\nMCA Watch smoke passed');
