import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { aoc4Instance, type XbrlData } from '../src/xbrl/aoc4.js';
import { notes, noteByKey, factKey } from '../src/xbrl/notes.js';
import { noteDefaults, type DefaultsIn } from '../src/xbrl/noteDefaults.js';
import { conditionalIn } from '../src/xbrl/taxonomy.js';
import { pack, withPack } from '../src/xbrl/pack.js';
import type { Figures } from '../src/financials/statements.js';
import { withTbBreakups } from './fixtures/tbDemo.js';

const ia = <T>(fn: () => T) => withPack('indas2017', fn);

const figures = (): Figures => {
  const f: Figures = {};
  const set = (k: string, cy: number, py: number) => { f[k] = { cy, py }; };
  set('shareCapital', 500000, 500000); set('reserves', 1200000, 1000000); set('ltBorrowings', 300000, 400000);
  set('tradePayables', 600000, 500000); set('stProvisions', 150000, 100000); set('otherCurLiab', 250000, 200000);
  set('totalEqLiab', 3000000, 2700000);
  set('ppe', 800000, 850000); set('tradeReceivables', 1100000, 950000); set('cash', 700000, 600000); set('otherCurAssets', 400000, 300000);
  set('totalAssets', 3000000, 2700000);
  set('revenue', 9000000, 8000000); set('otherIncome', 100000, 50000); set('totalIncome', 9100000, 8050000);
  set('employee', 5000000, 4500000); set('finance', 50000, 60000); set('depreciation', 150000, 140000);
  set('totalExpenses', 8900000, 7850000); set('pbt', 200000, 200000); set('currentTax', 0, 0); set('pat', 200000, 200000);
  return f;
};
const defaultsIn = (): DefaultsIn => ({
  fy: 2025, firstYear: false, opc: false, small: false, privateCo: true,
  members: [
    { name: 'Anita Rao', pan: 'ABCPR1234K', shareClass: 'EQUITY', shares: 30000, faceValue: 10 },
    { name: 'Suresh Iyer', shareClass: 'EQUITY', shares: 20000, faceValue: 10 },
    { name: 'Venture Fund', shareClass: 'PREFERENCE', shares: 1000, faceValue: 100 },
  ],
  authorisedCapital: 1000000, sharesPy: 50000, sharesPyOpening: 50000,
  officers: [{ name: 'Anita Rao', din: '01234567', pan: 'ABCPR1234K', designation: 'MANAGING_DIRECTOR' }],
  signers: [{ name: 'Anita Rao', din: '01234567', designation: 'Managing Director', date: '2026-08-20' }], boardMeetings: 4, boardReportDate: '2026-08-20',
  pat: { cy: 200000, py: 200000 }, csr: 0, paidUp: 500000, reserves: 1200000, borrowings: 300000, revenue: 9000000, pbt: 200000,
  figures: figures(),
});
const sample = (n: Record<string, string>): XbrlData => ({
  fy: 2025, firstYear: false,
  company: { cin: 'U72900TN2015PTC101234', name: 'Kaveri Software Private Limited', pan: 'AABCK1234C', address: '12, Anna Salai, Chennai 600002', incorporationDate: '2015-06-10', category: 'Company limited by shares, Indian Non-Government company', listed: false, industry: 'Commercial and Industrial' },
  details: { rounding: 'Actual', employees: 42, boardMeetingDate: '2026-08-20', cashFlowMethod: 'Indirect Method', booksElectronic: false, sustainabilityReport: false },
  figures: figures(), extra: {}, par: 10, notes: n, size: { opc: false, small: false },
  signatories: { directors: [{ name: 'Anita Rao', din: '01234567', designation: 'Managing Director', date: '2026-08-20' }], cs: null, cfo: null },
  auditor: { category: 'Auditors firm', firmName: 'R K & Co', signingName: 'Ramesh Kumar', frn: '012345S', membershipNo: '212345', address: 'Chennai', pan: 'AAAFR1234K', adt1Srn: 'A12345678', reportDate: '2026-08-20', bsSignDate: '2026-08-20' },
});

describe('taxonomy packs', () => {
  it('C&I 2016 outside withPack, Ind AS 2017 inside — also across awaits', async () => {
    expect(pack().id).toBe('ci2016');
    expect(noteByKey('110000')).toBeUndefined();
    const inside = await ia(async () => { await new Promise((r) => setTimeout(r, 5)); return { id: pack().id, bs: !!noteByKey('110000'), ci: !!noteByKey('100300') }; });
    expect(inside).toEqual({ id: 'indas2017', bs: true, ci: false });
    expect(pack().id).toBe('ci2016');
  });
  it('Ind AS notes: statements are notes, consolidated left out, one part per table', () => ia(() => {
    const keys = notes().map((n) => n.key);
    expect(keys).toEqual(expect.arrayContaining(['110000', '210000', '320000', '400100', '700300', '700400', '700500']));
    expect(keys).not.toContain('613400');
    for (const n of notes()) {
      const tables = n.parts.filter((p) => p.kind === 'table').map((p) => (p as any).table);
      expect(new Set(tables).size).toBe(tables.length);
    }
  }));
  it('reads MCA’s conditional rules ("mandatory if Yes is selected in …")', () => ia(() => {
    expect(conditionalIn('400100')).toContainEqual(['AmountOfReductionInCapitalDuringYear', 'WhetherReductionInCapitalDoneDuringYear']);
  }));
});

describe('AOC-4 XBRL in the Ind AS taxonomy', () => {
  it('defaults: statement lines, equity share capital only, on Ind AS axes', () => ia(() => {
    const d = noteDefaults(defaultsIn());
    expect(d[factKey('EquityShareCapital', 'CY', [])]).toBe('500000');
    expect(d[factKey('OtherEquity', 'PY', [])]).toBe('1000000');
    expect(d[factKey('NumberOfSharesOutstanding', 'CY', [{ axis: 'ClassesOfEquityShareCapitalAxis', member: 'EquityShares1Member' }])]).toBe('50000');
    expect(Object.keys(d).some((k) => k.includes('PreferenceShares'))).toBe(false);
    expect(Object.keys(d).some((k) => k.includes('ClassesOfShareCapitalAxis'))).toBe(false);
  }));

  it('writes an Ind AS instance: schema, namespaces, statements from the notes, derived totals', () => ia(() => {
    const out = aoc4Instance(sample(noteDefaults(defaultsIn())));
    expect(out.xml).toContain('Taxonomy/Ind/in-ci-ent-2017-03-31.xsd');
    expect(out.xml).toContain('xmlns:ind-as="http://www.icai.org/xbrl/taxonomy/2017-03-31/ind-as"');
    expect(out.xml).toMatch(/<ind-as:EquityShareCapital contextRef="[^"]+" unitRef="INR" decimals="[^"]+">500000</);
    expect(out.xml).not.toMatch(/ShareholdersFunds|in-gaap:/);
    // Equity = share capital + other equity, worked out from the calculation linkbase.
    expect(out.xml).toMatch(/<ind-as:Equity contextRef="[^"]+" unitRef="INR" decimals="[^"]+">1700000</);
    expect(out.issues.filter((i) => /not in the|not a valid/.test(i.text))).toEqual([]);
    const gi = '[700300] Disclosure of general information about company';
    expect(out.coverage[0].section).toBe(gi);
    expect(out.issues.filter((i) => i.section === gi && i.level === 'fix')).toEqual([]);
  }));

  it('unanswered yes/no questions are reported as No and flagged; Yes makes the dependent items required', () => ia(() => {
    const out = aoc4Instance(sample(noteDefaults(defaultsIn())));
    expect(out.issues.some((i) => i.level === 'look' && /not answered — reported as No/.test(i.text))).toBe(true);
    const yes = aoc4Instance(sample({ ...noteDefaults(defaultsIn()), [factKey('WhetherReductionInCapitalDoneDuringYear', 'CY', [])]: 'true' }));
    expect(yes.issues.some((i) => i.level === 'fix' && /required because “.*” is Yes/.test(i.text) && i.section.startsWith('[400100]'))).toBe(true);
  }));

  it('only the cash flow method chosen is filed', () => ia(() => {
    const out = aoc4Instance(sample(noteDefaults(defaultsIn())));
    expect(out.statuses.find((s) => s.key === '320000')?.status).toBe('required');
    expect(out.statuses.find((s) => s.key === '310000')?.status).toBe('na');
  }));
});

describe('first-time Ind AS adoption (business rule 16)', () => {
  /** Facts of an element at the start of last year (instant 31 Mar 2024), no dimensions. */
  const atOpening = (xml: string, el: string) => {
    const ids = [...xml.matchAll(/<xbrli:context id="([^"]+)">((?:(?!<\/xbrli:context>)[\s\S])*)<\/xbrli:context>/g)].filter((m) => m[2].includes('<xbrli:instant>2024-03-31</xbrli:instant>') && !m[2].includes('segment') && !m[2].includes('scenario')).map((m) => m[1]);
    return [...xml.matchAll(new RegExp(`<[\\w-]+:${el} contextRef="([^"]+)"[^>]*>([^<]*)<`, 'g'))].filter((m) => ids.includes(m[1])).map((m) => m[2]);
  };
  const opening = (): DefaultsIn => {
    const d = defaultsIn(); const f = { ...d.figures! };
    for (const [k, v] of Object.entries(f)) if (['shareCapital', 'reserves', 'ltBorrowings', 'tradePayables', 'stProvisions', 'otherCurLiab', 'totalEqLiab', 'ppe', 'tradeReceivables', 'cash', 'otherCurAssets', 'totalAssets'].includes(k)) f[k] = { ...v!, py0: v!.py };
    return { ...d, figures: f };
  };
  const recon = Object.fromEntries(Object.entries({ EquityAsPerIndianGaap: 1650000, IndAsAdjustmentForEquity: 50000, EquityAsPerIndAs: 1700000, ComprehensiveIncomeAsPerIndianGaap: 200000, IndAsAdjustmentForComprehensiveIncome: 0, ComprehensiveIncomeAsPerIndAs: 200000, ProfitLossForThePeriodAsPerIndianGaap: 200000, IndAsAdjustmentForProfitLossForThePeriod: 0, ProfitLossForThePeriodAsPerIndAs: 200000 }).map(([el, v]) => [factKey(el, 'CY', []), String(v)]));
  const yes = { [factKey('WhetherCompanyHasAdoptedIndAsFirstTime', 'CY', [])]: 'true', [factKey('EquityAsPerIndianGaap', 'PY', [])]: '1450000', ...recon };
  it('the opening balance sheet is filed for a first-time adopter: figures at the start of last year, totals worked out', () => ia(() => {
    const out = aoc4Instance(sample({ ...noteDefaults(opening()), ...yes }));
    expect(atOpening(out.xml, 'EquityShareCapital')).toEqual(['500000']);
    expect(atOpening(out.xml, 'Equity')).toEqual(['1500000']);
    expect(out.issues.filter((i) => /rule 16|Indian GAAP/.test(i.text))).toEqual([]);
  }));
  it('a missing opening figure or equity as per Indian GAAP is flagged', () => ia(() => {
    const out = aoc4Instance(sample({ ...noteDefaults(defaultsIn()), [factKey('WhetherCompanyHasAdoptedIndAsFirstTime', 'CY', [])]: 'true' }));
    expect(out.issues.some((i) => i.level === 'fix' && /opening balance sheet.*rule 16/.test(i.text))).toBe(true);
    expect(out.issues.some((i) => i.level === 'fix' && /equity as per Indian GAAP/.test(i.text))).toBe(true);
  }));
  it('not asked of a company in its second year, and not filed when it isn’t a first-time adopter', () => ia(() => {
    const second = aoc4Instance({ ...sample({ ...noteDefaults(defaultsIn()), [factKey('WhetherCompanyHasAdoptedIndAsFirstTime', 'CY', [])]: 'true' }), secondYear: true });
    expect(second.issues.some((i) => /rule 16/.test(i.text))).toBe(false);
    const no = aoc4Instance(sample(noteDefaults(opening())));
    expect(atOpening(no.xml, 'Assets')).toEqual([]);
  }));
});

// ---- A complete Ind AS company (the C&I demo company's figures in Division II), as MCA's tool v5.1 accepts it.
const figuresFull = (): Figures => {
  const f: Figures = {};
  const set = (k: string, cy: number, py: number) => { f[k] = { cy, py }; };
  set('shareCapital', 500000, 400000); set('reserves', 1200000, 1075000); set('ltBorrowings', 300000, 400000);
  set('tradePayables', 600000, 525000); set('otherCurLiab', 250000, 200000); set('stProvisions', 150000, 100000);
  set('totalEqLiab', 3000000, 2700000);
  set('ppe', 800000, 850000); set('tradeReceivables', 1100000, 950000); set('cash', 700000, 600000); set('otherCurAssets', 400000, 300000);
  set('totalAssets', 3000000, 2700000);
  set('revenue', 9000000, 8000000); set('otherIncome', 100000, 50000); set('totalIncome', 9100000, 8050000);
  set('employee', 5000000, 4500000); set('finance', 50000, 60000); set('depreciation', 150000, 140000); set('otherExpenses', 3600000, 3080000);
  set('totalExpenses', 8800000, 7780000); set('pbt', 300000, 270000); set('currentTax', 75000, 70000); set('pat', 225000, 200000);
  return f;
};
const defaultsFull = (): DefaultsIn => ({
  ...defaultsIn(), small: false, figures: figuresFull(),
  members: [{ name: 'Anita Rao', pan: 'ABCPR1234K', shareClass: 'EQUITY', shares: 30000, faceValue: 10 }, { name: 'Suresh Kumar Iyer', pan: 'ABCPI4321L', shareClass: 'EQUITY', shares: 20000, faceValue: 10 }],
  sharesPy: 40000, sharesPyOpening: 40000, pat: { cy: 225000, py: 200000 }, pbt: 300000,
});
function typedFull(): Record<string, string> {
  const k: Record<string, string> = {};
  type D = { axis: string; member?: string; typed?: string }[];
  const put = (el: string, p: 'CY' | 'PY' | 'PY0', v: string | number | boolean, dims: D = []) => { k[factKey(el, p, dims)] = String(v); };
  const both = (el: string, cy: number | string | boolean, py: number | string | boolean, dims: D = []) => { put(el, 'CY', cy, dims); put(el, 'PY', py, dims); };
  // Every required text of a note's fields, briefly (policies, Ind AS compliance, directors' report …).
  for (const n of notes()) for (const part of n.parts) if (part.kind === 'fields') for (const i of part.items) if (i.mandatory && (i.type === 'text' || i.type === 'string')) put(i.el, 'CY', 'As stated in the annual report.');
  // Statement break-ups.
  both('BalanceWithBanks', 650000, 560000); both('OtherBalancesWithBanks', 650000, 560000); both('CashOnHand', 50000, 40000);
  both('CurrentAdvances', 400000, 300000); both('OtherCurrentLiabilitiesOthers', 250000, 200000);
  both('RevenueFromSaleOfServices', 9000000, 8000000); both('DomesticRevenueServices', 9000000, 8000000); both('ExportRevenueServices', 0, 0);
  both('InterestOnFixedDepositsCurrentInvestments', 100000, 50000);
  both('SalariesAndWages', 3800000, 3500000); both('SalaryToDirectors', 1200000, 1000000);
  both('InterestExpenseNoncurrentLoansBanks', 50000, 60000);
  both('InformationTechnologyExpenses', 3045000, 2600000); both('Rent', 480000, 420000); both('PaymentsToAuditor', 75000, 60000); both('PaymentForAuditServices', 75000, 60000);
  both('CurrentTaxPertainingToCurrentYear', 75000, 70000); both('DepreciationExpense', 150000, 140000);
  // Cash flow statement (indirect), as for the C&I company.
  both('AdjustmentsForFinanceCosts', 50000, 60000); both('AdjustmentsForDepreciationAndAmortisationExpense', 150000, 140000);
  both('AdjustmentsForDecreaseIncreaseInTradeReceivablesCurrent', -150000, -150000); both('AdjustmentsForDecreaseIncreaseInOtherCurrentAssets', -100000, -50000);
  both('AdjustmentsForIncreaseDecreaseInTradePayablesCurrent', 75000, 75000); both('AdjustmentsForIncreaseDecreaseInOtherCurrentLiabilities', 50000, 55000);
  both('IncomeTaxesPaidRefundClassifiedAsOperatingActivities', 25000, 50000); both('IncomeTaxesPaidRefund', 25000, 50000);
  both('PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities', 100000, 90000);
  both('ProceedsFromIssuingSharesClassifiedAsFinancingActivities', 100000, 0); both('RepaymentsOfBorrowingsClassifiedAsFinancingActivities', 100000, 100000);
  both('DividendsPaidClassifiedAsFinancingActivities', 100000, 0); both('InterestPaidClassifiedAsFinancingActivities', 50000, 60000);
  both('CashAndCashEquivalentsCashFlowStatement', 700000, 600000); put('CashAndCashEquivalentsCashFlowStatement', 'PY0', 500000);
  // Cash flows: all from continuing operations.
  both('CashFlowsFromUsedInOperatingActivitiesContinuingOperations', 350000, 350000); both('CashFlowsFromUsedInInvestingActivitiesContinuingOperations', -100000, -90000);
  both('CashFlowsFromUsedInFinancingActivitiesContinuingOperations', -150000, -160000);
  // Income taxes: current tax only.
  both('CurrentTaxExpenseIncome', 75000, 70000);
  // Tax reconciliation: 25% of profit before tax (3,00,000 / 2,70,000), and the rest.
  both('TaxExpenseIncomeAtApplicableTaxRate', 75000, 67500); both('OtherTaxEffectsForReconciliationBetweenAccountingProfitAndTaxExpenseIncome', 0, 2500);
  // Changes in equity: retained earnings 8,75,000 → +2,00,000 → 10,75,000 → +2,25,000 − 1,00,000 dividend → 12,00,000.
  const re = [{ axis: 'ComponentsOfEquityAxis', member: 'OtherRetainedEarningMember' }];
  put('OtherEquityBalances', 'PY0', 875000, re); both('OtherEquityBalances', 1200000, 1075000, re);
  both('ProfitLossForPeriod', 225000, 200000, re); both('ChangesInComprehensiveIncomeComponents', 0, 0, re); both('FinalEquityDividendAppropriation', 100000, 0, re);
  // Borrowings: a secured rupee term loan from a bank.
  const tl = [{ axis: 'ClassificationBasedOnCurrentNoncurrentAxis', member: 'NoncurrentMember' }, { axis: 'ClassificationOfBorrowingsAxis', member: 'RupeeTermLoansFromBanksMember' }, { axis: 'SubclassificationOfBorrowingsAxis', member: 'SecuredBorrowingsMember' }];
  both('Borrowings', 300000, 400000, tl); both('NatureOfSecurity', 'Hypothecation of computers', 'Hypothecation of computers', tl);
  // Property, plant and equipment: owned computers. Gross 10,00,000 → 10,90,000 → 11,90,000; depreciation 1,00,000 → 2,40,000 → 3,90,000.
  const pc = { axis: 'ClassesOfPropertyPlantAndEquipmentAxis', member: 'ComputerEquipmentsMember' }; const owned = { axis: 'SubClassesOfPropertyPlantAndEquipmentAxis', member: 'OwnedAssetsMember' };
  const gross = [pc, owned, { axis: 'CarryingAmountAccumulatedDepreciationAndGrossCarryingAmountAxis', member: 'GrossCarryingAmountMember' }];
  const acc = [pc, owned, { axis: 'CarryingAmountAccumulatedDepreciationAndGrossCarryingAmountAxis', member: 'AccumulatedDepreciationAndImpairmentMember' }];
  put('PropertyPlantAndEquipment', 'PY0', 1000000, gross); both('AdditionsOtherThanThroughBusinessCombinationsPropertyPlantAndEquipment', 100000, 90000, gross); both('PropertyPlantAndEquipment', 1190000, 1090000, gross);
  put('PropertyPlantAndEquipment', 'PY0', 100000, acc); both('DepreciationPropertyPlantAndEquipment', 150000, 140000, acc); both('DepreciationRecognisedInProfitOrLoss', 150000, 140000, acc); both('PropertyPlantAndEquipment', 390000, 240000, acc);
  for (const el of ['MeasurementBasesPropertyPlantAndEquipment', 'DepreciationMethodPropertyPlantAndEquipment']) both(el, el.startsWith('Measurement') ? 'Cost' : 'Written down value', el.startsWith('Measurement') ? 'Cost' : 'Written down value', [pc, owned]);
  both('UsefulLivesOrDepreciationRatesPropertyPlantAndEquipment', '3 years', '3 years', [pc, owned]); both('WhetherPropertyPlantAndEquipmentAreStatedAtRevaluedAmount', false, false, [pc, owned]);
  // Earnings per share (one class of equity shares).
  const eq = [{ axis: 'ClassesOfEquityShareCapitalAxis', member: 'EquityShares1Member' }];
  both('BasicEarningsLossPerShareFromContinuingOperations', 4.5, 5, eq); both('DilutedEarningsLossPerShareFromContinuingOperations', 4.5, 5, eq);
  // Financial assets (receivables and cash, at amortised cost) and liabilities (borrowings and payables).
  const cat = { axis: 'CategoriesOfFinancialAssetsAxis', member: 'FinancialAssetsAtAmortisedCostCategoryMember' };
  both('FinancialAssets', 1100000, 950000, [{ axis: 'ClassesOfFinancialAssetsAxis', member: 'TradeReceivablesMember' }, cat]);
  both('FinancialAssets', 700000, 600000, [{ axis: 'ClassesOfFinancialAssetsAxis', member: 'OtherFinancialAssetsAtAmortisedCostClass1Member' }, cat]);
  both('DescriptionOfOtherFinancialAssetsAtAmortisedCostClass', 'Cash and cash equivalents', 'Cash and cash equivalents', [{ axis: 'ClassesOfFinancialAssetsAxis', member: 'OtherFinancialAssetsAtAmortisedCostClass1Member' }, cat]);
  both('FinancialLiabilities', 900000, 925000, [{ axis: 'ClassesOfFinancialLiabilitiesAxis', member: 'FinancialLiabilitiesAtAmortisedCostMember' }, { axis: 'CategoriesOfFinancialLiabilitiesAxis', member: 'FinancialLiabilitiesAtAmortisedCostCategoryMember' }]);
  // Trade receivables: current, unsecured, considered good.
  const tr = [{ axis: 'ClassificationBasedOnCurrentNoncurrentAxis', member: 'CurrentMember' }, { axis: 'ClassificationOfAssetsBasedOnSecurityAxis', member: 'UnsecuredConsideredGoodMember' }];
  for (const [el, cy, py] of [['TradeReceivablesGross', 1100000, 950000], ['AllowanceForBadAndDoubtfulDebts', 0, 0], ['TradeReceivables', 1100000, 950000], ['TradeReceivablesDueByDirectors', 0, 0], ['TradeReceivablesDueByOtherOfficers', 0, 0], ['TradeReceivablesDueByFirmsInWhichAnyDirectorIsPartner', 0, 0]] as const) both(el, cy, py, tr);
  // Advances: current, unsecured — advances to suppliers.
  both('Advances', 400000, 300000, [{ axis: 'ClassificationBasedOnCurrentNoncurrentAxis', member: 'CurrentMember' }, { axis: 'ClassificationOfAdvancesAxis', member: 'AdvancesGivenSuppliersMember' }, { axis: 'ClassificationOfAssetsBasedOnSecurityAxis', member: 'UnsecuredConsideredGoodMember' }]);
  // Provisions: current tax.
  both('ProvisionForOtherTax', 150000, 100000, [{ axis: 'ClassificationBasedOnCurrentNoncurrentAxis', member: 'CurrentMember' }]);
  // Other current liabilities, others: accrued expenses.
  const ocl = [{ axis: 'OtherCurrentLiabilitiesOthersAxis', typed: '1' }];
  both('DescriptionOfOtherCurrentLiabilitiesOthers', 'Accrued expenses', 'Accrued expenses', ocl); both('OtherCurrentLiabilitiesOthers', 250000, 200000, ocl);
  // Principal business activity and principal service.
  const ba = [{ axis: 'PrincipalBusinessActivitiesOfCompanyAxis', member: 'ProductOrService1Member' }];
  put('NameOfMainProductOrService', 'CY', 'IT consulting', ba); put('DescriptionOfMainProductOrService', 'CY', 'Software consulting services', ba); put('NICCodeOfProductOrService', 'CY', '62020', ba); put('PercentageToTotalTurnoverOfCompany', 'CY', 1, ba);
  const ps = [{ axis: 'TypesOfPrincipalProductOrServicesAxis', typed: '1' }];
  put('ProductOrServiceCategoryITC4DigitCode', 'CY', '9983', ps); put('DescriptionOfProductOrServiceCategory', 'CY', 'Software services', ps); put('TurnoverOfProductOrServiceCategory', 'CY', 9000000, ps);
  put('HighestTurnoverContributingProductOrServiceITC8DigitCode', 'CY', '99831310', ps); put('DescriptionOfProductOrService', 'CY', 'IT consulting', ps); put('TurnoverOfHighestContributingProductOrService', 'CY', 9000000, ps);
  // KMP: date of birth and qualification.
  const kmp = [{ axis: 'KeyManagerialPersonnelsAndDirectorsAxis', typed: '1' }];
  put('DateOfBirthOfKeyManagerialPersonnelOrDirector', 'CY', '1975-04-02', kmp); put('QualificationOfKeyManagerialPersonnelOrDirector', 'CY', 'Graduate', kmp);
  for (const el of ['DepreciationMethodInvestmentPropertyCostModel', 'UsefulLivesOrDepreciationRatesInvestmentPropertyCostModel', 'DepreciationMethodBiologicalAssetsOtherThanBearerPlantsAtCost', 'UsefulLivesOrDepreciationRatesBiologicalAssetsOtherThanBearerPlantsAtCost']) both(el, 'Not applicable', 'Not applicable');
  return k;
}
export const fullIndAs = () => ia(() => ({ ...sample({ ...noteDefaults(defaultsFull()), ...typedFull() }), figures: figuresFull() }));

describe('a complete Ind AS company', () => {
  it('passes every rule checked here', () => ia(() => {
    const out = aoc4Instance(fullIndAs());
    if (process.env.XBRL_OUT_IA) writeFileSync(process.env.XBRL_OUT_IA, out.xml);
    expect(out.issues.filter((i) => i.level === 'fix').map((i) => i.text)).toEqual([]);
  }));
  it('passes with its P&L break-ups taken from its trial balance', () => ia(() => {
    const s = fullIndAs();
    const out = aoc4Instance({ ...s, notes: withTbBreakups(s.notes, 'indas2017') });
    if (process.env.XBRL_OUT_IA_TB) writeFileSync(process.env.XBRL_OUT_IA_TB, out.xml);
    expect(out.issues.filter((i) => i.level === 'fix').map((i) => i.text)).toEqual([]);
    expect(out.xml).toMatch(/<ind-as:MiscellaneousExpenses [^>]*>45000</);
  }));
});

// The same company's consolidated document: a wholly owned subsidiary with nothing of its own yet.
function typedFullCfs(): Record<string, string> {
  const k = ia(() => typedFull());
  return k;
}
export const fullIndAsCfs = () => withPack('indas2017', () => {
  const f = figuresFull(); f.minorityInterest = { cy: 0, py: 0 }; f.minorityProfit = { cy: 0, py: 0 };
  const s = sample({ ...noteDefaults({ ...defaultsFull(), figures: f }), ...typedFullCfs() });
  return { ...s, figures: f };
}, 'consolidated');

describe('a complete Ind AS group (consolidated document)', () => {
  it('passes every rule checked here', () => withPack('indas2017', () => {
    const out = aoc4Instance(fullIndAsCfs());
    if (process.env.XBRL_OUT_IA_CFS) writeFileSync(process.env.XBRL_OUT_IA_CFS, out.xml);
    expect(out.issues.filter((i) => i.level === 'fix').map((i) => i.text)).toEqual([]);
  }, 'consolidated'));
});

// The same company adopting Ind AS for the first time: the balance sheet at the date of transition (31 Mar 2024) and
// the reconciliations from Indian GAAP. Opening: equity 4,00,000 + 8,75,000; borrowings 5,00,000; payables 4,50,000;
// other current liabilities 1,45,000; provisions 80,000 = 24,50,000 = PPE 9,00,000 + receivables 8,00,000 + cash
// 5,00,000 + other current assets 2,50,000 (the cash flow statement's working capital changes come from these).
export const fullIndAsFta = () => ia(() => {
  const f = figuresFull();
  const py0: Record<string, number> = { shareCapital: 400000, reserves: 875000, ltBorrowings: 500000, tradePayables: 450000, otherCurLiab: 145000, stProvisions: 80000, totalEqLiab: 2450000, ppe: 900000, tradeReceivables: 800000, cash: 500000, otherCurAssets: 250000, totalAssets: 2450000 };
  for (const [k, v] of Object.entries(py0)) f[k] = { ...f[k]!, py0: v };
  const k: Record<string, string> = { ...noteDefaults({ ...defaultsFull(), figures: f }), ...typedFull() };
  const put = (el: string, p: 'CY' | 'PY' | 'PY0', v: string | number | boolean, dims: { axis: string; member?: string; typed?: string }[] = []) => { k[factKey(el, p, dims)] = String(v); };
  put('WhetherCompanyHasAdoptedIndAsFirstTime', 'CY', true); put('WhetherCompanyHasAdoptedIndAsFirstTime', 'PY', true);
  // Reconciliations: no Ind AS adjustments for this company (cost basis throughout), so Indian GAAP = Ind AS.
  for (const [el, cy, py] of [['EquityAsPerIndianGaap', 1700000, 1475000], ['IndAsAdjustmentForEquity', 0, 0], ['EquityAsPerIndAs', 1700000, 1475000],
    ['ComprehensiveIncomeAsPerIndianGaap', 225000, 200000], ['IndAsAdjustmentForComprehensiveIncome', 0, 0], ['ComprehensiveIncomeAsPerIndAs', 225000, 200000],
    ['ProfitLossForThePeriodAsPerIndianGaap', 225000, 200000], ['IndAsAdjustmentForProfitLossForThePeriod', 0, 0], ['ProfitLossForThePeriodAsPerIndAs', 225000, 200000]] as const) { put(el, 'CY', cy); put(el, 'PY', py); }
  // Opening break-ups at the date of transition, as for the other dates.
  put('BalanceWithBanks', 'PY0', 460000); put('OtherBalancesWithBanks', 'PY0', 460000); put('CashOnHand', 'PY0', 40000);
  put('CurrentAdvances', 'PY0', 250000); put('OtherCurrentLiabilitiesOthers', 'PY0', 145000);
  return { ...sample(k), figures: f };
});

describe('a complete first-time Ind AS adopter', () => {
  it('passes every rule checked here', () => ia(() => {
    const out = aoc4Instance(fullIndAsFta());
    if (process.env.XBRL_OUT_IA_FTA) writeFileSync(process.env.XBRL_OUT_IA_FTA, out.xml);
    expect(out.issues.filter((i) => i.level === 'fix').map((i) => i.text)).toEqual([]);
  }));
});
