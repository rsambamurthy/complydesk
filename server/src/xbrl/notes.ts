/**
 * AOC-4 XBRL notes (standalone; the taxonomy in use — C&I 2016 or Ind AS 2017, xbrl/pack.ts) — pure. Every note is built from the taxonomy itself: its plain
 * fields from the presentation linkbase, its tables from the definition linkbase (axes → what a row picks, line items →
 * what a row holds). `OVERRIDES` adds what the taxonomy can't say: when MCA requires a note, which members a row may
 * pick, layers (gross / accumulated → carrying amount), opening balances, totals that must agree with the balance sheet.
 *
 * Values are stored as flat keys (one per fact) on the filing: `Element@CY` or `Element@PY|Axis=Member,Axis2=#3`
 * (#n = the n-th row of a typed axis). `decode` / `encode` turn those keys into the structured shape the screen edits.
 * Tested in tests/xbrlNotes.test.ts.
 */
import { TOOL_MLI } from './cost2019.toolrules.generated.js';
import { concept } from './instance.js';
import { isConsolidated, pack, perPack, type PackId } from './pack.js';
import { axisDefault, cube, isTyped, label, members, mandatoryIn, presentation, requiredItems, roleOffForNature, scopedRules, type Dim } from './taxonomy.js';

export type P = 'CY' | 'PY' | 'PY0';
export type Status = 'required' | 'optional' | 'na';

/** What decides whether a note applies: balance sheet / P&L figures (current year), answers already given, the company. */
export interface NoteCtx {
  fig: (el: string) => number | null;
  answer: (el: string) => string | null;
  /** Every value given for an element, on any row (e.g. the sector of each product in a cost audit report). */
  answers?: (el: string) => string[];
  opc: boolean; small: boolean; firstYear: boolean;
}

export interface Item {
  el: string; label: string; type: string; periods: P[]; mandatory?: boolean; enum?: string[]; depth?: number; heading?: boolean;
  /** Ind AS balance sheet: also reported at the date of transition (PY0) when the company adopts Ind AS for the first time (rule 16). */
  transition?: boolean;
}
export interface FieldsPart { kind: 'fields'; key: string; title: string; role: string; items: Item[] }
export interface RowAxis { axis: string; label: string; typed?: boolean; sequence?: boolean; members: { member: string; label: string; depth: number }[] }
export interface TablePart {
  kind: 'table'; key: string; title: string; role: string; table: string;
  axes: RowAxis[];                               // what each row picks (explicit members; typed / sequence = numbered)
  layers?: { axis: string; members: { member: string; label: string }[]; computed: { member: string; label: string; weights: Record<string, number> } };
  items: Item[];
  required: string[];                            // line items MCA requires for every row (generic rule 2)
  help?: string;
}
export type Part = FieldsPart | TablePart;
export interface Tie { el: string; axis?: string; where?: Dim[]; equals: string; layer?: string; label: string }
export interface Note {
  key: string; role: string; title: string; parts: Part[]; status: (c: NoteCtx) => Status; why?: string; ties?: Tie[]; prefilled?: string;
  /** More elements MCA requires than its rules sheet marks unconditionally (e.g. "mandatory for the current year"). */
  mandatory?: string[];
  /** Tables that must have at least one row when the note is required. */
  needs?: { table: string; label: string; when?: (c: NoteCtx) => boolean }[];
}

const NUMERIC = new Set(['monetary', 'shares', 'perShare', 'decimal', 'percent', 'pure', 'integer']);
const isMonetary = (el: string) => concept(el)?.type === 'monetary';

/** Periods an element is reported for: numbers both years (opening of the previous year too for balances in a movement), text the current year. */
function periodsOf(el: string, opening = false, cyOnly = false): P[] {
  const c = concept(el);
  if (!c || cyOnly || !NUMERIC.has(c.type)) return ['CY'];
  return opening && c.periodType === 'i' ? ['PY0', 'PY', 'CY'] : ['PY', 'CY'];
}
function item(el: string, role: string, opts: { opening?: boolean; cyOnly?: boolean; mandatory?: Set<string>; depth?: number } = {}): Item {
  const c = concept(el)!;
  const en = pack().TYPES[c.type]?.enum;
  return { el, label: label(el, role), type: c.type, periods: periodsOf(el, opts.opening, opts.cyOnly), mandatory: opts.mandatory?.has(el) || undefined, depth: opts.depth, ...(en ? { enum: en } : {}) };
}

/** Roles whose facts are current-year only (generic business rule 12). */
const cyOnlyRoles = perPack((p) => new Set(p.cyOnly));

/** The auto note for a role: plain fields from the presentation order, one table part per dimensional table. */
function autoNote(role: string): Note {
  const mand = new Set(mandatoryIn(role));
  const cyOnly = cyOnlyRoles().has(role);
  const inTable = new Set((cubesForRole(role)).flatMap((c) => c.items));
  const pres = presentation(role);
  const items: Item[] = [];
  const seen = new Set<string>();
  for (const [el, depth] of pres) {
    const c = concept(el);
    if (!c || seen.has(el) || c.dimension || c.type === 'member' || el.endsWith('Table') || el.endsWith('LineItems') || el.endsWith('Domain')) continue;
    if (inTable.has(el) && !c.abstract) continue;
    seen.add(el);
    if (c.abstract) { items.push({ el, label: label(el, role), type: 'heading', periods: [], heading: true, depth }); continue; }
    items.push(item(el, role, { cyOnly, mandatory: mand, depth }));
  }
  // Drop headings with nothing under them.
  const kept = items.filter((it, i) => !it.heading || items.slice(i + 1).some((n) => !n.heading && (n.depth ?? 0) > (it.depth ?? 0)) && nextNonHeadingUnder(items, i));
  const parts: Part[] = [];
  if (kept.some((i) => !i.heading)) parts.push({ kind: 'fields', key: 'fields', title: 'Details', role, items: kept });
  const tables = new Set<string>();
  for (const c of cubesForRole(role)) if (c.axes.length && !tables.has(c.table)) { tables.add(c.table); parts.push(tablePart(role, c.table, { cyOnly, mandatory: mand })); }
  const r = pack().ROLES[role];
  return { key: role, role, title: r.title.replace(/^(Notes|Disclosures?) - /, ''), parts, status: () => (mand.size ? 'required' : 'optional') };
}
function nextNonHeadingUnder(items: Item[], i: number) {
  const d = items[i].depth ?? 0;
  for (let j = i + 1; j < items.length && (items[j].depth ?? 0) > d; j++) if (!items[j].heading) return true;
  return false;
}
const cubesForRole = (role: string) => Object.entries(pack().CUBES).filter(([k]) => k.slice(0, 5) === role.slice(0, 5) && (k === role || !pack().ROLES[k])).flatMap(([, v]) => v);

function tablePart(role: string, table: string, opts: { cyOnly?: boolean; mandatory?: Set<string>; opening?: boolean; key?: string; title?: string; layerAxis?: string; axisMembers?: Record<string, string[]>; sequence?: string[] } = {}): TablePart {
  // The table as this role draws it: the same table can carry different line items in different roles (CRA-4's
  // products table in [100320], [100330], [100340] …).
  const c = cubesForRole(role).find((x) => x.table === table && x.axes.length) ?? cube(table)!;
  const axes: RowAxis[] = [];
  let layers: TablePart['layers'];
  // Gross carrying amount − accumulated depreciation / amortisation = carrying amount, wherever a table has that axis.
  const layerAxis = opts.layerAxis ?? c.axes.find((a) => /^CarryingAmountAccumulated\w*AndGrossCarryingAmountAxis$/.test(a.axis))?.axis;
  for (const a of c.axes) {
    const lm = a.axis === layerAxis ? members(table, a.axis) : [];
    const ltop = lm.find((m) => m.depth === 0);
    if (a.axis === layerAxis && ltop && lm.some((m) => m.parent === ltop.member)) {
      const ms = lm;
      const top = ltop;
      const kids = ms.filter((m) => m.parent === top.member);
      layers = {
        axis: a.axis, members: kids.map((m) => ({ member: m.member, label: label(m.member) })),
        computed: { member: top.member, label: label(top.member), weights: Object.fromEntries(kids.map((m) => [m.member, /Accumulated/.test(m.member) ? -1 : 1])) },
      };
      continue;
    }
    if (isTyped(a.axis)) { axes.push({ axis: a.axis, label: label(a.axis), typed: true, members: [] }); continue; }
    const def = axisDefault(a.axis);
    const allowed = opts.axisMembers?.[a.axis];
    const ms = members(table, a.axis).filter((m) => m.member !== def && (!allowed || allowed.includes(m.member)));
    axes.push({ axis: a.axis, label: label(a.axis), sequence: opts.sequence?.includes(a.axis) || undefined, members: ms.map((m) => ({ member: m.member, label: label(m.member), depth: m.depth })) });
  }
  const items = c.items.filter((el) => { const k = concept(el); return k && !k.abstract; })
    .map((el) => ({ ...item(el, role, { cyOnly: opts.cyOnly, opening: opts.opening, mandatory: opts.mandatory }), label: label(el) }));
  const uniq = items.filter((it, i) => items.findIndex((x) => x.el === it.el) === i);
  return { kind: 'table', key: opts.key ?? table, title: opts.title ?? label(table).replace(/^Disclosure of /i, '').replace(/^Details of /i, '').replace(/^./, (s) => s.toUpperCase()), role, table, axes, layers, items: uniq, required: requiredItems(table, c.items) };
}

// ---------------------------------------------------------------------------------------------------------------------
// What the taxonomy can't say: when each note is required, row choices, layers, opening balances, ties.
const nz = (c: NoteCtx, ...els: string[]) => els.some((e) => (c.fig(e) ?? 0) !== 0);

const OVERRIDES_CI: Record<string, (n: Note) => Note | null> = {
  '100300': (n) => ({ ...n, title: 'Cash flow statement (direct method)', status: (c) => (c.answer('TypeOfCashFlowStatement') === 'Direct Method' ? (c.opc || c.small ? 'optional' : 'required') : 'na'), why: 'Not required for one person companies and small companies (Section 2(40)).' }),
  '100400': (n) => ({ ...n, title: 'Cash flow statement (indirect method)', status: (c) => (c.answer('TypeOfCashFlowStatement') === 'Direct Method' ? 'na' : c.opc || c.small ? 'optional' : 'required'), why: 'Not required for one person companies and small companies (Section 2(40)).' }),
  '200100': (n) => ({
    ...n, needs: [{ table: 'DisclosureOfClassesOfShareCapitalTable', label: 'Classes of share capital', when: (c) => nz(c, 'ShareCapital') }], prefilled: 'Classes of shares and the shareholders holding more than 5% come from the register of members.',
    parts: [
      ...n.parts.filter((p) => p.kind === 'fields'),
      tablePart('200100', 'DisclosureOfClassesOfShareCapitalTable', { key: 'classes', title: 'Classes of share capital', opening: true, axisMembers: { ClassesOfShareCapitalAxis: [...range('EquityShares', 10), ...range('PreferenceShares', 10)] }, sequence: ['ClassesOfShareCapitalAxis'] }),
      tablePart('200100', 'DisclosureOfShareholdingMoreThanFivePerCentInCompanyTable', { key: 'over5', title: 'Shareholders holding more than 5%', cyOnly: false, axisMembers: { ClassesOfShareCapitalAxis: [...range('EquityShares', 10), ...range('PreferenceShares', 10)], NameOfShareholderAxis: Array.from({ length: 20 }, (_, i) => `Shareholder${i + 1}Member`) }, sequence: ['NameOfShareholderAxis'] }),
    ],
    status: (c) => (nz(c, 'ShareCapital') ? 'required' : 'optional'),
    ties: [{ el: 'ValueOfSharesPaidUp', axis: 'ClassesOfShareCapitalAxis', equals: 'ShareCapital', label: 'Paid-up value of all classes = share capital in the balance sheet' }],
  }),
  '200200': (n) => ({
    ...n, parts: [tablePart('200200', 'StatementOfChangesInReservesTable', { key: 'reserves', title: 'Statement of changes in reserves', opening: true })],
    status: (c) => (nz(c, 'ReservesAndSurplus') ? 'required' : 'optional'), why: 'Required when reserves and surplus is not zero.',
    ties: [{ el: 'Reserves', axis: 'ComponentsOfReservesAxis', equals: 'ReservesAndSurplus', label: 'Closing reserves = reserves and surplus in the balance sheet' }],
  }),
  '200300': (n) => ({
    ...n, parts: [
      tablePart('200300', 'ClassificationOfBorrowingsTable', { key: 'borrowings', title: 'Classification of borrowings', axisMembers: { ClassificationBasedOnTimePeriodAxis: ['LongTermMember', 'ShortTermMember'], SubclassificationOfBorrowingsAxis: ['SecuredBorrowingsMember', 'UnsecuredBorrowingsMember'] } }),
      tablePart('200300', 'DetailsOfBondsOrDebenturesTable', { key: 'bonds', title: 'Bonds and debentures' }),
      ...n.parts.filter((p) => p.kind === 'fields'),
    ],
    status: (c) => (nz(c, 'LongTermBorrowings', 'ShortTermBorrowings') ? 'required' : 'optional'), why: 'Required when there are long-term or short-term borrowings.',
    ties: [
      { el: 'Borrowings', axis: 'ClassificationOfBorrowingsAxis', where: [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'LongTermMember' }], equals: 'LongTermBorrowings', label: 'Long-term borrowings in the note = balance sheet' },
      { el: 'Borrowings', axis: 'ClassificationOfBorrowingsAxis', where: [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'ShortTermMember' }], equals: 'ShortTermBorrowings', label: 'Short-term borrowings in the note = balance sheet' },
    ],
  }),
  '200400': (n) => ({ ...n, status: (c) => (nz(c, 'NoncurrentInvestments') ? 'required' : 'optional'), why: 'Required when there are non-current investments.', ties: [{ el: 'NoncurrentInvestments', axis: 'ClassificationOfNoncurrentInvestmentsAxis', equals: 'NoncurrentInvestments', label: 'Investments listed = non-current investments in the balance sheet' }] }),
  '200500': (n) => ({ ...n, status: (c) => (nz(c, 'CurrentInvestments') ? 'required' : 'optional'), why: 'Required when there are current investments.', ties: [{ el: 'CurrentInvestments', axis: 'ClassificationOfCurrentInvestmentsAxis', equals: 'CurrentInvestments', label: 'Investments listed = current investments in the balance sheet' }] }),
  '200600': (n) => ({
    ...n, title: 'Liabilities and assets: sub-classification',
    parts: [
      ...n.parts.filter((p) => p.kind === 'fields'),
      tablePart('200600', 'DisclosureOfBreakupOfProvisionsTable', { key: 'provisions', title: 'Provisions (long-term and short-term)', axisMembers: { ClassificationBasedOnTimePeriodAxis: ['LongTermMember', 'ShortTermMember'] } }),
      tablePart('200600', 'LoansAndAdvancesTable', { key: 'loans', title: 'Loans and advances', axisMembers: { ClassificationBasedOnTimePeriodAxis: ['LongTermMember', 'ShortTermMember'] } }),
      tablePart('200600', 'ClassificationOfInventoriesTable', { key: 'inventories', title: 'Inventories' }),
      tablePart('200600', 'SubclassificationOfTradeReceivablesTable', { key: 'receivables', title: 'Trade receivables' }),
      tablePart('200600', 'ClassificationOfLongTermTradeReceivablesTable', { key: 'ltReceivables', title: 'Long-term trade receivables' }),
      tablePart('200600', 'DisclosureOfDetailsOfBalancesWithBanksTable', { key: 'banks', title: 'Balances with banks' }),
    ],
    status: () => 'required',
    ties: [
      { el: 'Provisions', where: [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'LongTermMember' }], equals: 'LongTermProvisions', label: 'Long-term provisions = balance sheet' },
      { el: 'Provisions', where: [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'ShortTermMember' }], equals: 'ShortTermProvisions', label: 'Short-term provisions = balance sheet' },
      { el: 'LoansAndAdvances', axis: 'ClassificationOfLoansAndAdvancesAxis', where: [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'LongTermMember' }], equals: 'LongTermLoansAndAdvances', label: 'Long-term loans and advances = balance sheet' },
      { el: 'LoansAndAdvances', axis: 'ClassificationOfLoansAndAdvancesAxis', where: [{ axis: 'ClassificationBasedOnTimePeriodAxis', member: 'ShortTermMember' }], equals: 'ShortTermLoansAndAdvances', label: 'Short-term loans and advances = balance sheet' },
      { el: 'Inventories', axis: 'ClassificationOfInventoriesAxis', equals: 'Inventories', label: 'Inventories in the note = balance sheet' },
      { el: 'TradeReceivables', axis: 'ClassificationOfAssetsBasedOnSecurityAxis', equals: 'TradeReceivables', label: 'Trade receivables in the note = balance sheet' },
    ],
  }),
  '200700': (n) => ({ ...n, title: 'Additional disclosures on balance sheet', status: () => 'required' }),
  '200800': (n) => ({ ...n, title: 'Accounting policies', status: () => 'required' }),
  '201000': (n) => ({
    ...n, parts: [
      tablePart('201000', 'DisclosureOfTangibleAssetsTable', { key: 'tangible', title: 'Tangible assets: movement by class', opening: true, layerAxis: 'CarryingAmountAccumulatedDepreciationAndGrossCarryingAmountAxis' }),
      tablePart('201000', 'DisclosureOfAdditionalInformationTangibleAssetsTable', { key: 'tangibleInfo', title: 'Depreciation method and useful lives' }),
      ...n.parts.filter((p) => p.kind === 'fields'),
    ],
    status: (c) => (nz(c, 'TangibleAssets') ? 'required' : 'optional'), why: 'Required when there are tangible assets.',
    ties: [{ el: 'TangibleAssets', axis: 'ClassesOfTangibleAssetsAxis', layer: 'CarryingAmountMember', equals: 'TangibleAssets', label: 'Carrying amount of all classes = tangible assets in the balance sheet' }],
  }),
  '201100': (n) => ({
    ...n, parts: [
      tablePart('201100', 'DisclosureOfIntangibleAssetsTable', { key: 'intangible', title: 'Intangible assets: movement by class', opening: true, layerAxis: 'CarryingAmountAccumulatedAmortizationAndImpairmentAndGrossCarryingAmountAxis' }),
      tablePart('201100', 'DisclosureOfAdditionalInformationIntangibleAssetsTable', { key: 'intangibleInfo', title: 'Amortisation method and useful lives' }),
      ...n.parts.filter((p) => p.kind !== 'table' || !['DisclosureOfIntangibleAssetsTable', 'DisclosureOfAdditionalInformationIntangibleAssetsTable'].includes(p.table)),
    ],
    status: (c) => (nz(c, 'IntangibleAssets') ? 'required' : 'optional'), why: 'Required when there are intangible assets.',
    ties: [{ el: 'IntangibleAssets', axis: 'ClassesOfIntangibleAssetsAxis', layer: 'CarryingAmountMember', equals: 'IntangibleAssets', label: 'Carrying amount of all classes = intangible assets in the balance sheet' }],
  }),
  '201200': (n) => ({ ...n, status: () => 'required' }),
  '201600': (n) => ({ ...n, status: () => 'required', needs: [{ table: 'DisclosureOfRelationshipAndTransactionsBetweenRelatedPartiesTable', label: 'Related parties and transactions', when: (c) => /^(yes|true)$/i.test(c.answer('WhetherThereAreAnyRelatedPartyTransactionsDuringYear') ?? '') }] }),
  // Consolidated document only (generic rule 14 keeps it out of a standalone one): the entities consolidated.
  '202600': (n) => ({
    ...n, title: 'Consolidated financial statements', status: () => 'required',
    why: 'Entities consolidated, with their share of net assets and profit (Schedule III, Part III).',
    needs: [{ table: 'DisclosureOfDetailsOfSubsidiariesTable', label: 'Subsidiaries consolidated', when: (c) => /^(yes|true)$/i.test(c.answer('WhetherConsolidatedFinancialStatementsIsApplicableOnCompany') ?? '') }],
  }),
  '300100': (n) => ({ ...n, status: () => 'required' }),
  '300600': (n) => ({ ...n, title: 'Additional information: profit and loss', status: () => 'required' }),
  '300700': (n) => ({ ...n, title: 'Directors and KMP: remuneration', status: () => 'required', why: 'At least 1 (OPC), 2 (private) or 3 (public) directors / KMP.', prefilled: 'Directors and KMP in office during the year come from Directors & KMP.' }),
  '301000': (n) => ({
    ...n, title: 'Corporate social responsibility', status: () => 'required',
    parts: n.parts.map((p) => (p.kind === 'table' && p.table === 'DisclosureOfNetProfitsForLastThreeFinancialYearsTable' ? { ...p, axes: p.axes.map((a) => ({ ...a, sequence: true })) } : p)),
  }),
  '400100': (n) => ({
    ...n, title: 'General information (more)', status: (c) => (nz(c, 'RevenueFromSaleOfProducts', 'RevenueFromSaleOfServices') ? 'required' : 'optional'),
    why: 'Principal products or services are required when there is revenue from products or services.',
    needs: [{ table: 'DisclosureOfPrincipalProductOrServicesTable', label: 'Principal products or services (ITC / NPCS codes and turnover)' }],
  }),
  '400200': (n) => ({ ...n, title: 'Auditor’s report', status: () => 'required', parts: n.parts.filter((p) => p.kind !== 'table' || p.table !== 'DetailsRegardingAuditorsTable') }),
  '400300': (n) => ({ ...n, status: () => 'optional', parts: n.parts.filter((p) => p.kind === 'table' && p.table === 'DetailsOfManagerSigningFinancialStatementsTable'), why: 'Directors, CS and CFO signing come from the records; add a manager here if one signed.' }),
  '400400': (n) => ({
    ...n, title: 'Directors’ report', status: () => 'required', prefilled: 'Directors signing the report and the number of board meetings come from the records.',
    // Business rules v1.3: the main product or service with its NIC code is mandatory.
    needs: [{ table: 'DetailsOfPrincipalBusinessActivitiesContributing10PercentOrMoreOfTotalTurnoverOfCompanyTable', label: 'Principal business activities (main product or service, NIC code, % of turnover)' }],
  }),
};
const range = (stem: string, n: number) => Array.from({ length: n }, (_, i) => `${stem}${i + 1}Member`);

/** Which roles are notes, per pack (standalone only). C&I: the statements are built from the financial statements read
 * (aoc4.ts), so only cash flow, notes and disclosures. Ind AS: everything is a note, statements included. */
const ROLE_FILTER: Record<PackId, (r: string) => boolean> = {
  ci2016: (r) => /^(1003|1004|2|3|4)/.test(r) && r !== '990000' && r !== '100100' && r !== '100200',
  indas2017: (r) => /^\d{6}$/.test(r),
  cost2019: (r) => /^1\d{5}[a-z]?$/.test(r),          // 900000 / 910000 are the typed and axis defaults
};
/** General information roles: in a consolidated document only MCA's short list of elements is reported. */
const GENERAL: Record<PackId, string> = { ci2016: '400100', indas2017: '700300', cost2019: '100200' };
function forNature(n: Note | null): Note | null {
  if (!n || !isConsolidated() || n.role !== GENERAL[pack().id]) return n;
  const keep = new Set(scopedRules().consolidatedGeneral ?? []);
  const parts = n.parts.filter((p): p is FieldsPart => p.kind === 'fields').map((p) => ({ ...p, items: p.items.filter((i) => i.heading || keep.has(i.el)) }))
    .filter((p) => p.items.some((i) => !i.heading));
  return { ...n, parts, needs: [], status: () => 'optional', why: 'A consolidated document repeats only the company and report details (generic business rule 13).' };
}
/** Ind AS: one cash flow statement, by the method chosen in general information; titles tidied. */
const OVERRIDES_INDAS: Record<string, (n: Note) => Note | null> = {
  // First Ind AS statements: the balance sheet at the date of transition too (business rule 16; PY0 = start of last year).
  '110000': (n) => ({ ...n, parts: n.parts.map((p) => (p.kind !== 'fields' ? p : { ...p, items: p.items.map((i) => (!i.heading && concept(i.el)?.periodType === 'i' && isMonetary(i.el) ? { ...i, periods: ['PY0', 'PY', 'CY'] as P[], transition: true } : i)) })) }),
  '310000': (n) => ({ ...n, title: 'Cash flow statement (direct method)', status: (c) => (c.answer('TypeOfCashFlowStatement') === 'Direct Method' ? 'required' : 'na'), why: 'Only the method chosen in general information is filed.' }),
  '320000': (n) => ({ ...n, title: 'Cash flow statement (indirect method)', status: (c) => (c.answer('TypeOfCashFlowStatement') === 'Direct Method' ? 'na' : 'required'), why: 'Only the method chosen in general information is filed.' }),
  '610200': (n) => ({ ...n, title: 'Corporate information and statement of Ind AS compliance' }),
  '700100': (n) => ({ ...n, title: 'Key managerial personnel and directors' }),
};
/** CRA-4: the sections by the products' sector (generic business rules 12 / 13), the report's own required parts. */
const SECTOR = 'SelectSectorForClassifyingManufacturedProductOrService';
const sectors = (c: NoteCtx) => new Set((c.answers?.(SECTOR) ?? []).map((x) => x.toLowerCase()));
const costSector = (kind: 'manufactured product' | 'service') => (n: Note): Note => ({
  ...n,
  status: (c) => { const s = sectors(c); return !s.size ? 'optional' : s.has(kind) ? 'required' : 'na'; },
  why: kind === 'service' ? 'For services; left out when every product is a manufactured product (generic rule 12).' : 'For manufactured products; left out when every product is a service (generic rule 13).',
});
const offFor = (key: 'offForManufactured' | 'offForService') => (pack().RULES as { offForManufactured?: string[]; offForService?: string[] })[key] ?? [];
const OVERRIDES_COST: Record<string, (n: Note) => Note | null> = new Proxy({} as Record<string, (n: Note) => Note | null>, {
  get: (_t, code: string) => {
    if (code === '100100') return (n: Note) => ({ ...n, title: 'Cost auditor’s report', status: () => 'required', why: 'The cost auditor’s report on each matter, observations and suggestions — one row per cost auditor (row 1 = the cost auditor in [100300]).' });
    if (code === '100200') return (n: Note) => ({ ...n, status: () => 'required', prefilled: 'Company details, the years and the board meeting come from the records and this filing.' });
    if (code === '100300') return (n: Note) => ({ ...n, title: 'Cost auditor', status: () => 'required', prefilled: 'The cost auditor comes from the client’s profile (CRA-2 / CRA-4 form pack).', needs: [{ table: 'DetailsOfCostAuditorTable', label: 'the cost auditor' }] });
    if (code === '100320') return (n: Note) => ({ ...n, status: () => 'required', why: 'Every product or service, with its sector, CTA / service code and revenue; mark those covered by cost audit.', needs: [{ table: 'ManufacturedProductOrServiceTable', label: 'at least one product or service covered by cost audit' }] });
    if (code === '100410') return (n: Note) => ({ ...n, status: (c: NoteCtx) => (/^(yes|true)$/i.test(c.answer('WhetherCompanyHasRelatedPartyTransactionsForSaleOrPurchaseOfGoodsOrServices') ?? '') ? 'required' : 'optional'), why: 'Required when the company has related party transactions for sale or purchase of goods or services.' });
    if (offFor('offForManufactured').includes(code)) return costSector('service');
    if (offFor('offForService').includes(code)) return costSector('manufactured product');
    return undefined;
  },
});
/** Costing Taxonomy: the items each table requires on every row are the ones MCA's validation tool checks
 * (its mandatory line items, cost2019.toolrules.generated.ts) — row-conditional ones, such as CTA codes for manufactured
 * products, are checked per row by its rules (xbrl/costToolRules.ts). */
function costConditional(n: Note | null): Note | null {
  if (!n || pack().id !== 'cost2019') return n;
  const elr = (pack().ROLES as Record<string, { elr?: string }>)[n.role]?.elr ?? '';
  const mli = TOOL_MLI[elr] ?? {};
  return { ...n, parts: n.parts.map((pt) => (pt.kind === 'table' ? { ...pt, required: (mli[pt.table] ?? []).filter((el) => pt.items.some((i) => i.el === el)) } : pt)) };
}
const OVERRIDES: Record<PackId, Record<string, (n: Note) => Note | null>> = { ci2016: OVERRIDES_CI, indas2017: OVERRIDES_INDAS, cost2019: OVERRIDES_COST };

/** All notes of the pack in use, in taxonomy order. */
export const notes = perPack((p) => Object.keys(p.ROLES)
  .filter((r) => ROLE_FILTER[p.id](r) && !roleOffForNature(r))
  .map((r) => { const n = autoNote(r); const o = OVERRIDES[p.id][r]; return forNature(costConditional(o ? o(n) : n)); })
  .filter((n): n is Note => !!n && n.parts.length > 0));
export const noteByKey = (key: string) => notes().find((n) => n.key === key);

// ---------------------------------------------------------------------------------------------------------------------
// Keys ⇄ structured values
export type Cell = Partial<Record<P, string>>;
export interface Row { dims: Record<string, string>; cells: Record<string, Record<string, Cell>> }   // cells[layer or '_'][el]
export type PartValue = Record<string, Cell> | Row[];
export type NoteValue = Record<string, PartValue>;

export function factKey(el: string, p: P, dims: Dim[] = []): string {
  const d = [...dims].sort((a, b) => a.axis.localeCompare(b.axis)).map((x) => `${x.axis}=${x.member ?? `#${x.typed}`}`).join(',');
  return d ? `${el}@${p}|${d}` : `${el}@${p}`;
}
export function parseKey(k: string): { el: string; p: P; dims: Dim[] } | null {
  const m = /^(\w+)@(CY|PY0|PY)(?:\|(.+))?$/.exec(k);
  if (!m) return null;
  const dims = (m[3] ?? '').split(',').filter(Boolean).map((s) => { const [axis, v] = s.split('='); return v.startsWith('#') ? { axis, typed: v.slice(1) } : { axis, member: v }; });
  return { el: m[1], p: m[2] as P, dims };
}

/** Structured value of one note from the stored keys. */
export function decode(note: Note, keys: Record<string, string>): NoteValue {
  const out: NoteValue = {};
  const parsed = Object.entries(keys).map(([k, v]) => ({ k, v, f: parseKey(k) })).filter((x) => x.f);
  for (const part of note.parts) {
    if (part.kind === 'fields') {
      const els = new Set(part.items.map((i) => i.el));
      const val: Record<string, Cell> = {};
      for (const { v, f } of parsed) if (!f!.dims.length && els.has(f!.el)) (val[f!.el] ??= {})[f!.p] = v;
      out[part.key] = val;
      continue;
    }
    const els = new Set(part.items.map((i) => i.el));
    const axisNames = new Set(part.axes.map((a) => a.axis));
    const rows = new Map<string, Row>();
    for (const { v, f } of parsed) {
      if (!els.has(f!.el)) continue;
      const rowDims = f!.dims.filter((d) => axisNames.has(d.axis));
      const layer = part.layers ? f!.dims.find((d) => d.axis === part.layers!.axis)?.member : '_';
      // A row needs every axis of its table (a fact with fewer belongs to another table of the note).
      if (!layer || f!.dims.length !== rowDims.length + (part.layers ? 1 : 0) || rowDims.length !== part.axes.length) continue;
      if (part.layers && layer === part.layers.computed.member) continue;
      const sig = rowDims.map((d) => `${d.axis}=${d.member ?? `#${d.typed}`}`).sort().join(',');
      const row = rows.get(sig) ?? { dims: Object.fromEntries(rowDims.map((d) => [d.axis, d.member ?? `#${d.typed}`])), cells: {} };
      ((row.cells[layer] ??= {})[f!.el] ??= {})[f!.p] = v;
      rows.set(sig, row);
    }
    out[part.key] = [...rows.values()].sort(rowOrder(part));
  }
  return out;
}
const rowOrder = (part: TablePart) => (a: Row, b: Row) => {
  for (const ax of part.axes) {
    const x = a.dims[ax.axis] ?? '', y = b.dims[ax.axis] ?? '';
    if (x === y) continue;
    if (ax.typed || x.startsWith('#')) return Number(x.slice(1)) - Number(y.slice(1));
    return ax.members.findIndex((m) => m.member === x) - ax.members.findIndex((m) => m.member === y);
  }
  return 0;
};

/** Stored keys for one note from its structured value; everything else the filing holds is untouched by the caller. */
export function encode(note: Note, value: NoteValue): { keys: Record<string, string>; errors: Record<string, string> } {
  const keys: Record<string, string> = {};
  const errors: Record<string, string> = {};
  for (const part of note.parts) {
    const v = value[part.key];
    if (!v) continue;
    if (part.kind === 'fields') {
      const items = new Map(part.items.filter((i) => !i.heading).map((i) => [i.el, i]));
      for (const [el, cell] of Object.entries(v as Record<string, Cell>)) {
        const it = items.get(el);
        if (!it) continue;
        for (const p of it.periods) { const s = clean(cell?.[p]); if (s !== null) { const e = checkValue(it, s); if (e) errors[`${part.key}.${el}.${p}`] = e; else keys[factKey(el, p)] = s; } }
      }
      continue;
    }
    const items = new Map(part.items.map((i) => [i.el, i]));
    const rows = v as Row[];
    const seen = new Set<string>();
    rows.forEach((row, ri) => {
      const dims: Dim[] = [];
      for (const ax of part.axes) {
        const m = row.dims?.[ax.axis];
        if (!m) { errors[`${part.key}.${ri}.${ax.axis}`] = `Choose ${ax.label.toLowerCase()}`; return; }
        if (ax.typed) dims.push({ axis: ax.axis, typed: String(m).replace(/^#/, '') });
        else if (!ax.members.some((x) => x.member === m)) { errors[`${part.key}.${ri}.${ax.axis}`] = 'Not an allowed choice'; return; }
        else dims.push({ axis: ax.axis, member: m });
      }
      const sig = dims.map((d) => `${d.axis}=${d.member ?? d.typed}`).sort().join(',');
      if (seen.has(sig)) { errors[`${part.key}.${ri}`] = 'The same row is entered twice'; return; }
      seen.add(sig);
      const layers = part.layers ? part.layers.members.map((m) => m.member) : ['_'];
      for (const layer of layers) for (const [el, cell] of Object.entries(row.cells?.[layer] ?? {})) {
        const it = items.get(el);
        if (!it) continue;
        const d = part.layers ? [...dims, { axis: part.layers.axis, member: layer }] : dims;
        for (const p of it.periods) { const s = clean(cell?.[p]); if (s !== null) { const e = checkValue(it, s); if (e) errors[`${part.key}.${ri}.${layer}.${el}.${p}`] = e; else keys[factKey(el, p, d)] = s; } }
      }
    });
  }
  return { keys, errors };
}
const clean = (s: unknown) => { if (s === null || s === undefined) return null; const t = String(s).trim(); return t === '' ? null : t; };
function checkValue(it: Item, s: string): string | null {
  if (NUMERIC.has(it.type)) return Number.isFinite(Number(s.replace(/,/g, ''))) ? null : 'Enter a number';
  if (it.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(s) ? null : 'Enter a date';
  if (it.type === 'boolean') return /^(true|false|yes|no)$/i.test(s) ? null : 'Yes or No';
  return s.length > 100_000 ? 'Too long' : null;
}

/** Which notes a stored key belongs to (so saving one note replaces only its own keys). */
export function belongsTo(note: Note, key: string): boolean {
  const f = parseKey(key);
  if (!f) return false;
  for (const part of note.parts) {
    if (part.kind === 'fields') { if (!f.dims.length && part.items.some((i) => i.el === f.el)) return true; continue; }
    if (!part.items.some((i) => i.el === f.el)) continue;
    const axes = new Set([...part.axes.map((a) => a.axis), ...(part.layers ? [part.layers.axis] : [])]);
    if (f.dims.length && f.dims.every((d) => axes.has(d.axis))) return true;
  }
  return false;
}

/** The enumerations allowed for an item (for selects), from the taxonomy types. */
export { NUMERIC as NUMERIC_TYPES, isMonetary };
