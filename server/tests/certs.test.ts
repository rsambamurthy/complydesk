import { describe, it, expect } from 'vitest';
import { CATALOGUE } from '../src/compliance/catalogue.js';
import { obligationsFor } from '../src/compliance/engine.js';
import { boardNeeds, mgt8Reasons, secretarialAuditReasons } from '../src/compliance/thresholds.js';
import { buildForm, type FormCtx, type FilingLite } from '../src/eforms/build.js';
import { FORM_SPECS } from '../src/eforms/forms.js';
import { boardEvidence, filingsOfYear, meetingsOfYear, MGT8_ITEMS, specificEvents } from '../src/certs/items.js';
import { buildCertificate } from '../src/certs/document.js';

const CR = 1_00_00_000;
describe('who needs MGT-8 and a secretarial audit', () => {
  it('MGT-8: listed, paid-up ≥ ₹10 crore, or the turnover flag', () => {
    expect(mgt8Reasons({ companyType: 'PRIVATE', paidUpCapital: 9 * CR })).toEqual([]);
    expect(mgt8Reasons({ companyType: 'PRIVATE', paidUpCapital: 10 * CR })).toEqual(['paid-up capital ₹10 crore or more']);
    expect(mgt8Reasons({ companyType: 'PUBLIC', paidUpCapital: 1 * CR, flags: { listed: true } })).toEqual(['listed company']);
    expect(mgt8Reasons({ companyType: 'PRIVATE', paidUpCapital: 0, flags: { mgt8: true } })).toEqual(['turnover ₹50 crore or more']);
    expect(mgt8Reasons({ companyType: 'OPC', paidUpCapital: 20 * CR })).toEqual([]);
  });
  it('MR-3: listed; public with paid-up ≥ ₹50 crore; or the flag (turnover / borrowings)', () => {
    expect(secretarialAuditReasons({ companyType: 'PUBLIC', paidUpCapital: 50 * CR })).toHaveLength(1);
    expect(secretarialAuditReasons({ companyType: 'PRIVATE', paidUpCapital: 60 * CR })).toEqual([]); // paid-up alone doesn't bring in a private company
    expect(secretarialAuditReasons({ companyType: 'PRIVATE', flags: { secretarialAudit: true } })).toEqual(['borrowings from banks / PFIs ₹100 crore or more']);
    expect(secretarialAuditReasons({ companyType: 'PUBLIC', flags: { listed: true } })).toEqual(['listed company']);
  });
  it('board needs (s.149, s.203)', () => {
    expect(boardNeeds({ companyType: 'PUBLIC', flags: { listed: true } })).toMatchObject({ independent: 'THIRD', woman: true, kmp: ['MANAGING', 'CS', 'CFO'] });
    expect(boardNeeds({ companyType: 'PUBLIC', paidUpCapital: 12 * CR })).toMatchObject({ independent: 2, woman: false });
    expect(boardNeeds({ companyType: 'PRIVATE', paidUpCapital: 12 * CR }).kmp).toEqual(['CS']);
  });
  it('the calendar gets MGT-8, MR-3 and the Reg 24A report when they apply', () => {
    const run = (client: any) => obligationsFor({ client: { smallCompany: false, incorporationDate: '2010-04-01', flags: {}, ...client }, people: [], year: { agmDate: '2026-09-20' }, rules: CATALOGUE, fy: 2025 });
    const codes = (client: any) => run(client).map((o) => o.ruleCode);
    const listed = run({ companyType: 'PUBLIC', paidUpCapital: 2 * CR, flags: { listed: true } });
    expect(listed.find((o) => o.ruleCode === 'MGT8')!.dueDate).toBe('2026-11-19'); // with MGT-7: AGM + 60
    expect(listed.find((o) => o.ruleCode === 'MR3')!.dueDate).toBe('2026-08-31');
    expect(listed.find((o) => o.ruleCode === 'SEBI_SCR')!.dueDate).toBe('2026-05-30');
    expect(codes({ companyType: 'PUBLIC', paidUpCapital: 5 * CR })).not.toContain('MGT8');
    expect(codes({ companyType: 'PUBLIC', paidUpCapital: 60 * CR })).toEqual(expect.arrayContaining(['MGT8', 'MR3']));
    expect(codes({ companyType: 'PRIVATE', paidUpCapital: 60 * CR })).not.toContain('MR3');
    expect(codes({ companyType: 'PRIVATE', paidUpCapital: 1 * CR, flags: { secretarialAudit: true } })).toContain('MR3');
    expect(codes({ companyType: 'PRIVATE', paidUpCapital: 1 * CR, flags: { secretarialAudit: true } })).not.toContain('SEBI_SCR');
  });
});

const F = (ruleCode: string, form: string, dueDate: string, filedOn: string | null, eventDate: string | null = null): FilingLite =>
  ({ ruleCode, form, title: form, dueDate, filedOn, status: filedOn ? 'FILED' : 'OPEN', eventDate, srn: filedOn ? 'AB1234567' : null });
const ctx = (ruleCode: 'MGT8' | 'MR3', over: Partial<FormCtx> = {}): FormCtx => ({
  today: '2026-06-15',
  client: { cin: 'U72900TN2010PLC071234', name: 'Godavari Power Limited', companyType: 'PUBLIC', smallCompany: false, incorporationDate: '2010-04-01', rocOffice: 'RoC Chennai', registeredOffice: 'Chennai', email: 'cs@godavari.in', authorisedCapital: '1000000000', paidUpCapital: '600000000' },
  profile: {}, formData: {}, flags: { listed: true, dematShares: true },
  ob: { ruleCode, form: ruleCode === 'MGT8' ? 'MGT-8' : 'MR-3', fy: 2025, dueDate: '2026-11-19', eventDate: null, personId: null },
  people: [
    { id: 'a', name: 'Anita Rao', din: '01234567', pan: null, email: null, designation: 'MANAGING_DIRECTOR', appointedOn: '2010-04-01', ceasedOn: null },
    { id: 'b', name: 'B Iyer', din: '02345678', pan: null, email: null, designation: 'INDEPENDENT_DIRECTOR', appointedOn: '2015-04-01', ceasedOn: null },
    { id: 'c', name: 'C Nair', din: '03456789', pan: null, email: null, designation: 'DIRECTOR', appointedOn: '2015-04-01', ceasedOn: null },
    { id: 'd', name: 'D Menon', din: '04567890', pan: null, email: null, designation: 'DIRECTOR', appointedOn: '2025-09-01', ceasedOn: null },
    { id: 'e', name: 'E Shah', din: null, pan: 'ABCPS1234E', email: null, designation: 'CS', appointedOn: '2012-01-01', ceasedOn: null },
  ],
  shareholders: [{ name: 'Promoter', pan: null, folio: '1', shareClass: 'EQUITY', shares: 60000000, faceValue: '10' }],
  auditors: [{ firmName: 'Rao & Co', frn: '004321S', appointedOn: '2022-09-20', termFromFy: 2022, termToFy: 2026, current: true }],
  years: [{ fy: 2024, agmDate: '2025-09-25' }],
  meetings: [{ type: 'BOARD', date: '2025-05-20', present: 4, entitled: 4 }, { type: 'BOARD', date: '2025-08-10', present: 4, entitled: 4 }, { type: 'BOARD', date: '2026-01-05', present: 4, entitled: 5 }, { type: 'AGM', date: '2025-09-25', present: 40, entitled: 900 }],
  filings: [F('AOC4_XBRL', 'AOC-4 XBRL', '2025-10-25', '2025-10-20'), F('MGT7', 'MGT-7', '2025-11-24', '2025-12-02'), F('DIR12', 'DIR-12', '2025-10-01', '2025-09-20', '2025-09-01'), F('DPT3', 'DPT-3', '2025-06-30', null), F('GSTR3B_MONTHLY', 'GSTR-3B', '2025-07-20', null)],
  registerEntries: [{ register: 'SHARE_LEDGER', data: { date: '2025-07-01', kind: 'ALLOTMENT', shares: 1000000 } }, { register: 'CHARGES', data: { createdOn: '2025-11-10', amount: 50000000, holder: 'SBI' } }],
  ...over,
});

describe('what the records show', () => {
  it('filings of the year: on time, late, not filed; tax dates and meetings left out', () => {
    const y = filingsOfYear(ctx('MGT8'));
    expect(y.list.map((f) => f.ruleCode)).toEqual(['DPT3', 'DIR12', 'AOC4_XBRL', 'MGT7']);
    expect(y.late.map((f) => f.ruleCode)).toEqual(['MGT7']);
    expect(y.open.map((f) => f.ruleCode)).toEqual(['DPT3']);
  });
  it('board meetings: too few and a gap over 120 days', () => {
    const m = meetingsOfYear(ctx('MGT8'));
    expect(m.short).toBe(true);
    expect(m.gaps).toEqual([{ from: '2025-08-10', to: '2026-01-05', days: 148 }]);
    expect(m.agm).toBe('2025-09-25');
  });
  it('MGT-8 items suggest findings from the records', () => {
    const c = ctx('MGT8');
    const s = Object.fromEntries(MGT8_ITEMS.map((i) => [i.key, i.evidence(c).suggest]));
    expect(s.filings).toBe('OBSERVATIONS');
    expect(s.meetings).toBe('OBSERVATIONS');
    expect(s.directors).toBe('COMPLIED');     // D Menon's DIR-12 filed on time
    expect(s.deposits).toBe('OBSERVATIONS');  // DPT-3 not filed
    expect(s.s188).toBe('NA');
    expect(s.dividend).toBeNull();            // the CS answers
  });
  it('board composition for a listed company: one-third independent and a CFO', () => {
    const e = boardEvidence(ctx('MR3'));
    expect(e.suggest).toBe('OBSERVATIONS');
    expect(e.text).toMatch(/1 independent of 4 directors/);
    expect(e.text).toMatch(/no CFO/);
  });
  it('specific events from the registers', () => {
    expect(specificEvents(ctx('MR3'))).toEqual(['allotted 10,00,000 shares in 1 allotment', 'created 1 charge securing ₹5,00,00,000']);
  });
});

describe('MGT-8 pack and certificate', () => {
  const answers = { 'cert.returnCorrect': 'Yes', 'mgt8.closure.status': 'Not applicable', 'mgt8.dividend.status': 'Not applicable', 'mgt8.approvals.status': 'Not applicable',
    'mgt8.s186.status': 'Complied', 'mgt8.filings.remark': 'MGT-7 for FY 2024-25 filed on 2 Dec 2025 with additional fees.', 'mgt8.meetings.remark': 'Three board meetings; gap of 148 days.', 'mgt8.deposits.remark': 'DPT-3 not filed.',
    'pcs.name': 'Lakshmi Narayanan', 'pcs.category': 'FCS', 'pcs.membership': '5678', 'pcs.cop': '4321', 'pcs.udin': 'F005678G000123456', 'pcs.place': 'Chennai', 'pcs.date': '2026-11-10' };
  it('the pack shows why it applies and suggests findings; the CS fills the rest', () => {
    const b = buildForm(FORM_SPECS.MGT8, ctx('MGT8'));
    const f = (k: string) => b.parts.flatMap((p) => p.fields).find((x) => x.key === k)!;
    expect(f('applies').value).toBe('listed company; paid-up capital ₹10 crore or more');
    expect(f('mgt8.filings.status').value).toBe('Complied, with observations');
    expect(f('mgt8.dividend.status').missing).toBe(true);
    expect(b.parts.flatMap((p) => p.tables).find((t) => t.key === 'mgt8.filings.table')!.rows).toHaveLength(4);
  });
  it('prints the certificate with items, remarks and signature; nothing missing', () => {
    const d = buildCertificate('MGT8', ctx('MGT8', { formData: answers }));
    expect(d.missing).toEqual([]);
    expect(d.paras[0]).toMatch(/^I have examined the registers, records and books and papers of Godavari Power Limited/);
    expect(d.items).toHaveLength(MGT8_ITEMS.length);
    expect(d.items.find((i) => i.text.startsWith('filing of forms'))!.remark).toMatch(/additional fees/);
    expect(d.signature).toMatchObject({ name: 'Lakshmi Narayanan', cop: '4321', date: '10 Nov 2026' });
  });
  it('asks for a remark where a finding has observations', () => {
    const { 'mgt8.deposits.remark': _, ...rest } = answers;
    expect(buildCertificate('MGT8', ctx('MGT8', { formData: rest })).missing).toContain('A remark for each item “with observations”');
  });
});

describe('MR-3 pack and report', () => {
  it('a listed company is audited under SEBI regulations too; an unlisted one isn’t', () => {
    const listed = buildCertificate('MR3', ctx('MR3'));
    expect(listed.items.map((i) => i.no)).toContain('xiv');
    expect(listed.items.some((i) => /Listing Obligations/.test(i.text))).toBe(true);
    const unlisted = buildCertificate('MR3', ctx('MR3', { flags: { secretarialAudit: true } }));
    expect(unlisted.items.map((i) => i.text.slice(0, 30))).toEqual(['The Companies Act, 2013 (the A', 'Foreign Exchange Management Ac', 'Secretarial Standards (SS-1 an']);
  });
  it('observations, the board paragraphs, events and Annexure A', () => {
    const d = buildCertificate('MR3', ctx('MR3', { formData: { 'mr3.act.status': 'Complied, with observations', 'mr3.act.remark': 'MGT-7 filed late.', 'mr3.board.status': 'No — see observations', 'mr3.notice': 'Yes', 'mr3.majority': 'Yes', 'mr3.systems': 'Yes', 'pcs.firm': 'LN & Associates' } }));
    expect(d.afterItems[0]).toMatch(/subject to the following observations/);
    expect(d.observations).toContain('The Companies Act, 2013 (the Act) and the rules made thereunder: MGT-7 filed late.');
    expect(d.afterItems[1]).toMatch(/^We further report that the constitution of the Board/);
    expect(d.events).toHaveLength(2);
    expect(d.annexure!.paras).toHaveLength(7);
  });
});
