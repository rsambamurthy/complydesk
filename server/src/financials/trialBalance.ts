/**
 * Trial balance → Schedule III figures. Pure (tested): reading the rows of a trial balance exported from Tally or any
 * accounting package, suggesting the Schedule III line for each ledger, and adding the ledgers up into the figures the
 * AOC-4 statements carry. The firm's choices are kept per client (services/trialBalance.ts) and reused next year.
 *
 * Signs: a ledger's balance is debit − credit. Assets and expenses are debit balances; equity, liabilities and income
 * credit balances. Closing reserves = the reserves ledgers + this year's profit (the profit and loss ledgers are still
 * open in a trial balance); a ledger mapped to "Opening stock" makes the change in inventories (opening − closing).
 */
import { ASSETS, EQ_LIAB, EXPENSES, type Figures, type Year } from './statements.js';

export interface Ledger { name: string; group: string | null; net: number }
export interface ParsedTb { ledgers: Ledger[]; dr: number; cr: number; headings: number; columns: { name: string; amount: string; group?: string } }

/** Extra targets beside the Schedule III lines. */
export const OPENING_STOCK = 'openingStock';
export const LEAVE_OUT = 'leaveOut';
const INCOME = ['revenue', 'otherIncome'];
const TAX = ['exceptional', 'currentTax', 'deferredTax'];
/** Lines a ledger may go to (the totals, profit and group-only lines are worked out). */
export const TARGETS = [...EQ_LIAB.filter((k) => k !== 'minorityInterest'), ...ASSETS, ...INCOME, ...EXPENSES.filter((k) => k !== 'inventoryChange'), ...TAX, OPENING_STOCK, LEAVE_OUT];
const CREDIT_SIDE = new Set([...EQ_LIAB, ...INCOME]);

export const ledgerKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 200);

// --------------------------------------------------------------------------------------------- reading the rows
const txt = (v: unknown) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());

/** "1,23,456.00 Dr", "(1,234)", "-500", 1234 → signed number (Dr +, Cr −); null when not an amount. */
export function amount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = txt(v);
  if (!s) return null;
  let sign = 1;
  const m = /\s*(dr|cr)\.?$/i.exec(s);
  if (m) { if (m[1].toLowerCase() === 'cr') sign = -1; s = s.slice(0, m.index); }
  s = s.replace(/[₹,\s]/g, '');
  if (/^\(.*\)$/.test(s)) { sign = -sign; s = s.slice(1, -1); }
  if (!/^-?\d*\.?\d+$/.test(s)) return null;
  return sign * Number(s);
}

/** Tally's group names (and common ones from other packages): rows with these names may be headings over ledgers. */
export const KNOWN_GROUPS = [
  'capital account', 'reserves & surplus', 'reserves and surplus', 'current liabilities', 'duties & taxes', 'duties and taxes', 'provisions', 'sundry creditors',
  'loans (liability)', 'loans liability', 'bank od a/c', 'bank od accounts', 'bank overdraft', 'secured loans', 'unsecured loans', 'fixed assets', 'investments',
  'current assets', 'bank accounts', 'cash-in-hand', 'cash in hand', 'deposits (asset)', 'loans & advances (asset)', 'loans and advances (asset)', 'stock-in-hand',
  'stock in hand', 'sundry debtors', 'sales accounts', 'purchase accounts', 'direct incomes', 'indirect incomes', 'direct expenses', 'indirect expenses',
  'misc. expenses (asset)', 'suspense a/c', 'branch / divisions', 'income', 'expenses', 'expenditure', 'liabilities', 'assets', 'equity', 'non-current liabilities',
  'non-current assets', 'other current liabilities', 'other current assets', 'long-term borrowings', 'short-term borrowings', 'trade payables', 'trade receivables',
  'cash and cash equivalents', 'revenue from operations', 'other income', 'employee benefits expense', 'finance costs', 'other expenses', 'share capital',
];
const GROUPS = new Set(KNOWN_GROUPS);
const isGroupName = (s: string) => GROUPS.has(s.toLowerCase().replace(/\s+/g, ' ').trim());

type Row = Ledger & { heading?: boolean };
interface Block { at: number; end: number; kids?: Block[] }

/**
 * Group rows that are headings over ledgers (a heading's balance = the rows under it). Several readings can add up;
 * the right one is where the top-level rows balance (debits = credits), so that is searched for, headings first.
 * Without a balancing reading (a trial balance that doesn't balance), rows are kept as they are.
 */
function markHeadings(raw: Row[]): number {
  const n = raw.length;
  const near = (x: number) => Math.abs(x) <= 1;
  const failed = new Set<string>();
  let budget = 200_000;
  const headingOpts = new Map<number, Block[][]>();
  // Ways rows pos.. split into blocks adding up to `rem`, ending anywhere (inner) or at the last row (top level).
  const cover = (pos: number, rem: number, toEnd: boolean): Block[] | null => {
    if (pos >= n || --budget < 0) return null;
    const key = `${pos}|${Math.round(rem)}|${toEnd ? 1 : 0}`;
    if (failed.has(key)) return null;
    const left = rem - raw[pos].net;
    const options: Block[] = [];
    if (isGroupName(raw[pos].name)) for (const kids of headingsAt(pos)) options.push({ at: pos, end: kids[kids.length - 1].end, kids });
    options.push({ at: pos, end: pos });
    for (const b of options) {
      if (near(left) && (!toEnd || b.end === n - 1)) return [b];
      if (b.end + 1 < n) { const rest = cover(b.end + 1, left, toEnd); if (rest) return [b, ...rest]; }
    }
    failed.add(key);
    return null;
  };
  // Children of a heading: the shortest reading first, then longer ones.
  function headingsAt(i: number): Block[][] {
    const hit = headingOpts.get(i);
    if (hit) return hit;
    headingOpts.set(i, []);
    const kids = i + 1 < n ? cover(i + 1, raw[i].net, false) : null;
    const out = kids ? [kids] : [];
    headingOpts.set(i, out);
    return out;
  }
  const top = n ? cover(0, 0, true) : null;
  if (!top) return 0;
  let count = 0;
  const walk = (bs: Block[], group: string | null) => {
    for (const b of bs) {
      if (b.kids) { raw[b.at].heading = true; count++; walk(b.kids, raw[b.at].name); }
      else if (group && !raw[b.at].group) raw[b.at].group = group;
    }
  };
  walk(top, null);
  return count;
}

/**
 * The trial balance from a sheet's rows (array of cell values per row). Finds the header (particulars / debit / credit,
 * or one balance column with Dr / Cr), prefers closing-balance columns, skips totals, and turns group rows that are
 * headings over their ledgers (their balance = the rows under them) into the ledgers' group, so nothing is counted twice.
 */
export function parseTrialBalance(rows: unknown[][]): ParsedTb {
  const head = (r: number, c: number) => `${txt(rows[r]?.[c])} ${txt(rows[r + 1]?.[c])}`.toLowerCase();
  const width = Math.max(0, ...rows.slice(0, 40).map((r) => r?.length ?? 0));
  let found: { row: number; name: number; dr: number; cr: number; one: number; group: number; skip: number } | null = null;
  // Debit and credit columns first (anywhere in the first 30 rows); one balance column with Dr / Cr only failing that.
  for (const single of [false, true]) {
    for (let r = 0; r < Math.min(30, rows.length) && !found; r++) {
      const cols = Array.from({ length: width }, (_, c) => ({ c, one: txt(rows[r]?.[c]).toLowerCase(), two: head(r, c) }));
      const pick = (re: RegExp, key: 'one' | 'two') => {
        const all = cols.filter((x) => re.test(x[key]));
        return (all.find((x) => /closing/.test(x.two)) ?? all[all.length > 1 && /opening/.test(all[0].two) ? all.length - 1 : 0])?.c ?? -1;
      };
      for (const key of ['one', 'two'] as const) {
        const nameCol = (not: number[]) => cols.find((x) => /particular|ledger|account|name|head|description/.test(x[key]) && !not.includes(x.c))?.c ?? -1;
        let dr = -1, cr = -1, one = -1, name = -1;
        if (!single) {
          dr = pick(/\bdebit\b|\bdr\.?$|\bdebits?\b/, key); cr = pick(/\bcredit\b|\bcr\.?$|\bcredits?\b/, key);
          if (dr < 0 || cr < 0 || dr === cr) continue;
          name = nameCol([dr, cr]);
          if (name < 0) name = 0;
        } else {
          one = pick(/closing|balance|amount/, key);
          name = one >= 0 ? nameCol([one]) : -1;
          if (one < 0 || name < 0) continue;
        }
        const group = cols.find((x) => /\bgroup\b|\bunder\b|\bparent\b/.test(x[key]) && x.c !== name)?.c ?? -1;
        found = { row: r, name, dr, cr, one, group, skip: key === 'two' && !txt(rows[r + 1]?.[name]) ? 2 : 1 };
        break;
      }
    }
    if (found) break;
  }
  if (!found) throw new Error('Couldn’t find the columns: the trial balance needs a ledger name and either Debit and Credit columns or one balance column with Dr / Cr.');
  const f = found;
  const raw: Row[] = [];
  for (let r = f.row + f.skip; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const name = txt(row[f.name]);
    if (!name || /^(grand\s+)?totals?\b/i.test(name)) continue;
    let net: number | null;
    if (f.one >= 0) net = amount(row[f.one]);
    else {
      const d = amount(row[f.dr]); const c = amount(row[f.cr]);
      net = d === null && c === null ? null : Math.abs(d ?? 0) - Math.abs(c ?? 0);
    }
    if (net === null || Math.abs(net) < 0.005) continue;
    raw.push({ name: name.slice(0, 200), group: f.group >= 0 ? txt(row[f.group]).slice(0, 120) || null : null, net: Math.round(net * 100) / 100 });
  }
  const headings = markHeadings(raw);
  const ledgers = raw.filter((r) => !r.heading).map(({ name, group, net }) => ({ name, group, net }));
  const dr = ledgers.reduce((s, l) => s + (l.net > 0 ? l.net : 0), 0);
  const cr = ledgers.reduce((s, l) => s + (l.net < 0 ? -l.net : 0), 0);
  const col = (c: number) => txt(rows[f.row]?.[c]) || `column ${c + 1}`;
  return { ledgers, dr: Math.round(dr * 100) / 100, cr: Math.round(cr * 100) / 100, headings, columns: { name: col(f.name), amount: f.one >= 0 ? col(f.one) : `${col(f.dr)} / ${col(f.cr)}`, ...(f.group >= 0 ? { group: col(f.group) } : {}) } };
}

// --------------------------------------------------------------------------------------------- suggesting lines
/** By ledger name first (specific words), then by group (Tally's groups), then by name again (general words). */
const BY_NAME: [RegExp, string | ((net: number) => string)][] = [
  [/opening stock|stock at (the )?(beginning|commencement)/, OPENING_STOCK],
  [/closing stock|stock[- ]in[- ]hand|inventor/, 'inventories'],
  [/depreciation|amorti[sz]ation/, (n) => (n > 0 ? 'depreciation' : 'ppe')],
  [/deferred tax/, (n) => 'deferredTax'],
  [/\b(current )?income[- ]?tax( expense)?\b|\btax expense\b|provision for (income )?tax/, (n) => 'currentTax'],
  [/salar|wages|bonus|gratuity|provident fund|\bpf\b|\besi\b|staff welfare|leave encashment|director'?s? remuneration|stipend/, (n) => (n > 0 ? 'employee' : 'stProvisions')],
  [/interest (received|income|on (fd|fixed deposit|deposits?))|dividend (received|income)/, 'otherIncome'],
  [/interest (on|paid)|interest expense|loan processing|finance (cost|charge)/, (n) => (n > 0 ? 'finance' : 'otherCurLiab')],
  [/share capital|equity share|paid[- ]?up capital/, 'shareCapital'],
  [/profit (&|and) loss a\/?c|surplus|general reserve|securities premium|retained earnings/, 'reserves'],
  [/gst|tds|tcs|professional tax|duties|output tax|input tax|cgst|sgst|igst/, (n) => (n > 0 ? 'otherCurAssets' : 'otherCurLiab')],
  [/\b(od|overdraft|cash credit|cc a\/?c)\b/, 'stBorrowings'],
  [/term loan|vehicle loan|car loan|secured loan/, 'ltBorrowings'],
  [/audit fee|rent|electricity|telephone|internet|printing|stationery|travel|conveyance|repairs|insurance|legal|professional fee|advertis|bank charges|office exp|rates (and|&) taxes|postage|subscription|donation|csr/, (n) => (n > 0 ? 'otherExpenses' : 'otherIncome')],
];
const BY_GROUP: [RegExp, string | ((net: number) => string)][] = [
  [/capital account|share capital|equity/, 'shareCapital'],
  [/reserves/, 'reserves'],
  [/duties|taxes/, (n) => (n > 0 ? 'otherCurAssets' : 'otherCurLiab')],
  [/provisions/, 'stProvisions'],
  [/sundry creditors|trade payables|creditors/, (n) => (n < 0 ? 'tradePayables' : 'stLoans')],
  [/bank od|overdraft|short[- ]term borrowings/, 'stBorrowings'],
  [/secured loans|unsecured loans|loans \(liability\)|loans liability|long[- ]term borrowings/, 'ltBorrowings'],
  [/current liabilities|other current liabilities|liabilities/, (n) => (n < 0 ? 'otherCurLiab' : 'otherCurAssets')],
  [/fixed assets|property|plant|tangible/, 'ppe'],
  [/intangible/, 'intangibles'],
  [/investments/, 'ncInvestments'],
  [/bank accounts|cash[- ]in[- ]hand|cash and cash/, (n) => (n > 0 ? 'cash' : 'stBorrowings')],
  [/sundry debtors|trade receivables|debtors/, (n) => (n > 0 ? 'tradeReceivables' : 'otherCurLiab')],
  [/deposits|loans (&|and) advances/, 'stLoans'],
  [/stock[- ]in[- ]hand|inventor/, 'inventories'],
  [/misc\.? expenses \(asset\)/, 'otherNcAssets'],
  [/current assets|other current assets|assets/, 'otherCurAssets'],
  [/sales|revenue from operations/, 'revenue'],
  [/direct incomes|indirect incomes|other income|income/, 'otherIncome'],
  [/purchase/, 'purchases'],
  [/employee/, 'employee'],
  [/finance cost/, 'finance'],
  [/direct expenses|indirect expenses|other expenses|expenses|expenditure/, 'otherExpenses'],
];

/** The suggested line for a ledger, or null when nothing fits well enough to guess. */
export function suggestLine(l: Ledger): string | null {
  const name = l.name.toLowerCase();
  const group = (l.group ?? '').toLowerCase();
  const pick = (t: string | ((n: number) => string)) => (typeof t === 'string' ? t : t(l.net));
  const inGroup = (re: RegExp) => re.test(group);
  // Balance-sheet groups shouldn't send a name match to the profit and loss (and the other way round).
  const bsGroup = /capital|reserve|liabilit|loan|creditor|provision|duties|asset|bank|cash|debtor|deposit|stock|investment/.test(group);
  for (const [re, t] of BY_NAME) {
    if (!re.test(name)) continue;
    const line = pick(t);
    if (line === 'deferredTax' && bsGroup) return l.net > 0 ? 'deferredTaxAsset' : 'deferredTaxLiab';
    if (line === 'currentTax' && bsGroup) return l.net > 0 ? 'otherCurAssets' : 'stProvisions';
    if (bsGroup && [...EXPENSES, ...INCOME].includes(line)) break;
    return line;
  }
  // A row named like a group (a condensed trial balance, or a group with no ledgers under it): its own name decides.
  if (isGroupName(name)) for (const [re, t] of BY_GROUP) if (re.test(name)) return pick(t);
  for (const [re, t] of BY_GROUP) if (inGroup(re)) return pick(t);
  if (/\bsales?\b|revenue|turnover|income from operations|service (income|charges received)/.test(name) && l.net < 0) return 'revenue';
  if (/computers?|laptops?|furniture|fixtures|plant|machinery|vehicles?|buildings?|\bland\b|equipment|air ?conditioners?|motor car/.test(name) && l.net > 0) return 'ppe';
  if (/software|trademark|patent|goodwill|licen[cs]e/.test(name) && l.net > 0 && !/expense|subscription|charges/.test(name)) return 'intangibles';
  if (/^purchases?\b/.test(name)) return 'purchases';
  if (/sundry debtors|receivable/.test(name)) return 'tradeReceivables';
  if (/sundry creditors|payable/.test(name)) return 'tradePayables';
  if (/\bbank\b|cash/.test(name)) return l.net > 0 ? 'cash' : 'stBorrowings';
  return null;
}

// --------------------------------------------------------------------------------------------- adding up
export interface Built { figures: Partial<Record<string, number>>; unmapped: Ledger[]; difference: number; pat: number }

/** Adds the ledgers up by line: credit-side lines as credit balances, totals and profit worked out, reserves closed. */
export function buildFigures(ledgers: Ledger[], lineOf: (l: Ledger) => string | null): Built {
  const sums: Record<string, number> = {};
  const unmapped: Ledger[] = [];
  let difference = 0;
  for (const l of ledgers) {
    difference += l.net;
    const line = lineOf(l);
    if (!line) { unmapped.push(l); continue; }
    if (line === LEAVE_OUT) continue;
    sums[line] = (sums[line] ?? 0) + (CREDIT_SIDE.has(line) ? -l.net : l.net);
  }
  const r = (n: number) => Math.round(n);
  const f: Record<string, number> = {};
  for (const k of TARGETS) if (k !== OPENING_STOCK && k !== LEAVE_OUT && sums[k] !== undefined) f[k] = r(sums[k]);
  if (sums[OPENING_STOCK] !== undefined) f.inventoryChange = r(sums[OPENING_STOCK] - (sums.inventories ?? 0));
  const add = (keys: string[]) => keys.reduce((s, k) => s + (f[k] ?? 0), 0);
  f.totalIncome = add(INCOME);
  f.totalExpenses = add(EXPENSES);
  f.pbt = f.totalIncome - f.totalExpenses - (f.exceptional ?? 0);
  f.pat = f.pbt - (f.currentTax ?? 0) - (f.deferredTax ?? 0);
  f.reserves = (f.reserves ?? 0) + f.pat;            // the year's profit closes into surplus
  f.totalEqLiab = add(EQ_LIAB);
  f.totalAssets = add(ASSETS);
  return { figures: f, unmapped, difference: Math.round(difference * 100) / 100, pat: f.pat };
}

/** Figures for both years as the statements hold them (only the years given). */
export function toFigures(byYear: Partial<Record<Year, Built>>): Figures {
  const out: Figures = {};
  for (const y of ['cy', 'py'] as Year[]) {
    const b = byYear[y];
    if (!b) continue;
    for (const [k, v] of Object.entries(b.figures)) (out[k] ??= { cy: null, py: null })[y] = v ?? null;
  }
  return out;
}
