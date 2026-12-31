/**
 * The demo company's trial balance (P&L ledgers) for both years, as a firm would export it, and the notes with the
 * break-ups taken from it (financials/tbNotes.ts) — used by the complete AOC-4 XBRL demos (C&I and Ind AS) to show the
 * trial balance route gives a document that passes the same checks.
 */
import { noteValues, replaceUnder, suggestItem, LINE_TOTAL, type NotePack } from '../../src/financials/tbNotes.js';
import { suggestLine, type Ledger } from '../../src/financials/trialBalance.js';

/** P&L ledgers (debit +, credit −) matching the demo's statement lines: employee 50,00,000 / 45,00,000, finance 50,000 / 60,000,
 *  other expenses 36,00,000 / 30,80,000, other income 1,00,000 / 50,000. */
export const demoLedgers = (y: 'cy' | 'py'): Ledger[] => {
  const v = (cy: number, py: number) => (y === 'cy' ? cy : py);
  return [
    { name: 'Salary', group: 'Indirect Expenses', net: v(3300000, 3100000) },
    { name: 'Bonus to staff', group: 'Indirect Expenses', net: v(500000, 400000) },
    { name: 'Directors Remuneration', group: 'Indirect Expenses', net: v(1200000, 1000000) },
    { name: 'Interest on Term Loan - HDFC Bank', group: 'Indirect Expenses', net: v(50000, 60000) },
    { name: 'Rent', group: 'Indirect Expenses', net: v(480000, 420000) },
    { name: 'Audit Fee', group: 'Indirect Expenses', net: v(75000, 60000) },
    { name: 'AWS Cloud Hosting', group: 'Indirect Expenses', net: v(2000000, 1700000) },
    { name: 'Software Licences', group: 'Indirect Expenses', net: v(1000000, 850000) },
    { name: 'Office Expenses', group: 'Indirect Expenses', net: v(45000, 50000) },
    { name: 'Interest on Fixed Deposit', group: 'Indirect Incomes', net: v(-100000, -50000) },
  ];
};
/** The lines these ledgers go to (as the firm would map them). */
const LINES: Record<string, string> = {
  Salary: 'employee', 'Bonus to staff': 'employee', 'Directors Remuneration': 'employee', 'Interest on Term Loan - HDFC Bank': 'finance',
  'Interest on Fixed Deposit': 'otherIncome',
};
export const demoLineOf = (l: Ledger) => LINES[l.name] ?? (l.net > 0 ? 'otherExpenses' : suggestLine(l));

/** The notes with every P&L break-up replaced by what the trial balance gives (suggested note items only). */
export function withTbBreakups(notes: Record<string, string>, p: NotePack) {
  let out = notes;
  for (const [y, period] of [['cy', 'CY'], ['py', 'PY']] as const) {
    const r = noteValues(demoLedgers(y), demoLineOf, (l, line) => suggestItem(l, line, p), p, period);
    out = replaceUnder(out, r.values, r.lines.map((l) => LINE_TOTAL[l]), [period]).next;
  }
  return out;
}
