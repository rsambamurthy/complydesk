import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { aoc4Instance, type XbrlData } from '../src/xbrl/aoc4.js';
import { checkFact } from '../src/xbrl/instance.js';
import { withPack } from '../src/xbrl/pack.js';
import { checkDims, label, members, requiredItems } from '../src/xbrl/taxonomy.js';
import { notes, noteByKey, decode, encode, factKey, parseKey, belongsTo } from '../src/xbrl/notes.js';
import { noteDefaults, type DefaultsIn } from '../src/xbrl/noteDefaults.js';
import { catalogue, toKeys } from '../src/extract/notesReader.js';
import type { Figures } from '../src/financials/statements.js';
import { withTbBreakups } from './fixtures/tbDemo.js';

const figures = (): Figures => {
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
const defaultsIn = (): DefaultsIn => ({
  fy: 2025, firstYear: false, opc: false, small: true, privateCo: true,
  members: [{ name: 'Anita Rao', pan: 'ABCPR1234K', shareClass: 'EQUITY', shares: 30000, faceValue: 10 }, { name: 'Suresh Kumar Iyer', pan: 'ABCPI4321L', shareClass: 'EQUITY', shares: 20000, faceValue: 10 }],
  authorisedCapital: 1000000, sharesPy: 40000, sharesPyOpening: 40000,
  officers: [
    { name: 'Anita Rao', din: '01234567', pan: 'ABCPR1234K', dob: '1975-04-02', designation: 'MANAGING_DIRECTOR' },
    { name: 'Suresh Kumar Iyer', din: '07654321', pan: 'ABCPI4321L', dob: '1970-09-15', designation: 'DIRECTOR' },
  ],
  signers: [{ name: 'Anita Rao', din: '01234567', designation: 'Managing Director', date: '2026-08-20' }], boardMeetings: 4, boardReportDate: '2026-08-20',
  pat: { cy: 225000, py: 200000 }, csr: 0, paidUp: 500000, reserves: 1200000, borrowings: 300000, revenue: 9000000, pbt: 300000,
});

/** What a person types on the notes of this small software company (everything the defaults don't give). */
function typed(): Record<string, string> {
  const k: Record<string, string> = {};
  const put = (el: string, p: 'CY' | 'PY' | 'PY0', v: string | number | boolean, dims: { axis: string; member?: string; typed?: string }[] = []) => { k[factKey(el, p, dims)] = String(v); };
  // Reserves: surplus only. 8,75,000 → +2,00,000 → 10,75,000 → +2,25,000 − 1,00,000 dividend → 12,00,000.
  const sur = [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }];
  put('Reserves', 'PY0', 875000, sur); put('Reserves', 'PY', 1075000, sur); put('Reserves', 'CY', 1200000, sur);
  put('FinalEquityDividendAppropriation', 'CY', 100000, sur);
  // Borrowings: a secured rupee term loan from a bank.
  const tl = [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'LongTermMember' }, { axis: 'ClassificationOfBorrowingsAxis', member: 'RupeeTermLoansFromBanksMember' }, { axis: 'SubclassificationOfBorrowingsAxis', member: 'SecuredBorrowingsMember' }];
  put('Borrowings', 'CY', 300000, tl); put('Borrowings', 'PY', 400000, tl); put('NatureOfSecurity', 'CY', 'Hypothecation of computers', tl);
  // Short-term provisions: current tax.
  const st = [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'ShortTermMember' }];
  put('ProvisionForCurrentTax', 'CY', 150000, st); put('ProvisionForCurrentTax', 'PY', 100000, st);
  // Trade receivables: unsecured, considered good.
  const tr = [{ axis: 'ClassificationOfAssetsBasedOnSecurityAxis', member: 'UnsecuredConsideredGoodMember' }];
  for (const [el, cy, py] of [['TradeReceivablesGross', 1100000, 950000], ['AllowanceForBadAndDoubtfulDebts', 0, 0], ['TradeReceivables', 1100000, 950000], ['TradeReceivablesDueByDirectors', 0, 0], ['TradeReceivablesDueByOtherOfficers', 0, 0], ['TradeReceivablesDueByFirmsOrCompaniesInWhichAnyDirectorIsPartnerOrDirector', 0, 0]] as const) { put(el, 'CY', cy, tr); put(el, 'PY', py, tr); }
  // Tangible assets: computers. Gross 10,00,000 → +90,000 → 10,90,000 → +1,00,000 → 11,90,000; depreciation 1,40,000 then 1,50,000.
  const pc = { axis: 'ClassesOfTangibleAssetsAxis', member: 'ComputerEquipmentsMember' };
  const owned = { axis: 'SubClassesOfTangibleAssetsAxis', member: 'OwnedAssetsMember' };
  const gross = [pc, owned, { axis: 'CarryingAmountAccumulatedDepreciationAndGrossCarryingAmountAxis', member: 'GrossCarryingAmountMember' }];
  const acc = [pc, owned, { axis: 'CarryingAmountAccumulatedDepreciationAndGrossCarryingAmountAxis', member: 'AccumulatedDepreciationAndImpairmentMember' }];
  put('TangibleAssets', 'PY0', 1000000, gross); put('AdditionsOtherThanThroughBusinessCombinationsTangibleAssets', 'PY', 90000, gross); put('TangibleAssets', 'PY', 1090000, gross);
  put('AdditionsOtherThanThroughBusinessCombinationsTangibleAssets', 'CY', 100000, gross); put('TangibleAssets', 'CY', 1190000, gross);
  put('TangibleAssets', 'PY0', 100000, acc); put('DepreciationTangibleAssets', 'PY', 140000, acc); put('TangibleAssets', 'PY', 240000, acc);
  put('DepreciationTangibleAssets', 'CY', 150000, acc); put('TangibleAssets', 'CY', 390000, acc);
  for (const p of ['CY', 'PY'] as const) { put('DepreciationMethodTangibleAssets', p, 'Written down value', [pc, owned]); put('UsefulLivesOrDepreciationRatesTangibleAssets', p, '3 years', [pc, owned]); }
  // Text notes and the yes / no questions.
  for (const el of ['DisclosureOfAccountingPoliciesChangeInAccountingPoliciesAndChangesInEstimatesExplanatoryTextBlock', 'DisclosureOfEmployeeBenefitsExplanatoryTextBlock', 'DisclosureOfRevenueExplanatoryTextBlock', 'DisclosureInAuditorsReportExplanatoryTextBlock']) put(el, 'CY', 'As stated in the notes to accounts.');
  for (const el of ['WhetherAnyOperatingLeaseHasBeenConvertedToFinancialLeaseOrViceVersa', 'WhetherThereAreAnyRelatedPartyTransactionsDuringYear', 'WhetherCompanyIsSubsidiaryCompany', 'WhetherCompanyHasInvestedInAssociates', 'WhetherCompanyHasAssociatesWhichAreYetToCommenceOperations', 'WhetherCompanyHasInvestedInJointVentures', 'WhetherCompanyHasJointVenturesWhichAreYetToCommenceOperations', 'WhetherCompanyHasJointVenturesLiquidatedOrSoldDuringYear', 'WhetherCompanyHasSubsidiaryCompanies', 'WhetherCompanyHasSubsidiaryCompaniesWhichAreYetToCommenceOperations', 'WhetherCompanyHasSubsidiaryCompaniesLiquidatedOrSoldDuringYear', 'WhetherAuditorsReportHasBeenQualifiedOrHasAnyReservationsOrContainsAdverseRemarks', 'WhetherMaintenanceOfCostRecordsByCompanyHasBeenMandatedUnderCompaniesCostRecordsAndAuditRules2014', 'WhetherThereAreContractsArrangementsTransactionsNotAtArmsLengthBasis', 'WhetherThereAreMaterialContractsArrangementsTransactionsAtArmsLengthBasis']) put(el, 'CY', false);
  // Directors and KMP: qualification and pay.
  for (const n of ['1', '2']) { const d = [{ axis: 'KeyManagerialPersonnelsAndDirectorsAxis', typed: n }]; put('QualificationOfKeyManagerialPersonnelOrDirector', 'CY', 'Graduate', d); put('GrossSalaryToKeyManagerialPersonnelOrDirector', 'CY', n === '1' ? 1200000 : 0, d); put('KeyManagerialPersonnelOrDirectorRemuneration', 'CY', n === '1' ? 1200000 : 0, d); put('SalaryKeyManagerialPersonnelOrDirector', 'CY', n === '1' ? 1200000 : 0, d); }
  // Principal service.
  const ps = [{ axis: 'TypesOfPrincipalProductOrServicesAxis', typed: '1' }];
  put('ProductOrServiceCategoryITC4DigitCode', 'CY', '9983', ps); put('DescriptionOfProductOrServiceCategory', 'CY', 'Software services', ps); put('TurnoverOfProductOrServiceCategory', 'CY', 9000000, ps);
  put('HighestTurnoverContributingProductOrServiceITC8DigitCode', 'CY', '99831310', ps); put('DescriptionOfProductOrService', 'CY', 'IT consulting', ps); put('TurnoverOfHighestContributingProductOrService', 'CY', 9000000, ps);
  // Directors' report: principal business activity (business rules v1.3: main product / service with NIC code).
  const ba = [{ axis: 'PrincipalBusinessActivitiesOfCompanyAxis', member: 'ProductOrService1Member' }];
  put('NameOfMainProductOrService', 'CY', 'IT consulting', ba); put('DescriptionOfMainProductOrService', 'CY', 'Software consulting services', ba);
  put('NICCodeOfProductOrService', 'CY', '62020', ba); put('PercentageToTotalTurnoverOfCompany', 'CY', 1, ba);
  // Break-ups MCA's tool asks for under every statement line (a total needs at least one of its parts, and parts add up).
  const both = (el: string, cy: number, py: number, dims: { axis: string; member?: string; typed?: string }[] = []) => { put(el, 'CY', cy, dims); put(el, 'PY', py, dims); };
  both('OtherPayablesCurrent', 250000, 200000); both('AccruedExpensesPayable', 250000, 200000); // other current liabilities
  both('BalanceWithBanks', 650000, 560000); both('OtherBalancesWithBanks', 650000, 560000); both('CashOnHand', 50000, 40000);
  both('TradeReceivablesGross', 1100000, 950000); both('AllowanceForBadAndDoubtfulDebts', 0, 0);
  both('UnbilledRevenue', 400000, 300000);                            // other current assets
  both('RevenueFromSaleOfServicesGross', 9000000, 8000000); both('RevenueInformationTechnologyConsultancy', 9000000, 8000000); both('DomesticRevenueServices', 9000000, 8000000); both('ExportRevenueServices', 0, 0);
  both('InterestOnFixedDepositsCurrentInvestments', 100000, 50000);   // other income: interest on deposits
  both('SalariesAndWages', 3800000, 3500000); both('RemunerationToDirectors', 1200000, 1000000); both('SalaryToDirectors', 1200000, 1000000);
  both('InterestExpenseLongTermLoansBanks', 50000, 60000);
  both('InformationTechnologyExpenses', 3045000, 2600000); both('Rent', 480000, 420000);            // with rent 4,80,000 / 4,20,000 and the auditor
  both('PaymentForAuditServices', 75000, 60000);
  both('CurrentTaxPertainingToCurrentYear', 75000, 70000);
  // Cash flow statement (indirect): CY net +1,00,000 (6,00,000 → 7,00,000); PY net +1,00,000 (5,00,000 → 6,00,000).
  both('AdjustmentsForFinanceCosts', 50000, 60000); both('AdjustmentsForDepreciationAndAmortisationExpense', 150000, 140000);
  both('AdjustmentsForDecreaseIncreaseInTradeReceivables', -150000, -150000); both('AdjustmentsForDecreaseIncreaseInOtherCurrentAssets', -100000, -50000);
  both('AdjustmentsForIncreaseDecreaseInTradePayables', 75000, 75000); both('AdjustmentsForIncreaseDecreaseInOtherCurrentLiabilities', 50000, 55000);
  both('IncomeTaxesPaidRefundClassifiedAsOperatingActivities', 25000, 50000); both('IncomeTaxesPaidRefund', 25000, 50000);
  both('PurchaseOfTangibleAssetsClassifiedAsInvestingActivities', 100000, 90000);
  both('ProceedsFromIssuingShares', 100000, 0); both('RepaymentsOfBorrowingsClassifiedAsFinancingActivities', 100000, 100000);
  both('DividendsPaidClassifiedAsFinancingActivities', 100000, 0); both('InterestPaidClassifiedAsFinancingActivities', 50000, 60000);
  both('CashAndCashEquivalentsCashFlowStatement', 700000, 600000); put('CashAndCashEquivalentsCashFlowStatement', 'PY0', 500000); put('CashAndCashEquivalents', 'PY0', 500000); put('CashAndBankBalances', 'PY0', 500000);
  // Yes / no answers for the previous year too.
  for (const el of ['WhetherAnyOperatingLeaseHasBeenConvertedToFinancialLeaseOrViceVersa', 'WhetherThereAreAnyRelatedPartyTransactionsDuringYear', 'WhetherCompanyIsSubsidiaryCompany', 'WhetherMaintenanceOfCostRecordsByCompanyHasBeenMandatedUnderCompaniesCostRecordsAndAuditRules2014', 'WhetherMoneyRaisedFromPublicOfferingDuringYear']) put(el, 'PY', false);
  put('WhetherThereAreAnyShareholdersHoldingMoreThanFivePerCentSharesInCompany', 'PY', true);
  // The previous year's shareholders over 5% (40,000 shares: 30,000 and 10,000).
  for (const [i, name, pan, shares] of [[1, 'Anita Rao', 'ABCPR1234K', 30000], [2, 'Suresh Kumar Iyer', 'ABCPI4321L', 10000]] as const) {
    const hd = [{ axis: 'ClassesOfShareCapitalAxis', member: 'EquityShares1Member' }, { axis: 'NameOfShareholderAxis', member: `Shareholder${i}Member` }];
    put('TypeOfShare', 'PY', 'Equity shares', hd); put('NameOfShareholder', 'PY', name, hd); put('PANOfShareholder', 'PY', pan, hd); put('CountryOfIncorporationOrResidenceOfShareholder', 'PY', 'INDIA', hd);
    put('NumberOfSharesHeldInCompany', 'PY', shares, hd); put('PercentageOfShareholdingInCompany', 'PY', shares / 40000, hd);
  }
  // Directors' report: every mandatory text, briefly.
  for (const el of noteByKey('400400')!.parts.flatMap((p) => p.items).filter((i) => i.mandatory && (i.type === 'text' || i.type === 'string')).map((i) => i.el)) put(el, 'CY', 'Nil');
  return k;
}

const sample = (notes: Record<string, string>): XbrlData => ({
  fy: 2025, firstYear: false,
  company: { cin: 'U72900TN2015PTC101234', name: 'Kaveri Software Private Limited', pan: 'AABCK1234C', address: '12, Anna Salai, Chennai 600002', incorporationDate: '2015-06-10', category: 'Company limited by shares, Indian Non-Government company', listed: false, industry: 'Commercial and Industrial' },
  details: { rounding: 'Lakhs', employees: 42, boardMeetingDate: '2026-08-20', cashFlowMethod: 'Indirect Method', booksElectronic: false, sustainabilityReport: false },
  figures: figures(),
  extra: { revServices: { cy: 9000000, py: 8000000 }, csr: { cy: 0, py: 0 }, epsBasic: { cy: 4.5, py: 5 }, epsDiluted: { cy: 4.5, py: 5 } },
  par: 10, notes, size: { opc: false, small: true },
  signatories: { directors: [{ name: 'Anita Rao', din: '01234567', designation: 'Managing Director', date: '2026-08-20' }], cs: null, cfo: null },
  auditor: { category: 'Auditors firm', firmName: 'R K & Co', signingName: 'Ramesh Kumar', frn: '012345S', membershipNo: '212345', address: 'Chennai', pan: 'AAAFR1234K', adt1Srn: 'A12345678', reportDate: '2026-08-20', bsSignDate: '2026-08-20' },
});
const full = () => sample({ ...noteDefaults(defaultsIn()), ...typed() });
/** The group: the company and a wholly owned subsidiary with nothing of its own yet (same figures, no minority). */
function typedCfs(): Record<string, string> {
  const k = withPack('ci2016', () => typed());   // standalone notes as typed; the consolidated document keeps what applies
  const put = (el: string, v: string | number | boolean, dims: { axis: string; typed?: string }[] = []) => { k[factKey(el, 'CY', dims)] = String(v); };
  put('WhetherConsolidatedFinancialStatementsIsApplicableOnCompany', true);
  put('DescriptionOfReasonForNotConsolidatingSubsidiary', 'Not applicable: every subsidiary is consolidated.');
  put('DescriptionOfFactThatUniformAccountingPoliciesAreNotAdoptedForConsolidatedFinancialStatements', 'Not applicable: uniform accounting policies are followed.');
  const sub = [{ axis: 'SubsidiariesAxis', typed: '1' }];
  put('NameOfSubsidiaryConsolidated', 'Kaveri Cloud Services Private Limited', sub); put('CountryOfIncorporationOrResidenceOfSubsidiaryConsolidated', 'INDIA', sub);
  put('ProportionOfOwnershipInterestInSubsidiaryConsolidated', 1, sub); put('ProportionOfVotingPowerHeldInSubsidiaryConsolidated', 1, sub);
  put('DescriptionOfNatureOfRelationshipWithSubsidiaryWhereParentHasDirectlyOrIndirectlyLessThanHalfOfVotingPower', 'Not applicable', sub);
  put('EffectOnFinancialPositionOnAcquisitionOrDisposal', 0, sub); put('EffectOnResultsForReportingPeriodOnAcquisitionOrDisposal', 0, sub); put('EffectOnResultsForCorrespondingPreviousPeriodOnAcquisitionOrDisposal', 0, sub);
  put('EndOfReportingPeriodOfFinancialStatementsOfSubsidiaryWhenDifferentFromParent', '2026-03-31', sub);
  // Entities consolidated: the parent holds all of the group's net assets (17,00,000) and profit (2,25,000).
  for (const [n, name, type, assets, profit] of [['1', 'Kaveri Software Private Limited', 'Parent', 1700000, 225000], ['2', 'Kaveri Cloud Services Private Limited', 'Indian Subsidiary', 0, 0]] as const) {
    const e = [{ axis: 'EntitiesConsolidatedAxis', typed: n }];
    put('NameOfEntityConsolidated', name, e); put('TypeOfEntityConsolidated', type, e);
    put('AmountOfNetAssetsOfEntityConsolidated', assets, e); put('NetAssetsOfEntityAsPercentageOfConsolidatedNetAssets', assets ? 1 : 0, e);
    put('AmountOfShareInProfitOrLossOfEntityConsolidated', profit, e); put('ShareInProfitOrLossOfEntityAsPercentageOfConsolidatedProfitOrLoss', profit ? 1 : 0, e);
  }
  return k;
}
const fullCfs = () => withPack('ci2016', () => { const s = sample({ ...noteDefaults(defaultsIn()), ...typedCfs() }); s.figures.minorityInterest = { cy: 0, py: 0 }; s.figures.minorityProfit = { cy: 0, py: 0 }; return s; }, 'consolidated');

describe('taxonomy tables (definition linkbase)', () => {
  it('knows which axes and members each element may carry', () => {
    expect(checkDims('Reserves', [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }])).toBeNull();
    expect(checkDims('Reserves', [{ axis: 'ComponentsOfReservesAxis', member: 'EquitySharesMember' }])).toMatch(/not a member/);
    expect(checkDims('Reserves', [{ axis: 'ClassesOfShareCapitalAxis', member: 'EquityShares1Member' }])).toMatch(/has no/);
    expect(checkDims('ShareCapital', [])).toBeNull();
    expect(checkDims('NameOfRelatedParty', [])).toMatch(/needs CategoriesOfRelatedPartiesAxis/);
  });
  it('applies notAll exclusions (securities premium items only on the securities premium reserve)', () => {
    expect(checkDims('SecuritiesPremiumAdjustedBonusShares', [{ axis: 'ComponentsOfReservesAxis', member: 'SecuritiesPremiumAccountMember' }])).toBeNull();
    expect(checkDims('SecuritiesPremiumAdjustedBonusShares', [{ axis: 'ComponentsOfReservesAxis', member: 'GeneralReserveMember' }])).toMatch(/can't be reported/);
  });
  it('the writer refuses facts the tables don’t allow', () => {
    expect(checkFact({ section: 's', concept: 'Borrowings', period: 'CY', value: 1, dims: [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }] })).toMatch(/has no ComponentsOfReservesAxis/);
  });
  it('labels, members and MCA’s required line items', () => {
    expect(label('ProvisionForCurrentTax')).toBe('Provision for current tax');
    expect(members('StatementOfChangesInReservesTable', 'ComponentsOfReservesAxis').find((m) => m.member === 'GeneralReserveMember')?.parent).toBe('OtherReservesMember');
    expect(requiredItems('SubclassificationOfTradeReceivablesTable')).toContain('AllowanceForBadAndDoubtfulDebts');
    expect(requiredItems('DetailsOfDirectorsSigningBoardReportTable')).not.toContain('MiddleNameOfDirector');
  });
});

describe('notes', () => {
  it('cover every standalone role of the taxonomy, consolidated statements excluded', () => {
    const roles = notes().map((n) => n.role);
    for (const r of ['100400', '200100', '200200', '200300', '200600', '201000', '201600', '300500', '300700', '301000', '400400', '400500']) expect(roles).toContain(r);
    expect(roles).not.toContain('202600');
    expect(notes().flatMap((n) => n.parts).filter((p) => p.kind === 'table').length).toBeGreaterThan(70);
  });
  it('keys ⇄ structured values round-trip', () => {
    const note = noteByKey('200200')!;
    const keys = { [factKey('Reserves', 'CY', [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }])]: '100', [factKey('Reserves', 'PY0', [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }])]: '50' };
    const v = decode(note, keys);
    expect((v.reserves as any[])[0].dims).toEqual({ ComponentsOfReservesAxis: 'SurplusMember' });
    expect(encode(note, v).keys).toEqual(keys);
    expect(parseKey('Borrowings@PY|A=B,C=#2')).toEqual({ el: 'Borrowings', p: 'PY', dims: [{ axis: 'A', member: 'B' }, { axis: 'C', typed: '2' }] });
    expect(belongsTo(note, Object.keys(keys)[0])).toBe(true);
    expect(belongsTo(noteByKey('200300')!, Object.keys(keys)[0])).toBe(false);
  });
  it('encode checks values and rows', () => {
    const note = noteByKey('200300')!;
    const r = encode(note, { borrowings: [{ dims: { ClassificationBasedOnTimePeriodAxis: 'LongTermMember' }, cells: {} }] } as any);
    expect(Object.keys(r.errors)[0]).toMatch(/ClassificationOfBorrowingsAxis/);
    const bad = encode(noteByKey('300500')!, { fields: { Rent: { CY: 'twelve' } } });
    expect(bad.errors['fields.Rent.CY']).toBe('Enter a number');
  });
});

describe('notes from the records', () => {
  it('share classes, the reconciliation, shareholders over 5%, KMP, board report and size answers', () => {
    const d = noteDefaults(defaultsIn());
    const e1 = [{ axis: 'ClassesOfShareCapitalAxis', member: 'EquityShares1Member' }];
    expect(d[factKey('NumberOfSharesPaidUp', 'CY', e1)]).toBe('50000');
    expect(d[factKey('ValueOfSharesAuthorised', 'CY', e1)]).toBe('1000000');
    expect(d[factKey('NumberOfSharesOutstanding', 'PY0', e1)]).toBe('40000');
    expect(d[factKey('NumberOfOtherIssuesOfShares', 'CY', e1)]).toBe('10000');
    expect(d[factKey('NameOfShareholder', 'CY', [...e1, { axis: 'NameOfShareholderAxis', member: 'Shareholder1Member' }])]).toBe('Anita Rao');
    expect(d[factKey('PercentageOfShareholdingInCompany', 'CY', [...e1, { axis: 'NameOfShareholderAxis', member: 'Shareholder1Member' }])]).toBe('0.6');
    expect(d[factKey('DesignationOfKeyManagerialPersonnelOrDirector', 'CY', [{ axis: 'KeyManagerialPersonnelsAndDirectorsAxis', typed: '1' }])]).toBe('Managing Director');
    expect(d[factKey('SharesHeldByKeyManagerialPersonnelOrDirector', 'CY', [{ axis: 'KeyManagerialPersonnelsAndDirectorsAxis', typed: '1' }])]).toBe('30000');
    expect(d[factKey('NumberOfMeetingsOfBoard', 'CY')]).toBe('4');
    expect(d[factKey('WhetherCashFlowStatementIsApplicableOnCompany', 'CY')]).toBe('false');
    expect(d[factKey('WhetherCompaniesAuditorsReportOrderIsApplicableOnCompany', 'CY')]).toBe('false');
    expect(d[factKey('ProfitLossForPeriod', 'CY', [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }])]).toBe('225000');
  });
});

describe('AOC-4 XBRL with notes', () => {
  it('a small company with its notes filled in passes every rule checked here', () => {
    const out = aoc4Instance(full());
    if (process.env.XBRL_OUT) writeFileSync(process.env.XBRL_OUT, out.xml);
    expect(out.issues.filter((i) => i.level === 'fix')).toEqual([]);
    expect(out.facts).toBeGreaterThan(450);
    expect(out.coverage.filter((c) => c.status !== 'done')).toEqual([]);
  });
  it('the same company with its P&L break-ups taken from its trial balance passes every rule checked here', () => {
    const s = full();
    const out = aoc4Instance({ ...s, notes: withTbBreakups(s.notes, 'ci2016') });
    if (process.env.XBRL_OUT_TB) writeFileSync(process.env.XBRL_OUT_TB, out.xml);
    expect(out.issues.filter((i) => i.level === 'fix')).toEqual([]);
    expect(out.xml).toMatch(/<in-gaap:MiscellaneousExpenses [^>]*>45000</);
  });
  it('the same company’s consolidated document (a wholly owned subsidiary) passes every rule checked here', () => withPack('ci2016', () => {
    const out = aoc4Instance(fullCfs());
    if (process.env.XBRL_OUT_CFS) writeFileSync(process.env.XBRL_OUT_CFS, out.xml);
    expect(out.issues.filter((i) => i.level === 'fix')).toEqual([]);
  }, 'consolidated'));
  it('works out carrying amounts, parent members and calculation totals', () => {
    const { xml } = aoc4Instance(full());
    // Carrying amount (the axis default) = gross − accumulated; depreciation reduces it.
    expect(xml).toMatch(/<in-gaap:TangibleAssets contextRef="I_CY_ClassesOfTangibleAssets_ComputerEquipments" unitRef="INR" decimals="0">800000</);
    expect(xml).toMatch(/<in-gaap:DepreciationTangibleAssets contextRef="D_CY_ClassesOfTangibleAssets_ComputerEquipments" unitRef="INR" decimals="0">-150000</);
    // Term loan rolls up to its parent member (rupee term loans from banks → term loans from banks).
    expect(xml).toContain('in-gaap:TermLoansFromBanksMember');
    // Changes in reserves = profit − dividend.
    expect(xml).toMatch(/<in-gaap:ChangesInReserves contextRef="D_CY_ComponentsOfReserves_Surplus" unitRef="INR" decimals="0">125000</);
  });
  it('flags what MCA would reject: ties to the balance sheet, required line items and notes', () => {
    const notes = { ...noteDefaults(defaultsIn()), ...typed() };
    delete notes[factKey('Borrowings', 'CY', [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'LongTermMember' }, { axis: 'ClassificationOfBorrowingsAxis', member: 'RupeeTermLoansFromBanksMember' }, { axis: 'SubclassificationOfBorrowingsAxis', member: 'SecuredBorrowingsMember' }])];
    delete notes[factKey('DisclosureOfRevenueExplanatoryTextBlock', 'CY')];
    delete notes[factKey('QualificationOfKeyManagerialPersonnelOrDirector', 'CY', [{ axis: 'KeyManagerialPersonnelsAndDirectorsAxis', typed: '2' }])];
    const fixes = aoc4Instance(sample(notes)).issues.filter((i) => i.level === 'fix').map((i) => i.text);
    expect(fixes.some((t) => /Long-term borrowings in the note = balance sheet: ₹0 in the note vs ₹3,00,000 \(current year\)/.test(t))).toBe(true);
    expect(fixes.some((t) => /Disclosure of revenue is required/.test(t))).toBe(true);
    expect(fixes.some((t) => /row 2\): Qualification/.test(t))).toBe(true);
  });
  it('business rules v1.3: employees and sustainability report reported once, board approval on every material related-party contract', () => {
    const out0 = aoc4Instance(full());
    const { xml } = out0;
    expect(xml.match(/<in-ca:NumberOfEmployeesInTheCompanyAtTheEndOfTheFinancialYear /g)).toHaveLength(1);
    // MCA's mandatory line items: a blank required amount on a row is reported as 0 and flagged for a look.
    expect(xml).toMatch(/<in-gaap:CSRExpenditureProvision contextRef="[^"]*ShortTerm[^"]*" unitRef="INR" decimals="0">0</);
    expect(out0.issues.some((i) => i.level === 'look' && /CSR expenditure provision is required by MCA and was blank/.test(i.text))).toBe(true);
    expect(xml.match(/<in-ca:WhetherCompanyHasPublishedSustainabilityReportForTheFinancialYear /g)).toHaveLength(1);
    const notes = { ...noteDefaults(defaultsIn()), ...typed() };
    const row = [{ axis: 'MaterialContractsArrangementsTransactionsAtArmsLengthBasisAxis', typed: '1' }];
    notes[factKey('WhetherThereAreMaterialContractsArrangementsTransactionsAtArmsLengthBasis', 'CY')] = 'true';
    for (const [el, v] of [['NameOfRelatedParty', 'Acme Holdings'], ['NatureOfRelatedPartyRelationship', 'Holding company'], ['DescriptionOfNatureOfMaterialContractsArrangementsTransactionsWithRelatedParty', 'Rent'], ['DurationOfMaterialContractsArrangementsTransactionsWithRelatedParty', '3 years']]) notes[factKey(el, 'CY', row)] = v;
    const fixes = aoc4Instance(sample(notes)).issues.filter((i) => i.level === 'fix').map((i) => i.text).join(' | ');
    expect(fixes).toMatch(/Whether approval taken from board for material contracts/);
    delete notes[factKey('NICCodeOfProductOrService', 'CY', [{ axis: 'PrincipalBusinessActivitiesOfCompanyAxis', member: 'ProductOrService1Member' }])];
    expect(aoc4Instance(sample(notes)).issues.map((i) => i.text).join(' | ')).toMatch(/NIC code/i);
  });
  it('a note that doesn’t apply is left out; a cash flow statement for a company that needs one is required', () => {
    const d = full();
    expect(aoc4Instance(d).statuses.find((s) => s.key === '100300')?.status).toBe('na');
    const big = { ...d, size: { opc: false, small: false } };
    expect(aoc4Instance(big).statuses.find((s) => s.key === '100400')?.status).toBe('required');
  });
});

describe('reading notes with AI', () => {
  it('the catalogue names notes, tables and members', () => {
    const c = catalogue([noteByKey('200200')!], new Set());
    expect(c).toContain('## note 200200');
    expect(c).toContain('ComponentsOfReservesAxis (one of:');
  });
  it('keeps only facts the note allows, and turns numbered rows into members', () => {
    const notes = [noteByKey('200200')!, noteByKey('200100')!];
    const t = toKeys([
      { note: '200200', element: 'Reserves', period: 'CY', dims: [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }], value: '1,00,000' },
      { note: '200200', element: 'Reserves', period: 'CY', dims: [{ axis: 'ComponentsOfReservesAxis', member: 'BogusMember' }], value: 1 },
      { note: '200200', element: 'ShareCapital', period: 'CY', value: 1 },
      { note: '200100', element: 'NameOfShareholder', period: 'CY', dims: [{ axis: 'ClassesOfShareCapitalAxis', member: 'EquityShares1Member' }, { axis: 'NameOfShareholderAxis', row: 2 }], value: 'Anita Rao' },
    ], notes, new Set(['ShareCapital']));
    expect(t.keys[factKey('Reserves', 'CY', [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }])]).toBe('100000');
    expect(t.keys[factKey('NameOfShareholder', 'CY', [{ axis: 'ClassesOfShareCapitalAxis', member: 'EquityShares1Member' }, { axis: 'NameOfShareholderAxis', member: 'Shareholder2Member' }])]).toBe('Anita Rao');
    expect(t.dropped).toHaveLength(2);
  });
});
