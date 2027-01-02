/**
 * LLP statement of account (LLP Form 8, Part B; rule 24 of the LLP Rules, 2009) — pure. The heads of the statement of
 * assets and liabilities and the statement of income and expenditure as data, the checks a person does before filing,
 * who certifies Form 8 and Form 11, and the trial balance → Form 8 heads (the firm maps each ledger to a head; the
 * suggestion starts from the Schedule III suggestion in trialBalance.ts). Form data keys: "llp.<head>.cy" / ".py".
 * Tested in tests/llp.test.ts.
 */
import type { Ledger } from './trialBalance.js';
import { LEAVE_OUT, OPENING_STOCK, suggestLine } from './trialBalance.js';

export type Year = 'cy' | 'py';
export interface LlpLine { key: string; label: string; total?: boolean; signed?: boolean; help?: string; /** Kept negative-looking on the form: shown as a deduction. */ less?: boolean }

export const LLP_BALANCE: { title: string; lines: LlpLine[] }[] = [
  { title: 'Contribution and liabilities', lines: [
    { key: 'contribution', label: 'Contribution received', help: 'Must match the total contribution received in Form 11 for the same year.' },
    { key: 'reserves', label: 'Reserves and surplus (including surplus being the profit/loss made during year)', signed: true },
    { key: 'securedLoans', label: 'Secured loans' },
    { key: 'unsecuredLoans', label: 'Unsecured loans' },
    { key: 'stBorrowings', label: 'Short term borrowings' },
    { key: 'tradePayables', label: 'Creditors / trade payables (incl. advance from customers)' },
    { key: 'otherLiab', label: 'Other liabilities' },
    { key: 'provTax', label: 'Provision for taxation' },
    { key: 'provContingency', label: 'Provision for contingencies' },
    { key: 'provInsurance', label: 'Provision for insurance' },
    { key: 'provOther', label: 'Other provisions' },
    { key: 'totalLiab', label: 'Total (contribution and liabilities)', total: true },
  ] },
  { title: 'Assets', lines: [
    { key: 'grossFixed', label: 'Gross fixed assets (including intangible assets)' },
    { key: 'accDepreciation', label: 'Less: depreciation and amortization', less: true },
    { key: 'netFixed', label: 'Net fixed assets', total: true },
    { key: 'investments', label: 'Investments' },
    { key: 'loansAdvances', label: 'Loans and advances' },
    { key: 'inventories', label: 'Inventories' },
    { key: 'receivables', label: 'Debtors / trade receivables' },
    { key: 'cash', label: 'Cash and cash equivalents' },
    { key: 'otherAssets', label: 'Other assets' },
    { key: 'totalAssets', label: 'Total (assets)', total: true },
  ] },
];
export const LLP_INCOME: { title: string; lines: LlpLine[] }[] = [
  { title: 'Income', lines: [
    { key: 'grossTurnover', label: 'Gross turnover' },
    { key: 'duties', label: 'Less: excise duty / service tax', less: true },
    { key: 'netTurnover', label: 'Net turnover', total: true, help: 'The form splits net turnover into domestic and export (goods manufactured, goods traded, services) — split it there.' },
    { key: 'otherIncome', label: 'Other income' },
    { key: 'stockChange', label: 'Increase / (decrease) in stocks', signed: true, help: 'Closing stock less opening stock (raw materials, work-in-progress, finished goods).' },
    { key: 'totalIncome', label: 'Total income', total: true, signed: true },
  ] },
  { title: 'Expenditure', lines: [
    { key: 'rawMaterials', label: 'Raw material consumed' },
    { key: 'purchases', label: 'Purchases made for re-sale' },
    { key: 'stores', label: 'Consumption of stores and spare parts' },
    { key: 'power', label: 'Power and fuel' },
    { key: 'personnel', label: 'Personnel expenses' },
    { key: 'admin', label: 'Administrative expenses' },
    { key: 'auditFee', label: 'Payment to auditors' },
    { key: 'selling', label: 'Selling expenses' },
    { key: 'insurance', label: 'Insurance expenses' },
    { key: 'depreciation', label: 'Depreciation and amortization' },
    { key: 'interest', label: 'Interest' },
    { key: 'otherExp', label: 'Other expenses' },
    { key: 'totalExp', label: 'Total expenditure', total: true },
    { key: 'pbt', label: 'Net profit or net loss (before taxes)', signed: true },
    { key: 'tax', label: 'Provision for tax', signed: true },
    { key: 'pat', label: 'Profit after tax', signed: true },
    { key: 'toPartners', label: 'Profit transferred to partners’ account', signed: true },
    { key: 'toReserves', label: 'Profit transferred to reserves and surplus', signed: true },
  ] },
];
export const LLP_LINES = [...LLP_BALANCE, ...LLP_INCOME].flatMap((g) => g.lines);
export const LLP_LINE = Object.fromEntries(LLP_LINES.map((l) => [l.key, l])) as Record<string, LlpLine>;

export const LIAB = ['contribution', 'reserves', 'securedLoans', 'unsecuredLoans', 'stBorrowings', 'tradePayables', 'otherLiab', 'provTax', 'provContingency', 'provInsurance', 'provOther'];
export const ASSET = ['netFixed', 'investments', 'loansAdvances', 'inventories', 'receivables', 'cash', 'otherAssets'];
export const INCOME = ['netTurnover', 'otherIncome', 'stockChange'];
export const EXPENDITURE = ['rawMaterials', 'purchases', 'stores', 'power', 'personnel', 'admin', 'auditFee', 'selling', 'insurance', 'depreciation', 'interest', 'otherExp'];

export type LlpFigures = Record<string, { cy: number | null; py: number | null }>;
export const llpKey = (line: string, y: Year) => `llp.${line}.${y}`;
export function llpFromFormData(formData: Record<string, string | undefined>): LlpFigures {
  const num = (s: string | undefined) => (s === undefined || s === '' ? null : Number(String(s).replace(/,/g, '')));
  return Object.fromEntries(LLP_LINES.map((l) => [l.key, { cy: num(formData[llpKey(l.key, 'cy')]), py: num(formData[llpKey(l.key, 'py')]) }]));
}

// ------------------------------------------------------------------------------------------------ thresholds
/** Form 8 (rule 24(8) and MCA's instruction kit): the auditor certifies when turnover exceeds ₹40 lakh or the obligation of
 * contribution exceeds ₹25 lakh; otherwise a designated partner. Form 11 (rule 25(2)): a practising CS certifies when the
 * obligation of contribution exceeds ₹50 lakh or turnover exceeds ₹5 crore; otherwise a designated partner. */
export const LLP_LIMITS = { form8Turnover: 40_00_000, form8Contribution: 25_00_000, form11Turnover: 5_00_00_000, form11Contribution: 50_00_000 };
export function form8Certifier(x: { turnover: number | null; obligation: number | null }) {
  const reasons: string[] = [];
  if ((x.turnover ?? 0) > LLP_LIMITS.form8Turnover) reasons.push('turnover exceeds ₹40 lakh');
  if ((x.obligation ?? 0) > LLP_LIMITS.form8Contribution) reasons.push('obligation of contribution exceeds ₹25 lakh');
  return { by: reasons.length ? 'AUDITOR' as const : 'DESIGNATED_PARTNER' as const, reasons,
    /** Only one limit crossed: rule 24(8)'s proviso reads "or", MCA's form asks for the auditor — note the position taken. */
    onlyOne: reasons.length === 1 };
}
export function form11Certifier(x: { turnover: number | null; obligation: number | null }) {
  const reasons: string[] = [];
  if ((x.obligation ?? 0) > LLP_LIMITS.form11Contribution) reasons.push('obligation of contribution exceeds ₹50 lakh');
  if ((x.turnover ?? 0) > LLP_LIMITS.form11Turnover) reasons.push('turnover exceeds ₹5 crore');
  return { by: reasons.length ? 'CS' as const : 'DESIGNATED_PARTNER' as const, reasons };
}

// ------------------------------------------------------------------------------------------------ checks
export interface Issue { level: 'fix' | 'look'; text: string; keys: string[] }
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const YEAR_LABEL: Record<Year, string> = { cy: 'this year', py: 'previous year' };

/** `received` / `obligation`: the partners' totals on record (Form 11). */
export function checkLlp(f: LlpFigures, opts: { received?: number | null; obligation?: number | null } = {}): Issue[] {
  const out: Issue[] = [];
  const v = (k: string, y: Year) => f[k]?.[y] ?? null;
  const sum = (keys: string[], y: Year) => keys.reduce((s, k) => s + (v(k, y) ?? 0), 0);
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;
  const total = (key: string, got: number, y: Year, what: string) => {
    const t = v(key, y);
    if (t !== null && !near(got, t)) out.push({ level: 'fix', text: `${what}, ${YEAR_LABEL[y]}: the lines give ${inr(got)}, the total says ${inr(t)}.`, keys: [key] });
  };
  for (const y of ['cy', 'py'] as Year[]) {
    if (!LLP_LINES.some((l) => v(l.key, y) !== null)) { if (y === 'cy') out.push({ level: 'fix', text: 'No figures for this year.', keys: [] }); continue; }
    const netFixed = v('netFixed', y) ?? (v('grossFixed', y) ?? 0) - (v('accDepreciation', y) ?? 0);
    total('netFixed', (v('grossFixed', y) ?? 0) - (v('accDepreciation', y) ?? 0), y, 'Net fixed assets');
    total('totalLiab', sum(LIAB, y), y, 'Contribution and liabilities');
    total('totalAssets', sum(ASSET.filter((k) => k !== 'netFixed'), y) + netFixed, y, 'Assets');
    const tl = v('totalLiab', y); const ta = v('totalAssets', y);
    if (tl !== null && ta !== null && !near(tl, ta)) out.push({ level: 'fix', text: `The statement of assets and liabilities doesn’t balance (${YEAR_LABEL[y]}): assets ${inr(ta)}, contribution and liabilities ${inr(tl)}.`, keys: ['totalAssets', 'totalLiab'] });
    const netT = v('netTurnover', y) ?? (v('grossTurnover', y) ?? 0) - (v('duties', y) ?? 0);
    total('netTurnover', (v('grossTurnover', y) ?? 0) - (v('duties', y) ?? 0), y, 'Net turnover');
    total('totalIncome', netT + (v('otherIncome', y) ?? 0) + (v('stockChange', y) ?? 0), y, 'Total income');
    total('totalExp', sum(EXPENDITURE, y), y, 'Total expenditure');
    const ti = v('totalIncome', y); const te = v('totalExp', y); const pbt = v('pbt', y); const pat = v('pat', y);
    if (pbt !== null && ti !== null && te !== null && !near(ti - te, pbt)) out.push({ level: 'fix', text: `Profit before tax, ${YEAR_LABEL[y]}: income − expenditure = ${inr(ti - te)}, the statement says ${inr(pbt)}.`, keys: ['pbt'] });
    if (pat !== null && pbt !== null && !near(pbt - (v('tax', y) ?? 0), pat)) out.push({ level: 'fix', text: `Profit after tax, ${YEAR_LABEL[y]}: profit before tax − tax = ${inr(pbt - (v('tax', y) ?? 0))}, the statement says ${inr(pat)}.`, keys: ['pat'] });
    if (pat !== null && (v('toPartners', y) !== null || v('toReserves', y) !== null) && !near((v('toPartners', y) ?? 0) + (v('toReserves', y) ?? 0), pat))
      out.push({ level: 'fix', text: `Profit transferred, ${YEAR_LABEL[y]}: to partners + to reserves = ${inr((v('toPartners', y) ?? 0) + (v('toReserves', y) ?? 0))}, profit after tax is ${inr(pat)}.`, keys: ['toPartners', 'toReserves'] });
    for (const l of LLP_LINES) { const x = v(l.key, y); if (x !== null && x < 0 && !l.signed) out.push({ level: 'look', text: `${l.label} is negative (${YEAR_LABEL[y]}) — check the sign.`, keys: [l.key] }); }
  }
  const c = v('contribution', 'cy');
  if (c !== null && opts.received !== null && opts.received !== undefined && !near(c, opts.received))
    out.push({ level: 'fix', text: `Contribution received is ${inr(c)}; the partners’ contribution received on record (Form 11) is ${inr(opts.received)}. MCA checks that the two match.`, keys: ['contribution'] });
  if (c !== null && opts.obligation !== null && opts.obligation !== undefined && c > opts.obligation + 1)
    out.push({ level: 'fix', text: `Contribution received (${inr(c)}) is more than the total obligation of contribution (${inr(opts.obligation)}).`, keys: ['contribution'] });
  if ((v('grossTurnover', 'cy') ?? 0) === 0 && (v('totalIncome', 'cy') ?? 0) === 0) out.push({ level: 'look', text: 'No turnover this year — correct?', keys: ['grossTurnover'] });
  return out;
}

// ------------------------------------------------------------------------------------------------ trial balance
export const LLP_TARGETS = [...LLP_LINES.filter((l) => !l.total && !['stockChange', 'pbt', 'pat', 'toPartners', 'toReserves'].includes(l.key)).map((l) => l.key), OPENING_STOCK, LEAVE_OUT];
const CREDIT = new Set([...LIAB, 'accDepreciation', 'grossTurnover', 'otherIncome']);
/** Schedule III line (the company suggestion) → Form 8 head. */
const FROM_SCHEDULE_III: Record<string, string> = {
  shareCapital: 'contribution', reserves: 'reserves', shareWarrants: 'otherLiab', shareAppMoney: 'otherLiab', ltBorrowings: 'securedLoans', deferredTaxLiab: 'provOther',
  otherLtLiab: 'otherLiab', ltProvisions: 'provOther', stProvisions: 'provOther', stBorrowings: 'stBorrowings', tradePayables: 'tradePayables', otherCurLiab: 'otherLiab',
  ppe: 'grossFixed', intangibles: 'grossFixed', cwip: 'grossFixed', intangiblesDev: 'grossFixed', ncInvestments: 'investments', curInvestments: 'investments',
  deferredTaxAsset: 'otherAssets', otherNcAssets: 'otherAssets', otherCurAssets: 'otherAssets', ltLoans: 'loansAdvances', stLoans: 'loansAdvances', inventories: 'inventories',
  tradeReceivables: 'receivables', cash: 'cash', revenue: 'grossTurnover', otherIncome: 'otherIncome', materials: 'rawMaterials', purchases: 'purchases', employee: 'personnel',
  finance: 'interest', depreciation: 'depreciation', otherExpenses: 'otherExp', exceptional: 'otherExp', currentTax: 'tax', deferredTax: 'tax',
  [OPENING_STOCK]: OPENING_STOCK, [LEAVE_OUT]: LEAVE_OUT,
};

/** The suggested Form 8 head for a ledger, or null. */
export function suggestLlpLine(l: Ledger): string | null {
  const name = l.name.toLowerCase(); const group = (l.group ?? '').toLowerCase();
  // Partners' current accounts and drawings go with reserves; their capital accounts are the contribution.
  if (/partners?'? current|drawings?/.test(name) || (/capital/.test(group) && /\bcurrent\b/.test(name))) return 'reserves';
  if (/partner|capital a\/?c|capital account/.test(name) && /capital/.test(`${name} ${group}`) && l.net < 0) return 'contribution';
  if (/accumulated depreciation|provision for depreciation|depreciation reserve/.test(name) && l.net < 0) return 'accDepreciation';
  const base = suggestLine(l);
  if (!base) return null;
  const head = FROM_SCHEDULE_III[base] ?? null;
  if (head === 'securedLoans' && /unsecured/.test(`${name} ${group}`)) return 'unsecuredLoans';
  if ((head === 'securedLoans' || head === 'stBorrowings') && /unsecured loan/.test(group)) return 'unsecuredLoans';
  if (head === 'provOther' && /tax/.test(name)) return 'provTax';
  if (head === 'otherExp') {
    if (/audit fee|auditor/.test(name)) return 'auditFee';
    if (/insurance/.test(name)) return 'insurance';
    if (/power|fuel|electricity|diesel/.test(name)) return 'power';
    if (/stores|spares|consumable/.test(name)) return 'stores';
    if (/advertis|selling|sales promotion|commission|freight out|carriage out|discount allowed|business promotion/.test(name)) return 'selling';
    if (/rent|telephone|internet|printing|stationery|travel|conveyance|office|legal|professional|rates (and|&) taxes|postage|bank charges|repairs|subscription/.test(name)) return 'admin';
  }
  return head;
}

export interface LlpBuilt { figures: Partial<Record<string, number>>; unmapped: Ledger[]; difference: number; pat: number }
/** Adds ledgers up by head; totals, profit and its transfer to reserves worked out (the profit closes into reserves). */
export function buildLlpFigures(ledgers: Ledger[], lineOf: (l: Ledger) => string | null): LlpBuilt {
  const sums: Record<string, number> = {}; const unmapped: Ledger[] = []; let difference = 0;
  for (const l of ledgers) {
    difference += l.net;
    const line = lineOf(l);
    if (!line) { unmapped.push(l); continue; }
    if (line === LEAVE_OUT) continue;
    sums[line] = (sums[line] ?? 0) + (CREDIT.has(line) ? -l.net : l.net);
  }
  const r = Math.round; const f: Record<string, number> = {};
  for (const k of LLP_TARGETS) if (k !== OPENING_STOCK && k !== LEAVE_OUT && sums[k] !== undefined) f[k] = r(sums[k]);
  const add = (keys: string[]) => keys.reduce((s, k) => s + (f[k] ?? 0), 0);
  if (sums[OPENING_STOCK] !== undefined) f.stockChange = r((sums.inventories ?? 0) - sums[OPENING_STOCK]);
  f.netFixed = (f.grossFixed ?? 0) - (f.accDepreciation ?? 0);
  f.netTurnover = (f.grossTurnover ?? 0) - (f.duties ?? 0);
  f.totalIncome = add(INCOME);
  f.totalExp = add(EXPENDITURE);
  f.pbt = f.totalIncome - f.totalExp;
  f.pat = f.pbt - (f.tax ?? 0);
  f.toPartners = 0; f.toReserves = f.pat;
  f.reserves = (f.reserves ?? 0) + f.pat;
  f.totalLiab = add(LIAB);
  f.totalAssets = add(ASSET);
  return { figures: f, unmapped, difference: Math.round(difference * 100) / 100, pat: f.pat };
}
export function toLlpFigures(byYear: Partial<Record<Year, LlpBuilt>>): LlpFigures {
  const out: LlpFigures = {};
  for (const y of ['cy', 'py'] as Year[]) { const b = byYear[y]; if (!b) continue; for (const [k, v] of Object.entries(b.figures)) (out[k] ??= { cy: null, py: null })[y] = v ?? null; }
  return out;
}
