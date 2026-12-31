/**
 * The taxonomy in use (C&I 2016 or Ind AS 2017 — xbrl/pack.ts) as Statutra uses it for notes — pure lookups over the generated data:
 * labels, presentation order, dimensional tables (which axes and members each element may carry) and MCA's
 * business-rule lists. `checkDims` is the dimensional validity check MCA's validator applies. Tested in tests/xbrlNotes.test.ts.
 */
import type { CUBES } from './ci2016.notes.generated.js';
import { concept } from './instance.js';
import { isConsolidated, pack, perPack } from './pack.js';

export type Cube = (typeof CUBES)[string][number];
/** The pack's roles (code → title, extended link id). */
export const roles = () => pack().ROLES;
export interface Dim { axis: string; member?: string; typed?: string }

/** Base role of a sub-role: 200401 (non-current investments / total) belongs to 200400. */
export const baseRole = (code: string) => (pack().ROLES[code] ? code : `${code.slice(0, 5)}0`);
export const elrOf = (code: string) => pack().ROLES[baseRole(code)]?.elr ?? '';

/** English label: the role's presentation label when given, else the standard label, else the name split into words. */
export function label(el: string, role?: string): string {
  if (role) { const p = (pack().PRES[role] ?? []).find((r) => r[0] === el); if (p) return clean(p[2]); }
  return clean(pack().LABELS[el] ?? el.replace(/([a-z])([A-Z])/g, '$1 $2'));
}
const clean = (s: string) => s.replace(/\s*\[(Abstract|Table|Axis|Member|Line items|Domain|Text Block)\]\s*$/i, '').replace(/ explanatory$/i, '').trim();

/** Every cube (dimensional table) an element is a line item of, across roles. */
const index = perPack((p) => {
  const byItem = new Map<string, Cube[]>();
  const byTable = new Map<string, Cube[]>();
  for (const list of Object.values(p.CUBES)) for (const c of list) {
    for (const it of c.items) byItem.set(it, [...(byItem.get(it) ?? []), c]);
    byTable.set(c.table, [...(byTable.get(c.table) ?? []), c]);
  }
  return { byItem, byTable };
});
export const cubesOf = (el: string) => index().byItem.get(el) ?? [];
/** The dimensional version of a table (the one with axes), e.g. DetailsOfNoncurrentInvestmentsTable. */
export const cube = (table: string) => (index().byTable.get(table) ?? []).find((c) => c.axes.length) ?? index().byTable.get(table)?.[0];

export const isTyped = (axis: string) => !!concept(axis)?.typedDomain;
export const axisDefault = (axis: string) => pack().AXIS_DEFAULTS[axis] ?? null;

/** Members of an explicit axis in a table, in taxonomy order, with their parent and depth. */
export function members(table: string, axis: string): { member: string; parent: string | null; depth: number }[] {
  const a = cube(table)?.axes.find((x) => x.axis === axis);
  if (!a) return [];
  const out: { member: string; parent: string | null; depth: number }[] = [];
  const depth = (m: string): number => { const p = a.parent[m]; return p ? depth(p) + 1 : 0; };
  for (const [m, p] of Object.entries(a.parent)) out.push({ member: m, parent: p, depth: depth(m) });
  return out;
}
/** Children of a member on an axis (any table that has the axis). */
export function childrenOf(table: string, axis: string, member: string) {
  return members(table, axis).filter((m) => m.parent === member).map((m) => m.member);
}

/**
 * Dimensional validity of a fact: the element must be a line item of a table whose axes cover the fact's dimensions —
 * members in the axis's domain, never the default member, typed axes always given, other axes defaulted — and not
 * excluded by a notAll table. Elements outside every table must carry no dimensions.
 */
/** Items presented in some role outside every table of that role, and their calculation break-ups. */
const plainHome = perPack((pk) => {
  const out = new Set<string>();
  for (const [role, rows] of Object.entries(pk.PRES)) {
    const inCube = new Set((pk.CUBES[role] ?? []).flatMap((c) => c.items));
    for (const [el] of rows) if (!inCube.has(el)) out.add(el);
  }
  // MCA's tool also takes, without dimensions, the calculation break-up of such an item, all the way down (trade
  // receivables → gross; cash and bank balances → cash and cash equivalents → balances with banks → …). A table-only
  // item outside those trees (receivables due by directors, names, codes) needs its table.
  if (pk.id !== 'cost2019') {
    const kids = new Map<string, string[]>();
    for (const arcs of Object.values(pk.CALC)) for (const [p, c] of arcs) kids.set(p, [...(kids.get(p) ?? []), c]);
    const todo = [...out];
    while (todo.length) for (const c of kids.get(todo.pop()!) ?? []) if (!out.has(c)) { out.add(c); todo.push(c); }
  }
  return out;
});
/** True when the item is presented outside every table in some role (a statement line). */
export const hasPlainHome = (el: string) => plainHome().has(el);
const noDefault = (axis: string) => (pack().NO_DEFAULT_AXES ?? []).includes(axis);
export function checkDims(el: string, dims: Dim[] = []): string | null {
  const cs = cubesOf(el);
  if (!cs.length) return dims.length ? `${el} is not part of any table, so it can't carry ${dims.map((d) => d.axis).join(', ')}` : null;
  // Without dimensions, an item shown outside any table in some role (a balance sheet line) is valid as it is — as in
  // MCA's tool, which looks for a valid hypercube only for items that exist solely inside tables.
  if (!dims.length && plainHome().has(el)) return null;
  let why = '';
  for (const c of cs) {
    const r = fits(c, el, dims);
    if (!r) return null;
    why ||= r;
  }
  return why;
}
function fits(c: Cube, el: string, dims: Dim[]): string | null {
  const axes = new Map(c.axes.map((a) => [a.axis, a]));
  for (const d of dims) {
    const a = axes.get(d.axis);
    if (!a) return `${el} in ${c.table} has no ${d.axis}`;
    if (isTyped(d.axis)) { if (!d.typed) return `${d.axis} needs a value`; continue; }
    if (!d.member || !(d.member in a.parent)) return `${d.member ?? '(none)'} is not a member of ${d.axis} in ${c.table}`;
    if (axisDefault(d.axis) === d.member) return `${d.member} is the default of ${d.axis} and is never written`;
  }
  // An axis with no default needs a member; so does one whose default the taxonomy marks not usable.
  for (const a of c.axes) if (!dims.some((d) => d.axis === a.axis) && (isTyped(a.axis) || !axisDefault(a.axis) || noDefault(a.axis))) return `${el} in ${c.table} needs ${a.axis}`;
  for (const t of c.notAll[el] ?? []) {
    const ex = pack().NOT_ALL[t] ?? {};
    const hit = Object.entries(ex).every(([axis, ms]) => {
      const d = dims.find((x) => x.axis === axis);
      const m = d?.member ?? axisDefault(axis);
      return !!m && ms.includes(m);
    });
    if (hit && Object.keys(ex).length) return `${el} can't be reported for ${dims.map((d) => d.member ?? d.typed).join(', ') || 'the total'} (${t})`;
  }
  return null;
}

/** Elements MCA marks "mandatory" (unconditionally) in a role; and those that must not be negative. */
export const mandatoryIn = (role: string): string[] => {
  const R = pack().RULES as Scoped; const base = baseRole(role);
  const all = pack().RULES.mandatory[base] ?? [];
  if (!isConsolidated()) return all;
  // Consolidated document: standalone-only items and roles drop out, consolidated-only items come in.
  if (R.standaloneRoles?.includes(base)) return R.consolidatedMandatory?.[base] ?? [];
  const off = new Set(R.standaloneOnly ?? []);
  return [...all.filter((el) => !off.has(el)), ...(R.consolidatedMandatory?.[base] ?? [])];
};
interface Scoped { standaloneOnly?: string[]; standaloneRoles?: string[]; consolidatedMandatory?: Record<string, string[]>; notInConsolidated?: string[]; notInStandalone?: string[]; consolidatedGeneral?: string[] }
/** MCA's generic rules on the two kinds of instance document. */
export const scopedRules = (): Scoped => pack().RULES as Scoped;
/** A role (note) that doesn't apply to the document being written (generic rules 11 / 14 C&I, 10 / 13 Ind AS). */
export const roleOffForNature = (role: string) => {
  const R = scopedRules(); const base = baseRole(role);
  return isConsolidated() ? !!R.notInConsolidated?.includes(base) : !!R.notInStandalone?.includes(base);
};
/** "Mandatory if Yes is selected in <gate>": [element, gate] pairs for a role. */
export const conditionalIn = (role: string): [string, string][] => ((pack().RULES as any).conditional?.[baseRole(role)] ?? []) as [string, string][];
const sets = perPack((p) => ({
  nonNeg: new Set(p.RULES.nonNegative),
  countries: new Set(p.RULES.countries.map((c) => c.toUpperCase())),
  exParent: new Set(p.RULES.exemptParent.map(([t, a, m]) => `${t}|${a}|${m}`)),
  exChild: new Set(p.RULES.exemptChild.map(([t, a, pa, c]) => `${t}|${a}|${pa}|${c}`)),
  calcExempt: new Set(p.RULES.calcExempt),
}));
export const mustBeNonNegative = (el: string) => sets().nonNeg.has(el);
export const isCountry = (s: string) => sets().countries.has(s.trim().toUpperCase());

/** Line items MCA requires for each member used in a table (generic business rule 2). */
// C&I 2016: the rule sheet names some tables differently from the taxonomy.
const TABLE_ALIAS: Record<string, string> = {
  DetailsOfDirectorsSigningBalanceSheetTable: 'DetailsOfDirectorsSigningFinancialStatementsTable',
  DetailsOfManagerSigningBalanceSheetTable: 'DetailsOfManagerSigningFinancialStatementsTable',
  DetailsOfContractsArrangementsTransactionsNotAtArmsLengthWithRelatedPartyTable: 'DetailsOfContractsArrangementsTransactionsNotAtArmsLengthBasisTable',
  DetailsOfMaterialContractsArrangementsTransactionsAtArmsLengthWithRelatedPartyTable: 'DetailsOfMaterialContractsArrangementsTransactionsAtArmsLengthBasisTable',
};
const tableItems = perPack((p) => {
  const m = new Map(Object.entries(p.RULES.tableItems).map(([t, v]) => [TABLE_ALIAS[t] ?? t, v]));
  // The KMP table's rule names its items with labels the 2016 package spells differently; stated here from the rule's text.
  if (p.id === 'ci2016') m.set('DisclosureOfKeyManagerialPersonnelsAndDirectorsAndRemunerationToKeyManagerialPersonnelsAndDirectorsTable', {
    items: ['NameOfKeyManagerialPersonnelOrDirector', 'DateOfBirthOfKeyManagerialPersonnelOrDirector', 'DesignationOfKeyManagerialPersonnelOrDirector', 'QualificationOfKeyManagerialPersonnelOrDirector', 'SharesHeldByKeyManagerialPersonnelOrDirector', 'GrossSalaryToKeyManagerialPersonnelOrDirector', 'KeyManagerialPersonnelOrDirectorRemuneration'],
  });
  return m;
});
export function requiredItems(table: string, items?: string[]): string[] {
  const r = tableItems().get(table);
  const c = items ? { items } : cube(table);
  if (!r || !c) return [];
  const real = (el: string) => !!concept(el) && !concept(el)!.abstract && c.items.includes(el);
  if (r.all) return c.items.filter((el) => real(el) && !(r.except ?? []).includes(el));
  return (r.items ?? []).filter(real);
}

/** Generic business rule 3 exemptions: a parent member that needn't be given with its children, and vice versa. */
export const parentExempt = (table: string, axis: string, member: string) => sets().exParent.has(`${table}|${axis}|${member}`);
export const childExempt = (table: string, axis: string, parent: string, child: string) => sets().exChild.has(`${table}|${axis}|${parent}|${child}`);
export const calcExempt = (abstract: string) => sets().calcExempt.has(abstract);

/** The calculation linkbase key of a role: C&I keys by extended link id (with Notes / Disclosures), Ind AS by id_code. */
export function calcKey(role: string): string | null {
  const { CALC } = pack();
  const e = elrOf(role);
  for (const k of [e, `Notes${e}`, `Disclosures${e}`, `${e}_${baseRole(role)}`]) if (k && CALC[k]) return k;
  const byCode = Object.keys(CALC).find((k) => k.endsWith(`_${baseRole(role)}`));
  return byCode ?? null;
}
/** Calculation arcs of a role (parent → [child, weight]). */
export function calcTree(role: string): Map<string, [string, number][]> {
  const m = new Map<string, [string, number][]>();
  const k = calcKey(role);
  for (const [p, c, w] of (k ? pack().CALC[k] : []) ?? []) m.set(p, [...(m.get(p) ?? []), [c, w]]);
  return m;
}

/** Presentation rows of a role: [element, depth, label], abstracts included (headings). */
export const presentation = (role: string) => pack().PRES[role] ?? [];
