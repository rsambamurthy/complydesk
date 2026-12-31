import { describe, it, expect } from 'vitest';
import { withPack, pack } from '../src/xbrl/pack.js';
import { notes } from '../src/xbrl/notes.js';
import { NOTE_ITEMS, LINE_TOTAL, elOf, itemsFor, noteValues, replaceUnder, suggestItem, validItem, NO_ITEM, type NotePack } from '../src/financials/tbNotes.js';
import type { Ledger } from '../src/financials/trialBalance.js';
import { demoLedgers, demoLineOf, withTbBreakups } from './fixtures/tbDemo.js';

const PACKS: NotePack[] = ['ci2016', 'indas2017'];
const L = (name: string, net: number): Ledger => ({ name, group: null, net });

describe('trial balance → note items', () => {
  for (const p of PACKS) it(`every note item is a plain leaf under its line's total in the notes (${p})`, () => withPack(p, () => {
    const kids = new Map<string, string[]>();
    for (const arcs of Object.values(pack().CALC)) for (const [a, c] of arcs as [string, string, number][]) kids.set(a, [...(kids.get(a) ?? []), c]);
    const under = (root: string) => { const s = new Set<string>(); const w = (e: string) => (kids.get(e) ?? []).forEach((c) => { if (!s.has(c)) { s.add(c); w(c); } }); w(root); return s; };
    const inFields = new Set(notes().flatMap((n) => n.parts.filter((x) => x.kind === 'fields').flatMap((x) => x.items.map((i) => i.el))));
    for (const i of NOTE_ITEMS) {
      const el = elOf(i, p);
      if (!el) continue;
      expect((pack().CONCEPTS as Record<string, string>)[el], `${i.key}: ${el}`).toBeDefined();
      expect(kids.get(el) ?? [], `${el} is a leaf`).toEqual([]);
      expect(under(LINE_TOTAL[i.line]).has(el), `${el} under ${LINE_TOTAL[i.line]}`).toBe(true);
      expect(inFields.has(el), `${el} on a notes screen`).toBe(true);
    }
    for (const line of Object.keys(LINE_TOTAL)) expect(NOTE_ITEMS.filter((i) => i.line === line && i.rest)).toHaveLength(1);
  }));

  it('suggests a note item from the ledger name, only on a note line', () => {
    const s = (name: string, line: string, p: NotePack = 'ci2016') => suggestItem(L(name, 1), line, p);
    expect(s('Salary', 'employee')).toBe('salaries');
    expect(s('Leave Salary', 'employee')).toBe('leave');
    expect(s('Directors Remuneration', 'employee')).toBe('directorsSalary');
    expect(s('Contribution to PF', 'employee')).toBe('pf');
    expect(s('Tax Audit Fee', 'otherExpenses')).toBe('taxAudit');
    expect(s('Statutory Audit Fee', 'otherExpenses')).toBe('auditFee');
    expect(s('Professional Tax', 'otherExpenses')).toBe('ratesTaxes');
    expect(s('Interest on OD', 'finance')).toBe('interestWcBank');
    expect(s('Bad Debts', 'otherExpenses', 'indas2017')).toBeNull();     // not in Ind AS's list
    expect(s('Salary', 'otherExpenses')).toBeNull();
    expect(s('Rent', 'ppe')).toBeNull();
    expect(validItem('rent', 'otherExpenses', 'ci2016')).toBe(true);
    expect(validItem('rent', 'employee', 'ci2016')).toBe(false);
    expect(validItem(NO_ITEM, 'employee', 'ci2016')).toBe(true);
    expect(validItem(NO_ITEM, 'ppe', 'ci2016')).toBe(false);
    expect(itemsFor('otherExpenses', 'ci2016').some((i) => i.key === 'expensesRest')).toBe(false);
  });

  it('the rest of a line goes to its rest item; lines without note items are left alone; income is positive', () => {
    const ledgers = [L('Rent', 480000), L('Office expenses', 45000), L('Courier', 5000), L('Salary', 900000), L('Interest on FD', -100000), L('Misc income', -2000)];
    const lineOf = (l: Ledger) => (/salary/i.test(l.name) ? 'employee' : l.net < 0 ? 'otherIncome' : 'otherExpenses');
    const itemOf = (l: Ledger, line: string) => (l.name === 'Courier' ? NO_ITEM : l.name === 'Salary' ? null : suggestItem(l, line, 'ci2016'));
    const r = noteValues(ledgers, lineOf, itemOf, 'ci2016', 'CY');
    expect(r.values).toEqual({
      'Rent@CY': '480000', 'MiscellaneousExpenses@CY': '50000',
      'InterestOnFixedDepositsCurrentInvestments@CY': '100000', 'MiscellaneousOtherNonoperatingIncome@CY': '2000',
    });
    expect(r.lines.sort()).toEqual(['otherExpenses', 'otherIncome']);
  });

  it('replacing a line clears the old break-up for that year only (and nothing dimensional)', () => withPack('ci2016', () => {
    const saved = { 'Rent@CY': '1', 'Rent@PY': '2', 'PaymentsToAuditor@CY': '3', 'SalariesAndWages@CY': '4', 'Reserves@CY|ComponentsOfReservesAxis=SurplusMember': '5' };
    const { next, cleared } = replaceUnder(saved, { 'MiscellaneousExpenses@CY': '9' }, ['OtherExpenses'], ['CY']);
    expect(next).toEqual({ 'Rent@PY': '2', 'SalariesAndWages@CY': '4', 'Reserves@CY|ComponentsOfReservesAxis=SurplusMember': '5', 'MiscellaneousExpenses@CY': '9' });
    expect(cleared).toBe(2);
  }));

  it('the demo trial balance adds up to the demo statement lines', () => {
    for (const y of ['cy', 'py'] as const) {
      const sum = (line: string) => demoLedgers(y).filter((l) => demoLineOf(l) === line).reduce((s, l) => s + l.net, 0);
      expect([sum('employee'), sum('finance'), sum('otherExpenses'), -sum('otherIncome')]).toEqual(y === 'cy' ? [5000000, 50000, 3600000, 100000] : [4500000, 60000, 3080000, 50000]);
    }
    const n = withPack('ci2016', () => withTbBreakups({}, 'ci2016'));
    expect(n['SalariesAndWages@CY']).toBe('3800000');
    expect(n['SalaryToDirectors@PY']).toBe('1000000');
    expect(n['InformationTechnologyExpenses@CY']).toBe('3000000');
    expect(n['MiscellaneousExpenses@CY']).toBe('45000');
  });
});
