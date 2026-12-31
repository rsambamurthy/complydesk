import { describe, it, expect } from 'vitest';
import { aoc4Instance, type XbrlData } from '../src/xbrl/aoc4.js';
import { notes, factKey } from '../src/xbrl/notes.js';
import { noteDefaults, type DefaultsIn } from '../src/xbrl/noteDefaults.js';
import { mandatoryIn, scopedRules } from '../src/xbrl/taxonomy.js';
import { nature, pack, withNature, withPack, type PackId } from '../src/xbrl/pack.js';
import { checkStatements, figuresFromFormData, fsKey, linesOf, type Figures } from '../src/financials/statements.js';

const cfs = <T>(id: PackId, fn: () => T) => withPack(id, fn, 'consolidated');

// A group: parent + one 60% subsidiary. Profit before tax 3,00,000; tax 50,000; minority's share 20,000; associates' 10,000.
const figures = (): Figures => {
  const f: Figures = {};
  const set = (k: string, cy: number, py: number) => { f[k] = { cy, py }; };
  set('shareCapital', 500000, 500000); set('reserves', 1300000, 1060000); set('minorityInterest', 200000, 180000);
  set('ltBorrowings', 300000, 400000); set('tradePayables', 600000, 460000); set('otherCurLiab', 100000, 100000);
  set('totalEqLiab', 3000000, 2700000);
  set('ppe', 900000, 850000); set('ncInvestments', 100000, 90000); set('tradeReceivables', 1200000, 1060000); set('cash', 800000, 700000);
  set('totalAssets', 3000000, 2700000);
  set('revenue', 9000000, 8000000); set('otherIncome', 100000, 50000); set('totalIncome', 9100000, 8050000);
  set('employee', 5000000, 4500000); set('finance', 50000, 60000); set('depreciation', 150000, 140000); set('otherExpenses', 3600000, 3150000);
  set('totalExpenses', 8800000, 7850000); set('pbt', 300000, 200000); set('currentTax', 50000, 40000);
  set('minorityProfit', 20000, 15000); set('associatesShare', 10000, 5000); set('pat', 240000, 150000);
  return f;
};
const defaultsIn = (): DefaultsIn => ({
  fy: 2025, firstYear: false, opc: false, small: false, privateCo: true,
  members: [{ name: 'Anita Rao', pan: 'ABCPR1234K', shareClass: 'EQUITY', shares: 50000, faceValue: 10 }],
  authorisedCapital: 1000000, sharesPy: 50000, sharesPyOpening: 50000,
  officers: [{ name: 'Anita Rao', din: '01234567', pan: 'ABCPR1234K', designation: 'MANAGING_DIRECTOR' }],
  signers: [{ name: 'Anita Rao', din: '01234567', designation: 'Managing Director', date: '2026-08-20' }], boardMeetings: 4, boardReportDate: '2026-08-20',
  pat: { cy: 240000, py: 150000 }, csr: null, paidUp: 500000, reserves: 1300000, borrowings: 300000, revenue: 9000000, pbt: 300000,
  figures: figures(),
});
const sample = (n: Record<string, string>): XbrlData => ({
  fy: 2025, firstYear: false,
  company: { cin: 'U72900TN2015PTC101234', name: 'Kaveri Software Private Limited', pan: 'AABCK1234C', address: '12, Anna Salai, Chennai 600002', incorporationDate: '2015-06-10', category: 'Company limited by shares, Indian Non-Government company', listed: false, industry: 'Commercial and Industrial' },
  details: { rounding: 'Actual', employees: 42, boardMeetingDate: '2026-08-20', cashFlowMethod: 'Indirect Method', booksElectronic: true, sustainabilityReport: false },
  figures: figures(), extra: { revProducts: { cy: 0, py: 0 }, revServices: { cy: 9000000, py: 8000000 } }, par: 10, notes: n, size: { opc: false, small: false },
  signatories: { directors: [{ name: 'Anita Rao', din: '01234567', designation: 'Managing Director', date: '2026-08-20' }], cs: null, cfo: null },
  auditor: { category: 'Auditors firm', firmName: 'R K & Co', signingName: 'Ramesh Kumar', frn: '012345S', membershipNo: '212345', address: 'Chennai', pan: 'AAAFR1234K', adt1Srn: 'A12345678', reportDate: '2026-08-20', bsSignDate: '2026-08-20' },
});
const fact = (xml: string, el: string) => [...xml.matchAll(new RegExp(`<[\\w-]+:${el} contextRef="([^"]+)"[^>]*>([^<]*)<`, 'g'))].map((m) => ({ ctx: m[1], value: m[2] }));

describe('MCA’s generic rules on standalone and consolidated documents', () => {
  it('are read from both rule workbooks', () => {
    expect(scopedRules().notInConsolidated).toEqual(expect.arrayContaining(['202800', '300700', '400300', '400400', '301000', '400500']));
    expect(scopedRules().notInStandalone).toEqual(['202600']);
    expect(scopedRules().consolidatedGeneral).toContain('NatureOfReportStandaloneConsolidated');
    withPack('indas2017', () => {
      expect(scopedRules().notInConsolidated).toEqual(expect.arrayContaining(['700100', '700500', '700600']));
      expect(scopedRules().notInStandalone).toEqual(['613400']);
    });
  });
  it('the document nature carries across awaits and defaults to standalone', async () => {
    expect(nature()).toBe('standalone');
    expect(await withNature('consolidated', async () => { await new Promise((r) => setTimeout(r, 2)); return nature(); })).toBe('consolidated');
  });
  it('notes: the consolidated FS note only in a consolidated document; signatories, directors’ report, KMP and CSR only in a standalone one', () => {
    const sa = notes().map((n) => n.key); const co = cfs('ci2016', () => notes().map((n) => n.key));
    expect(sa).not.toContain('202600');
    expect(co).toContain('202600');
    for (const k of ['202800', '300700', '400400', '301000']) { expect(sa).toContain(k); expect(co).not.toContain(k); }
    expect(cfs('indas2017', () => notes().map((n) => n.key))).toEqual(expect.arrayContaining(['613400', '110000']));
    expect(cfs('indas2017', () => notes().map((n) => n.key))).not.toContain('700500');
  });
  it('mandatory items: minority interest in a consolidated document; proposed dividend only in a standalone one', () => {
    expect(mandatoryIn('100100')).not.toContain('MinorityInterest');
    expect(cfs('ci2016', () => mandatoryIn('100100'))).toContain('MinorityInterest');
    const role = Object.keys(pack().RULES.mandatory).find((r) => mandatoryIn(r).includes('AmountOfDividendsProposedToBeDistributedToEquityShareholders'))!;
    expect(role).toBeTruthy();
    expect(cfs('ci2016', () => mandatoryIn(role))).not.toContain('AmountOfDividendsProposedToBeDistributedToEquityShareholders');
    expect(cfs('indas2017', () => mandatoryIn('110000'))).toContain('NonControllingInterest');
  });
});

describe('consolidated statements', () => {
  it('lines: minority interest and associates only in consolidated statements, kept under cfs.', () => {
    expect(linesOf('standalone').some((l) => l.key === 'minorityInterest')).toBe(false);
    expect(linesOf('consolidated').some((l) => l.key === 'minorityInterest')).toBe(true);
    expect(fsKey('pat', 'cy', 'consolidated')).toBe('cfs.pat.cy');
    expect(figuresFromFormData({ 'cfs.pat.cy': '240000', 'fs.pat.cy': '1' }, 'consolidated').pat.cy).toBe(240000);
  });
  it('checks: equity and liabilities include minority interest; profit is after minority interest and with associates', () => {
    expect(checkStatements(figures()).filter((i) => i.level === 'fix')).toEqual([]);
    const f = figures(); f.pat = { cy: 250000, py: 150000 };
    expect(checkStatements(f).some((i) => /minority interest \+ share of associates/.test(i.text))).toBe(true);
  });
});

describe('consolidated XBRL document', () => {
  it('C&I: consolidated nature, short general information, no signatories, minority interest, profit chain adds up', () => cfs('ci2016', () => {
    const out = aoc4Instance(sample(noteDefaults(defaultsIn())));
    expect(fact(out.xml, 'NatureOfReportStandaloneConsolidated')[0].value).toBe('Consolidated');
    for (const el of ['RegistrationDate', 'CategoryOrSubcategoryOfCompany', 'DateOfBoardMeetingWhenFinalAccountsWereApproved', 'FirstNameOfDirector'])
      expect(fact(out.xml, el)).toEqual([]);
    // MCA's tool v5.1 asks for employees in the consolidated document too.
    expect(fact(out.xml, 'NumberOfEmployeesInTheCompanyAtTheEndOfTheFinancialYear').map((f) => f.value)).toEqual(['42']);
    expect(fact(out.xml, 'NameOfAuditFirm').length).toBe(1);
    expect(fact(out.xml, 'MinorityInterest').map((f) => f.value).sort()).toEqual(['180000', '200000']);
    expect(fact(out.xml, 'ProfitLossOfMinorityInterest').map((f) => f.value).sort()).toEqual(['-15000', '-20000']);
    expect(fact(out.xml, 'ShareOfProfitLossOfAssociates').map((f) => f.value).sort()).toEqual(['10000', '5000']);
    expect(out.issues.filter((i) => /add up|calculation|doesn.t equal|should be/i.test(i.text) && /\[100[12]00\]/.test(i.section))).toEqual([]);
    expect(out.coverage.some((c) => c.section.includes('[202600]'))).toBe(true);
    expect(out.issues.filter((i) => /not in the (C&I|Ind AS) taxonomy|not a valid/.test(i.text))).toEqual([]);
  }));
  it('Ind AS: non-controlling interest, profit attributable to owners, the consolidated note', () => cfs('indas2017', () => {
    const d = noteDefaults(defaultsIn());
    expect(d[factKey('NonControllingInterest', 'CY', [])]).toBe('200000');
    expect(d[factKey('ProfitOrLossAttributableToOwnersOfParent', 'CY', [])]).toBe('240000');
    expect(d[factKey('ProfitLossForPeriod', 'CY', [])]).toBe('260000');
    const out = aoc4Instance(sample(d));
    expect(out.xml).toContain('Taxonomy/Ind/in-ci-ent-2017-03-31.xsd');
    expect(fact(out.xml, 'NatureOfReportStandaloneConsolidated')[0].value).toBe('Consolidated');
    expect(fact(out.xml, 'NonControllingInterest').length).toBe(2);
    expect(out.statuses.some((s) => s.key === '613400')).toBe(true);
    expect(out.statuses.some((s) => s.key === '700500')).toBe(false);
    expect(out.issues.filter((i) => /not in the (C&I|Ind AS) taxonomy|not a valid/.test(i.text))).toEqual([]);
  }));
  it('the standalone document is unchanged by the group lines', () => {
    const out = aoc4Instance(sample(noteDefaults(defaultsIn())));
    expect(fact(out.xml, 'NatureOfReportStandaloneConsolidated')[0].value).toBe('Standalone');
    expect(fact(out.xml, 'MinorityInterest')).toEqual([]);
    expect(fact(out.xml, 'FirstNameOfDirector').length).toBeGreaterThan(0);
  });
});
