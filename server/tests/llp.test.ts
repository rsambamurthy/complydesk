import { describe, it, expect } from 'vitest';
import { buildForm, type FormCtx } from '../src/eforms/build.js';
import { FORM_SPECS } from '../src/eforms/forms.js';
import { buildLlpFigures, checkLlp, form11Certifier, form8Certifier, llpKey, suggestLlpLine, toLlpFigures, LLP_LINES } from '../src/financials/llpStatements.js';
import { proposeEvents, toDesignation } from '../src/extract/normalise.js';
import { personInput } from '../src/lib/validators.js';
import type { Ledger } from '../src/financials/trialBalance.js';

const partners = [
  { id: 'a', name: 'Meena Krishnan', din: '07123456', pan: 'AAAPK1234A', email: 'meena@x.in', designation: 'DESIGNATED_PARTNER', appointedOn: '2019-04-01', ceasedOn: null, contributionAgreed: '1500000', contributionReceived: '1500000', bodyCorporate: false },
  { id: 'b', name: 'Ravi Shankar', din: '07234567', pan: null, email: null, designation: 'DESIGNATED_PARTNER', appointedOn: '2019-04-01', ceasedOn: null, contributionAgreed: '1000000', contributionReceived: '800000', bodyCorporate: false },
  { id: 'c', name: 'Kaveri Holdings Private Limited', din: null, pan: 'AABCK1234C', email: null, designation: 'PARTNER', appointedOn: '2025-08-01', ceasedOn: null, contributionAgreed: '500000', contributionReceived: '500000', bodyCorporate: true },
  { id: 'd', name: 'Old Partner', din: null, pan: null, email: null, designation: 'PARTNER', appointedOn: '2019-04-01', ceasedOn: '2025-07-31', contributionAgreed: '200000', contributionReceived: '200000', bodyCorporate: false },
];
const ctx = (ruleCode: string, formData: Record<string, string> = {}): FormCtx => ({
  today: '2026-05-10',
  client: { cin: 'AAB-1234', name: 'Nila Advisors LLP', companyType: 'LLP', smallCompany: false, incorporationDate: '2019-04-01', rocOffice: 'RoC Chennai', registeredOffice: 'Chennai', email: 'dp@nila.in', authorisedCapital: null, paidUpCapital: null },
  profile: {}, formData,
  ob: { ruleCode, form: ruleCode, fy: 2025, dueDate: '2026-05-30', eventDate: null, personId: null },
  people: partners, shareholders: [], auditors: [{ firmName: 'Rao & Co', frn: '004321S', appointedOn: '2019-09-01', termFromFy: 2019, termToFy: 2028, current: true }],
  years: [], meetings: [],
});
const field = (b: ReturnType<typeof buildForm>, key: string) => b.parts.flatMap((p) => p.fields).find((f) => f.key === key);
const table = (b: ReturnType<typeof buildForm>, key: string) => b.parts.flatMap((p) => p.tables).find((t) => t.key === key)!;

describe('who certifies', () => {
  it('Form 11: CS over ₹50 lakh contribution or ₹5 crore turnover', () => {
    expect(form11Certifier({ turnover: 4_00_00_000, obligation: 30_00_000 }).by).toBe('DESIGNATED_PARTNER');
    expect(form11Certifier({ turnover: 4_00_00_000, obligation: 50_00_001 }).by).toBe('CS');
    expect(form11Certifier({ turnover: 5_00_00_001, obligation: 10_00_000 }).reasons).toEqual(['turnover exceeds ₹5 crore']);
  });
  it('Form 8: auditor over ₹40 lakh turnover or ₹25 lakh contribution; notes when only one is crossed', () => {
    expect(form8Certifier({ turnover: 40_00_000, obligation: 25_00_000 }).by).toBe('DESIGNATED_PARTNER');
    const one = form8Certifier({ turnover: 1_20_00_000, obligation: 20_00_000 });
    expect(one.by).toBe('AUDITOR'); expect(one.onlyOne).toBe(true);
    expect(form8Certifier({ turnover: 50_00_000, obligation: 30_00_000 }).onlyOne).toBe(false);
  });
});

describe('LLP Form 11 pack', () => {
  const b = buildForm(FORM_SPECS.LLP11, ctx('LLP11', { turnover: '9000000' }));
  it('partners at year end, counts and contribution totals from the records', () => {
    expect(table(b, 'partners').rows.map((r) => r[0])).toEqual(['Meena Krishnan', 'Ravi Shankar', 'Kaveri Holdings Private Limited']);
    expect(field(b, 'dpIndividual')!.value).toBe('2');
    expect(field(b, 'pBody')!.value).toBe('1');
    expect(field(b, 'totalPartners')!.value).toBe('3');
    expect(field(b, 'totalObligation')!.value).toBe('30,00,000');
    expect(field(b, 'totalReceived')!.value).toBe('28,00,000');
    expect(table(b, 'changes').rows.map((r) => `${r[0]}:${r[4]}`)).toEqual(['Kaveri Holdings Private Limited:Admitted', 'Old Partner:Ceased']);
  });
  it('turnover answer and certification by a designated partner below the limits', () => {
    expect(field(b, 'turnoverExceeds')!.value).toBe('No');
    expect(field(b, 'certifiedBy')!.value).toMatch(/^Designated partner/);
    expect(field(b, 'certDpin')).toBeTruthy();
    expect(field(b, 'csCop')).toBeUndefined();
  });
  it('a practising CS when the turnover is over ₹5 crore', () => {
    const big = buildForm(FORM_SPECS.LLP11, ctx('LLP11', { turnover: '60000000' }));
    expect(field(big, 'certifiedBy')!.value).toMatch(/Company secretary.*turnover exceeds ₹5 crore/);
    expect(field(big, 'csCop')).toBeTruthy();
  });
  it('a missing partner figure leaves the totals blank, to fix on the Partners tab', () => {
    const ps = partners.map((p) => (p.id === 'b' ? { ...p, contributionReceived: null } : p));
    const m = buildForm(FORM_SPECS.LLP11, { ...ctx('LLP11'), people: ps });
    expect(field(m, 'totalReceived')!.missing).toBe(true);
    expect(field(m, 'totalReceived')!.fixAt).toBe('directors');
  });
});

describe('LLP Form 8 pack', () => {
  const fd = { [llpKey('grossTurnover', 'cy')]: '12000000', [llpKey('contribution', 'cy')]: '2800000' };
  const b = buildForm(FORM_SPECS.LLP8, ctx('LLP8', fd));
  it('declarations from Part B and the partners’ obligation', () => {
    expect(field(b, 'turnoverDecl')!.value).toBe('exceeds 40 lakh rupees');
    expect(field(b, 'contributionDecl')!.value).toBe('exceeds 25 lakh rupees');
    expect(field(b, 'totalObligation')!.value).toBe('30,00,000');
  });
  it('auditor certifies; audited accounts attached', () => {
    expect(field(b, 'certifiedBy')!.value).toMatch(/^Auditor of the LLP/);
    expect(field(b, 'audName')!.value).toBe('Rao & Co');
    expect(b.attachments.map((a) => a.name)).toContain('Audited statement of accounts and auditor’s report');
  });
  it('every Part B head is on the pack for both years', () => {
    for (const l of LLP_LINES) { expect(field(b, llpKey(l.key, 'cy'))).toBeTruthy(); expect(field(b, llpKey(l.key, 'py'))).toBeTruthy(); }
  });
});

describe('LLP Form 4 pack', () => {
  it('admission of a body corporate partner', () => {
    const c = { ...ctx('LLP4'), ob: { ruleCode: 'LLP4', form: 'LLP Form 4', fy: 2025, dueDate: '2025-08-31', eventDate: '2025-08-01', personId: 'c' } };
    const b = buildForm(FORM_SPECS.LLP4, c);
    expect(field(b, 'purpose')!.value).toBe('Appointment / admission');
    expect(field(b, 'kind')!.value).toBe('Body corporate');
    expect(field(b, 'obligation')!.value).toBe('5,00,000');
    expect(field(b, 'dpAfter')!.value).toBe('2');
  });
});

const L = (name: string, net: number, group: string | null = null): Ledger => ({ name, net, group });
describe('trial balance → Form 8 heads', () => {
  it('suggests heads for an LLP’s ledgers', () => {
    expect(suggestLlpLine(L('Meena Krishnan Capital A/c', -1500000, 'Capital Account'))).toBe('contribution');
    expect(suggestLlpLine(L('Ravi Shankar Current A/c', -200000, 'Capital Account'))).toBe('reserves');
    expect(suggestLlpLine(L('Drawings - Meena', 50000, 'Capital Account'))).toBe('reserves');
    expect(suggestLlpLine(L('HDFC Term Loan', -900000, 'Secured Loans'))).toBe('securedLoans');
    expect(suggestLlpLine(L('Loan from friends', -300000, 'Unsecured Loans'))).toBe('unsecuredLoans');
    expect(suggestLlpLine(L('Accumulated depreciation', -250000, 'Fixed Assets'))).toBe('accDepreciation');
    expect(suggestLlpLine(L('Audit fee', 50000, 'Indirect Expenses'))).toBe('auditFee');
    expect(suggestLlpLine(L('Electricity charges', 40000, 'Indirect Expenses'))).toBe('power');
    expect(suggestLlpLine(L('Office rent', 240000, 'Indirect Expenses'))).toBe('admin');
    expect(suggestLlpLine(L('Advertisement', 60000, 'Indirect Expenses'))).toBe('selling');
    expect(suggestLlpLine(L('Salaries', 900000, 'Indirect Expenses'))).toBe('personnel');
    expect(suggestLlpLine(L('Consultancy income', -5000000, 'Sales Accounts'))).toBe('grossTurnover');
  });
  it('adds up to a balanced statement that passes the checks; profit closes into reserves', () => {
    const ledgers = [
      L('Partners capital', -2800000, 'Capital Account'), L('Computers', 900000, 'Fixed Assets'), L('Accumulated depreciation', -200000, 'Fixed Assets'),
      L('Sundry debtors', 1500000, 'Sundry Debtors'), L('HDFC Bank', 2600000, 'Bank Accounts'), L('Sundry creditors', -300000, 'Sundry Creditors'),
      L('Consultancy income', -5000000, 'Sales Accounts'), L('Salaries', 2400000, 'Indirect Expenses'), L('Office rent', 600000, 'Indirect Expenses'),
      L('Depreciation', 100000, 'Indirect Expenses'), L('Opening stock', 0, 'Stock-in-Hand'), L('Income tax', 200000, 'Indirect Expenses'),
    ];
    const b = buildLlpFigures(ledgers, suggestLlpLine);
    expect(b.unmapped).toEqual([]);
    const f = b.figures;
    expect(f.netFixed).toBe(700000);
    expect(f.pbt).toBe(1900000); expect(f.pat).toBe(1700000); expect(f.toReserves).toBe(1700000);
    expect(f.totalLiab).toBe(f.totalAssets);
    const issues = checkLlp(toLlpFigures({ cy: b }), { received: 2800000, obligation: 3000000 }).filter((i) => i.level === 'fix');
    expect(issues).toEqual([]);
  });
  it('flags a contribution that doesn’t match Form 11 and an unbalanced statement', () => {
    const f = { contribution: { cy: 2000000, py: null }, totalLiab: { cy: 2000000, py: null }, totalAssets: { cy: 2100000, py: null }, cash: { cy: 2100000, py: null } };
    const texts = checkLlp(f as any, { received: 2800000 }).map((i) => i.text);
    expect(texts.some((t) => /doesn’t balance/.test(t))).toBe(true);
    expect(texts.some((t) => /Form 11/.test(t))).toBe(true);
  });
});

describe('partners in records and documents', () => {
  it('a designated partner needs a DIN unless a body corporate; received can’t exceed the obligation', () => {
    expect(personInput.safeParse({ name: 'Meena', designation: 'DESIGNATED_PARTNER' }).success).toBe(false);
    expect(personInput.safeParse({ name: 'Kaveri Holdings', designation: 'DESIGNATED_PARTNER', bodyCorporate: true }).success).toBe(true);
    expect(personInput.safeParse({ name: 'Ravi', designation: 'PARTNER', contributionAgreed: '100', contributionReceived: '200' }).success).toBe(false);
    expect(personInput.safeParse({ name: 'Anita', designation: 'DIRECTOR', din: '01234567', contributionAgreed: '100' }).success).toBe(false);
    expect(personInput.safeParse({ name: 'Ravi', designation: 'PARTNER', bodyCorporate: 'false' }).data?.bodyCorporate).toBe(false);
  });
  it('reads partner roles', () => {
    expect(toDesignation('Designated Partner')).toBe('DESIGNATED_PARTNER');
    expect(toDesignation('Partner')).toBe('PARTNER');
  });
  it('a DIR-12 read from an LLP’s papers becomes LLP Form 4', () => {
    const rules = [{ code: 'LLP4', form: 'LLP Form 4', title: 'Change in partners or designated partners', days: 30 }];
    const raw = { data: { meeting: { date: '2025-08-01' }, events: [{ ruleCode: 'DIR12', change: 'APPOINTED', personName: 'Kumar Swamy', personRole: 'Designated Partner', eventDate: '2025-08-01', summary: 'Admission of a designated partner' }] } };
    const v = proposeEvents(raw, rules, [], [], {}, []);
    expect(v.events[0].ruleCode).toBe('LLP4');
    expect(v.events[0].dueDate).toBe('2025-08-31');
    expect(v.events[0].person!.designation).toBe('DESIGNATED_PARTNER');
    expect(v.events[0].personAction).toBe('ADD');
  });
});
