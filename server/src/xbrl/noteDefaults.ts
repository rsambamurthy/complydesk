/**
 * What the notes can take from Statutra's records — pure. Returns note values (the same keys a person types) that
 * sit underneath anything typed: share classes and their reconciliation from the register of members, shareholders
 * holding more than 5%, directors and KMP, directors signing the board's report, board meetings held, profit for the
 * year into surplus, CSR spent, and the applicability answers that follow from the company's size.
 * Tested in tests/xbrlNotes.test.ts.
 */
import { factKey, type P } from './notes.js';
import type { Dim } from './taxonomy.js';
import { isConsolidated, pack } from './pack.js';

export interface Member { name: string; pan?: string | null; shareClass: string; shares: number; faceValue: number; nationality?: string | null }
export interface Officer { name: string; din?: string | null; pan?: string | null; dob?: string | null; designation: string; appointedOn?: string | null; ceasedOn?: string | null }
export interface DefaultsIn {
  fy: number; firstYear: boolean; opc: boolean; small: boolean; privateCo: boolean;
  /** Cost records / cost audit (client flags) and the products covered (client profile `cost.products`). */
  cost?: { records: boolean; audit: boolean; products: string | null };
  members: Member[];                         // register of members at year end
  authorisedCapital: number | null;
  sharesPy: number | null; sharesPyOpening: number | null;   // equity shares paid up at the end / start of the previous year, when they changed
  officers: Officer[];                       // directors and KMP on record
  signers: { name: string; din: string; designation: string; date: string | null }[];
  boardMeetings: number | null;              // board meetings held in the year
  boardReportDate: string | null;
  pat: { cy: number | null; py: number | null }; csr: number | null;
  paidUp: number | null; reserves: number | null; borrowings: number | null; revenue: number | null; pbt: number | null;
  /** Ind AS only: statement lines read on the filing (Schedule III line keys), for the balance sheet and P&L notes. */
  figures?: Record<string, { cy: number | null; py: number | null; py0?: number | null } | undefined>;
}

const DESIG: Record<string, string> = {
  MANAGING_DIRECTOR: 'Managing Director', WHOLE_TIME_DIRECTOR: 'Whole Time Director', INDEPENDENT_DIRECTOR: 'Independent Director',
  NOMINEE_DIRECTOR: 'Nominee Director', DIRECTOR: 'Director', CS: 'Company Secretary', CFO: 'CFO', CEO: 'CEO',
};
const CR = 10_000_000;

export function noteDefaults(d: DefaultsIn): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (el: string, p: P, v: string | number | boolean | null | undefined, dims: Dim[] = []) => {
    if (v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v))) return;
    if (d.firstYear && p !== 'CY') return;
    out[factKey(el, p, dims)] = String(v);
  };
  const yearStart = `${d.fy}-04-01`; const yearEnd = `${d.fy + 1}-03-31`;
  // Ind AS (Division II) names a few things differently: equity share capital only (preference shares are usually
  // financial liabilities), its own class axis, and the statements are notes ([110000], [210000]).
  const indAs = pack().id === 'indas2017';
  const classAxis = indAs ? 'ClassesOfEquityShareCapitalAxis' : 'ClassesOfShareCapitalAxis';
  const capitalEl = indAs ? 'EquityShareCapital' : 'ShareCapital';
  if (indAs && d.figures) {
    // Consolidated: profit for the year is the group's (owners' share + non-controlling interests'); `pat` is the owners'.
    const lineMap = isConsolidated() ? { ...INDAS_LINE, ...INDAS_CFS_LINE } : INDAS_LINE;
    for (const [line, el] of Object.entries(lineMap)) {
      const f = d.figures[line];
      for (const p of ['CY', 'PY'] as const) put(el, p, f?.[p === 'CY' ? 'cy' : 'py']);
      put(el, 'PY0', f?.py0);   // opening balance sheet (first Ind AS statements; balance-sheet lines only)
    }
    if (isConsolidated()) for (const p of ['CY', 'PY'] as const) {
      const y = p === 'CY' ? 'cy' : 'py'; const owners = d.figures.pat?.[y]; const nci = d.figures.minorityProfit?.[y];
      if (owners !== null && owners !== undefined) put('ProfitLossForPeriod', p, owners + (nci ?? 0));
    }
  }

  // ---- [200100] Share capital: one row per class (equity first), from the register of members at year end.
  const classes = groupClasses(d.members).filter((c) => !indAs || c.kind !== 'PREFERENCE');
  let eq = 0; let pref = 0;
  for (const cl of classes) {
    const member = cl.kind === 'PREFERENCE' ? `PreferenceShares${++pref}Member` : `EquityShares${++eq}Member`;
    if (eq > 10 || pref > 10) continue;
    const dims: Dim[] = [{ axis: classAxis, member }];
    const firstEquity = member === 'EquityShares1Member';
    const n = cl.shares; const par = cl.par;
    const py = firstEquity ? d.sharesPy ?? n : n;
    const authorised = firstEquity && d.authorisedCapital && classes.filter((c) => c.kind !== 'PREFERENCE').length === 1 ? Math.round(d.authorisedCapital / par) : null;
    const money = (x: number) => Math.round(x * par * 100) / 100;
    for (const p of ['CY', ...(d.firstYear ? [] : ['PY'])] as P[]) put('TypeOfShare', p, cl.kind === 'PREFERENCE' ? `Preference shares of ₹${par} each` : `Equity shares of ₹${par} each`, dims);
    for (const [p, shares] of [['CY', n], ['PY', py]] as const) {
      put('ParValuePerShare', p, par, dims);
      if (authorised !== null) { put('NumberOfSharesAuthorised', p, authorised, dims); put('ValueOfSharesAuthorised', p, money(authorised), dims); }
      for (const [num, val] of [['NumberOfSharesIssued', 'ValueOfSharesIssued'], ['NumberOfSharesSubscribedAndFullyPaid', 'ValueOfSharesSubscribedAndFullyPaid'], ['NumberOfSharesSubscribed', 'ValueOfSharesSubscribed']] as const) {
        put(num, p, shares, dims); put(val, p, money(shares), dims);
      }
      put('NumberOfSharesSubscribedButNotFullyPaid', p, 0, dims); put('ValueOfSharesSubscribedButNotFullyPaid', p, 0, dims);
      put('NumberOfSharesPaidUp', p, shares, dims); put('ValueOfSharesCalled', p, money(shares), dims); put('ValueOfSharesPaidUp', p, money(shares), dims);
      put('AmountPerShareCalledInCaseSharesNotFullyCalled', p, 0, dims);
      put('NumberOfSharesOutstanding', p, shares, dims); put(capitalEl, p, money(shares), dims);
      // MCA's tool asks for application money due for refund by class (a mandatory line, nil unless entered).
      put('ApplicationMoneyReceivedForAllotmentOfSecuritiesAndDueForRefundAndInterestAccruedThereon', p, 0, dims);
    }
    // Reconciliation: change in the year = closing − opening; the opening of the previous year is asked for separately.
    const opening = { CY: py, PY: firstEquity ? d.sharesPyOpening : n } as const;
    if (opening.PY !== null && opening.PY !== undefined) { put('NumberOfSharesOutstanding', 'PY0', opening.PY, dims); put(capitalEl, 'PY0', money(opening.PY), dims); }
    // MCA's tool: a movement reported for one year needs the other year too (0 when there was none).
    const changes = (['CY', 'PY'] as const).map((p) => { const open = opening[p]; const close = p === 'CY' ? n : py; return open === null || open === undefined || close === null || close === undefined ? null : close - open; });
    const issued = changes.some((c) => c !== null && c > 0); const reduced = changes.some((c) => c !== null && c < 0);
    (['CY', 'PY'] as const).forEach((p, i) => {
      const change = changes[i];
      if (change === null) return;
      put('IncreaseDecreaseInNumberOfSharesOutstanding', p, change, dims); put('IncreaseDecreaseInShareCapital', p, money(change), dims);
      if (issued) {
        const up = Math.max(change, 0);
        put('NumberOfOtherIssuesOfShares', p, up, dims); put('AggregateNumberOfSharesIssuedDuringPeriod', p, up, dims);
        put('AmountOfOtherIssuesDuringPeriod', p, money(up), dims); put('AggregateAmountOfIncreaseInShareCapitalDuringPeriod', p, money(up), dims);
      }
      if (reduced) {
        const down = Math.max(-change, 0);
        put('OtherDecreaseInNumberOfShares', p, down, dims); put('DecreaseInNumberOfSharesDuringPeriod', p, down, dims);
        put('OtherDecreaseInAmountOfShares', p, money(down), dims); put('DecreaseInShareCapitalDuringPeriod', p, money(down), dims);
      }
    });
    // Shareholders holding more than 5% of the class.
    const big = cl.holders.filter((h) => n > 0 && h.shares / n > 0.05).sort((a, b) => b.shares - a.shares).slice(0, 20);
    big.forEach((h, i) => {
      const hd: Dim[] = [...dims, { axis: 'NameOfShareholderAxis', member: `Shareholder${i + 1}Member` }];
      put('TypeOfShare', 'CY', cl.kind === 'PREFERENCE' ? 'Preference shares' : 'Equity shares', hd);
      put('NameOfShareholder', 'CY', h.name, hd);
      put(pack().id === 'indas2017' ? 'PermanentAccountNumberOfShareholder' : 'PANOfShareholder', 'CY', h.pan?.toUpperCase() ?? null, hd);
      put('CountryOfIncorporationOrResidenceOfShareholder', 'CY', !h.nationality || /indian?/i.test(h.nationality) ? 'INDIA' : null, hd);
      put('NumberOfSharesHeldInCompany', 'CY', h.shares, hd);
      put('PercentageOfShareholdingInCompany', 'CY', Math.round((h.shares / n) * 10000) / 10000, hd);
    });
  }
  if (classes.length) put('WhetherThereAreAnyShareholdersHoldingMoreThanFivePerCentSharesInCompany', 'CY', classes.some((c) => c.holders.some((h) => c.shares > 0 && h.shares / c.shares > 0.05)));

  // ---- [300300] Earnings per share: profit for the year as the numerator; weighted shares only when equity didn't change
  // in the year (otherwise the weighting needs the issue dates, so the CS enters it).
  const equityEnd = classes.filter((c) => c.kind !== 'PREFERENCE').reduce((s, c) => s + c.shares, 0);
  const equityPy = d.sharesPy ?? equityEnd;
  const unchanged = { CY: equityPy === equityEnd, PY: d.sharesPyOpening === null || d.sharesPyOpening === equityPy } as const;
  for (const p of ['CY', 'PY'] as const) {
    const pat = p === 'CY' ? d.pat.cy : d.pat.py;
    put('NumeratorToCalculateBasicEarningsPerShare', p, pat); put('NumeratorToCalculateDilutedEarningsPerShare', p, pat);
    if (equityEnd > 0 && unchanged[p]) {
      const w = p === 'CY' ? equityEnd : equityPy;
      put('BasicWeightedAverageShares', p, w); put('DilutedWeightedAverageShares', p, w); put('AdjustedWeightedAverageShares', p, 0);
    }
  }

  // ---- [200200] Profit for the year goes to surplus.
  if (!indAs) for (const p of ['CY', 'PY'] as const) put('ProfitLossForPeriod', p, p === 'CY' ? d.pat.cy : d.pat.py, [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }]);

  // ---- [300700] Directors and KMP in office at any time during the year.
  const inYear = d.officers.filter((o) => (!o.appointedOn || o.appointedOn <= yearEnd) && (!o.ceasedOn || o.ceasedOn >= yearStart));
  inYear.forEach((o, i) => {
    const dims: Dim[] = [{ axis: 'KeyManagerialPersonnelsAndDirectorsAxis', typed: String(i + 1) }];
    put('NameOfKeyManagerialPersonnelOrDirector', 'CY', o.name, dims);
    put('DirectorIdentificationNumberOfKeyManagerialPersonnelOrDirector', 'CY', o.din ?? null, dims);
    put('PermanentAccountNumberOfKeyManagerialPersonnelOrDirector', 'CY', o.pan?.toUpperCase() ?? null, dims);
    put('DateOfBirthOfKeyManagerialPersonnelOrDirector', 'CY', o.dob ?? null, dims);
    put('DesignationOfKeyManagerialPersonnelOrDirector', 'CY', DESIG[o.designation] ?? 'Director', dims);
    const held = d.members.filter((m) => (o.pan && m.pan && m.pan.toUpperCase() === o.pan.toUpperCase()) || m.name.trim().toLowerCase() === o.name.trim().toLowerCase()).reduce((s, m) => s + m.shares, 0);
    put('SharesHeldByKeyManagerialPersonnelOrDirector', 'CY', held, dims);
  });

  // ---- [400400] Directors' report: who signed, when it was approved, board meetings held.
  d.signers.forEach((s, i) => {
    const dims: Dim[] = [{ axis: 'DirectorsSigningBoardReportAxis', typed: String(i + 1) }];
    const w = s.name.trim().split(/\s+/);
    put('FirstNameOfDirector', 'CY', w[0], dims); put('MiddleNameOfDirector', 'CY', w.length > 2 ? w.slice(1, -1).join(' ') : null, dims); put('LastNameOfDirector', 'CY', w.length > 1 ? w[w.length - 1] : null, dims);
    put('DesignationOfDirector', 'CY', s.designation, dims); put('DirectorIdentificationNumberOfDirector', 'CY', s.din, dims);
    put('DateOfSigningBoardReport', 'CY', s.date ?? d.boardReportDate, dims);
  });
  put('NumberOfMeetingsOfBoard', 'CY', d.boardMeetings);
  put('DateOfBoardOfDirectorsMeetingInWhichBoardReportReferredToUnderSection134WasApproved', 'CY', d.boardReportDate);

  // ---- Applicability that follows from the company's size (the person can change any of these).
  for (const p of ['CY', ...(d.firstYear ? [] : ['PY'])] as P[]) put('WhetherCashFlowStatementIsApplicableOnCompany', p, !(d.opc || d.small));
  const caroExempt = d.opc || d.small || (d.privateCo && (d.paidUp ?? 0) + (d.reserves ?? 0) <= CR && (d.borrowings ?? 0) <= CR && (d.revenue ?? 0) <= 10 * CR);
  put('WhetherCompaniesAuditorsReportOrderIsApplicableOnCompany', 'CY', !caroExempt);
  if (d.privateCo || d.opc) { put('WhetherSecretarialAuditReportIsApplicableOnCompany', 'CY', false); put('WhetherMoneyRaisedFromPublicOfferingDuringYear', 'CY', false); }
  // Cost records and cost audit (Companies (Cost Records and Audit) Rules, 2014): from the client's flags.
  if (d.cost) {
    put('WhetherMaintenanceOfCostRecordsByCompanyHasBeenMandatedUnderCompaniesCostRecordsAndAuditRules2014', 'CY', d.cost.records);
    put('WhetherAuditOfCostRecordsOfCompanyHasBeenMandatedUnderRulesSpecifiedInSN1', 'CY', d.cost.audit);
    if (d.cost.records && d.cost.products) put('IfYesCentralExciseTariffActHeadingInWhichProductOrServiceIsCoveredUnderCostRecords', 'CY', d.cost.products);
    if (d.cost.audit && d.cost.products) put('IfYesCentralExciseTariffActHeadingInWhichProductOrServiceIsCoveredUnderCostAudit', 'CY', d.cost.products);
  }
  if ((d.csr ?? 0) > 0) { put('WhetherProvisionsOfCorporateSocialResponsibilityAreApplicableOnCompany', 'CY', true); put('AmountCSRSpentForFinancialYear', 'CY', d.csr); }
  else if ((d.pbt ?? 0) < 5 * CR && (d.revenue ?? 0) < 1000 * CR && (d.paidUp ?? 0) + (d.reserves ?? 0) < 500 * CR) put('WhetherProvisionsOfCorporateSocialResponsibilityAreApplicableOnCompany', 'CY', false);
  return out;
}

/** Schedule III Division I lines that mean the same thing in Division II (Ind AS); the rest are typed on the notes. */
export const INDAS_LINE: Record<string, string> = {
  shareCapital: 'EquityShareCapital', reserves: 'OtherEquity', ltBorrowings: 'BorrowingsNoncurrent', deferredTaxLiab: 'DeferredTaxLiabilitiesNet',
  ltProvisions: 'ProvisionsNoncurrent', stBorrowings: 'BorrowingsCurrent', tradePayables: 'TradePayablesCurrent', otherCurLiab: 'OtherCurrentLiabilities',
  stProvisions: 'ProvisionsCurrent', totalEqLiab: 'EquityAndLiabilities', ppe: 'PropertyPlantAndEquipment', intangibles: 'OtherIntangibleAssets',
  cwip: 'CapitalWorkInProgress', intangiblesDev: 'IntangibleAssetsUnderDevelopment', ncInvestments: 'NoncurrentInvestments', deferredTaxAsset: 'DeferredTaxAssetsNet',
  otherNcAssets: 'OtherNoncurrentAssets', curInvestments: 'CurrentInvestments', inventories: 'Inventories', tradeReceivables: 'TradeReceivablesCurrent', cash: 'CashAndCashEquivalents',
  otherCurAssets: 'OtherCurrentAssets', totalAssets: 'Assets',
  revenue: 'RevenueFromOperations', otherIncome: 'OtherIncome', totalIncome: 'Income', materials: 'CostOfMaterialsConsumed', purchases: 'PurchasesOfStockInTrade',
  inventoryChange: 'ChangesInInventoriesOfFinishedGoodsWorkInProgressAndStockInTrade', employee: 'EmployeeBenefitExpense', finance: 'FinanceCosts',
  depreciation: 'DepreciationDepletionAndAmortisationExpense', otherExpenses: 'OtherExpenses', totalExpenses: 'Expenses', pbt: 'ProfitBeforeTax', currentTax: 'CurrentTax', deferredTax: 'DeferredTax', pat: 'ProfitLossForPeriod',
};

/** Ind AS consolidated statements: the group lines, and profit attributable to the owners in place of profit for the period. */
export const INDAS_CFS_LINE: Record<string, string> = {
  minorityInterest: 'NonControllingInterest', associatesShare: 'ShareOfProfitLossOfAssociatesAndJointVenturesAccountedForUsingEquityMethod',
  minorityProfit: 'ProfitOrLossAttributableToNonControllingInterests', pat: 'ProfitOrLossAttributableToOwnersOfParent',
};

function groupClasses(members: Member[]) {
  const map = new Map<string, { kind: 'EQUITY' | 'PREFERENCE'; par: number; shares: number; holders: { name: string; pan?: string | null; shares: number; nationality?: string | null }[] }>();
  for (const m of members) {
    const kind = m.shareClass === 'PREFERENCE' ? 'PREFERENCE' : 'EQUITY';
    const k = `${kind}|${m.faceValue}`;
    const g = map.get(k) ?? { kind, par: Number(m.faceValue), shares: 0, holders: [] };
    g.shares += m.shares;
    const same = g.holders.find((h) => (m.pan && h.pan === m.pan) || h.name.trim().toLowerCase() === m.name.trim().toLowerCase());
    if (same) same.shares += m.shares; else g.holders.push({ name: m.name, pan: m.pan, shares: m.shares, nationality: m.nationality });
    map.set(k, g);
  }
  return [...map.values()].sort((a, b) => (a.kind === b.kind ? b.shares - a.shares : a.kind === 'EQUITY' ? -1 : 1));
}
