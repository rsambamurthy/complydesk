/**
 * Built-in GST, income-tax and TDS/TCS dates — tracked, not filed (filing stays in the firm's tax software).
 * Part of CATALOGUE (catalogue.ts); every rule is switched on per client by flags (lib/validators.ts FLAGS), so a
 * firm that doesn't handle tax work sees nothing new.
 *
 * Income tax follows the Income-tax Act, 2025 and Income-tax Rules, 2026 (from tax year 2026-27; tax year = FY).
 * FY 2025-26 obligations still use the 1961 Act's forms — the form names say so. GST dates are the standing
 * dates under the CGST Act and Rules; extensions by notification are edited per rule (Administration → Compliance
 * rules). Every date must be checked by a practitioner before release.
 */
import type { FixedDate, RuleDef } from './types.js';

const MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
/** The FY's month i (0 = April) as a calendar month and year offset. */
const fyMonth = (i: number) => ({ month: ((i + 3) % 12) + 1, yearOffset: i >= 9 ? 1 : 0 });
/** One period per month of the FY, due on `day` of the following month (March's = April after the FY). */
const monthly = (day: number, last?: FixedDate) => MONTHS.map((m, i) => {
  if (i === 11) return { label: m, date: last ?? { month: 4, day, yearOffset: 1 } };
  const next = fyMonth(i + 1);
  return { label: m, date: { month: next.month, day, yearOffset: next.yearOffset } };
});
const QUARTERS = ['Q1 (Apr–Jun)', 'Q2 (Jul–Sep)', 'Q3 (Oct–Dec)', 'Q4 (Jan–Mar)'];
/** One period per quarter, due on `day` of the month after the quarter (or the months given). */
const quarterly = (day: number, months: [number, number, number, number] = [7, 10, 1, 4]) =>
  QUARTERS.map((label, i) => ({ label, date: { month: months[i], day, yearOffset: i >= 2 ? 1 : 0 } }));

const GST_LATE = { kind: 'NOTE', note: 'Late fee ₹50 a day (₹20 for a nil return), capped by turnover; interest at 18% a year on tax paid late.' } as const;
const TDS_LATE = { kind: 'NOTE', note: 'Late fee ₹200 a day until filed, up to the tax deductible; penalty for a wrong or missing return.' } as const;
const IT_2025 = 'Income-tax Act 2025; Income-tax Rules 2026';

export const TAX_RULES: RuleDef[] = [
  // ---- GST (regular taxpayers) ----------------------------------------------------------------------------
  {
    code: 'GSTR1_MONTHLY', form: 'GSTR-1', title: 'Outward supplies (monthly)', law: 'CGST Act s.37; Rule 59', frequency: 'MONTHLY',
    applies: { flags: ['gstRegistered', 'gstMonthly'], notFlags: ['gstComposition'] },
    due: { kind: 'PERIODS', periods: monthly(11) }, lateFee: GST_LATE,
    notes: '11th of the following month. Monthly filers: turnover above ₹5 crore, or not opted into QRMP.',
  },
  {
    code: 'GSTR3B_MONTHLY', form: 'GSTR-3B', title: 'Summary return and tax payment (monthly)', law: 'CGST Act s.39; Rule 61', frequency: 'MONTHLY',
    applies: { flags: ['gstRegistered', 'gstMonthly'], notFlags: ['gstComposition'] },
    due: { kind: 'PERIODS', periods: monthly(20) }, lateFee: GST_LATE,
    notes: '20th of the following month.',
  },
  {
    code: 'GSTR1_QRMP', form: 'GSTR-1', title: 'Outward supplies (quarterly, QRMP)', law: 'CGST Act s.37; Rule 59', frequency: 'QUARTERLY',
    applies: { flags: ['gstRegistered'], notFlags: ['gstMonthly', 'gstComposition'] },
    due: { kind: 'PERIODS', periods: quarterly(13) }, lateFee: GST_LATE,
    notes: '13th of the month after the quarter. Invoices for the first two months can go in IFF by the 13th.',
  },
  {
    code: 'GSTR3B_QRMP', form: 'GSTR-3B', title: 'Summary return (quarterly, QRMP)', law: 'CGST Act s.39; Rule 61', frequency: 'QUARTERLY',
    applies: { flags: ['gstRegistered'], notFlags: ['gstMonthly', 'gstComposition'] },
    due: { kind: 'PERIODS', periods: quarterly(22) }, lateFee: GST_LATE,
    notes: '22nd of the month after the quarter in Category X states, 24th in Category Y states — the earlier date is shown.',
  },
  {
    code: 'PMT06', form: 'PMT-06', title: 'GST payment for the month (QRMP)', law: 'CGST Rule 61A', frequency: 'MONTHLY',
    applies: { flags: ['gstRegistered'], notFlags: ['gstMonthly', 'gstComposition'] },
    due: { kind: 'PERIODS', periods: [0, 1, 3, 4, 6, 7, 9, 10].map((i) => { const n = fyMonth(i + 1); return { label: MONTHS[i], date: { month: n.month, day: 25, yearOffset: n.yearOffset } }; }) },
    lateFee: { kind: 'NOTE', note: 'Interest at 18% a year on tax paid late.' },
    notes: '25th of the following month, for the first two months of each quarter (fixed-sum or self-assessment method).',
  },
  {
    code: 'GSTR9', form: 'GSTR-9', title: 'GST annual return', law: 'CGST Act s.44; Rule 80', frequency: 'ANNUAL',
    applies: { flags: ['gstRegistered', 'gstAnnual'], notFlags: ['gstComposition'] },
    due: { kind: 'FIXED', date: { month: 12, day: 31, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Late fee ₹200 a day, capped at 0.5% of turnover in the state.' },
    notes: '31 December after the FY. Required when aggregate turnover is above ₹2 crore.',
  },
  {
    code: 'GSTR9C', form: 'GSTR-9C', title: 'GST reconciliation statement', law: 'CGST Act s.44; Rule 80(3)', frequency: 'ANNUAL',
    applies: { flags: ['gstRegistered', 'gst9c'], notFlags: ['gstComposition'] },
    due: { kind: 'FIXED', date: { month: 12, day: 31, yearOffset: 1 } },
    notes: 'Self-certified, filed with GSTR-9 when aggregate turnover is above ₹5 crore.',
  },
  // ---- GST composition scheme ------------------------------------------------------------------------------
  {
    code: 'CMP08', form: 'CMP-08', title: 'Composition tax payment (quarterly)', law: 'CGST Rule 62', frequency: 'QUARTERLY',
    applies: { flags: ['gstRegistered', 'gstComposition'] },
    due: { kind: 'PERIODS', periods: quarterly(18) }, lateFee: { kind: 'NOTE', note: 'Interest at 18% a year on tax paid late.' },
    notes: '18th of the month after the quarter.',
  },
  {
    code: 'GSTR4', form: 'GSTR-4', title: 'Composition annual return', law: 'CGST Act s.39(2); Rule 62', frequency: 'ANNUAL',
    applies: { flags: ['gstRegistered', 'gstComposition'] },
    due: { kind: 'FIXED', date: { month: 4, day: 30, yearOffset: 1 } }, lateFee: GST_LATE,
    notes: '30 April after the FY.',
  },
  // ---- Income tax (the company) ----------------------------------------------------------------------------
  {
    code: 'ADVANCE_TAX', form: 'Advance tax', title: 'Advance tax instalment', law: 'Income-tax Act 2025 s.408', frequency: 'QUARTERLY',
    applies: { flags: ['incomeTax'] },
    due: { kind: 'PERIODS', periods: [
      { label: '15% by 15 Jun', date: { month: 6, day: 15, yearOffset: 0 } },
      { label: '45% by 15 Sep', date: { month: 9, day: 15, yearOffset: 0 } },
      { label: '75% by 15 Dec', date: { month: 12, day: 15, yearOffset: 0 } },
      { label: '100% by 15 Mar', date: { month: 3, day: 15, yearOffset: 1 } },
    ] },
    lateFee: { kind: 'NOTE', note: 'Interest under sections 424 and 425 (earlier 234B and 234C).' },
    notes: 'Cumulative share of the year’s estimated tax, when the tax for the year is ₹10,000 or more.',
  },
  {
    code: 'TAX_AUDIT', form: 'Form 26 (3CA/3CB/3CD to FY 2025-26)', title: 'Tax audit report', law: 'Income-tax Act 2025 s.63; Rule 47', frequency: 'ANNUAL',
    applies: { flags: ['incomeTax', 'taxAudit'], notFlags: ['transferPricing'] },
    due: { kind: 'FIXED', date: { month: 9, day: 30, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Penalty for not getting accounts audited or not furnishing the report.' },
    notes: 'One month before the return is due. Form 26 replaces Forms 3CA, 3CB and 3CD from tax year 2026-27.',
  },
  {
    code: 'TAX_AUDIT_TP', form: 'Form 26 (3CA/3CB/3CD to FY 2025-26)', title: 'Tax audit report (transfer pricing case)', law: 'Income-tax Act 2025 s.63; Rule 47', frequency: 'ANNUAL',
    applies: { flags: ['incomeTax', 'taxAudit', 'transferPricing'] },
    due: { kind: 'FIXED', date: { month: 10, day: 31, yearOffset: 1 } },
    notes: 'One month before the return (30 November) in transfer pricing cases.',
  },
  {
    code: 'TP_REPORT', form: 'Transfer pricing report (was Form 3CEB)', title: 'Accountant’s report on international / specified domestic transactions', law: IT_2025, frequency: 'ANNUAL',
    applies: { flags: ['incomeTax', 'transferPricing'] },
    due: { kind: 'FIXED', date: { month: 10, day: 31, yearOffset: 1 } },
    notes: 'One month before the return is due.',
  },
  {
    code: 'ITR_COMPANY', form: 'Income-tax return', title: 'Company’s return of income', law: 'Income-tax Act 2025 s.263', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'OPC', 'PUBLIC'], flags: ['incomeTax'], notFlags: ['transferPricing'] },
    due: { kind: 'FIXED', date: { month: 10, day: 31, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Late fee ₹5,000 (section 446, earlier 234F) and interest; losses cannot be carried forward.' },
    notes: '31 October after the tax year for companies. Check for CBDT extensions each year (FY 2025-26: extended to 21 November 2026).',
  },
  {
    code: 'ITR_COMPANY_TP', form: 'Income-tax return', title: 'Return of income (transfer pricing case)', law: 'Income-tax Act 2025 s.263', frequency: 'ANNUAL',
    applies: { flags: ['incomeTax', 'transferPricing'] },
    due: { kind: 'FIXED', date: { month: 11, day: 30, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Late fee ₹5,000 (section 446) and interest.' },
    notes: '30 November after the tax year when a transfer pricing report is required (companies and LLPs).',
  },
  {
    code: 'ITR_LLP', form: 'Income-tax return', title: 'LLP’s return of income (no tax audit)', law: 'Income-tax Act 2025 s.263', frequency: 'ANNUAL',
    applies: { types: ['LLP'], flags: ['incomeTax'], notFlags: ['taxAudit', 'transferPricing'] },
    due: { kind: 'FIXED', date: { month: 7, day: 31, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Late fee ₹5,000 (section 446, earlier 234F) and interest.' },
    notes: '31 July after the tax year for an LLP whose accounts need no tax audit. Check for CBDT extensions each year.',
  },
  {
    code: 'ITR_LLP_AUDIT', form: 'Income-tax return', title: 'LLP’s return of income (tax audit case)', law: 'Income-tax Act 2025 s.263', frequency: 'ANNUAL',
    applies: { types: ['LLP'], flags: ['incomeTax', 'taxAudit'], notFlags: ['transferPricing'] },
    due: { kind: 'FIXED', date: { month: 10, day: 31, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Late fee ₹5,000 (section 446) and interest.' },
    notes: '31 October after the tax year when a tax audit applies. Check for CBDT extensions each year.',
  },
  // ---- TDS / TCS -------------------------------------------------------------------------------------------
  {
    code: 'TDS_DEPOSIT', form: 'TDS/TCS deposit', title: 'Deposit of tax deducted / collected', law: IT_2025, frequency: 'MONTHLY',
    applies: { flags: ['tdsDeductor'] },
    due: { kind: 'PERIODS', periods: monthly(7, { month: 4, day: 30, yearOffset: 1 }) },
    lateFee: { kind: 'NOTE', note: 'Interest 1.5% a month from deduction to payment.' },
    notes: '7th of the following month; tax deducted in March by 30 April.',
  },
  {
    code: 'TDS_RETURN_140', form: 'Form 140 (26Q to FY 2025-26)', title: 'TDS return — payments to residents other than salary', law: IT_2025, frequency: 'QUARTERLY',
    applies: { flags: ['tdsDeductor'] },
    due: { kind: 'PERIODS', periods: quarterly(31, [7, 10, 1, 5]) }, lateFee: TDS_LATE,
    notes: '31 July, 31 October, 31 January and 31 May.',
  },
  {
    code: 'TDS_RETURN_138', form: 'Form 138 (24Q to FY 2025-26)', title: 'TDS return — salaries', law: IT_2025, frequency: 'QUARTERLY',
    applies: { flags: ['tdsDeductor', 'tdsSalary'] },
    due: { kind: 'PERIODS', periods: quarterly(31, [7, 10, 1, 5]) }, lateFee: TDS_LATE,
    notes: '31 July, 31 October, 31 January and 31 May.',
  },
  {
    code: 'TDS_RETURN_144', form: 'Form 144 (27Q to FY 2025-26)', title: 'TDS return — payments to non-residents', law: IT_2025, frequency: 'QUARTERLY',
    applies: { flags: ['tdsDeductor', 'tdsNonResident'] },
    due: { kind: 'PERIODS', periods: quarterly(31, [7, 10, 1, 5]) }, lateFee: TDS_LATE,
    notes: '31 July, 31 October, 31 January and 31 May.',
  },
  {
    code: 'TCS_RETURN_143', form: 'Form 143 (27EQ to FY 2025-26)', title: 'TCS return', law: IT_2025, frequency: 'QUARTERLY',
    applies: { flags: ['tcsCollector'] },
    due: { kind: 'PERIODS', periods: quarterly(31, [7, 10, 1, 5]) }, lateFee: TDS_LATE,
    notes: 'From tax year 2026-27 on the same dates as TDS returns (31 July, 31 October, 31 January, 31 May); earlier the 15th.',
  },
  {
    code: 'TDS_CERT_131', form: 'Form 131 (16A to FY 2025-26)', title: 'TDS certificates — other than salary', law: IT_2025, frequency: 'QUARTERLY',
    applies: { flags: ['tdsDeductor'] },
    due: { kind: 'PERIODS', periods: quarterly(15, [8, 11, 2, 6]) },
    lateFee: { kind: 'NOTE', note: 'Penalty ₹100 a day per certificate, up to the tax deductible.' },
    notes: 'Within 15 days of the quarterly return’s due date.',
  },
  {
    code: 'TDS_CERT_130', form: 'Form 130 (Form 16 to FY 2025-26)', title: 'Salary TDS certificates to employees', law: IT_2025, frequency: 'ANNUAL',
    applies: { flags: ['tdsDeductor', 'tdsSalary'] },
    due: { kind: 'FIXED', date: { month: 6, day: 15, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Penalty ₹100 a day per certificate, up to the tax deductible.' },
    notes: '15 June after the tax year.',
  },
];
