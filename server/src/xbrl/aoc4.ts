/**
 * AOC-4 XBRL — pure: Statutra's data → facts, for the taxonomy pack in force (xbrl/pack.ts): C&I 2016 (Accounting
 * Standards, Schedule III Division I) or Ind AS 2017 (Division II, where the statements themselves are notes). Facts,
 * MCA business-rule checks, and what is and isn't covered yet. Element names come from the taxonomy (instance.ts
 * refuses anything else). Tested in tests/xbrl.test.ts.
 */
import { costPeriodCopies, costToolChecks } from './costToolRules.js';
import type { Figures, Year } from '../financials/statements.js';
import { checkCalculations, writeInstance, type Fact, type Issue, type Period } from './instance.js';
import { buildNoteFacts, type NoteStatus } from './noteFacts.js';
import { isConsolidated, pack, type PackId } from './pack.js';
import { scopedRules } from './taxonomy.js';

/** Our Schedule III lines (financials/statements.ts) → taxonomy elements. Totals we compute are not listed here. */
export const LINE_ELEMENT: Record<string, string> = {
  shareCapital: 'ShareCapital', reserves: 'ReservesAndSurplus', shareWarrants: 'MoneyReceivedAgainstShareWarrants', shareAppMoney: 'ShareApplicationMoneyPendingAllotment',
  ltBorrowings: 'LongTermBorrowings', deferredTaxLiab: 'DeferredTaxLiabilitiesNet', otherLtLiab: 'OtherLongTermLiabilities', ltProvisions: 'LongTermProvisions',
  stBorrowings: 'ShortTermBorrowings', tradePayables: 'TradePayables', otherCurLiab: 'OtherCurrentLiabilities', stProvisions: 'ShortTermProvisions', totalEqLiab: 'EquityAndLiabilities',
  ppe: 'TangibleAssets', intangibles: 'IntangibleAssets', cwip: 'TangibleAssetsCapitalWorkInProgress', intangiblesDev: 'IntangibleAssetsUnderDevelopmentOrWorkInProgress',
  ncInvestments: 'NoncurrentInvestments', deferredTaxAsset: 'DeferredTaxAssetsNet', ltLoans: 'LongTermLoansAndAdvances', otherNcAssets: 'OtherNoncurrentAssets',
  curInvestments: 'CurrentInvestments', inventories: 'Inventories', tradeReceivables: 'TradeReceivables', cash: 'CashAndBankBalances', stLoans: 'ShortTermLoansAndAdvances',
  otherCurAssets: 'OtherCurrentAssets', totalAssets: 'Assets',
  revenue: 'RevenueFromOperations', otherIncome: 'OtherIncome', totalIncome: 'Revenue', materials: 'CostOfMaterialsConsumed', purchases: 'PurchasesOfStockInTrade',
  inventoryChange: 'ChangesInInventoriesOfFinishedGoodsWorkInProgressAndStockInTrade', employee: 'EmployeeBenefitExpense', finance: 'FinanceCosts',
  depreciation: 'DepreciationDepletionAndAmortisationExpense', totalExpenses: 'Expenses', pbt: 'ProfitBeforeTax', currentTax: 'CurrentTax', deferredTax: 'DeferredTax', pat: 'ProfitLossForPeriod',
};

/** "Mandatory field" in MCA's business rules (C&I 2016, V1.3) for the balance sheet and P&L — reported as 0 when nil. */
export const MANDATORY = [
  'ShareCapital', 'ReservesAndSurplus', 'ShareApplicationMoneyPendingAllotment', 'LongTermBorrowings', 'LongTermProvisions', 'NoncurrentLiabilities', 'ShortTermBorrowings',
  'TradePayables', 'ShortTermProvisions', 'CurrentLiabilities', 'TangibleAssets', 'IntangibleAssets', 'FixedAssets', 'NoncurrentInvestments', 'LongTermLoansAndAdvances',
  'NoncurrentAssets', 'CurrentInvestments', 'Inventories', 'TradeReceivables', 'CashAndBankBalances', 'ShortTermLoansAndAdvances', 'CurrentAssets', 'Assets',
  'RevenueFromOperations', 'OtherIncome', 'Revenue', 'CostOfMaterialsConsumed', 'ChangesInInventoriesOfFinishedGoodsWorkInProgressAndStockInTrade', 'EmployeeBenefitExpense',
  'FinanceCosts', 'DepreciationDepletionAndAmortisationExpense', 'CSRExpenditure', 'Expenses', 'ProfitBeforeTax', 'TaxExpense', 'ProfitLossForPeriodFromContinuingOperations', 'ProfitLossForPeriod',
];
/** "Should be greater than or equal to zero" in the business rules. */
const NON_NEGATIVE = ['LongTermBorrowings', 'ShortTermBorrowings', 'TradePayables', 'TangibleAssets', 'IntangibleAssets', 'FixedAssets', 'NoncurrentInvestments', 'CurrentInvestments', 'TradeReceivables', 'CSRExpenditure'];

/** Where the record-based facts sit in each taxonomy (section titles match the notes'). */
const SECTIONS: Record<PackId, { general: string; signatories: string; auditor: string }> = {
  ci2016: { general: '[400100] General information', signatories: '[400300] Signatories', auditor: '[400200] Auditor' },
  indas2017: { general: '[700300] Disclosure of general information about company', signatories: '[700500] Signatories of financial statements', auditor: '[700400] Auditors report' },
  cost2019: { general: '[100200] General information', signatories: '', auditor: '[100300] Cost auditor' },
};

export type Pair = { cy: number | null; py: number | null };
export interface Person { name: string; din?: string | null; pan?: string | null; designation?: string | null; date?: string | null }
export interface XbrlData {
  fy: number; firstYear: boolean;
  /** The company's second financial year (no opening balance sheet for a first-time Ind AS adopter then). */
  secondYear?: boolean;
  company: { cin: string; name: string; pan?: string | null; address: string; incorporationDate: string | null; category: string; listed: boolean; industry: string };
  details: { rounding: string; employees: number | null; boardMeetingDate: string | null; cashFlowMethod: string; booksElectronic: boolean; sustainabilityReport: boolean };
  figures: Figures;
  /** Splits the statements don't carry as lines: revenue by kind, depreciation vs amortisation, CSR spend, EPS. */
  extra: Partial<Record<'revProducts' | 'revServices' | 'revOther' | 'revDuties' | 'depreciationOnly' | 'amortisation' | 'csr' | 'epsBasic' | 'epsDiluted', Pair>>;
  /** Par value of equity shares (for the P&L's nominal value per share), when known. */
  par: number | null;
  /** Note values: what was typed on the notes, over what the records give (xbrl/noteDefaults.ts). Keys as xbrl/notes.ts. */
  notes: Record<string, string>;
  size: { opc: boolean; small: boolean };
  signatories: { directors: Person[]; cs: Person | null; cfo: Person | null };
  auditor: { category: 'Individual' | 'Auditors firm'; firmName: string | null; signingName: string | null; frn: string | null; membershipNo: string | null; address: string | null; pan: string | null; adt1Srn: string | null; reportDate: string | null; bsSignDate: string | null } | null;
}

/** What the instance covers: one line per part, from the notes' status and their issues. */
export type Coverage = { section: string; status: 'done' | 'partial' | 'todo'; note: string; key?: string };

const v = (p: Pair | undefined, y: Year) => p?.[y] ?? null;
const PER: Record<Year, Period> = { cy: 'CY', py: 'PY' };

/** First / middle / last from a full name (MCA wants them separately). */
export function nameParts(full: string) {
  const w = full.trim().split(/\s+/);
  if (w.length === 1) return { first: w[0], middle: null, last: null };
  return { first: w[0], middle: w.length > 2 ? w.slice(1, -1).join(' ') : null, last: w[w.length - 1] };
}

export function buildAoc4Xbrl(d: XbrlData) {
  // CRA-4 (Costing Taxonomy): no statements or record sections of its own — every part is a note, the records'
  // part defaulted into the note values (xbrl/costDefaults.ts).
  if (pack().id === 'cost2019') {
    const n = buildNoteFacts({ values: d.notes, base: [], firstYear: d.firstYear, secondYear: d.secondYear, opc: d.size.opc, small: d.size.small });
    // MCA's validation-tool rules for the Costing Taxonomy, on the facts about to be written (xbrl/costToolRules.ts).
    const facts = [...n.facts, ...costPeriodCopies(n.facts)];
    const tool = costToolChecks({ facts, existing: n.issues, firstYear: d.firstYear });
    return { facts, base: [] as Fact[], issues: [...n.issues, ...tool], statuses: n.statuses };
  }
  const facts: Fact[] = [];
  const issues: Issue[] = [];
  const years: Year[] = d.firstYear ? ['cy'] : ['cy', 'py'];
  const add = (section: string, concept: string, period: Period, value: Fact['value'] | null | undefined, dims?: Fact['dims']) => {
    if (value === null || value === undefined || value === '') return;
    if (isConsolidated() && section === SECTIONS[pack().id].general && !(scopedRules().consolidatedGeneral ?? []).includes(concept)) return;
    facts.push({ section, concept, period, value, dims });
  };
  const F = d.figures;
  const fig = (k: string, y: Year) => F[k]?.[y] ?? null;
  const sum = (keys: string[], y: Year) => keys.reduce((s, k) => s + (fig(k, y) ?? 0), 0);

  // Ind AS (taxonomy 2017): the statements are notes, and the record-based parts sit under their own 7xxxxx roles.
  const indAs = pack().id === 'indas2017';
  const sec = SECTIONS[pack().id];
  // Consolidated document (AOC-4 XBRL attachment 2): general information only from MCA's short list (generic rule 13),
  // no signatories (rule 11), minority interest mandatory.
  const cons = isConsolidated();
  // ---- General information (current year; reporting period dates for both years — business rule 12 / Ind AS rule 11)
  const G = sec.general;
  const c = d.company;
  add(G, 'NameOfCompany', 'CY', c.name);
  add(G, 'CorporateIdentityNumber', 'CY', c.cin);
  add(G, 'PermanentAccountNumberOfEntity', 'CY', c.pan ?? null);
  add(G, 'AddressOfRegisteredOfficeOfCompany', 'CY', c.address);
  add(G, 'TypeOfIndustry', 'CY', c.industry);
  add(G, 'RegistrationDate', 'CY', c.incorporationDate);
  add(G, 'CategoryOrSubcategoryOfCompany', 'CY', c.category);
  add(G, 'WhetherCompanyIsListedCompany', 'CY', c.listed);
  if (!indAs) {
    // C&I 2016 as revised (2024): mandatory in the consolidated document too — MCA's tool asks for both whenever the
    // period starts after 1 April 2018, so they bypass the consolidated short list.
    const ge = (el: string, v: Fact['value'] | null | undefined) => { if (v !== null && v !== undefined) facts.push({ section: G, concept: el, period: 'CY', value: v }); };
    ge('NumberOfEmployeesInTheCompanyAtTheEndOfTheFinancialYear', d.details.employees);
    ge('WhetherCompanyHasPublishedSustainabilityReportForTheFinancialYear', d.details.sustainabilityReport ?? false);
  }
  add(G, 'DateOfBoardMeetingWhenFinalAccountsWereApproved', 'CY', d.details.boardMeetingDate);
  for (const y of years) {
    const s = y === 'cy' ? d.fy : d.fy - 1;
    add(G, 'PeriodCoveredByFinancialStatements', PER[y], `01/04/${s} to 31/03/${s + 1}`);
    add(G, 'DateOfStartOfReportingPeriod', PER[y], `${s}-04-01`);
    add(G, 'DateOfEndOfReportingPeriod', PER[y], `${s + 1}-03-31`);
  }
  add(G, 'NatureOfReportStandaloneConsolidated', 'CY', cons ? 'Consolidated' : 'Standalone');
  add(G, 'ContentOfReport', 'CY', 'Financial Statements');
  add(G, 'DescriptionOfPresentationCurrency', 'CY', 'INR');
  add(G, 'LevelOfRoundingUsedInFinancialStatements', 'CY', d.details.rounding);
  add(G, 'TypeOfCashFlowStatement', 'CY', d.details.cashFlowMethod);
  add(G, 'WhetherCompanyIsMaintainingBooksOfAccountAndOtherRelevantBooksAndPapersInElectronicForm', 'CY', d.details.booksElectronic);
  if (!indAs && d.details.employees === null) issues.push({ level: 'fix', section: G, text: 'Number of employees at the end of the year is mandatory.' });
  if (!cons && !d.details.boardMeetingDate) issues.push({ level: 'fix', section: G, text: 'Date of the board meeting that approved the accounts is missing.' });

  if (!indAs) {
  // ---- [100100] Balance sheet and [100200] P&L
  const BS = '[100100] Balance sheet'; const PL = '[100200] Statement of profit and loss';
  const zeroFilled = new Set<string>();
  for (const y of years) {
    const p = PER[y];
    const put = (sec: string, el: string, val: number | null) => { if (val === null && MANDATORY.includes(el)) { zeroFilled.add(el); val = 0; } add(sec, el, p, val); };
    const bs = (k: string) => put(BS, LINE_ELEMENT[k], fig(k, y));
    ['shareCapital', 'reserves', 'shareWarrants'].forEach(bs);
    put(BS, 'ShareholdersFunds', sum(['shareCapital', 'reserves', 'shareWarrants'], y));
    bs('shareAppMoney');
    if (cons) { const mi = fig('minorityInterest', y); if (mi === null) zeroFilled.add('MinorityInterest'); add(BS, 'MinorityInterest', p, mi ?? 0); }
    ['ltBorrowings', 'deferredTaxLiab', 'otherLtLiab', 'ltProvisions'].forEach(bs);
    put(BS, 'NoncurrentLiabilities', sum(['ltBorrowings', 'deferredTaxLiab', 'otherLtLiab', 'ltProvisions'], y));
    ['stBorrowings', 'tradePayables', 'otherCurLiab', 'stProvisions'].forEach(bs);
    put(BS, 'CurrentLiabilities', sum(['stBorrowings', 'tradePayables', 'otherCurLiab', 'stProvisions'], y));
    bs('totalEqLiab');
    ['ppe', 'intangibles', 'cwip', 'intangiblesDev'].forEach(bs);
    put(BS, 'FixedAssets', sum(['ppe', 'intangibles', 'cwip', 'intangiblesDev'], y));
    ['ncInvestments', 'deferredTaxAsset', 'ltLoans', 'otherNcAssets'].forEach(bs);
    put(BS, 'NoncurrentAssets', sum(['ppe', 'intangibles', 'cwip', 'intangiblesDev', 'ncInvestments', 'deferredTaxAsset', 'ltLoans', 'otherNcAssets'], y));
    ['curInvestments', 'inventories', 'tradeReceivables', 'cash', 'stLoans', 'otherCurAssets'].forEach(bs);
    put(BS, 'CurrentAssets', sum(['curInvestments', 'inventories', 'tradeReceivables', 'cash', 'stLoans', 'otherCurAssets'], y));
    bs('totalAssets');

    // Revenue: from operations needs its parts (business rule 1). Duties / taxes collected are deducted.
    const [prod, serv, oth, dut] = (['revProducts', 'revServices', 'revOther', 'revDuties'] as const).map((k) => v(d.extra[k], y));
    if (prod !== null || serv !== null || oth !== null) {
      add(PL, 'RevenueFromSaleOfProducts', p, prod); add(PL, 'RevenueFromSaleOfServices', p, serv); add(PL, 'OtherOperatingRevenues', p, oth); add(PL, 'OtherDutiesTaxesCollected', p, dut);
      add(PL, 'RevenueFromOperationsOtherThanFinanceCompany', p, (prod ?? 0) + (serv ?? 0) + (oth ?? 0) - (dut ?? 0));
    } else if ((fig('revenue', y) ?? 0) !== 0) issues.push({ level: 'fix', section: PL, text: `Split revenue from operations (${y === 'cy' ? 'current' : 'previous'} year) into sale of products, sale of services and other operating revenue.` });
    put(PL, 'RevenueFromOperations', fig('revenue', y));
    put(PL, 'OtherIncome', fig('otherIncome', y));
    put(PL, 'Revenue', fig('totalIncome', y));
    ['materials', 'purchases', 'inventoryChange', 'employee', 'finance'].forEach((k) => put(PL, LINE_ELEMENT[k], fig(k, y)));
    const dep = fig('depreciation', y);
    const depOnly = v(d.extra.depreciationOnly, y); const amort = v(d.extra.amortisation, y);
    if (depOnly !== null || amort !== null) { add(PL, 'DepreciationExpense', p, depOnly); add(PL, 'AmortisationExpense', p, amort); }
    else if ((dep ?? 0) !== 0) { add(PL, 'DepreciationExpense', p, dep); if (y === 'cy') issues.push({ level: 'look', section: PL, text: 'All of depreciation and amortisation is reported as depreciation — enter amortisation separately if there is any.' }); }
    put(PL, 'DepreciationDepletionAndAmortisationExpense', dep);
    const csr = v(d.extra.csr, y) ?? 0;
    put(PL, 'CSRExpenditure', csr);
    put(PL, 'OtherExpenses', fig('otherExpenses', y) === null ? null : fig('otherExpenses', y)! - csr);
    put(PL, 'Expenses', fig('totalExpenses', y));
    const beforeExceptional = (fig('totalIncome', y) ?? 0) - (fig('totalExpenses', y) ?? 0);
    const exceptional = -(fig('exceptional', y) ?? 0); // our line is an expense when positive; the taxonomy adds it
    add(PL, 'ProfitBeforePriorPeriodItemsExceptionalItemsExtraordinaryItemsAndTax', p, beforeExceptional);
    if (exceptional !== 0) add(PL, 'ExceptionalItemsBeforeTax', p, exceptional);
    add(PL, 'ProfitBeforeExtraordinaryItemsAndTax', p, beforeExceptional + exceptional);
    put(PL, 'ProfitBeforeTax', fig('pbt', y));
    put(PL, 'CurrentTax', fig('currentTax', y)); put(PL, 'DeferredTax', fig('deferredTax', y));
    const tax = (fig('currentTax', y) ?? 0) + (fig('deferredTax', y) ?? 0);
    put(PL, 'TaxExpense', tax);
    put(PL, 'ProfitLossForPeriodFromContinuingOperations', (fig('pbt', y) ?? 0) - tax);
    add(PL, 'ProfitLossForPeriodBeforeMinorityInterest', p, (fig('pbt', y) ?? 0) - tax);
    if (cons) {
      // The taxonomy adds both to profit before minority interest: minority's share goes in as a negative amount.
      const mp = fig('minorityProfit', y); if (mp === null) zeroFilled.add('ProfitLossOfMinorityInterest');
      add(PL, 'ProfitLossOfMinorityInterest', p, -(mp ?? 0));
      add(PL, 'ShareOfProfitLossOfAssociates', p, fig('associatesShare', y));
    }
    put(PL, 'ProfitLossForPeriod', fig('pat', y));
    const eb = v(d.extra.epsBasic, y); const ed = v(d.extra.epsDiluted, y);
    add(PL, 'BasicEarningPerEquityShare', p, eb); add(PL, 'DilutedEarningsPerEquityShare', p, ed ?? eb);
    if (eb === null) issues.push({ level: 'fix', section: PL, text: `Basic earnings per share (${y === 'cy' ? 'current' : 'previous'} year) is mandatory.` });
    if (d.par) add(PL, 'NominalValueOfPerEquityShare', p, d.par);
  }
  if (zeroFilled.size) issues.push({ level: 'look', section: BS, text: `${zeroFilled.size} mandatory line${zeroFilled.size === 1 ? '' : 's'} not in the statements reported as 0: ${[...zeroFilled].slice(0, 6).join(', ')}${zeroFilled.size > 6 ? '…' : ''}.` });
  for (const y of years) {
    const el = fig('totalEqLiab', y), as = fig('totalAssets', y);
    if (el !== null && as !== null && Math.abs(el - as) > 1) issues.push({ level: 'fix', section: BS, text: `Equity and liabilities must equal assets (${y === 'cy' ? 'current' : 'previous'} year).` });
  }
  for (const f of facts) if (NON_NEGATIVE.includes(f.concept) && typeof f.value === 'number' && f.value < 0) issues.push({ level: 'fix', section: f.section, concept: f.concept, text: `${f.concept} must not be negative.` });

  }

  // ---- Signatories (current year only)
  const SG = sec.signatories;
  const ds = cons ? [] : d.signatories.directors.filter((x) => x.name);
  if (!cons && !ds.length) issues.push({ level: 'fix', section: SG, text: 'At least one director signing the financial statements is needed.' });
  ds.forEach((x, i) => {
    const dims = [{ axis: 'DirectorsSigningFinancialStatementsAxis', typed: String(i + 1) }];
    const n = nameParts(x.name);
    add(SG, 'FirstNameOfDirector', 'CY', n.first, dims); add(SG, 'MiddleNameOfDirector', 'CY', n.middle, dims); add(SG, 'LastNameOfDirector', 'CY', n.last, dims);
    add(SG, 'DesignationOfDirector', 'CY', x.designation ?? 'Director', dims);
    add(SG, 'DirectorIdentificationNumberOfDirector', 'CY', x.din ?? null, dims);
    add(SG, 'DateOfSigningOfFinancialStatementsByDirector', 'CY', x.date ?? null, dims);
    if (!x.din || !x.date) issues.push({ level: 'fix', section: SG, text: `${x.name}: DIN and date of signing are needed.` });
  });
  for (const [who, el] of [[d.signatories.cs, 'CompanySecretary'], [d.signatories.cfo, 'ChiefFinancialOfficer']] as const) {
    if (!who || cons) continue;
    add(SG, `NameOf${el}`, 'CY', who.name); add(SG, `PermanentAccountNumberOf${el}`, 'CY', who.pan ?? null); add(SG, `DateOfSigningOfFinancialStatementsBy${el}`, 'CY', who.date ?? null);
  }

  // ---- Auditor (current year only)
  const AU = sec.auditor;
  if (d.auditor) {
    const a = d.auditor; const dims = [{ axis: 'AuditorsAxis', typed: '1' }];
    add(AU, 'CategoryOfAuditor', 'CY', a.category, dims); add(AU, 'NameOfAuditFirm', 'CY', a.firmName, dims); add(AU, 'NameOfAuditorSigningReport', 'CY', a.signingName, dims);
    add(AU, 'FirmsRegistrationNumberOfAuditFirm', 'CY', a.frn, dims); add(AU, 'MembershipNumberOfAuditor', 'CY', a.membershipNo, dims); add(AU, 'AddressOfAuditors', 'CY', a.address, dims);
    add(AU, 'PermanentAccountNumberOfAuditorOrAuditorsFirm', 'CY', a.pan, dims); add(AU, 'SRNOfFormADT1', 'CY', a.adt1Srn, dims);
    add(AU, 'DateOfSigningAuditReportByAuditors', 'CY', a.reportDate, dims); add(AU, 'DateOfSigningOfBalanceSheetByAuditors', 'CY', a.bsSignDate ?? a.reportDate, dims);
    // MCA's tool: firm registration number when the auditor is a firm (and the firm's name).
    const firm = a.category === 'Auditors firm' ? { 'firm registration number (FRN)': a.frn, 'name of the audit firm': a.firmName } : {};
    const missing = Object.entries({ ...firm, 'name of the auditor signing': a.signingName, 'membership number': a.membershipNo, address: a.address, PAN: a.pan, 'SRN of ADT-1': a.adt1Srn, 'date of the audit report': a.reportDate }).filter(([, x]) => !x).map(([k]) => k);
    if (missing.length) issues.push({ level: 'fix', section: AU, text: `Auditor: ${missing.join(', ')} missing.` });
  } else issues.push({ level: 'fix', section: AU, text: 'No current auditor on record.' });

  // ---- Previous year for every monetary fact (business rule 6), calculations.
  if (!indAs) issues.push(...checkCalculations(facts, ['BalanceSheet', 'StatementOfProfitAndLoss']));

  // ---- Notes ([100300] onwards): typed and from the records; derived totals; MCA's table and tie rules.
  const n = buildNoteFacts({ values: d.notes, base: facts, firstYear: d.firstYear, secondYear: d.secondYear, opc: d.size.opc, small: d.size.small });
  return { facts: [...facts, ...n.facts], base: facts, issues: [...issues, ...n.issues], statuses: n.statuses };
}

/** Coverage for the page: the statements and records first, then every note that applies. */
function coverageOf(statuses: NoteStatus[], issues: Issue[]): Coverage[] {
  const fixesIn = (section: string) => issues.filter((i) => i.level === 'fix' && i.section === section).length;
  const sec = SECTIONS[pack().id];
  const head: Coverage[] = pack().id === 'cost2019' ? [] : [
    { section: sec.general, status: fixesIn(sec.general) ? 'partial' : 'done', note: 'Company, document and reporting period details' },
    ...(pack().id === 'ci2016' ? [{ section: '[100100] Balance sheet · [100200] Statement of profit and loss', status: fixesIn('[100100] Balance sheet') + fixesIn('[100200] Statement of profit and loss') ? 'partial' : 'done', note: 'From the financial statements read on this filing' } as Coverage] : []),
    isConsolidated()
      ? { section: sec.auditor, status: fixesIn(sec.auditor) ? 'partial' : 'done', note: 'The auditor on record (no signatories in a consolidated document)' }
      : { section: `${sec.signatories} · ${sec.auditor}`, status: fixesIn(sec.signatories) + fixesIn(sec.auditor) ? 'partial' : 'done', note: 'From Directors & KMP and the auditor on record' },
  ];
  const notes = statuses.filter((s) => s.status !== 'na' && (s.status === 'required' || s.facts > 0)).map((s): Coverage => {
    const fixes = issues.filter((i) => i.level === 'fix' && i.section.endsWith(` ${s.title}`) && i.section.startsWith(`[${s.key}]`)).length;
    return { key: s.key, section: `[${s.key}] ${s.title}`, status: !s.facts ? 'todo' : fixes ? 'partial' : 'done', note: `${s.status === 'required' ? 'Required' : 'Filled in'} · ${s.facts} fact${s.facts === 1 ? '' : 's'}${fixes ? ` · ${fixes} to fix` : ''}` };
  });
  return [...head, ...notes];
}

/** Builds the facts and the XML, and merges the issues (business rules first, then anything the writer refused). */
export function aoc4Instance(d: XbrlData) {
  const { facts, issues, statuses } = buildAoc4Xbrl(d);
  const out = writeInstance(d.company.cin, d.fy, facts);
  const all = [...issues, ...out.issues];
  return { xml: out.xml, facts: out.written, issues: all, fixes: all.filter((i) => i.level === 'fix').length, coverage: coverageOf(statuses, all), statuses };
}

