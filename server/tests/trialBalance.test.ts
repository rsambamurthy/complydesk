import { describe, it, expect } from 'vitest';
import { amount, parseTrialBalance, suggestLine, buildFigures, toFigures, ledgerKey, OPENING_STOCK, LEAVE_OUT, type Ledger } from '../src/financials/trialBalance.js';
import { checkStatements } from '../src/financials/statements.js';

/** A Tally-style detailed trial balance: groups as headings with their ledgers under them (closing balances). */
const tally = (): unknown[][] => [
  ['Demo Software Pvt Ltd'],
  ['Trial Balance', null, null],
  ['1-Apr-2025 to 31-Mar-2026'],
  ['Particulars', 'Closing Balance', null],
  [null, 'Debit', 'Credit'],
  ['Capital Account', null, 500000],
  ['Equity Share Capital', null, 500000],
  ['Reserves & Surplus', null, 975000],
  ['Profit & Loss A/c', null, 975000],
  ['Loans (Liability)', null, 300000],
  ['Secured Loans', null, 300000],
  ['HDFC Term Loan', null, 300000],
  ['Current Liabilities', null, 1000000],
  ['Sundry Creditors', null, 600000],
  ['Acme Cloud Services', null, 350000],
  ['Office Supplies Co', null, 250000],
  ['Duties & Taxes', null, 250000],
  ['GST Payable', null, 180000],
  ['TDS Payable', null, 70000],
  ['Provisions', null, 150000],
  ['Provision for Income Tax', null, 75000],
  ['Audit Fee Payable', null, 75000],
  ['Fixed Assets', 800000, null],
  ['Computers', 500000, null],
  ['Furniture', 300000, null],
  ['Current Assets', 2200000, null],
  ['Sundry Debtors', 1100000, null],
  ['Bank Accounts', 700000, null],
  ['HDFC Bank Current A/c', 700000, null],
  ['Loans & Advances (Asset)', 400000, null],
  ['Sales Accounts', null, 9000000],
  ['Software Services', null, 9000000],
  ['Indirect Incomes', null, 100000],
  ['Interest on FD', null, 100000],
  ['Indirect Expenses', 8875000, null],
  ['Salaries', 5000000, null],
  ['Interest on Term Loan', 50000, null],
  ['Depreciation', 150000, null],
  ['Rent', 3600000, null],
  ['Income Tax Expense', 75000, null],
  ['Grand Total', 11875000, 11875000],
];

describe('reading a trial balance', () => {
  it('reads amounts with Dr / Cr, brackets and commas', () => {
    expect(amount('1,23,456.50 Dr')).toBe(123456.5);
    expect(amount('2,000 Cr')).toBe(-2000);
    expect(amount('(500)')).toBe(-500);
    expect(amount(42)).toBe(42);
    expect(amount('n/a')).toBeNull();
  });

  it('finds the closing-balance columns and turns Tally group rows into the ledgers’ groups', () => {
    const tb = parseTrialBalance(tally());
    expect(tb.columns).toMatchObject({ name: 'Particulars' });
    expect(tb.ledgers.find((l) => l.name === 'Acme Cloud Services')).toEqual({ name: 'Acme Cloud Services', group: 'Sundry Creditors', net: -350000 });
    expect(tb.ledgers.find((l) => l.name === 'Salaries')!.group).toBe('Indirect Expenses');
    // Sundry Debtors has no ledgers under it: it stays a ledger itself (in Current Assets).
    expect(tb.ledgers.find((l) => l.name === 'Sundry Debtors')).toMatchObject({ group: 'Current Assets', net: 1100000 });
    expect(tb.ledgers.some((l) => l.name === 'Current Liabilities' || l.name === 'Grand Total')).toBe(false);
    expect(tb.dr).toBe(tb.cr);
    expect(tb.dr).toBe(11875000);
  });

  it('reads one balance column with Dr / Cr and a group column', () => {
    const tb = parseTrialBalance([['Ledger', 'Group', 'Balance'], ['Cash', 'Cash-in-Hand', '5,000 Dr'], ['Capital', 'Capital Account', '5,000 Cr']]);
    expect(tb.ledgers).toEqual([{ name: 'Cash', group: 'Cash-in-Hand', net: 5000 }, { name: 'Capital', group: 'Capital Account', net: -5000 }]);
  });

  it('says what is missing when it finds no columns', () => {
    expect(() => parseTrialBalance([['Name', 'Notes'], ['x', 'y']])).toThrow(/Debit and Credit/);
  });
});

describe('suggestions and figures', () => {
  const tb = () => parseTrialBalance(tally());
  it('suggests Schedule III lines from groups and names', () => {
    const s = Object.fromEntries(tb().ledgers.map((l) => [l.name, suggestLine(l)]));
    expect(s).toMatchObject({
      'Equity Share Capital': 'shareCapital', 'Profit & Loss A/c': 'reserves', 'HDFC Term Loan': 'ltBorrowings', 'Acme Cloud Services': 'tradePayables',
      'GST Payable': 'otherCurLiab', 'Provision for Income Tax': 'stProvisions', 'Computers': 'ppe', 'Sundry Debtors': 'tradeReceivables',
      'HDFC Bank Current A/c': 'cash', 'Loans & Advances (Asset)': 'stLoans', 'Software Services': 'revenue', 'Interest on FD': 'otherIncome',
      'Salaries': 'employee', 'Interest on Term Loan': 'finance', 'Depreciation': 'depreciation', 'Rent': 'otherExpenses', 'Income Tax Expense': 'currentTax',
    });
    expect(suggestLine({ name: 'Opening Stock', group: 'Direct Expenses', net: 1000 })).toBe(OPENING_STOCK);
    expect(suggestLine({ name: 'Deferred Tax Liability', group: 'Provisions', net: -10 })).toBe('deferredTaxLiab');
    expect(suggestLine({ name: 'Mystery', group: null, net: 1 })).toBeNull();
  });

  it('adds up into statements that pass the checks: profit closed into reserves', () => {
    const b = buildFigures(tb().ledgers, suggestLine);
    expect(b.unmapped).toEqual([]);
    expect(b.difference).toBe(0);
    expect(b.figures).toMatchObject({ revenue: 9000000, otherIncome: 100000, totalIncome: 9100000, totalExpenses: 8800000, pbt: 300000, currentTax: 75000, pat: 225000, reserves: 1200000, totalAssets: 3000000, totalEqLiab: 3000000, otherCurLiab: 250000, stProvisions: 150000 });
    const f = toFigures({ cy: b });
    expect(checkStatements(f).filter((i) => i.level === 'fix' && /this year/.test(i.text))).toEqual([]);
  });

  it('works out the change in inventories, leaves out what the firm says, and lists unmapped ledgers', () => {
    const ls: Ledger[] = [{ name: 'Opening Stock', group: null, net: 4000 }, { name: 'Closing Stock', group: null, net: 6000 }, { name: 'Suspense', group: null, net: 10 }, { name: 'Odd', group: null, net: -5 }];
    const map: Record<string, string> = { 'opening stock': OPENING_STOCK, 'closing stock': 'inventories', suspense: LEAVE_OUT };
    const b = buildFigures(ls, (l) => map[ledgerKey(l.name)] ?? null);
    expect(b.figures.inventoryChange).toBe(-2000);
    expect(b.figures.inventories).toBe(6000);
    expect(b.unmapped.map((l) => l.name)).toEqual(['Odd']);
    expect(b.difference).toBe(10005);
  });
});
