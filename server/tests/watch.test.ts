import { describe, it, expect } from 'vitest';
import { findDate, hostAllowed, itemKey, linksFromHtml, pickItems, sourceOf } from '../src/watch/items.js';
import { developerBrief, mergeRule, mockReading, rulesList, toProposals, type Reading } from '../src/watch/analyse.js';
import { ruleInput } from '../src/services/rules.js';

const NOTIFICATIONS = 'https://www.mca.gov.in/content/mca/global/en/acts-rules/ebooks/notifications.html';
// The shape of a listing page: a table of notifications, a menu, footer links, a link to another site.
const HTML = `<html><body>
<nav><a href="/content/mca/global/en/home.html">Home</a> <a href="/content/mca/global/en/contact-us.html">Contact Us</a> <a href="https://twitter.com/mca21india">Twitter</a></nav>
<table>
<tr><td>1</td><td>Companies (Filing of Documents and Forms in Extensible Business Reporting Language) Amendment Rules, 2025</td><td>06/06/2025</td><td><a href="/content/dam/mca/pdf/GSR371E_2025.pdf">Download (512 KB)</a></td></tr>
<tr><td>2</td><td><a href="/content/dam/mca/pdf/Notification_30052025.pdf?_ts=1">Companies (Registration Offices and Fees) Amendment Rules, 2025</a></td><td>30th May, 2025</td></tr>
<tr><td>3</td><td><a href="/content/dam/mca/pdf/Notification_30052025.pdf#page=2">Companies (Registration Offices and Fees) Amendment Rules, 2025</a></td><td>30-05-2025</td></tr>
</table>
<!-- <a href="/content/dam/mca/pdf/old.pdf">Commented out notification</a> -->
<footer><a href="/content/mca/global/en/sitemap.html">Sitemap</a> <a href="javascript:void(0)">Top</a> <a href="https://example.com/x.pdf">Some other site notification PDF</a></footer>
</body></html>`;

describe('MCA Watch — finding items on a listing page', () => {
  it('reads links with the row around them from HTML', () => {
    const links = linksFromHtml(HTML);
    const gsr = links.find((l) => l.href.includes('GSR371E'))!;
    expect(gsr.text).toBe('Download (512 KB)');
    expect(gsr.row).toMatch(/Extensible Business Reporting Language.*06\/06\/2025/);
    expect(links.some((l) => l.href.includes('old.pdf'))).toBe(false);
    expect(links.some((l) => l.href.startsWith('javascript'))).toBe(false);
  });
  it('keeps documents on watched hosts, names them from the row when the link says "Download", drops menus, other sites and duplicates', () => {
    const items = pickItems(linksFromHtml(HTML), NOTIFICATIONS);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ source: 'MCA_NOTIFICATION', issuedOn: '2025-06-06', url: 'https://www.mca.gov.in/content/dam/mca/pdf/GSR371E_2025.pdf' });
    expect(items[0].title).toMatch(/^1 Companies \(Filing of Documents/);
    expect(items[0].title).not.toMatch(/Download|512 KB/);
    expect(items[1]).toMatchObject({ title: 'Companies (Registration Offices and Fees) Amendment Rules, 2025', issuedOn: '2025-05-30' });
  });
  it('the same document always has the same key (no fragments, tracking or trailing slash)', () => {
    expect(itemKey('https://www.mca.gov.in/content/dam/mca/pdf/a.pdf?_ts=5#x')).toBe(itemKey('https://mca.gov.in/content/dam/mca/pdf/a.pdf'));
    expect(itemKey('not a url', 'Same Title')).toBe(itemKey('also not', 'same   title'));
  });
  it('dates in the forms Indian pages use', () => {
    expect(findDate('dated 12/06/2025')).toBe('2025-06-12');
    expect(findDate('12.6.2025')).toBe('2025-06-12');
    expect(findDate('30th May, 2025')).toBe('2025-05-30');
    expect(findDate('June 6, 2025')).toBe('2025-06-06');
    expect(findDate('2025-07-14')).toBe('2025-07-14');
    expect(findDate('Form 32/2015')).toBeNull();
  });
  it('sources and hosts', () => {
    expect(sourceOf('https://www.mca.gov.in/content/dam/mca/pdf/x.pdf', 'https://www.mca.gov.in/x/circulars.html')).toBe('MCA_CIRCULAR');
    expect(sourceOf('https://www.mca.gov.in/XBRL/pdf/BusinessRules.pdf')).toBe('MCA_XBRL');
    expect(sourceOf('https://in.xbrl.org/news/')).toBe('XBRL_INDIA');
    expect(hostAllowed('https://evil.example/mca.gov.in.pdf')).toBe(false);
    expect(hostAllowed('https://notmca.gov.in/x')).toBe(false);
    expect(hostAllowed('https://www.mca.gov.in/x')).toBe(true);
  });
});

const RULES = [
  { code: 'DPT3', form: 'DPT-3', title: 'Return of deposits', due: { kind: 'FIXED', date: { month: 6, day: 30, yearOffset: 1 } }, lateFee: { kind: 'PER_DAY', amount: 100 }, effectiveFrom: null, effectiveTo: null },
  { code: 'AOC4', form: 'AOC-4', title: 'Financial statements', due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 30 }, lateFee: { kind: 'PER_DAY', amount: 100 }, effectiveFrom: null, effectiveTo: null },
];
const reading = (over: Partial<Reading> = {}): Reading => ({
  relevant: true, why: 'Extends DPT-3', title: 'DPT-3 due date extended', source: 'General Circular 05/2026', issuedOn: '2026-06-20', effectiveFrom: null,
  summary: 'The due date for DPT-3 for FY 2025-26 is extended to 31 July 2026.', impact: 'HIGH',
  regUpdate: { title: 'DPT-3 extended to 31 July', summary: 'MCA has extended the due date of DPT-3 for FY 2025-26 to 31 July 2026.', actions: ['File DPT-3 by 31 July'], applies: { types: ['PRIVATE', 'NIDHI'], flags: ['depositsOrLoans', 'madeUp'] }, forms: ['DPT3', 'XYZ'], impact: 'HIGH' },
  ruleChanges: [
    { code: 'DPT3', what: 'Due date 31 July', due: { kind: 'FIXED', date: { month: 7, day: 31, yearOffset: 1 } } },
    { code: 'NOPE', what: 'Unknown rule', due: { kind: 'FIXED', date: { month: 1, day: 1, yearOffset: 1 } } },
    { code: 'AOC4', what: 'Nothing to change' },
  ],
  formChanges: [{ form: 'DPT-3', what: 'New field for unsecured loans from directors' }],
  taxonomy: null, ...over,
});

describe('MCA Watch — the AI reading as proposals', () => {
  const codes = new Set(RULES.map((r) => r.code));
  it('a reading becomes a regulatory update, rule changes for known rules only, form and XBRL changes', () => {
    const p = toProposals(reading({ taxonomy: { what: 'Business rules v1.4', version: '1.4' } }), codes);
    expect(p.map((x) => x.kind)).toEqual(['REG_UPDATE', 'RULE_CHANGE', 'FORM_CHANGE', 'TAXONOMY']);
    const reg = p[0] as any;
    expect(reg.draft.forms).toEqual(['DPT3']);
    expect(reg.draft.applies).toEqual({ types: ['PRIVATE'], flags: ['depositsOrLoans'] });
    expect(reg.draft.issuedOn).toBe('2026-06-20');
    expect((p[1] as any).patch).toEqual({ due: { kind: 'FIXED', date: { month: 7, day: 31, yearOffset: 1 } } });
  });
  it('nothing when the document is not relevant', () => {
    expect(toProposals(reading({ relevant: false }), codes)).toEqual([]);
  });
  it('a rule change replaces only the fields it names, and the result is still a valid rule', () => {
    const cur = { form: 'DPT-3', title: 'Return of deposits', law: null, applies: { flags: ['depositsOrLoans'] }, due: RULES[0].due, lateFee: RULES[0].lateFee, event: null, notes: null, effectiveFrom: null, effectiveTo: null, active: true };
    const next = mergeRule(cur, { due: { kind: 'FIXED', date: { month: 7, day: 31, yearOffset: 1 } } });
    expect(next.title).toBe('Return of deposits');
    expect(ruleInput.safeParse(next).success).toBe(true);
    // A nonsense date from the AI is caught by the same validator the rule screens use.
    expect(ruleInput.safeParse(mergeRule(cur, { due: { kind: 'FIXED', date: { month: 2, day: 30, yearOffset: 1 } } })).success).toBe(false);
  });
  it('the prompt lists rules with their current values; a developer brief says what to do', () => {
    expect(rulesList(RULES as any)).toContain('DPT3: DPT-3 — Return of deposits | due {"kind":"FIXED"');
    const brief = developerBrief({ kind: 'TAXONOMY', label: 'x', what: 'Business rules v1.4' }, { title: 'XBRL update', url: 'https://www.mca.gov.in/XBRL/x.pdf', issuedOn: null });
    expect(brief).toMatch(/xbrl-notes-taxonomy\.py/);
  });
  it('stand-in reading without an AI key', () => {
    const r = mockReading('Revised business rules for XBRL C&I taxonomy', 'Companies filing AOC-4 XBRL ... 2026-04-01');
    expect(r.relevant).toBe(true);
    expect(r.taxonomy).toBeTruthy();
    expect(toProposals(r, new Set(['AOC4'])).map((p) => p.kind)).toEqual(['REG_UPDATE', 'TAXONOMY']);
  });
});
