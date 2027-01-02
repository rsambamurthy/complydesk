/**
 * MCA V3 form data packs, as data. Labels follow the form's own wording and part numbers where they are stable;
 * values come from the records, or are typed once (client profile — reused every year) or per filing.
 * Keep these in step with MCA's instruction kits; docs/eforms.md lists what each pack covers.
 */
import type { FieldSpec, FormCtx, FormSpec, PartSpec, Person } from './build.js';
import { agmLastDate, firstFy, fyLabel } from '../compliance/dates.js';
import { mgt8Applies } from '../compliance/thresholds.js';
import { MGT8_ITEMS, MR3_LAWS, STATUS_LABEL, STATUS_OPTIONS, applicability, boardEvidence, specificEvents, type CertItem, type Evidence } from '../certs/items.js';
import { LLP_BALANCE, LLP_INCOME, llpFromFormData, llpKey, form8Certifier, form11Certifier } from '../financials/llpStatements.js';
import { BALANCE_SHEET, PROFIT_LOSS, ALL_LINES, fsKey, figuresFromFormData, netWorth, type Col, type StatementsKind } from '../financials/statements.js';

const fmt = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }) : null);
const num = (n: number | string | null | undefined) => (n === null || n === undefined || n === '' ? null : Number(n).toLocaleString('en-IN'));
const fyStart = (fy: number) => `${fy}-04-01`;
const fyEnd = (fy: number) => `${fy + 1}-03-31`;
import { DESIGNATION_LABEL as DESIG } from '../lib/validators.js';
const isDirector = (p: Person) => p.designation.includes('DIRECTOR');
const inOffice = (p: Person, on: string) => (!p.appointedOn || p.appointedOn <= on) && (!p.ceasedOn || p.ceasedOn > on);
const totalShares = (c: FormCtx) => c.shareholders.reduce((s, x) => s + x.shares, 0);
const faceValue = (c: FormCtx) => { const fv = [...new Set(c.shareholders.map((s) => Number(s.faceValue)))]; return fv.length === 1 ? fv[0] : null; };
const sharesOf = (c: FormCtx, p: Person) => c.shareholders.filter((s) => (p.pan && s.pan === p.pan) || s.name.trim().toLowerCase() === p.name.trim().toLowerCase()).reduce((t, s) => t + s.shares, 0);
const agmOf = (c: FormCtx, fy: number) => c.years.find((y) => y.fy === fy)?.agmDate ?? null;
const agmDue = (c: FormCtx, fy: number) => agmLastDate(fy, !!c.client.incorporationDate && firstFy(c.client.incorporationDate) === fy);
const person = (c: FormCtx) => c.people.find((p) => p.id === c.ob.personId) ?? null;

// ---- Shared field groups ----------------------------------------------------------------------------------------
const company = (extra: FieldSpec[] = []): FieldSpec[] => [
  { key: 'cin', label: 'Corporate Identity Number (CIN)', aliases: ['CIN', 'Corporate Identification Number', 'CIN of the company'], value: (c) => c.client.cin, help: 'Enter it first — the portal pre-fills the registration details from it.' },
  { key: 'pan', label: 'PAN of the company', aliases: ['Permanent Account Number (PAN) of the company', 'Income-tax PAN'], input: { scope: 'client' } },
  { key: 'name', label: 'Name of the company', aliases: ['Company name'], value: (c) => c.client.name },
  { key: 'regOffice', label: 'Registered office address', aliases: ['Address of the registered office of the company'], value: (c) => c.client.registeredOffice, fixAt: 'details' },
  { key: 'email', label: 'Email ID of the company', aliases: ['Email address of the company', 'Email ID'], value: (c) => c.client.email, fixAt: 'details' },
  ...extra,
];
const fyFields = (): FieldSpec[] => [
  { key: 'fyFrom', label: 'Financial year — from', aliases: ['Financial year from date', 'From date'], value: (c) => fmt(fyStart(c.ob.fy)) },
  { key: 'fyTo', label: 'Financial year — to', aliases: ['Financial year to date', 'To date'], value: (c) => fmt(fyEnd(c.ob.fy)) },
];
const capital = (): FieldSpec[] => [
  { key: 'authAmt', label: 'Authorised capital (₹)', aliases: ['Total amount of authorised capital'], value: (c) => num(c.client.authorisedCapital), fixAt: 'details' },
  { key: 'authShares', label: 'Authorised — number of equity shares', value: (c) => { const fv = faceValue(c); return fv && c.client.authorisedCapital ? num(Number(c.client.authorisedCapital) / fv) : null; }, fixAt: 'details' },
  { key: 'paidShares', label: 'Issued / subscribed / paid-up — number of shares', aliases: ['Total number of equity shares', 'Number of paid up equity shares'], value: (c) => (c.shareholders.length ? num(totalShares(c)) : null), fixAt: 'shareholders' },
  { key: 'faceValue', label: 'Nominal value per share (₹)', value: (c) => faceValue(c), fixAt: 'shareholders' },
  { key: 'paidAmt', label: 'Paid-up capital (₹)', value: (c) => num(c.client.paidUpCapital), fixAt: 'details' },
];

// ---- Annual return: MGT-7 / MGT-7A ------------------------------------------------------------------------------
const annualReturn = (form: 'MGT-7' | 'MGT-7A'): FormSpec => ({
  form, title: form === 'MGT-7' ? 'Annual return' : 'Annual return (small company / OPC)',
  note: 'V3: shareholder lists and meeting details go in MCA’s Excel templates attached to the form — the Shareholders and Meetings tables below are in that order.',
  parts: (c): PartSpec[] => {
    const end = fyEnd(c.ob.fy);
    const atEnd = c.people.filter((p) => inOffice(p, end));
    const changes = c.people.flatMap((p) => [
      ...(p.appointedOn && p.appointedOn >= fyStart(c.ob.fy) && p.appointedOn <= end ? [[p.name, p.din ?? p.pan, DESIG[p.designation] ?? p.designation, fmt(p.appointedOn), 'Appointment']] : []),
      ...(p.ceasedOn && p.ceasedOn >= fyStart(c.ob.fy) && p.ceasedOn <= end ? [[p.name, p.din ?? p.pan, DESIG[p.designation] ?? p.designation, fmt(p.ceasedOn), 'Cessation']] : []),
    ]);
    return [
      { title: 'I. Registration and other details', fields: [
        ...company([
          { key: 'phone', label: 'Telephone number with STD code', aliases: ['Phone number', 'Telephone number'], input: { scope: 'client' } },
          { key: 'website', label: 'Website', input: { scope: 'client' }, optional: true },
        ]),
        { key: 'incDate', label: 'Date of incorporation', value: (c) => fmt(c.client.incorporationDate), fixAt: 'details' },
        { key: 'type', label: 'Type of the company', value: (c) => (c.client.companyType === 'OPC' ? 'One Person Company' : c.client.companyType === 'PUBLIC' ? 'Public company' : 'Private company') },
        { key: 'category', label: 'Category / sub-category', value: () => 'Company limited by shares / Indian Non-Government company', help: 'Change on the form if different.' },
        { key: 'listed', label: 'Whether shares listed on a stock exchange', value: (c) => (c.flags?.listed ? 'Yes' : 'No') },
        ...fyFields(),
        { key: 'agmHeld', label: 'Whether AGM held', aliases: ['Whether annual general meeting (AGM) held'], value: (c) => (agmOf(c, c.ob.fy) ? 'Yes' : null), fixAt: 'year', show: () => form === 'MGT-7' || c.client.companyType !== 'OPC' },
        { key: 'agmDate', label: 'Date of AGM', aliases: ['Date of annual general meeting', 'AGM date'], value: (c) => fmt(agmOf(c, c.ob.fy)), fixAt: 'year', show: () => c.client.companyType !== 'OPC' },
        { key: 'agmDue', label: 'Due date of AGM', value: (c) => fmt(agmDue(c, c.ob.fy)), show: () => c.client.companyType !== 'OPC' },
        { key: 'agmExtension', label: 'Whether any extension for AGM granted', input: { scope: 'filing', type: 'select', options: ['No', 'Yes'], default: 'No' }, show: () => c.client.companyType !== 'OPC' },
      ] },
      { title: 'II. Principal business activities', fields: [
        { key: 'mainActivityCode', label: 'Main activity group code', input: { scope: 'client' }, help: 'From the MCA activity code list (e.g. J for Information and communication).' },
        { key: 'mainActivityDesc', label: 'Description of main activity group', input: { scope: 'client' } },
        { key: 'businessActivityCode', label: 'Business activity code', input: { scope: 'client' } },
        { key: 'businessActivityDesc', label: 'Description of business activity', input: { scope: 'client' } },
        { key: 'turnoverPct', label: '% of turnover of the company', input: { scope: 'filing', type: 'number', default: '100' } },
      ] },
      { title: 'III. Holding, subsidiary and associate companies', fields: [
        { key: 'hsaCount', label: 'Number of holding / subsidiary / associate / joint venture companies', input: { scope: 'filing', type: 'number', default: '0' } },
      ] },
      { title: 'IV. Share capital, debentures and turnover', fields: [
        ...capital(),
        { key: 'debentures', label: 'Debentures / other securities outstanding (₹)', input: { scope: 'filing', type: 'number', default: '0' } },
        { key: 'turnover', label: 'Turnover (₹)', input: { scope: 'filing', type: 'number' } },
        { key: 'netWorth', label: 'Net worth of the company (₹)', input: { scope: 'filing', type: 'number' } },
      ] },
      { title: 'V–VI. Shareholding and members', fields: [
        { key: 'members', label: 'Number of members at the end of the year', value: (c) => (c.shareholders.length ? c.shareholders.length : null), fixAt: 'shareholders' },
        { key: 'promoters', label: 'Number of promoters at the end of the year', input: { scope: 'filing', type: 'number' } },
      ], tables: [{ key: 'holders', title: 'List of shareholders (for MCA’s Excel template)', columns: ['Name', 'PAN', 'Folio', 'Class', 'Number of shares', 'Nominal value (₹)'],
        rows: (c) => c.shareholders.map((s) => [s.name, s.pan, s.folio, s.shareClass === 'EQUITY' ? 'Equity' : 'Preference', s.shares, Number(s.faceValue)]), empty: 'Register of members is empty.' }] },
      { title: 'VII. Directors and key managerial personnel', fields: [
        { key: 'directorsAtEnd', label: 'Number of directors at the end of the year', value: () => atEnd.filter(isDirector).length || null, fixAt: 'directors' },
      ], tables: [
        { key: 'dkmp', title: 'Directors and KMP as on the closure of the financial year', columns: ['Name', 'DIN / PAN', 'Designation', 'Shares held', 'Date of appointment'],
          rows: (c) => atEnd.map((p) => [p.name, p.din ?? p.pan, DESIG[p.designation] ?? p.designation, sharesOf(c, p) || 0, fmt(p.appointedOn)]), empty: 'No directors on file.' },
        { key: 'changes', title: 'Changes during the year', columns: ['Name', 'DIN / PAN', 'Designation', 'Date', 'Nature of change'], rows: () => changes, empty: 'No changes during the year.' },
      ] },
      { title: 'VIII. Meetings of members, board and committees', fields: [
        { key: 'boardCount', label: 'Number of board meetings held', value: (c) => c.meetings.filter((m) => m.type === 'BOARD').length || null, help: 'From meetings marked held in Statutra.' },
      ], tables: [
        { key: 'gm', title: 'Members’ meetings (AGM / EGM)', columns: ['Type', 'Date', 'Members entitled', 'Members present'],
          rows: (c) => c.meetings.filter((m) => m.type !== 'BOARD').map((m) => [m.type, fmt(m.date), m.entitled, m.present]), empty: 'No general meetings recorded in this FY.' },
        { key: 'bm', title: 'Board meetings', columns: ['Date', 'Directors on that date', 'Directors attended', '% attendance'],
          rows: (c) => c.meetings.filter((m) => m.type === 'BOARD').map((m) => [fmt(m.date), m.entitled, m.present, m.entitled && m.present !== null ? `${Math.round((m.present / m.entitled) * 100)}%` : null]), empty: 'No board meetings recorded in this FY.' },
      ] },
      { title: 'IX–XI. Remuneration, compliance, penalties', fields: [
        { key: 'remuneration', label: 'Remuneration of directors and KMP (₹, total)', input: { scope: 'filing', type: 'number', default: '0' } },
        { key: 'compliance', label: 'Whether the company has made compliances and disclosures under the Act', input: { scope: 'filing', type: 'select', options: ['Yes', 'No'], default: 'Yes' } },
        { key: 'penalty', label: 'Penalty / punishment / compounding during the year', input: { scope: 'filing', default: 'Nil' } },
      ] },
    ];
  },
  attachments: (c) => {
    const big = mgt8Applies({ ...c.client, flags: c.flags }) || Number(c.formData.turnover ?? 0) >= 50_00_00_000;
    return [
      { name: 'List of shareholders (MCA Excel template)', why: 'Table in part V–VI' },
      { name: 'Meeting details (MCA Excel template)', why: 'Tables in part VIII' },
      ...(form === 'MGT-7' && big ? [{ name: 'MGT-8 certificate by a practising CS', why: 'Listed, paid-up ≥ ₹10 crore or turnover ≥ ₹50 crore — prepare it on the MGT-8 filing' }] : []),
      ...(c.formData.agmExtension === 'Yes' ? [{ name: 'Approval letter for extension of AGM' }] : []),
    ];
  },
});

// ---- AOC-4 ------------------------------------------------------------------------------------------------------
/** Part B: Schedule III lines, current and previous year (read from the signed statements, or typed). Lines left blank are "nil". */
const COL_LABEL: Record<Col, string> = { cy: 'current year', py: 'previous year', py0: 'opening balance sheet (date of transition to Ind AS)' };
/** `opening`: Ind AS clients also get the balance sheet at the date of transition (first Ind AS statements only; rule 16). */
const statementParts = (kind: StatementsKind = 'standalone', opening = false): PartSpec[] => [...BALANCE_SHEET, ...PROFIT_LOSS].map((g) => ({
  title: `Part B — ${kind === 'consolidated' ? 'consolidated ' : ''}${g.title.toLowerCase()} (₹, current year / previous year)`,
  fields: g.lines.filter((l) => kind === 'consolidated' || !l.cfs).flatMap((l): FieldSpec[] => ((opening && BALANCE_SHEET.includes(g) ? ['cy', 'py', 'py0'] : ['cy', 'py']) as Col[]).map((y) => ({
    key: fsKey(l.key, y, kind), label: `${l.label} — ${COL_LABEL[y]}`, aliases: [l.label],
    input: { scope: 'filing', type: 'number' }, optional: y === 'py0' || (!l.total && !['shareCapital', 'reserves', 'revenue', 'pbt', 'pat'].includes(l.key)),
    help: y === 'py0' ? 'Only in the company’s first Ind AS financial statements.' : l.help,
  }))),
}));
const indAsCo = (c: FormCtx) => !!(c.client as any).flags?.indAs;
/** Whether the client prepares consolidated financial statements (subsidiaries, associates or joint ventures — s.129(3)). */
const groupCo = (c: FormCtx) => !!(c.client as any).flags?.consolidated;
/** Net worth, turnover, profit: from the statement lines (older filings: the figures typed before lines existed). */
const keyFigures = (c: FormCtx) => {
  const f = figuresFromFormData(c.formData);
  const has = ALL_LINES.some((l) => f[l.key].cy !== null);
  return has ? { netWorth: netWorth(f), turnover: f.revenue.cy ?? 0, pbt: f.pbt.cy ?? 0 }
    : { netWorth: Number(c.formData.netWorth ?? 0), turnover: Number(c.formData.turnover ?? 0), pbt: Number(c.formData.pbt ?? 0) };
};

const aoc4: FormSpec = {
  form: 'AOC-4', title: 'Financial statements',
  parts: (c) => {
    const aud = c.auditors.find((a) => a.current);
    return [
      { title: 'Part A — company and meeting details', fields: [
        ...company(), ...fyFields(),
        { key: 'boardDate', label: 'Date of board meeting approving the financial statements', input: { scope: 'filing', type: 'date' } },
        { key: 'agmDate', label: 'Date of AGM', aliases: ['Date of annual general meeting', 'AGM date'], value: (c) => fmt(agmOf(c, c.ob.fy)), fixAt: 'year', show: () => c.client.companyType !== 'OPC' },
        { key: 'agmDue', label: 'Due date of AGM', value: (c) => fmt(agmDue(c, c.ob.fy)), show: () => c.client.companyType !== 'OPC' },
      ] },
      { title: 'Auditor', fields: [
        { key: 'audCategory', label: 'Category of auditor', input: { scope: 'filing', type: 'select', options: ['Auditor’s firm', 'Individual'], default: 'Auditor’s firm' } },
        { key: 'audName', label: 'Name of the auditor / firm', value: () => aud?.firmName, fixAt: 'auditor' },
        { key: 'audFrn', label: 'Firm registration number', value: () => aud?.frn, fixAt: 'auditor' },
        { key: 'audPan', label: 'PAN of the auditor / firm', input: { scope: 'filing' } },
        { key: 'audMembership', label: 'Membership number of the signing partner', input: { scope: 'filing' } },
      ] },
      ...statementParts('standalone', indAsCo(c)),
    ];
  },
  attachments: (c) => {
    const k = keyFigures(c);
    const csr = k.netWorth >= 500_00_00_000 || k.turnover >= 1000_00_00_000 || k.pbt >= 5_00_00_000;
    return [
      { name: 'Financial statements (balance sheet, P&L, cash flow, notes)' },
      { name: 'Board’s report with annexures' },
      { name: 'Auditor’s report' },
      ...(Number(c.formData.hsaCount ?? 0) > 0 ? [{ name: 'AOC-1 (subsidiaries / associates)' }] : []),
      { name: 'AOC-2 (related party contracts), if any', why: 'Only if there were related party contracts' },
      ...(csr ? [{ name: 'CSR report annexure', why: 'Net worth ≥ ₹500 cr, turnover ≥ ₹1,000 cr or net profit ≥ ₹5 cr (s.135)' }] : []),
    ];
  },
};

/** What the XBRL instance needs beyond the statements and the records (xbrl/aoc4.ts reads these keys). */
const yearPair = (key: string, label: string, help?: string): FieldSpec[] => (['cy', 'py'] as const).map((y) => ({
  key: `xbrl.${key}.${y}`, label: `${label} — ${y === 'cy' ? 'current year' : 'previous year'}`, input: { scope: 'filing', type: 'number' }, optional: true, help,
}));
export const XBRL_DETAILS: PartSpec[] = [
  { title: 'XBRL details — company and document', fields: [
    { key: 'xbrl.employees', label: 'Number of employees at the end of the year', input: { scope: 'filing', type: 'number' } },
    { key: 'xbrl.boardMeetingDate', label: 'Date of the board meeting that approved the accounts', input: { scope: 'filing', type: 'date' } },
    { key: 'xbrl.signingDate', label: 'Date the directors signed the financial statements', input: { scope: 'filing', type: 'date' }, optional: true, help: 'Blank = the board meeting date.' },
    { key: 'xbrl.signingDins', label: 'DINs of the directors who signed (comma separated)', input: { scope: 'filing' }, optional: true, help: 'Blank = the first two directors in office.' },
    { key: 'xbrl.rounding', label: 'Level of rounding used in the financial statements', input: { scope: 'filing', type: 'select', options: ['Actual', 'Thousands', 'Lakhs', 'Millions', 'Crores'], default: 'Actual' } },
    { key: 'xbrl.industry', label: 'Type of industry', input: { scope: 'client', type: 'select', options: ['Commercial and Industrial', 'Bank', 'NBFC', 'Power', 'Insurance'], default: 'Commercial and Industrial' } },
    { key: 'xbrl.category', label: 'Category / sub-category of the company', input: { scope: 'client', default: 'Company limited by shares, Indian Non-Government company' } },
    { key: 'xbrl.cashFlow', label: 'Type of cash flow statement', input: { scope: 'filing', type: 'select', options: ['Indirect Method', 'Direct Method'], default: 'Indirect Method' } },
    { key: 'xbrl.booksElectronic', label: 'Books of account kept in electronic form', input: { scope: 'client', type: 'select', options: ['Yes', 'No'], default: 'Yes' } },
  ] },
  { title: 'XBRL details — splits the statements show in the notes (₹)', fields: [
    ...yearPair('revProducts', 'Revenue from sale of products'), ...yearPair('revServices', 'Revenue from sale of services'),
    ...yearPair('revOther', 'Other operating revenues'), ...yearPair('revDuties', 'Duties and taxes collected, deducted from revenue'),
    ...yearPair('depreciationOnly', 'Depreciation (without amortisation)'), ...yearPair('amortisation', 'Amortisation'),
    ...yearPair('csr', 'CSR expenditure (included in other expenses)'),
    ...yearPair('epsBasic', 'Basic earnings per equity share (₹)'), ...yearPair('epsDiluted', 'Diluted earnings per equity share (₹)', 'Blank = same as basic.'),
  ] },
  { title: 'XBRL details — shares and auditor', fields: [
    { key: 'xbrl.sharesPy', label: 'Paid-up equity shares at the end of the previous year', input: { scope: 'filing', type: 'number' }, optional: true, help: 'Blank = same as now (no allotment during the year).' },
    { key: 'xbrl.sharesPyOpening', label: 'Paid-up equity shares at the start of the previous year', input: { scope: 'filing', type: 'number' }, optional: true },
    { key: 'xbrl.auditorSigner', label: 'Name of the auditor (partner) signing the report', input: { scope: 'filing' } },
    { key: 'xbrl.auditorMembership', label: 'Membership number of the signing auditor', input: { scope: 'filing' } },
    { key: 'xbrl.auditorPan', label: 'PAN of the auditor / audit firm', input: { scope: 'filing' } },
    { key: 'xbrl.auditorAddress', label: 'Address of the auditor', input: { scope: 'filing' } },
    { key: 'xbrl.auditReportDate', label: 'Date of the audit report', input: { scope: 'filing', type: 'date' } },
    { key: 'xbrl.adt1Srn', label: 'SRN of ADT-1 (auditor appointment)', input: { scope: 'filing' }, optional: true, help: 'Blank = the SRN of the last ADT-1 filed in Statutra.' },
  ] },
];

/** The consolidated document's own splits (keys `xbrl.cfs.*`), read by services/xbrl.ts for the consolidated instance. */
const cfsPair = (key: string, label: string, help?: string): FieldSpec[] => yearPair(`cfs.${key}`, label, help);
export const XBRL_CFS_DETAILS: PartSpec[] = [
  { title: 'XBRL details — consolidated splits (₹)', fields: [
    ...cfsPair('revProducts', 'Consolidated revenue from sale of products'), ...cfsPair('revServices', 'Consolidated revenue from sale of services'),
    ...cfsPair('revOther', 'Consolidated other operating revenues'), ...cfsPair('revDuties', 'Duties and taxes collected, deducted from consolidated revenue'),
    ...cfsPair('depreciationOnly', 'Consolidated depreciation (without amortisation)'), ...cfsPair('amortisation', 'Consolidated amortisation'),
    ...cfsPair('epsBasic', 'Consolidated basic earnings per equity share (₹)'), ...cfsPair('epsDiluted', 'Consolidated diluted earnings per equity share (₹)', 'Blank = same as basic.'),
  ] },
];

/** AOC-4 XBRL: the same data; the financial statements go as an XBRL instance document (generated by Statutra). */
const aoc4Xbrl: FormSpec = {
  form: 'AOC-4 XBRL', title: 'Financial statements in XBRL',
  note: 'Statutra prepares the XBRL instance documents (C&I taxonomy 2016 or Ind AS taxonomy 2017; standalone, and consolidated for a company with subsidiaries, associates or joint ventures) from the figures and records below — see “XBRL instance document” on this page. Validate them with MCA’s XBRL validation tool, then attach them to the form.',
  parts: (c) => [
    ...aoc4.parts(c),
    ...(groupCo(c) ? statementParts('consolidated', indAsCo(c)) : []),
    ...XBRL_DETAILS,
    ...(groupCo(c) ? XBRL_CFS_DETAILS : []),
    { title: 'XBRL working paper', tables: [{
      key: 'xbrlWorking', title: 'Schedule III figures for the XBRL tool', columns: ['Statement', 'Line item', 'Current year (₹)', 'Previous year (₹)'],
      rows: (c) => { const f = figuresFromFormData(c.formData); return [...BALANCE_SHEET, ...PROFIT_LOSS].flatMap((g) => g.lines.filter((l) => !l.cfs).map((l) => [g.title, l.label, f[l.key].cy, f[l.key].py])); },
      empty: 'Read or type the financial statements first.',
    }] },
  ],
  attachments: (c) => [
    { name: 'XBRL instance document (validated with MCA’s XBRL validation tool)' },
    { name: 'Human-readable PDF of the XBRL document (from the validation tool)' },
    ...(groupCo(c) ? [{ name: 'XBRL instance document of the consolidated financial statements', why: 'Attachment 2 — the company has subsidiaries, associates or joint ventures' }] : []),
    ...aoc4.attachments(c).filter((a) => !a.name.startsWith('Financial statements')),
  ],
};

/** AOC-4 CFS: consolidated financial statements of a company not filing in XBRL (s.129(3), rule 12(1)). */
const aoc4Cfs: FormSpec = {
  form: 'AOC-4 CFS', title: 'Consolidated financial statements',
  note: 'Filed with (or after) AOC-4 when the company has subsidiaries, associates or joint ventures. Companies filing in XBRL attach the consolidated XBRL document to AOC-4 XBRL instead.',
  parts: (c) => [
    ...aoc4.parts(c).filter((p) => !p.title.startsWith('Part B')),
    { title: 'Subsidiaries, associates and joint ventures', fields: [
      { key: 'cfsSubsidiaries', label: 'Number of subsidiaries consolidated', input: { scope: 'filing', type: 'number' } },
      { key: 'cfsAssociates', label: 'Number of associates and joint ventures consolidated', input: { scope: 'filing', type: 'number', default: '0' } },
    ] },
    ...statementParts('consolidated', indAsCo(c)),
  ],
  attachments: () => [
    { name: 'Consolidated financial statements (balance sheet, P&L, cash flow, notes)' },
    { name: 'Auditor’s report on the consolidated financial statements' },
    { name: 'AOC-1 (salient features of subsidiaries, associates and joint ventures)' },
  ],
};

// ---- Cost audit: CRA-2 / CRA-4 ------------------------------------------------------------------------------------
/** The cost auditor, kept on the client profile (reused every year); the year's appointment on the filing. */
const costAuditor = (): FieldSpec[] => [
  { key: 'cost.category', label: 'Category of cost auditor', input: { scope: 'client', type: 'select', options: ['Firm of cost accountants', 'LLP of cost accountants', 'Cost accountant in practice (sole proprietor)'], default: 'Firm of cost accountants' } },
  { key: 'cost.firmName', label: 'Name of the cost auditor / firm', input: { scope: 'client' } },
  { key: 'cost.frn', label: 'Firm registration number (ICMAI)', input: { scope: 'client' }, optional: true },
  { key: 'cost.partner', label: 'Name of the cost auditor signing (partner)', input: { scope: 'client' } },
  { key: 'cost.membership', label: 'Membership number of the signing cost auditor', input: { scope: 'client' } },
  { key: 'cost.pan', label: 'PAN of the cost auditor / firm', input: { scope: 'client' } },
  { key: 'cost.address', label: 'Address of the cost auditor', input: { scope: 'client' } },
  { key: 'cost.email', label: 'Email ID of the cost auditor', input: { scope: 'client' } },
];
/** Products / services covered by cost audit (CETA / CTH heading), on the client profile. */
const costCoverage = (): FieldSpec[] => [
  { key: 'cost.sector', label: 'Sector (Cost Records and Audit Rules r.3)', input: { scope: 'client', type: 'select', options: ['Regulated sector (Table A)', 'Non-regulated sector (Table B)'], default: 'Non-regulated sector (Table B)' } },
  { key: 'cost.products', label: 'Products / services covered by cost audit, with CETA / CTH headings', input: { scope: 'client' }, help: 'e.g. “Cement — 2523; Electricity — 2716”.' },
];

const cra2: FormSpec = {
  form: 'CRA-2', title: 'Appointment of cost auditor',
  note: 'Appoint the cost auditor at a board meeting (on the audit committee’s recommendation, where there is one) within 180 days of the start of the year; members ratify the remuneration at the general meeting.',
  parts: (c) => [
    { title: 'Company', fields: [...company(), ...fyFields()] },
    { title: 'Products and services', fields: costCoverage() },
    { title: 'Cost auditor', fields: [
      ...costAuditor(),
      { key: 'craBoardDate', label: 'Date of the board meeting appointing the cost auditor', input: { scope: 'filing', type: 'date' } },
      { key: 'craNature', label: 'Nature of appointment', input: { scope: 'filing', type: 'select', options: ['Original appointment', 'Casual vacancy'], default: 'Original appointment' } },
      { key: 'craRemuneration', label: 'Remuneration (₹)', input: { scope: 'filing', type: 'number' } },
      { key: 'craIntimated', label: 'Date the cost auditor was told of the appointment', input: { scope: 'filing', type: 'date' }, optional: true, help: 'Within 30 days of the board meeting.' },
    ] },
  ],
  attachments: () => [{ name: 'Copy of the board resolution appointing the cost auditor' }, { name: 'Cost auditor’s consent and eligibility certificate' }],
};

const cra4: FormSpec = {
  form: 'CRA-4', title: 'Cost audit report (XBRL)',
  note: 'File within 30 days of receiving the cost audit report (CRA-3) from the cost auditor. Statutra prepares the XBRL instance document (Costing Taxonomy 2019) from the details below and the cost audit report — see “XBRL instance document” on this page; check it with MCA’s validation tool for costing before attaching it.',
  parts: (c) => [
    { title: 'Company', fields: [...company(), ...fyFields()] },
    { title: 'Products and services', fields: costCoverage() },
    { title: 'Cost auditor', fields: costAuditor() },
    { title: 'Cost audit report', fields: [
      { key: 'craSrnCra2', label: 'SRN of CRA-2 (appointment of the cost auditor for this year)', input: { scope: 'filing' } },
      { key: 'cost.corporateOffice', label: 'Address of the corporate office', input: { scope: 'client' }, optional: true, help: 'Blank = the registered office.' },
      { key: 'craRounding', label: 'Level of rounding used in the cost statements', input: { scope: 'filing', type: 'select', options: ['Actual', 'Thousands', 'Lakhs', 'Millions', 'Crores'], default: 'Actual' } },
      { key: 'craPlace', label: 'Place where the cost auditor signed the report', input: { scope: 'filing' }, optional: true },
      { key: 'craReportDate', label: 'Date of the cost audit report (CRA-3)', input: { scope: 'filing', type: 'date' } },
      { key: 'craReceivedOn', label: 'Date the board received the cost audit report', input: { scope: 'filing', type: 'date' }, help: 'CRA-4 is due within 30 days of this date.' },
      { key: 'craBoardApproval', label: 'Date of the board meeting that considered the report', input: { scope: 'filing', type: 'date' } },
      { key: 'craQualified', label: 'Whether the report has reservations or qualifications', input: { scope: 'filing', type: 'select', options: ['No', 'Yes'], default: 'No' } },
      { key: 'craExplanations', label: 'The board’s explanation on each reservation or qualification', input: { scope: 'filing' }, optional: true, show: (c) => c.formData.craQualified === 'Yes' },
    ] },
  ],
  attachments: () => [
    { name: 'XBRL instance document of the cost audit report (validated with MCA’s validation tool for costing)' },
    { name: 'Full information and explanation on every reservation or qualification', why: 'Only if the report has any' },
  ],
};

// ---- DIR-12 -----------------------------------------------------------------------------------------------------
const purposeOf = (c: FormCtx) => {
  const p = person(c); const ev = c.ob.eventDate;
  if (!p || !ev) return null;
  return p.ceasedOn === ev ? 'Cessation' : p.appointedOn === ev ? 'Appointment' : null;
};
const dir12: FormSpec = {
  form: 'DIR-12', title: 'Appointment / cessation of directors and KMP',
  note: 'V3: the DIR-2 consent is part of the form and is signed with the new director’s DSC.',
  parts: (c) => {
    const p = person(c);
    const purpose = purposeOf(c) ?? c.formData.purpose ?? null;
    return [
      { title: 'Company', fields: company() },
      { title: 'Change', fields: [
        purposeOf(c) ? { key: 'purpose', label: 'Purpose', value: () => purposeOf(c) } : { key: 'purpose', label: 'Purpose', input: { scope: 'filing', type: 'select', options: ['Appointment', 'Cessation', 'Change in designation'] }, help: 'Couldn’t tell from the director’s dates.' },
        { key: 'din', label: p && !isDirector(p) ? 'PAN / DIN of the KMP' : 'DIN', value: () => p?.din ?? p?.pan ?? null, fixAt: 'directors' },
        { key: 'pname', label: 'Name', value: () => p?.name ?? null, fixAt: 'directors' },
        { key: 'designation', label: 'Designation', value: () => (p ? DESIG[p.designation] ?? p.designation : null), fixAt: 'directors' },
        p?.designation === 'INDEPENDENT_DIRECTOR' ? { key: 'category', label: 'Category', value: () => 'Independent' }
          : p?.designation === 'NOMINEE_DIRECTOR' ? { key: 'category', label: 'Category', value: () => 'Nominee' }
          : { key: 'category', label: 'Category', input: { scope: 'filing', type: 'select', options: ['Promoter', 'Professional', 'Independent', 'Nominee'] }, show: () => !!p && isDirector(p) },
        { key: 'eventDate', label: purpose === 'Cessation' ? 'Date of cessation' : 'Date of appointment / change', value: (c) => fmt(c.ob.eventDate) },
        { key: 'reason', label: 'Reason for cessation', input: { scope: 'filing', type: 'select', options: ['Resignation', 'Death', 'Disqualification', 'Removal', 'Other'] }, show: () => purpose === 'Cessation' },
        { key: 'pemail', label: 'Email ID of the person', value: () => p?.email ?? null, fixAt: 'directors', show: () => purpose !== 'Cessation' },
        { key: 'directorsAfter', label: 'Number of directors after the change', value: (c) => (c.ob.eventDate ? c.people.filter((x) => isDirector(x) && inOffice(x, c.ob.eventDate!)).length : null) },
      ] },
    ];
  },
  attachments: (c) => {
    const purpose = purposeOf(c) ?? c.formData.purpose;
    const p = person(c);
    if (purpose === 'Cessation') return [{ name: 'Notice of resignation / evidence of cessation' }, { name: 'Board resolution noting the cessation', why: 'Usual practice' }];
    return [
      { name: 'Board / members’ resolution for the appointment' },
      { name: 'Letter of appointment' },
      ...(p && isDirector(p) ? [{ name: 'DIR-2 consent — filled in the form, signed with the director’s DSC' }, { name: 'DIR-8 declaration and MBP-1 disclosure (keep on record)', why: 'Not uploaded; kept with the company' }] : []),
    ];
  },
};

// ---- ADT-1 ------------------------------------------------------------------------------------------------------
const adt1: FormSpec = {
  form: 'ADT-1', title: 'Appointment of auditor',
  parts: (c) => {
    const a = c.auditors.find((x) => x.current);
    return [
      { title: 'Company', fields: company() },
      { title: 'Auditor', fields: [
        { key: 'nature', label: 'Nature of appointment', input: { scope: 'filing', type: 'select', options: ['Appointment / re-appointment in AGM', 'Appointment of first auditor', 'Casual vacancy'], default: 'Appointment / re-appointment in AGM' } },
        { key: 'audCategory', label: 'Category of auditor', input: { scope: 'filing', type: 'select', options: ['Auditor’s firm', 'Individual'], default: 'Auditor’s firm' } },
        { key: 'audName', label: 'Name of the auditor / firm', value: () => a?.firmName, fixAt: 'auditor' },
        { key: 'audFrn', label: 'Firm / membership registration number', value: () => a?.frn, fixAt: 'auditor' },
        { key: 'audPan', label: 'PAN of the auditor / firm', input: { scope: 'filing' } },
        { key: 'audEmail', label: 'Email ID of the auditor', input: { scope: 'filing' } },
        { key: 'audAddress', label: 'Address of the auditor', input: { scope: 'filing' } },
        { key: 'from', label: 'Period of appointment — from (FY)', value: () => (a?.termFromFy ? fyLabel(a.termFromFy) : null), fixAt: 'auditor' },
        { key: 'to', label: 'Period of appointment — to (FY)', value: () => (a?.termToFy ? fyLabel(a.termToFy) : null), fixAt: 'auditor' },
        { key: 'years', label: 'Number of financial years', value: () => (a?.termFromFy && a?.termToFy ? a.termToFy - a.termFromFy + 1 : null), fixAt: 'auditor' },
        { key: 'appointedOn', label: 'Date of appointment (AGM / board meeting)', value: () => fmt(a?.appointedOn), fixAt: 'auditor' },
        { key: 'joint', label: 'Whether joint auditors', value: () => 'No' },
      ] },
    ];
  },
  attachments: () => [{ name: 'Copy of the resolution appointing the auditor' }, { name: 'Auditor’s written consent and eligibility certificate' }, { name: 'Intimation letter to the auditor' }],
};

// ---- PAS-3 ------------------------------------------------------------------------------------------------------
const pas3: FormSpec = {
  form: 'PAS-3', title: 'Return of allotment',
  note: 'Add the new allottees to the register of members first, so paid-up capital and the shareholder list match.',
  parts: (c) => {
    const n = Number(c.formData.sharesAllotted ?? 0); const fv = Number(c.formData.nominal ?? faceValue(c) ?? 0); const prem = Number(c.formData.premium ?? 0);
    return [
      { title: 'Company', fields: company() },
      { title: 'Allotment', fields: [
        { key: 'allotDate', label: 'Date of allotment', value: (c) => fmt(c.ob.eventDate) },
        { key: 'resolutionDate', label: 'Date of board / members’ resolution', input: { scope: 'filing', type: 'date' } },
        { key: 'mode', label: 'Type of issue', input: { scope: 'filing', type: 'select', options: ['Rights', 'Private placement', 'Preferential', 'Bonus', 'ESOP', 'Other'] } },
        { key: 'consideration', label: 'Shares allotted for', input: { scope: 'filing', type: 'select', options: ['Cash', 'Consideration other than cash'], default: 'Cash' } },
        { key: 'sharesAllotted', label: 'Number of equity shares allotted', input: { scope: 'filing', type: 'number' } },
        { key: 'nominal', label: 'Nominal value per share (₹)', input: { scope: 'filing', type: 'number', default: faceValue(c) ? String(faceValue(c)) : undefined } },
        { key: 'premium', label: 'Premium per share (₹)', input: { scope: 'filing', type: 'number', default: '0' } },
        { key: 'amount', label: 'Total amount payable on allotment (₹)', value: () => (n && fv ? num(n * (fv + prem)) : null), help: 'Shares × (nominal value + premium).' },
      ] },
      { title: 'Capital after the allotment', fields: [...capital()] },
    ];
  },
  attachments: (c) => [
    { name: 'List of allottees' },
    { name: 'Board resolution for the allotment' },
    ...(c.formData.mode === 'Private placement' || c.formData.mode === 'Preferential' ? [{ name: 'Special resolution and PAS-4 offer letter', why: 'Private placement / preferential issue' }, { name: 'Valuation report', why: 'Price must be backed by a registered valuer' }] : []),
    ...(c.formData.consideration === 'Consideration other than cash' ? [{ name: 'Contract / valuation for non-cash consideration' }] : []),
  ],
};

// ---- DPT-3 ------------------------------------------------------------------------------------------------------
const money = (key: string, label: string, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, input: { scope: 'filing', type: 'number', default: '0' }, ...extra });
const dpt3: FormSpec = {
  form: 'DPT-3', title: 'Return of deposits / particulars of money not treated as deposits',
  note: 'Figures as on 31 March, from the audited balance sheet. Private companies: amounts from members and directors are shown separately.',
  parts: (c) => [
    { title: 'Company', fields: [...company(), { key: 'asOn', label: 'Return as on', value: (c) => fmt(fyEnd(c.ob.fy)) }] },
    { title: 'Net worth (as per the latest audited balance sheet)', fields: [
      { key: 'paidAmt', label: 'Paid-up share capital (₹)', value: (c) => num(c.client.paidUpCapital), fixAt: 'details' },
      money('freeReserves', 'Free reserves (₹)'), money('securitiesPremium', 'Securities premium (₹)'),
      money('netWorth', 'Net worth (₹)', { input: { scope: 'filing', type: 'number' } }),
    ] },
    { title: 'Particulars of receipts not considered as deposits (outstanding as on 31 March)', fields: [
      money('fromDirectors', 'Amount received from directors (₹)', { help: 'Needs a written declaration that it is not from borrowed funds.' }),
      money('fromRelatives', 'Amount received from relatives of directors (₹)', { show: () => c.client.companyType === 'PRIVATE' }),
      money('fromMembers', 'Amount received from members (₹)', { show: () => c.client.companyType === 'PRIVATE' }),
      money('fromCompanies', 'Amount received from other companies (₹)'),
      money('fromBanks', 'Loans from banks / financial institutions (₹)'),
      money('advances', 'Advances for supply of goods / services (₹)'),
      money('others', 'Any other amount not treated as deposit (₹)'),
      { key: 'total', label: 'Total (₹)', value: (c) => num(['fromDirectors', 'fromRelatives', 'fromMembers', 'fromCompanies', 'fromBanks', 'advances', 'others'].reduce((t, k) => t + Number(c.formData[k] ?? 0), 0)) },
    ] },
    { title: 'Deposits', fields: [
      { key: 'acceptsDeposits', label: 'Whether the company has accepted deposits', input: { scope: 'filing', type: 'select', options: ['No', 'Yes'], default: 'No' } },
      money('depositsOutstanding', 'Deposits outstanding (₹)', { show: () => c.formData.acceptsDeposits === 'Yes' }),
    ] },
  ],
  attachments: (c) => [
    ...(c.formData.acceptsDeposits === 'Yes' ? [{ name: 'Auditor’s certificate', why: 'Required when the return covers deposits' }, { name: 'List of depositors' }] : []),
    { name: 'Copy of trust deed / instrument, if any', why: 'Only where applicable' },
  ],
};

// ---- MSME-1 -----------------------------------------------------------------------------------------------------
const msme1: FormSpec = {
  form: 'MSME-1', title: 'Outstanding dues to micro and small enterprises',
  note: 'Half-yearly. List each micro or small supplier unpaid for more than 45 days from acceptance of goods / services.',
  parts: (c) => [
    { title: 'Company', fields: company() },
    { title: 'Return period', fields: [
      { key: 'period', label: 'Return for the half-year', input: { scope: 'filing', type: 'select', options: ['April to September', 'October to March'], default: c.ob.dueDate.slice(5, 7) === '04' ? 'October to March' : 'April to September' } },
      { key: 'fyOf', label: 'Financial year', value: (c) => fyLabel(c.ob.fy) },
    ] },
    { title: 'Dues', fields: [
      { key: 'suppliers', label: 'Number of micro / small suppliers with dues over 45 days', input: { scope: 'filing', type: 'number' } },
      money('amountDue', 'Amount due to them (₹)', { input: { scope: 'filing', type: 'number' } }),
      { key: 'reason', label: 'Reason for delay in payment', input: { scope: 'filing' } },
      { key: 'supplierList', label: 'Each supplier: name, PAN, amount due, date due (one per line)', input: { scope: 'filing' }, help: 'Entered supplier by supplier in the form.', optional: true },
    ] },
  ],
  attachments: () => [],
};

// ---- CHG-1 / CHG-4 ----------------------------------------------------------------------------------------------
const NATURE: Record<string, string> = { HYPOTHECATION: 'Hypothecation', MORTGAGE: 'Mortgage', PLEDGE: 'Pledge', LIEN: 'Lien', OTHER: 'Others' };
/** The charge this filing is about: the one created, modified or satisfied on the event date. */
const chargeOf = (c: FormCtx, kind: 'create' | 'satisfy') => (c.charges ?? []).find((x) => (kind === 'satisfy' ? x.satisfiedOn : (x.createdOn === c.ob.eventDate ? x.createdOn : x.modifiedOn)) === c.ob.eventDate) ?? null;
const chg1: FormSpec = {
  form: 'CHG-1', title: 'Creation / modification of charge',
  note: 'Within 30 days of creation; up to 60 more days with additional fees. Record the charge in the client’s register of charges — the details below come from it.',
  parts: (c) => {
    const ch = chargeOf(c, 'create');
    const modification = !!ch && ch.modifiedOn === c.ob.eventDate && ch.createdOn !== c.ob.eventDate;
    return [
      { title: 'Company', fields: company() },
      { title: 'Charge', fields: [
        { key: 'purpose', label: 'Form filed for', value: () => (ch ? (modification ? 'Modification of charge' : 'Creation of charge') : null), help: 'Add the charge to Registers → Charges.', fixAt: 'details' },
        { key: 'chargeId', label: 'Charge ID (for a modification)', value: () => ch?.chargeId, show: () => modification },
        { key: 'eventDate', label: modification ? 'Date of the instrument modifying the charge' : 'Date of the instrument creating the charge', value: (c) => fmt(c.ob.eventDate) },
        { key: 'nature', label: 'Type of charge', value: () => (ch?.nature ? NATURE[ch.nature] ?? ch.nature : null) },
        { key: 'holder', label: 'Name of the charge holder', aliases: ['Name of the charge-holder'], value: () => ch?.holder },
        { key: 'holderAddress', label: 'Address of the charge holder', value: () => ch?.holderAddress },
        { key: 'holderCategory', label: 'Category of charge holder', input: { scope: 'filing', type: 'select', options: ['Scheduled bank', 'Financial institution', 'NBFC', 'Others'], default: 'Scheduled bank' } },
        { key: 'amount', label: 'Amount secured by the charge (₹)', value: () => num(ch?.amount) },
        { key: 'property', label: 'Short particulars of the property charged', value: () => ch?.property },
        { key: 'instrument', label: 'Brief description of the instrument', value: () => ch?.instrument, optional: true },
        { key: 'terms', label: 'Rate of interest, repayment terms, margin', value: () => ch?.terms, optional: true },
        { key: 'consortium', label: 'Whether consortium / multiple banking', input: { scope: 'filing', type: 'select', options: ['No', 'Yes'], default: 'No' } },
        { key: 'modification', label: 'Particulars of the modification', value: () => ch?.modification, show: () => modification },
      ] },
    ];
  },
  attachments: () => [{ name: 'Instrument creating / modifying the charge (certified copy)' }, { name: 'Particulars of all modifications, if any', why: 'Only if the charge was modified' }],
};
const chg4: FormSpec = {
  form: 'CHG-4', title: 'Satisfaction of charge',
  note: 'Within 30 days of payment in full. The charge holder also signs the form with its DSC.',
  parts: (c) => {
    const ch = chargeOf(c, 'satisfy');
    return [
      { title: 'Company', fields: company() },
      { title: 'Charge satisfied', fields: [
        { key: 'chargeId', label: 'Charge ID', value: () => ch?.chargeId, help: 'From the register of charges (MCA index of charges).' },
        { key: 'holder', label: 'Name of the charge holder', value: () => ch?.holder },
        { key: 'createdOn', label: 'Date of creation of the charge', value: () => fmt(ch?.createdOn) },
        { key: 'amount', label: 'Amount secured (₹)', value: () => num(ch?.amount) },
        { key: 'satisfiedOn', label: 'Date of satisfaction', value: (c) => fmt(c.ob.eventDate) },
        { key: 'full', label: 'Satisfied in full', input: { scope: 'filing', type: 'select', options: ['Yes', 'No — part'], default: 'Yes' } },
      ] },
    ];
  },
  attachments: () => [{ name: 'Letter / NOC from the charge holder confirming payment in full' }],
};

// ---- MGT-14 / SH-7 / INC-22: from the meeting that passed the resolution ---------------------------------------
const MEETING: Record<string, string> = { BOARD: 'Board meeting', AGM: 'Annual general meeting', EGM: 'Extraordinary general meeting' };
const RES: Record<string, string> = { BOARD: 'Board resolution', ORDINARY: 'Ordinary resolution', SPECIAL: 'Special resolution', NONE: '—' };
const meetingFields = (): FieldSpec[] => [
  { key: 'meetingType', label: 'Type of meeting', value: (c) => (c.fromMeeting ? MEETING[c.fromMeeting.type] : null), help: 'Filled when the resolution was passed in a meeting recorded in Statutra.' },
  { key: 'meetingDate', label: 'Date of passing the resolution', aliases: ['Date of meeting'], value: (c) => fmt(c.fromMeeting?.date ?? c.ob.eventDate) },
];
const mgt14: FormSpec = {
  form: 'MGT-14', title: 'Filing of resolutions with the Registrar',
  note: 'Special resolutions (and some board resolutions of public companies). Private companies are exempt from filing board resolutions under Sec 179(3).',
  parts: (c) => {
    const items = c.fromMeeting?.items ?? [];
    return [
      { title: 'Company', fields: company() },
      { title: 'Resolution', fields: [
        ...meetingFields(),
        { key: 'resolutions', label: 'Number of resolutions', value: () => items.length || null, input: items.length ? undefined : { scope: 'filing', type: 'number', default: '1' } },
        { key: 'resType', label: 'Type of resolution', value: () => (items[0] ? RES[items[0].resolutionType] : null) },
        { key: 'subject', label: 'Subject matter of the resolution', value: () => items.map((i) => i.title).join('; ') || null },
        { key: 'section', label: 'Section of the Act under which passed', input: { scope: 'filing' }, help: 'e.g. 14 (alteration of articles), 13 (MOA), 180, 186.' },
      ] },
    ];
  },
  attachments: (c) => [
    { name: 'Certified true copy of each resolution', why: 'Print from the meeting: Certified true copy' },
    ...(c.fromMeeting && c.fromMeeting.type !== 'BOARD' ? [{ name: 'Explanatory statement (Sec 102) and notice of the meeting' }] : []),
    { name: 'Altered memorandum / articles, if altered' },
  ],
};
const sh7: FormSpec = {
  form: 'SH-7', title: 'Alteration of share capital',
  note: 'Update the client’s authorised capital in Details after filing — the "after" figure comes from there.',
  parts: (c) => [
    { title: 'Company', fields: company() },
    { title: 'Alteration', fields: [
      ...meetingFields(),
      { key: 'purpose', label: 'Purpose', input: { scope: 'filing', type: 'select', options: ['Increase in authorised capital', 'Consolidation / division', 'Conversion', 'Cancellation of unissued shares', 'Redemption of preference shares'], default: 'Increase in authorised capital' } },
      money('authBefore', 'Authorised capital before the alteration (₹)', { input: { scope: 'filing', type: 'number' } }),
      { key: 'authAfter', label: 'Authorised capital after the alteration (₹)', value: (c) => num(c.client.authorisedCapital), fixAt: 'details' },
      { key: 'increase', label: 'Increase (₹)', value: (c) => (c.formData.authBefore && c.client.authorisedCapital ? num(Number(c.client.authorisedCapital) - Number(c.formData.authBefore)) : null) },
      { key: 'faceValue', label: 'Nominal value per share (₹)', value: (c) => faceValue(c), fixAt: 'shareholders' },
    ] },
  ],
  attachments: () => [{ name: 'Certified copy of the resolution' }, { name: 'Altered memorandum of association' }, { name: 'Altered articles of association, if applicable' }],
};
const inc22: FormSpec = {
  form: 'INC-22', title: 'Situation of registered office / change',
  note: 'Within 30 days of the change. Outside the city (same RoC) needs a special resolution and MGT-14 too.',
  parts: () => [
    { title: 'Company', fields: [...company().filter((f) => f.key !== 'regOffice')] },
    { title: 'New registered office', fields: [
      ...meetingFields(),
      { key: 'purpose', label: 'Purpose', input: { scope: 'filing', type: 'select', options: ['Change within the local limits of the city', 'Change outside the local limits, within the same RoC', 'Change from one RoC to another (same state)'], default: 'Change within the local limits of the city' } },
      { key: 'newAddress', label: 'Address of the new registered office', value: (c) => c.client.registeredOffice, fixAt: 'details', help: 'From the client’s Details — update it there first.' },
      { key: 'effectiveFrom', label: 'With effect from', value: (c) => fmt(c.ob.eventDate) },
      { key: 'ownership', label: 'Premises', input: { scope: 'filing', type: 'select', options: ['Owned by the company', 'Owned by a director (not taken on lease)', 'Taken on lease', 'Other'] } },
      { key: 'policeStation', label: 'Jurisdictional police station', input: { scope: 'filing' } },
      { key: 'geo', label: 'Latitude and longitude of the office', input: { scope: 'filing' }, help: 'Needed on V3 — a geo-tagged photo of the office is also attached.' },
    ] },
  ],
  attachments: (c) => [
    { name: 'Proof of registered office (conveyance / lease deed / rent agreement)' },
    { name: 'Utility bill not older than two months' },
    ...(c.formData.ownership && c.formData.ownership !== 'Owned by the company' ? [{ name: 'NOC from the owner of the premises' }] : []),
    { name: 'Copy of the board / special resolution' },
    { name: 'Geo-tagged photograph of the office' },
  ],
};


// ---- MGT-8 / MR-3: certificate and secretarial audit by a practising CS (certs/items.ts; text: certs/document.ts) ------
const pcsFields = (): FieldSpec[] => [
  { key: 'pcs.name', label: 'Name of the company secretary in practice', input: { scope: 'filing' } },
  { key: 'pcs.firm', label: 'Name of the firm (if any)', input: { scope: 'filing' }, optional: true },
  { key: 'pcs.category', label: 'ACS / FCS', input: { scope: 'filing', type: 'select', options: ['ACS', 'FCS'] } },
  { key: 'pcs.membership', label: 'Membership number', input: { scope: 'filing' } },
  { key: 'pcs.cop', label: 'Certificate of practice (C.P.) number', input: { scope: 'filing' } },
  { key: 'pcs.peerReview', label: 'Peer review certificate number', input: { scope: 'filing' }, optional: true, help: 'ICSI requires peer review for these certificates; listed companies’ secretarial auditors must be peer reviewed (Reg 24A).' },
  { key: 'pcs.udin', label: 'UDIN', input: { scope: 'filing' }, help: 'Generate it on ICSI’s UDIN portal for this document.' },
  { key: 'pcs.place', label: 'Place', input: { scope: 'filing' } },
  { key: 'pcs.date', label: 'Date of signing', input: { scope: 'filing', type: 'date' } },
];
/** One item checked by the CS: what the records show, the answer (suggested from them), and a remark; `withTable` adds the records' table. */
const itemPart = (prefix: string, no: string, key: string, text: string, ev: (c: FormCtx) => Evidence | undefined, remarkLabel = 'Remarks / observations'): PartSpec => ({
  title: `${no} ${text.length > 110 ? `${text.slice(0, 107)}…` : text}`,
  fields: [
    { key: `${prefix}.${key}.records`, label: 'What Statutra’s records show', value: (c) => ev(c)?.text ?? 'Not in the records — check the company’s papers.', optional: true },
    { key: `${prefix}.${key}.status`, label: 'Finding', input: { scope: 'filing', type: 'select', options: STATUS_OPTIONS, default: (c) => { const s = ev(c)?.suggest; return s ? STATUS_LABEL[s] : null; } }, help: 'Suggested from the records — confirm it after checking the papers.' },
    { key: `${prefix}.${key}.remark`, label: remarkLabel, input: { scope: 'filing', type: 'textarea' }, optional: true, help: 'Printed against the item. Needed when the finding is “with observations”.' },
  ],
});
const withTable = (part: PartSpec, ev: (c: FormCtx) => Evidence | undefined, key: string, c: FormCtx): PartSpec => {
  const t = ev(c)?.table;
  return t ? { ...part, tables: [{ key, title: t.title, columns: t.columns, rows: () => t.rows, empty: 'Nothing recorded.' }] } : part;
};
const certCompany = (kind: 'MGT8' | 'MR3'): FieldSpec[] => [
  ...company().filter((f) => f.key !== 'pan'), ...fyFields(),
  { key: 'applies', label: kind === 'MGT8' ? 'Why MGT-8 applies' : 'Why secretarial audit applies', value: (c) => applicability(c, kind).join('; ') || null, fixAt: 'details', help: kind === 'MGT8' ? 'Listed, paid-up capital ₹10 crore or more (from Details), or the “turnover ₹50 crore” flag.' : 'Listed, public company with paid-up capital ₹50 crore or more (from Details), or the secretarial audit flag (turnover / borrowings).' },
];

const mgt8: FormSpec = {
  form: 'MGT-8', title: 'Certificate by a company secretary in practice (annual return)',
  note: 'Check each item against the company’s registers, minutes and filings; the suggestions come from Statutra’s records. Print the certificate with “Print certificate” — it is attached to MGT-7.',
  parts: (c) => [
    { title: 'Company', fields: [...certCompany('MGT8'),
      { key: 'cert.returnCorrect', label: 'A. The annual return states the facts as at the close of the financial year correctly and adequately', input: { scope: 'filing', type: 'select', options: ['Yes', 'Subject to the observations below'] } }] },
    ...MGT8_ITEMS.map((it: CertItem, i) => withTable(itemPart('mgt8', `B${i + 1}.`, it.key, it.text, it.evidence), it.evidence, `mgt8.${it.key}.table`, c)),
    { title: 'Other observations', fields: [{ key: 'cert.observations', label: 'Observations (printed after the items)', input: { scope: 'filing', type: 'textarea' }, optional: true }] },
    { title: 'Company secretary in practice', fields: pcsFields() },
  ],
  attachments: () => [{ name: 'Signed MGT-8 certificate (PDF, with UDIN)', why: 'Attached to MGT-7' }],
};

const mr3: FormSpec = {
  form: 'MR-3', title: 'Secretarial audit report',
  note: 'Record a finding for every law that applies; the suggestions come from Statutra’s records. “Print report” gives Form MR-3 with Annexure A (the auditor’s letter) to annex to the board’s report.',
  parts: (c) => [
    { title: 'Company', fields: certCompany('MR3') },
    ...MR3_LAWS.filter((l) => l.applies(c)).map((l, i) => withTable(itemPart('mr3', `(${i + 1})`, l.key, l.text, (cc) => l.evidence?.(cc)), (cc) => l.evidence?.(cc), `mr3.${l.key}.table`, c)),
    { title: 'Other laws specifically applicable to the company', fields: [
      { key: 'mr3.otherLaws', label: 'Laws specifically applicable (one per line), with the finding', input: { scope: 'filing', type: 'textarea' }, optional: true, help: 'e.g. industry laws the management has identified. Printed as para (vi).' },
    ] },
    withTable({ title: 'Board of directors and processes', fields: [
      { key: 'mr3.board.records', label: 'What Statutra’s records show', value: (c) => boardEvidence(c).text, optional: true },
      { key: 'mr3.board.status', label: 'Board duly constituted, with proper balance of executive, non-executive and independent directors', input: { scope: 'filing', type: 'select', options: ['Yes', 'No — see observations'], default: (c) => (boardEvidence(c).suggest === 'COMPLIED' ? 'Yes' : null) } },
      { key: 'mr3.notice', label: 'Adequate notice of board meetings; agenda and detailed notes sent at least seven days in advance', input: { scope: 'filing', type: 'select', options: ['Yes', 'No — see observations'] } },
      { key: 'mr3.majority', label: 'Decisions carried by majority; dissenting views recorded in the minutes', input: { scope: 'filing', type: 'select', options: ['Yes', 'No — see observations'] } },
      { key: 'mr3.systems', label: 'Adequate systems and processes to monitor and ensure compliance with applicable laws', input: { scope: 'filing', type: 'select', options: ['Yes', 'No — see observations'] } },
    ] }, boardEvidence, 'mr3.board.table', c),
    { title: 'Observations and specific events', fields: [
      { key: 'mr3.observations', label: 'Observations (non-compliances; printed as “subject to the following observations”)', input: { scope: 'filing', type: 'textarea' }, optional: true },
      { key: 'mr3.events', label: 'Specific events with a major bearing on the company’s affairs (one per line)', input: { scope: 'filing', type: 'textarea', default: (c) => specificEvents(c).join('\n') || null }, optional: true, help: 'Suggested from the registers and filings — edit as needed.' },
    ] },
    { title: 'Company secretary in practice', fields: pcsFields() },
  ],
  attachments: () => [{ name: 'Signed Form MR-3 with Annexure A (with UDIN)', why: 'Annexed to the board’s report; AOC-4 carries it' }],
};

// ---- LLPs: Form 11 (annual return), Form 8 (statement of account and solvency), Form 4 (partner changes) -------
const isPartnerP = (p: Person) => p.designation === 'DESIGNATED_PARTNER' || p.designation === 'PARTNER';
const amt = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
const partnersOn = (c: FormCtx, on: string) => c.people.filter((p) => isPartnerP(p) && inOffice(p, on));
/** Partners' totals as at a date; null when any partner's figure is missing. */
const contributions = (c: FormCtx, on: string) => {
  const ps = partnersOn(c, on);
  const sum = (k: 'contributionAgreed' | 'contributionReceived') => (ps.length && ps.every((p) => amt(p[k]) !== null) ? ps.reduce((s, p) => s + (amt(p[k]) ?? 0), 0) : null);
  return { obligation: sum('contributionAgreed'), received: sum('contributionReceived') };
};
const llpDetails = (extra: FieldSpec[] = []): FieldSpec[] => [
  { key: 'llpin', label: 'LLPIN', aliases: ['LLPIN/FLLPIN', 'Limited Liability Partnership Identification Number'], value: (c) => c.client.cin, help: 'Enter it first — the portal pre-fills the LLP’s details from it.' },
  { key: 'name', label: 'Name of the LLP', aliases: ['Name of LLP/FLLP', 'Name of LLP'], value: (c) => c.client.name },
  { key: 'pan', label: 'PAN of the LLP', aliases: ['Income-tax PAN of the LLP'], input: { scope: 'client' } },
  { key: 'regOffice', label: 'Address of the registered office', aliases: ['Address of registered office of LLP', 'Registered office address'], value: (c) => c.client.registeredOffice, fixAt: 'details' },
  { key: 'email', label: 'Email ID of the LLP', aliases: ['Email ID'], value: (c) => c.client.email, fixAt: 'details' },
  ...extra,
];
const fyEndField = (label: string, aliases: string[] = []): FieldSpec => ({ key: 'fyEnd', label, aliases, value: (c) => fmt(fyEnd(c.ob.fy)) });

const llp11: FormSpec = {
  form: 'LLP Form 11', title: 'Annual return of LLP',
  note: 'Within 60 days of the close of the financial year (30 May). Signed by the designated partners with DSC. Total contribution received must match Form 8 for the same year.',
  parts: (c) => {
    const end = fyEnd(c.ob.fy);
    const ps = partnersOn(c, end);
    const tot = contributions(c, end);
    const turnover = amt(c.formData.turnover);
    const cert = form11Certifier({ turnover, obligation: tot.obligation });
    const count = (dp: boolean, body: boolean) => ps.filter((p) => (p.designation === 'DESIGNATED_PARTNER') === dp && !!p.bodyCorporate === body).length;
    const changes = c.people.filter(isPartnerP).flatMap((p) => [
      ...(p.appointedOn && p.appointedOn >= fyStart(c.ob.fy) && p.appointedOn <= end ? [[p.name, p.din ?? p.pan, DESIG[p.designation] ?? p.designation, fmt(p.appointedOn), 'Admitted']] : []),
      ...(p.ceasedOn && p.ceasedOn >= fyStart(c.ob.fy) && p.ceasedOn <= end ? [[p.name, p.din ?? p.pan, DESIG[p.designation] ?? p.designation, fmt(p.ceasedOn), 'Ceased']] : []),
    ]);
    return [
      { title: 'LLP details', fields: [
        ...llpDetails(),
        fyEndField('Annual return for the financial year ending on', ['Financial year ending on']),
        { key: 'businessClass', label: 'Business classification of the LLP', input: { scope: 'client', type: 'select', options: ['Business', 'Profession', 'Service', 'Occupation', 'Others'], default: 'Business' } },
        { key: 'mainActivityCode', label: 'Principal business activity — code', aliases: ['Business activity code'], input: { scope: 'client' }, help: 'From the MCA activity code list.' },
        { key: 'mainActivityDesc', label: 'Principal business activity — description', aliases: ['Description of business activity'], input: { scope: 'client' } },
      ] },
      { title: 'Partners and contribution', fields: [
        { key: 'dpIndividual', label: 'Designated partners — individuals having DIN / DPIN', value: () => count(true, false), fixAt: 'directors' },
        { key: 'dpBody', label: 'Designated partners — nominees of bodies corporate', value: () => count(true, true) },
        { key: 'pIndividual', label: 'Partners — individuals', value: () => count(false, false) },
        { key: 'pBody', label: 'Partners — bodies corporate', value: () => count(false, true) },
        { key: 'totalPartners', label: 'Total number of partners (including designated partners)', value: () => ps.length || null, fixAt: 'directors', help: 'Add partners on the client’s Directors tab.' },
        { key: 'totalObligation', label: 'Total obligation of contribution of partners of the LLP (₹)', aliases: ['Total obligation of contribution of partners of the LLP (in Rs.)'], value: () => num(tot.obligation), fixAt: 'directors', help: 'Enter each partner’s obligation of contribution on the Directors tab.' },
        { key: 'totalReceived', label: 'Total contribution received from all the partners of the LLP (₹)', aliases: ['Total contribution received from all the partners of the LLP (in Rs.)'], value: () => num(tot.received), fixAt: 'directors' },
      ], tables: [
        { key: 'partners', title: 'Designated partners and partners as at the end of the year (for MCA’s Excel file)', columns: ['Name', 'Designation', 'DIN / DPIN / PAN', 'Individual / body corporate', 'Obligation of contribution (₹)', 'Contribution received and accounted for (₹)', 'Date of appointment'],
          rows: () => ps.map((p) => [p.name, DESIG[p.designation] ?? p.designation, p.din ?? p.pan, p.bodyCorporate ? 'Body corporate' : 'Individual', amt(p.contributionAgreed), amt(p.contributionReceived), fmt(p.appointedOn)]), empty: 'No partners on file.' },
        { key: 'changes', title: 'Changes in partners during the year (each filed in Form 4)', columns: ['Name', 'DIN / PAN', 'Designation', 'Date', 'Change'], rows: () => changes, empty: 'No changes during the year.' },
      ] },
      { title: 'Turnover, penalties and compounding', fields: [
        { key: 'turnover', label: 'Turnover of the LLP for the financial year (₹)', input: { scope: 'filing', type: 'number' }, help: 'From the year’s accounts (the same figure goes into Form 8 later).' },
        { key: 'turnoverExceeds', label: 'Whether turnover of the LLP exceeds ₹5 crore', value: () => (turnover === null ? null : turnover > 5_00_00_000 ? 'Yes' : 'No') },
        { key: 'penalty', label: 'Details of penalty imposed on the LLP / partners, if any', input: { scope: 'filing', default: 'Nil' } },
        { key: 'compounding', label: 'Details of compounding of offences, if any', input: { scope: 'filing', default: 'Nil' } },
      ] },
      { title: 'Certification', fields: [
        { key: 'certifiedBy', label: 'Certificate by', value: () => (tot.obligation === null || turnover === null ? null : cert.by === 'CS' ? `Company secretary in whole-time practice (${cert.reasons.join('; ')})` : 'Designated partner (other than the signatory)'), help: 'A practising CS certifies when the obligation of contribution exceeds ₹50 lakh or turnover exceeds ₹5 crore (rule 25(2)).' },
        { key: 'csCategory', label: 'Whether associate or fellow', input: { scope: 'filing', type: 'select', options: ['Associate', 'Fellow'] }, show: () => cert.by === 'CS' },
        { key: 'csMembership', label: 'Membership number of the company secretary', input: { scope: 'filing' }, show: () => cert.by === 'CS' },
        { key: 'csCop', label: 'Certificate of practice number', input: { scope: 'filing' }, show: () => cert.by === 'CS' },
        { key: 'certDpin', label: 'DPIN of the certifying designated partner', input: { scope: 'filing' }, show: () => cert.by !== 'CS' },
      ] },
    ];
  },
  attachments: () => [
    { name: 'Details of companies / LLPs in which partners are directors / partners (MCA Excel file)', why: 'Required when any partner is a director or partner elsewhere' },
    { name: 'Optional attachment(s)', why: 'Only if needed' },
  ],
};

const llpStatementParts = (): PartSpec[] => [...LLP_BALANCE, ...LLP_INCOME].map((g) => ({
  title: `Part B — ${g.title.toLowerCase()} (₹, current year / previous year)`,
  fields: g.lines.flatMap((l): FieldSpec[] => (['cy', 'py'] as const).map((y) => ({
    key: llpKey(l.key, y), label: `${l.label} — ${y === 'cy' ? 'current year' : 'previous year'}`, aliases: [l.label],
    input: { scope: 'filing', type: 'number' }, help: l.help,
    optional: y === 'py' || (!l.total && !['contribution', 'reserves', 'grossTurnover', 'pbt', 'pat'].includes(l.key)),
  }))),
}));
const llp8: FormSpec = {
  form: 'LLP Form 8', title: 'Statement of account and solvency',
  note: 'Within 30 days from the end of six months of the financial year (30 Oct). Signed by two designated partners. A trial balance can fill Part B (Trial balance, below).',
  parts: (c) => {
    const end = fyEnd(c.ob.fy);
    const tot = contributions(c, end);
    const f = llpFromFormData(c.formData);
    const turnover = f.grossTurnover.cy ?? f.netTurnover.cy;
    const cert = form8Certifier({ turnover, obligation: tot.obligation });
    const aud = c.auditors.find((a) => a.current);
    return [
      { title: 'LLP details', fields: [
        ...llpDetails(),
        fyEndField('Statement of account and solvency as at', ['Statement of Account and Solvency as at']),
        { key: 'totalObligation', label: 'Total monetary value of obligation of contribution (₹)', value: () => num(tot.obligation), fixAt: 'directors', help: 'Pre-filled by the portal from Form 11 / Form 4 — check it matches.' },
      ] },
      { title: 'Part A — statement of solvency', fields: [
        { key: 'booksKept', label: 'Proper books of account have been maintained', input: { scope: 'filing', type: 'select', options: ['Yes', 'No'], default: 'Yes' } },
        { key: 'solvent', label: 'The LLP is able / not able to pay its debts in full as they become due', input: { scope: 'filing', type: 'select', options: ['Able to pay its debts in full as they become due in the normal course of business', 'Not able to pay its debts'], default: 'Able to pay its debts in full as they become due in the normal course of business' } },
        { key: 'turnoverDecl', label: 'We declare that the turnover', value: () => (turnover === null ? null : turnover > 40_00_000 ? 'exceeds 40 lakh rupees' : 'does not exceed 40 lakh rupees'), help: 'From gross turnover in Part B.' },
        { key: 'contributionDecl', label: 'We declare that the obligation of contribution', value: () => (tot.obligation === null ? null : tot.obligation > 25_00_000 ? 'exceeds 25 lakh rupees' : 'does not exceed 25 lakh rupees'), fixAt: 'directors' },
        { key: 'careDecl', label: 'Partners have taken proper care for maintenance of adequate accounting records', input: { scope: 'filing', type: 'select', options: ['Yes'], default: 'Yes' } },
      ] },
      ...llpStatementParts(),
      { title: 'Contingent liabilities', fields: [
        { key: 'contingent', label: 'Whether any contingent liability', input: { scope: 'filing', type: 'select', options: ['No', 'Yes'], default: 'No' } },
        { key: 'contingentDetails', label: 'Each contingent liability: description and amount (one per line)', input: { scope: 'filing' }, show: () => c.formData.contingent === 'Yes' },
      ] },
      { title: 'Certification', fields: [
        { key: 'certifiedBy', label: 'Certificate by', value: () => (turnover === null || tot.obligation === null ? null : cert.by === 'AUDITOR' ? `Auditor of the LLP (${cert.reasons.join('; ')})` : 'Designated partner'), help: cert.onlyOne ? 'Only one limit is crossed: rule 24(8)’s proviso reads “or”, while MCA’s form asks for the auditor’s certificate — record the position taken.' : 'The auditor certifies when turnover exceeds ₹40 lakh or the obligation of contribution exceeds ₹25 lakh.' },
        { key: 'audCategory', label: 'Category of the certifying professional', input: { scope: 'filing', type: 'select', options: ['Chartered accountant', 'Cost accountant', 'Company secretary'], default: 'Chartered accountant' }, show: () => cert.by === 'AUDITOR' },
        { key: 'audName', label: 'Name of the auditor / firm', value: () => aud?.firmName, fixAt: 'auditor', show: () => cert.by === 'AUDITOR' },
        { key: 'audFrn', label: 'Firm registration number', value: () => aud?.frn, fixAt: 'auditor', show: () => cert.by === 'AUDITOR', optional: true },
        { key: 'audFellow', label: 'Whether associate or fellow', input: { scope: 'filing', type: 'select', options: ['Associate', 'Fellow'] }, show: () => cert.by === 'AUDITOR' },
        { key: 'audMembership', label: 'Membership number', input: { scope: 'filing' }, show: () => cert.by === 'AUDITOR' },
      ] },
    ];
  },
  attachments: (c) => {
    const tot = contributions(c, fyEnd(c.ob.fy));
    const f = llpFromFormData(c.formData);
    const cert = form8Certifier({ turnover: f.grossTurnover.cy ?? f.netTurnover.cy, obligation: tot.obligation });
    return [
      ...(cert.by === 'AUDITOR' ? [{ name: 'Audited statement of accounts and auditor’s report', why: 'Accounts audited (turnover over ₹40 lakh or contribution over ₹25 lakh)' }] : []),
      ...(c.formData.contingent === 'Yes' ? [{ name: 'Statement of contingent liabilities', why: 'Contingent liabilities declared' }] : []),
      { name: 'Optional attachment(s) — up to five', why: 'Only if needed' },
    ];
  },
};

const llp4: FormSpec = {
  form: 'LLP Form 4', title: 'Change in designated partner / partner',
  note: 'Within 30 days of the change. Form 9 (consent) is part of the form for a new partner and is signed with their DSC.',
  parts: (c) => {
    const p = person(c);
    const purpose = purposeOf(c) ?? c.formData.purpose ?? null;
    return [
      { title: 'LLP', fields: llpDetails() },
      { title: 'Change', fields: [
        purposeOf(c) ? { key: 'purpose', label: 'Purpose', value: () => (purposeOf(c) === 'Appointment' ? 'Appointment / admission' : 'Cessation') }
          : { key: 'purpose', label: 'Purpose', input: { scope: 'filing', type: 'select', options: ['Appointment / admission', 'Cessation', 'Change in designation', 'Change in name / address / other particulars'] }, help: 'Couldn’t tell from the partner’s dates.' },
        { key: 'din', label: 'DIN / DPIN (or PAN)', value: () => p?.din ?? p?.pan ?? null, fixAt: 'directors' },
        { key: 'pname', label: 'Name', value: () => p?.name ?? null, fixAt: 'directors' },
        { key: 'designation', label: 'Designation', value: () => (p ? DESIG[p.designation] ?? p.designation : null), fixAt: 'directors' },
        { key: 'kind', label: 'Individual / body corporate', value: () => (p ? (p.bodyCorporate ? 'Body corporate' : 'Individual') : null) },
        { key: 'eventDate', label: purpose === 'Cessation' ? 'Date of cessation' : 'Date of appointment / change', value: (c) => fmt(c.ob.eventDate) },
        { key: 'obligation', label: 'Obligation of contribution (₹)', value: () => num(amt(p?.contributionAgreed)), fixAt: 'directors', show: () => purpose !== 'Cessation' },
        { key: 'received', label: 'Contribution received (₹)', value: () => num(amt(p?.contributionReceived)), fixAt: 'directors', show: () => purpose !== 'Cessation', optional: true },
        { key: 'pemail', label: 'Email ID of the partner', value: () => p?.email ?? null, fixAt: 'directors', show: () => purpose !== 'Cessation' },
        { key: 'dpAfter', label: 'Number of designated partners after the change', value: (c) => (c.ob.eventDate ? c.people.filter((x) => x.designation === 'DESIGNATED_PARTNER' && inOffice(x, c.ob.eventDate!)).length : null), help: 'An LLP needs at least two designated partners, one resident in India (s.7).' },
      ] },
    ];
  },
  attachments: (c) => {
    const purpose = purposeOf(c) ?? c.formData.purpose;
    if (purpose === 'Cessation') return [{ name: 'Proof of cessation (resignation letter / consent of the partners)' }, { name: 'Supplementary LLP agreement, if the agreement changed', why: 'File Form 3 too' }];
    return [{ name: 'Form 9 — consent to act as designated partner (in the form)', why: 'For a designated partner' }, { name: 'Supplementary LLP agreement admitting the partner', why: 'File Form 3 for the change in the agreement' }];
  },
};

/** Which pack a filing gets, by its rule code. */
export const FORM_SPECS: Record<string, FormSpec> = {
  MGT7: annualReturn('MGT-7'), MGT7A: annualReturn('MGT-7A'), MGT7A_OPC: annualReturn('MGT-7A'),
  AOC4: aoc4, AOC4_OPC: aoc4, AOC4_XBRL: aoc4Xbrl, AOC4_CFS: aoc4Cfs, CRA2: cra2, CRA4: cra4, DIR12: dir12, ADT1: adt1, PAS3: pas3,
  DPT3: dpt3, MSME1: msme1, CHG1: chg1, CHG4: chg4, MGT14: mgt14, SH7: sh7, INC22: inc22,
  LLP11: llp11, LLP8: llp8, LLP4: llp4, MGT8: mgt8, MR3: mr3,
};
export const specFor = (ruleCode: string) => FORM_SPECS[ruleCode] ?? null;
