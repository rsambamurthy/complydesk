/**
 * Trial balance → notes to accounts (AOC-4 XBRL). Pure (tested): a ledger already mapped to a statement line (employee
 * benefits, finance costs, other expenses, other income) can also be given a note item — Salaries and wages, Rent,
 * Payment to auditor for audit, Interest on term loans from banks… — so the break-ups MCA's tool asks for come straight
 * from the ledgers. The firm's choice is kept per client with the line (tb_mappings.note_item) and reused next year.
 *
 * Every line is all or nothing: once any ledger on a line has a note item, the line's ledgers without one go to the line's
 * "rest" item (Miscellaneous expenses, Other employee related expenses…), so the parts always add up to the statement
 * figure (MCA: "Expected value"). Lines where no ledger has a note item are left as they are. Elements are leaves under
 * the line's total in the taxonomy's calculation linkbase (checked in tests/tbNotes.test.ts for both packs).
 */
import { factKey, parseKey, type P } from '../xbrl/notes.js';
import { pack } from '../xbrl/pack.js';
import type { Ledger } from './trialBalance.js';

/** A ledger that should stay in the line's rest (the firm chose "no break-up"). */
export const NO_ITEM = '-';
export type NotePack = 'ci2016' | 'indas2017';
export interface NoteItem { key: string; label: string; line: NoteLine; el: string | Partial<Record<NotePack, string>>; match?: RegExp; rest?: boolean }
export type NoteLine = 'employee' | 'finance' | 'otherExpenses' | 'otherIncome';

/** The statement total each line breaks up (same names in C&I 2016 and Ind AS 2017). */
export const LINE_TOTAL: Record<NoteLine, string> = {
  employee: 'EmployeeBenefitExpense', finance: 'FinanceCosts', otherExpenses: 'OtherExpenses', otherIncome: 'OtherIncome',
};
/** Income lines: credit balances are positive amounts. */
const INCOME_LINES = new Set<NoteLine>(['otherIncome']);

export const NOTE_ITEMS: NoteItem[] = [
  // Employee benefits expense
  { key: 'directorsSalary', label: 'Salary to directors', line: 'employee', el: 'SalaryToDirectors', match: /director.*(remuneration|salary)|(remuneration|salary).*director|managerial remuneration/ },
  { key: 'pf', label: 'Contribution to provident and other funds', line: 'employee', el: 'ContributionToProvidentAndOtherFundsForOthers', match: /provident|\bpf\b|\besi\b|e\.s\.i|superannuation|labour welfare fund/ },
  { key: 'gratuity', label: 'Gratuity', line: 'employee', el: 'Gratuity', match: /gratuity/ },
  { key: 'leave', label: 'Leave encashment', line: 'employee', el: 'LeaveEncashmentExpenses', match: /leave (encash|salary)/ },
  { key: 'salaries', label: 'Salaries and wages', line: 'employee', el: 'SalariesAndWages', match: /salar|wages|stipend|bonus|incentive/ },
  { key: 'staffWelfare', label: 'Staff welfare', line: 'employee', el: 'StaffWelfareExpense', match: /staff welfare|employee welfare|canteen|staff refreshment/ },
  { key: 'employeeRest', label: 'Other employee related expenses', line: 'employee', el: 'OtherEmployeeRelatedExpenses', rest: true },
  // Finance costs
  { key: 'interestTermLoanBank', label: 'Interest on term loans from banks', line: 'finance', el: { ci2016: 'InterestExpenseLongTermLoansBanks', indas2017: 'InterestExpenseNoncurrentLoansBanks' }, match: /interest.*(term loan|vehicle loan|car loan)/ },
  { key: 'interestWcBank', label: 'Interest on working capital / OD from banks', line: 'finance', el: { ci2016: 'InterestExpenseShortTermLoansBanks', indas2017: 'InterestExpenseCurrentLoansBanks' }, match: /interest.*(\bod\b|overdraft|cash credit|\bcc\b|working capital)/ },
  { key: 'interestOther', label: 'Interest on other borrowings', line: 'finance', el: 'InterestExpenseOtherBorrowings', match: /interest.*(unsecured|director|inter[- ]?corporate|loan)/ },
  { key: 'financeRest', label: 'Other borrowing costs', line: 'finance', el: 'OtherBorrowingCosts', rest: true },
  // Other expenses
  { key: 'stores', label: 'Consumption of stores and spare parts', line: 'otherExpenses', el: 'ConsumptionOfStoresAndSpareParts', match: /stores|spare/ },
  { key: 'power', label: 'Power and fuel', line: 'otherExpenses', el: 'PowerAndFuel', match: /power|fuel|diesel|petrol/ },
  { key: 'electricity', label: 'Electricity', line: 'otherExpenses', el: 'ElectricityExpenses', match: /electric/ },
  { key: 'rent', label: 'Rent', line: 'otherExpenses', el: 'Rent', match: /\brent\b|lease rent|office rent/ },
  { key: 'repairsBuilding', label: 'Repairs to building', line: 'otherExpenses', el: 'RepairsToBuilding', match: /repair.*(building|office|premises)|building repair/ },
  { key: 'repairsMachinery', label: 'Repairs to machinery', line: 'otherExpenses', el: 'RepairsToMachinery', match: /repair.*(machine|plant|equipment|computer)|maintenance/ },
  { key: 'insurance', label: 'Insurance', line: 'otherExpenses', el: 'Insurance', match: /insurance/ },
  { key: 'ratesTaxes', label: 'Rates and taxes (not income tax)', line: 'otherExpenses', el: 'CostTaxesOtherLeviesByGovernmentLocalAuthorities', match: /rates (and|&) taxes|property tax|professional tax|stamp duty|filing fee|roc fee/ },
  { key: 'telephone', label: 'Telephone and postage', line: 'otherExpenses', el: 'TelephonePostage', match: /telephone|mobile|postage|courier|internet|broadband/ },
  { key: 'printing', label: 'Printing and stationery', line: 'otherExpenses', el: 'PrintingStationery', match: /printing|stationery/ },
  { key: 'travel', label: 'Travelling and conveyance', line: 'otherExpenses', el: 'TravellingConveyance', match: /travel|conveyance|tour|lodging|boarding/ },
  { key: 'legal', label: 'Legal and professional charges', line: 'otherExpenses', el: 'LegalProfessionalCharges', match: /legal|professional|consultan|retainer/ },
  { key: 'it', label: 'Information technology expenses', line: 'otherExpenses', el: 'InformationTechnologyExpenses', match: /software|cloud|hosting|\bit\b expenses|server|domain/ },
  { key: 'advertising', label: 'Advertising and promotion', line: 'otherExpenses', el: 'AdvertisingPromotionalExpenses', match: /advertis|promotion|marketing|business promotion/ },
  { key: 'subscriptions', label: 'Subscriptions and membership fees', line: 'otherExpenses', el: 'SubscriptionsMembershipFees', match: /subscription|membership/ },
  { key: 'donations', label: 'Donations', line: 'otherExpenses', el: 'DonationsSubscriptions', match: /donation/ },
  { key: 'bankCharges', label: 'Bank charges', line: 'otherExpenses', el: 'BankCharges', match: /bank charges|bank commission/ },
  { key: 'commission', label: 'Commission to selling agents', line: 'otherExpenses', el: 'CommissionPaidOtherSellingAgents', match: /commission|brokerage/ },
  { key: 'badDebts', label: 'Bad debts written off', line: 'otherExpenses', el: { ci2016: 'BadDebtsWrittenOff' }, match: /bad debts?/ },
  { key: 'taxAudit', label: 'Payment to auditor: taxation matters', line: 'otherExpenses', el: 'PaymentForTaxationMatters', match: /tax audit/ },
  { key: 'auditFee', label: 'Payment to auditor: audit', line: 'otherExpenses', el: 'PaymentForAuditServices', match: /(statutory )?audit fee|auditors? remuneration|audit charges/ },
  { key: 'auditorOther', label: 'Payment to auditor: other services', line: 'otherExpenses', el: 'PaymentForOtherServices' },
  { key: 'expensesRest', label: 'Miscellaneous expenses', line: 'otherExpenses', el: 'MiscellaneousExpenses', rest: true },
  // Other income
  { key: 'interestFd', label: 'Interest on fixed deposits', line: 'otherIncome', el: 'InterestOnFixedDepositsCurrentInvestments', match: /interest/ },
  { key: 'dividend', label: 'Dividend', line: 'otherIncome', el: 'DividendIncomeCurrentInvestmentsFromOthers', match: /dividend/ },
  { key: 'gainInvestments', label: 'Gain on sale of investments', line: 'otherIncome', el: 'NetGainLossOnSaleOfCurrentInvestments', match: /(profit|gain) on (sale|redemption) of (investment|mutual fund)/ },
  { key: 'forex', label: 'Foreign exchange gain', line: 'otherIncome', el: { ci2016: 'NetGainLossOnForeignCurrencyFluctuationsTreatedAsOtherIncome', indas2017: 'OtherNetGainLossOnForeignCurrencyFluctuationsTreatedAsOtherIncome' }, match: /exchange|forex|fluctuation/ },
  { key: 'incomeRest', label: 'Miscellaneous other income', line: 'otherIncome', el: 'MiscellaneousOtherNonoperatingIncome', rest: true },
];
const BY_KEY = new Map(NOTE_ITEMS.map((i) => [i.key, i]));

export const elOf = (i: NoteItem, p: NotePack): string | null => (typeof i.el === 'string' ? i.el : i.el[p] ?? null);
export const isNoteLine = (line: string | null): line is NoteLine => !!line && line in LINE_TOTAL;
/** Note items a ledger on this line may pick (not the line's rest, which takes whatever has none). */
export const itemsFor = (line: string | null, p: NotePack) => (isNoteLine(line) ? NOTE_ITEMS.filter((i) => i.line === line && !i.rest && elOf(i, p)) : []);
/** Whether `item` is a valid choice for a ledger on `line` ("-" = no break-up is always valid on a note line). */
export const validItem = (item: string, line: string | null, p: NotePack) => item === NO_ITEM ? isNoteLine(line) : itemsFor(line, p).some((i) => i.key === item);

/** The suggested note item for a ledger on a note line, or null. */
export function suggestItem(l: Ledger, line: string | null, p: NotePack): string | null {
  const name = l.name.toLowerCase();
  for (const i of itemsFor(line, p)) if (i.match?.test(name)) return i.key;
  return null;
}

/**
 * The note values a year's trial balance gives: `Element@CY` (or @PY) → amount, per line that has at least one note item,
 * with the rest of the line in its rest item. `lines` = the lines written (their totals' break-ups are replaced).
 */
export function noteValues(ledgers: Ledger[], lineOf: (l: Ledger) => string | null, itemOf: (l: Ledger, line: string) => string | null, p: NotePack, period: Exclude<P, 'PY0'>) {
  const sums = new Map<NoteLine, Map<string, number>>();
  const any = new Set<NoteLine>();
  for (const l of ledgers) {
    const line = lineOf(l);
    if (!isNoteLine(line)) continue;
    const pick = itemOf(l, line);
    const item = pick && pick !== NO_ITEM && validItem(pick, line, p) ? BY_KEY.get(pick)! : null;
    if (item) any.add(line);
    const target = item ?? NOTE_ITEMS.find((i) => i.line === line && i.rest)!;
    const amt = INCOME_LINES.has(line) ? -l.net : l.net;
    const m = sums.get(line) ?? new Map<string, number>();
    m.set(target.key, (m.get(target.key) ?? 0) + amt);
    sums.set(line, m);
  }
  const values: Record<string, string> = {};
  for (const line of any) for (const [key, amt] of sums.get(line)!) {
    const r = Math.round(amt);
    const item = BY_KEY.get(key)!;
    if (item.rest && r === 0) continue;
    values[factKey(elOf(item, p)!, period)] = String(r);
  }
  return { values, lines: [...any] };
}

/**
 * Saved note values with the break-ups of `totals` replaced (pack in use): every non-dimensional value under those totals
 * in the calculation linkbase is dropped for `periods`, then `values` are set. Returns the new values and how many went.
 */
export function replaceUnder(saved: Record<string, string>, values: Record<string, string>, totals: string[], periods: string[]) {
  const kids = new Map<string, string[]>();
  for (const arcs of Object.values(pack().CALC)) for (const [p, c] of arcs as [string, string, number][]) kids.set(p, [...(kids.get(p) ?? []), c]);
  const under = new Set<string>();
  const walk = (el: string) => { for (const c of kids.get(el) ?? []) if (!under.has(c)) { under.add(c); walk(c); } };
  totals.forEach(walk);
  const next = { ...saved };
  let cleared = 0;
  for (const k of Object.keys(next)) {
    const f = parseKey(k);
    if (f && !f.dims.length && periods.includes(f.p) && under.has(f.el)) { delete next[k]; cleared++; }
  }
  return { next: { ...next, ...values }, cleared };
}
