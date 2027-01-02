/**
 * Built-in compliance rules for private companies and OPCs (Companies Act, 2013). Seeded into `rules` with
 * tenant_id null; a workspace can override any rule (same code) from Administration → Compliance rules.
 *
 * Every date here must be checked by a practising Company Secretary before release; the law changes often,
 * which is why these are data and not code.
 */
import type { RuleDef } from './types.js';
import { TAX_RULES } from './taxCatalogue.js';

const PER_DAY_100 = { kind: 'PER_DAY', amount: 100, note: 'Additional fee ₹100 per day of delay (Companies (Registration Offices and Fees) Rules).' } as const;
const MULTIPLE = { kind: 'NOTE', note: 'Additional fee 2×–12× the normal fee depending on the delay.' } as const;
/** Rules for companies (not LLPs). */
const COMPANIES = ['PRIVATE', 'OPC', 'PUBLIC'];
const FEE_TABLE = { kind: 'NOTE', note: 'Additional fee for late filing as per the Companies (Registration Offices and Fees) Rules — check MCA’s fee table.' } as const;

export const CATALOGUE: RuleDef[] = [
  // ---- Meetings -------------------------------------------------------------------------------------------
  {
    code: 'BM_QUARTERLY', form: 'Board meeting', title: 'Board meeting for the quarter', law: 'Sec 173(1)', frequency: 'QUARTERLY',
    applies: { types: ['PRIVATE', 'PUBLIC'], small: false },
    due: { kind: 'PERIODS', periods: [
      { label: 'Q1 (Apr–Jun)', date: { month: 6, day: 30, yearOffset: 0 } },
      { label: 'Q2 (Jul–Sep)', date: { month: 9, day: 30, yearOffset: 0 } },
      { label: 'Q3 (Oct–Dec)', date: { month: 12, day: 31, yearOffset: 0 } },
      { label: 'Q4 (Jan–Mar)', date: { month: 3, day: 31, yearOffset: 1 } },
    ] },
    notes: 'At least 4 meetings a year, not more than 120 days between two meetings.',
  },
  {
    code: 'BM_HALF_YEARLY', form: 'Board meeting', title: 'Board meeting for the half-year', law: 'Sec 173(5)', frequency: 'HALF_YEARLY',
    applies: { types: ['PRIVATE', 'OPC'], small: true },
    due: { kind: 'PERIODS', periods: [
      { label: 'H1 (Apr–Sep)', date: { month: 9, day: 30, yearOffset: 0 } },
      { label: 'H2 (Oct–Mar)', date: { month: 3, day: 31, yearOffset: 1 } },
    ] },
    notes: 'Small companies and OPCs: one meeting in each half of the year, at least 90 days apart. An OPC with a single director is exempt.',
  },
  {
    code: 'BM_FIRST', form: 'Board meeting', title: 'First board meeting', law: 'Sec 173(1)', frequency: 'ONE_TIME',
    applies: { types: COMPANIES, conditions: ['FIRST_FY'] },
    due: { kind: 'AFTER_ANCHOR', anchor: 'INCORPORATION', days: 30 },
  },
  {
    code: 'AGM', form: 'AGM', title: 'Annual general meeting', law: 'Sec 96', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'PUBLIC'] },
    due: { kind: 'AGM_LAST_DATE' },
    notes: 'Within 6 months of the FY end (first AGM: within 9 months of the end of the first FY). Not required for OPCs.',
  },
  {
    code: 'MBP1_DIR8', form: 'MBP-1 / DIR-8', title: 'Directors’ disclosures of interest and non-disqualification', law: 'Sec 184(1), 164(2)', frequency: 'ANNUAL',
    applies: { types: COMPANIES },
    due: { kind: 'AFTER_ANCHOR', anchor: 'FIRST_BM', days: 0, fallback: { month: 6, day: 30, yearOffset: 0 } },
    notes: 'Taken on record at the first board meeting of the FY.',
  },
  // ---- Annual filings -------------------------------------------------------------------------------------
  {
    code: 'AOC4', form: 'AOC-4', title: 'Financial statements', law: 'Sec 137', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'PUBLIC'], notFlags: ['xbrl'] },
    due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 30, fallback: 'AGM_LAST_DATE' },
    lateFee: PER_DAY_100,
  },
  {
    code: 'AOC4_XBRL', form: 'AOC-4 XBRL', title: 'Financial statements in XBRL', law: 'Sec 137; XBRL Rules 2015', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'PUBLIC'], flags: ['xbrl'] },
    due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 30, fallback: 'AGM_LAST_DATE' },
    lateFee: PER_DAY_100,
    notes: 'Listed companies and their Indian subsidiaries; paid-up capital ≥ ₹5 crore; turnover ≥ ₹100 crore; Ind AS companies; and any company that filed in XBRL before. The XBRL instance document is made with an XBRL tool and checked with MCA’s validation tool.',
  },
  {
    code: 'AOC4_CFS', form: 'AOC-4 CFS', title: 'Consolidated financial statements', law: 'Sec 129(3), 137; Accounts Rules r.12', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'PUBLIC'], flags: ['consolidated'], notFlags: ['xbrl'] },
    due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 30, fallback: 'AGM_LAST_DATE' },
    lateFee: PER_DAY_100,
    notes: 'Companies with subsidiaries, associates or joint ventures. Companies filing in XBRL attach the consolidated XBRL document to AOC-4 XBRL instead of filing AOC-4 CFS.',
  },
  // ---- Cost audit (Companies (Cost Records and Audit) Rules, 2014) -------------------------------------------
  {
    code: 'CRA2', form: 'CRA-2', title: 'Appointment of cost auditor', law: 'Sec 148(3); Cost Records and Audit Rules r.6(1), 6(2)', frequency: 'ANNUAL',
    applies: { types: COMPANIES, flags: ['costAudit'] },
    due: { kind: 'FIXED', date: { month: 9, day: 27, yearOffset: 0 } },
    lateFee: FEE_TABLE,
    notes: 'The cost auditor is appointed within 180 days of the start of the year; CRA-2 is due within 30 days of that board meeting, or 180 days from the start of the year, whichever is earlier — so earlier than this date if the board met before 28 August.',
  },
  {
    code: 'CRA4', form: 'CRA-4', title: 'Cost audit report (XBRL)', law: 'Sec 148(6); Cost Records and Audit Rules r.6(6); XBRL Rules 2015', frequency: 'ANNUAL',
    applies: { types: COMPANIES, flags: ['costAudit'] },
    due: { kind: 'FIXED', date: { month: 10, day: 27, yearOffset: 1 } },
    lateFee: FEE_TABLE,
    notes: 'Within 30 days of receiving the cost audit report (CRA-3). The cost auditor reports within 180 days of the year end, so this is the latest date; file earlier if the report comes earlier.',
  },
  {
    code: 'AOC4_OPC', form: 'AOC-4', title: 'Financial statements (OPC)', law: 'Sec 137 proviso', frequency: 'ANNUAL',
    applies: { types: ['OPC'] },
    due: { kind: 'FIXED', date: { month: 9, day: 27, yearOffset: 1 } },
    lateFee: PER_DAY_100,
    notes: 'Within 180 days of the FY end.',
  },
  {
    code: 'MGT7', form: 'MGT-7', title: 'Annual return', law: 'Sec 92(4)', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'PUBLIC'], small: false },
    due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 60, fallback: 'AGM_LAST_DATE' },
    lateFee: PER_DAY_100,
  },
  {
    code: 'MGT7A', form: 'MGT-7A', title: 'Annual return (small company)', law: 'Sec 92(4)', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE'], small: true },
    due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 60, fallback: 'AGM_LAST_DATE' },
    lateFee: PER_DAY_100,
  },
  {
    code: 'MGT7A_OPC', form: 'MGT-7A', title: 'Annual return (OPC)', law: 'Sec 92(4)', frequency: 'ANNUAL',
    applies: { types: ['OPC'] },
    due: { kind: 'FIXED', date: { month: 11, day: 29, yearOffset: 1 } },
    lateFee: PER_DAY_100,
    notes: '60 days from the date the AGM would have been due (30 September).',
  },
  {
    code: 'ADT1', form: 'ADT-1', title: 'Appointment of auditor', law: 'Sec 139', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'PUBLIC'], conditions: ['AUDITOR_TERM_ENDS'] },
    due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 15, fallback: 'AGM_LAST_DATE' },
    lateFee: MULTIPLE,
    notes: 'When the auditor is appointed or re-appointed at the AGM (the current term ends with this FY).',
  },
  {
    code: 'DPT3', form: 'DPT-3', title: 'Return of deposits / outstanding loans', law: 'Rule 16, Acceptance of Deposits Rules', frequency: 'ANNUAL',
    applies: { types: COMPANIES, flags: ['depositsOrLoans'] },
    due: { kind: 'FIXED', date: { month: 6, day: 30, yearOffset: 1 } },
    lateFee: MULTIPLE,
  },
  {
    code: 'MSME1', form: 'MSME-1', title: 'Dues to micro and small enterprises', law: 'Sec 405, MSME order', frequency: 'HALF_YEARLY',
    applies: { types: COMPANIES, flags: ['msmeDues'] },
    due: { kind: 'PERIODS', periods: [
      { label: 'H1 (Apr–Sep)', date: { month: 10, day: 31, yearOffset: 0 } },
      { label: 'H2 (Oct–Mar)', date: { month: 4, day: 30, yearOffset: 1 } },
    ] },
    lateFee: MULTIPLE,
    notes: 'Only when payments to MSME suppliers are outstanding for more than 45 days.',
  },
  {
    code: 'INC20A', form: 'INC-20A', title: 'Declaration for commencement of business', law: 'Sec 10A', frequency: 'ONE_TIME',
    applies: { types: COMPANIES, conditions: ['FIRST_FY'] },
    due: { kind: 'AFTER_ANCHOR', anchor: 'INCORPORATION', days: 180 },
    lateFee: { kind: 'NOTE', note: 'Penalty on the company and officers in default (Sec 10A(2)).' },
  },
  // ---- Directors ------------------------------------------------------------------------------------------
  {
    code: 'DIR3KYC', form: 'DIR-3 KYC', title: 'Director KYC (every 3 years)', law: 'Rule 12A, Appointment & Qualification of Directors Rules', frequency: 'PER_DIRECTOR',
    applies: {},
    due: { kind: 'KYC_CYCLE', everyYears: 3, date: { month: 6, day: 30 } },
    lateFee: { kind: 'NOTE', note: 'DIN is deactivated until filed with a ₹5,000 fee.' },
    effectiveFrom: '2026-03-31',
    notes: 'G.S.R. 943(E), 31 Dec 2025: once every three financial years, by 30 June. Counted from the FY of the last filing, or the FY of DIN allotment.',
  },
  // ---- Event-based (added from a meeting or an event) -----------------------------------------------------
  { code: 'DIR12', form: 'DIR-12', title: 'Change in directors / KMP', law: 'Sec 170(2)', frequency: 'EVENT', event: 'Appointment, resignation or change in designation', applies: { types: COMPANIES }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: MULTIPLE },
  { code: 'PAS3', form: 'PAS-3', title: 'Return of allotment', law: 'Sec 39(4), 42', frequency: 'EVENT', event: 'Allotment of shares', applies: { types: COMPANIES }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: MULTIPLE, notes: 'Private placement: within 15 days — change the days on the obligation if so.' },
  { code: 'MGT14', form: 'MGT-14', title: 'Filing of resolutions', law: 'Sec 117', frequency: 'EVENT', event: 'Special resolution / resolution needing filing', applies: { types: COMPANIES }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: MULTIPLE },
  { code: 'SH7', form: 'SH-7', title: 'Alteration of share capital', law: 'Sec 64', frequency: 'EVENT', event: 'Increase / alteration of authorised capital', applies: { types: COMPANIES }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: MULTIPLE },
  { code: 'CHG1', form: 'CHG-1', title: 'Creation / modification of charge', law: 'Sec 77', frequency: 'EVENT', event: 'Charge created or modified', applies: { types: COMPANIES }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: { kind: 'NOTE', note: 'Up to 60 days with additional fee; beyond that, ad valorem fee.' } },
  { code: 'CHG4', form: 'CHG-4', title: 'Satisfaction of charge', law: 'Sec 82', frequency: 'EVENT', event: 'Charge satisfied', applies: { types: COMPANIES }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: MULTIPLE },
  { code: 'INC22', form: 'INC-22', title: 'Change of registered office', law: 'Sec 12(4)', frequency: 'EVENT', event: 'Registered office shifted', applies: { types: COMPANIES }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: MULTIPLE },
  // ---- Public companies ------------------------------------------------------------------------------------
  // Certificates and audit by a practising company secretary (compliance/thresholds.ts decides who needs them).
  {
    code: 'MGT8', form: 'MGT-8', title: 'Certification of the annual return by a practising CS', law: 'Sec 92(2), Rule 11(2)', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'PUBLIC'], conditions: ['MGT8'] },
    due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 60, fallback: 'AGM_LAST_DATE' },
    lateFee: { kind: 'NOTE', note: 'Attached to MGT-7 — the annual return can’t be filed without it. Penalty on the company and officers under Sec 92(5).' },
    notes: 'Listed companies, paid-up capital ₹10 crore or more, or turnover ₹50 crore or more. Issued by a practising CS after checking the records; attached to MGT-7.',
  },
  {
    code: 'MR3', form: 'MR-3', title: 'Secretarial audit report', law: 'Sec 204(1), Rule 9 (Appointment and Remuneration of Managerial Personnel Rules)', frequency: 'ANNUAL',
    applies: { types: ['PRIVATE', 'PUBLIC'], conditions: ['SECRETARIAL_AUDIT'] },
    due: { kind: 'FIXED', date: { month: 8, day: 31, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Penalty on the company, officers and the CS in default under Sec 204(4).' },
    notes: 'Annexed to the board’s report, so it is needed before the board approves that report (the date here is a working target before the AGM notice). Listed companies; public companies with paid-up ₹50 crore or turnover ₹250 crore; any company with bank / PFI borrowings ₹100 crore. The secretarial auditor is appointed by the board (public companies file that resolution in MGT-14; listed companies appoint at the AGM under SEBI LODR Reg 24A).',
  },
  {
    code: 'SEBI_SCR', form: 'Reg 24A report', title: 'Annual secretarial compliance report to the stock exchanges', law: 'SEBI LODR Reg 24A(2)', frequency: 'ANNUAL',
    applies: { types: ['PUBLIC'], flags: ['listed'] },
    due: { kind: 'FIXED', date: { month: 5, day: 30, yearOffset: 1 } },
    lateFee: { kind: 'NOTE', note: 'Fines by the stock exchange under SEBI’s standard operating procedure.' },
    notes: 'Within 60 days of the end of the financial year, by a peer-reviewed practising CS.',
  },
  {
    code: 'MGT15', form: 'MGT-15', title: 'Report on the annual general meeting (listed company)', law: 'Sec 121, Rule 31(2)', frequency: 'ANNUAL',
    applies: { types: ['PUBLIC'], flags: ['listed'] },
    due: { kind: 'AFTER_ANCHOR', anchor: 'AGM', days: 30, fallback: 'AGM_LAST_DATE' },
    lateFee: MULTIPLE,
  },
  {
    code: 'PAS6', form: 'PAS-6', title: 'Reconciliation of share capital audit report (half-yearly)', law: 'Rule 9A(8), 9B', frequency: 'HALF_YEARLY',
    applies: { types: ['PRIVATE', 'PUBLIC'], small: false, flags: ['dematShares'], notFlags: ['listed'] },
    due: { kind: 'PERIODS', periods: [
      { label: 'H1 (Apr–Sep)', date: { month: 11, day: 29, yearOffset: 0 } },
      { label: 'H2 (Oct–Mar)', date: { month: 5, day: 30, yearOffset: 1 } },
    ] },
    lateFee: MULTIPLE,
    notes: 'Within 60 days of each half-year, certified by a practising CS or CA, for each ISIN. Not for Nidhi companies, government companies or wholly owned subsidiaries.',
  },
  // ---- LLPs -------------------------------------------------------------------------------------------------
  {
    code: 'LLP11', form: 'LLP Form 11', title: 'Annual return of the LLP', law: 'LLP Act s.35, Rule 25', frequency: 'ANNUAL',
    applies: { types: ['LLP'] },
    due: { kind: 'FIXED', date: { month: 5, day: 30, yearOffset: 1 } },
    lateFee: PER_DAY_100,
    notes: 'Within 60 days of the end of the financial year, even if the LLP did no business.',
  },
  {
    code: 'LLP8', form: 'LLP Form 8', title: 'Statement of account and solvency', law: 'LLP Act s.34, Rule 24', frequency: 'ANNUAL',
    applies: { types: ['LLP'] },
    due: { kind: 'FIXED', date: { month: 10, day: 30, yearOffset: 1 } },
    lateFee: PER_DAY_100,
    notes: 'Within 30 days of the end of six months from the financial year end; signed by the designated partners.',
  },
  { code: 'LLP3', form: 'LLP Form 3', title: 'LLP agreement or change in it', law: 'LLP Act s.23, Rule 21', frequency: 'EVENT', event: 'LLP agreement signed or changed', applies: { types: ['LLP'] }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: PER_DAY_100 },
  { code: 'LLP4', form: 'LLP Form 4', title: 'Change in partners or designated partners', law: 'LLP Act s.25', frequency: 'EVENT', event: 'Partner admitted, ceased, or name / address changed', applies: { types: ['LLP'] }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: PER_DAY_100 },
  { code: 'LLP15', form: 'LLP Form 15', title: 'Change of registered office (LLP)', law: 'LLP Act s.13, Rule 17', frequency: 'EVENT', event: 'Registered office shifted', applies: { types: ['LLP'] }, due: { kind: 'AFTER_EVENT', days: 30 }, lateFee: PER_DAY_100 },
  { code: 'DIR3KYC_CHANGE', form: 'DIR-3 KYC', title: 'Director KYC — change in contact details', law: 'Rule 12A', frequency: 'EVENT', event: 'Director’s mobile, email or address changed', applies: {}, due: { kind: 'AFTER_EVENT', days: 30 }, effectiveFrom: '2026-03-31' },
  // ---- GST, income tax, TDS/TCS (tracked, not filed; switched on per client) -------------------------------
  ...TAX_RULES,
];
