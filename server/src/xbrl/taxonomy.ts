/**
 * The C&I taxonomy 2016 as Statutra uses it for notes — pure lookups over the generated data:
 * labels, presentation order, dimensional tables (which axes and members each element may carry) and MCA's
 * business-rule lists. `checkDims` is the dimensional validity check MCA's validator applies. Tested in tests/xbrlNotes.test.ts.
 */
import { AXIS_DEFAULTS, CALC } from './ci2016.generated.js';
import { CUBES, LABELS, NOT_ALL, PRES, ROLES, RULES } from './ci2016.notes.generated.js';
import { concept } from './instance.js';

export { CALC, CUBES, LABELS, PRES, ROLES, RULES };
export type Cube = (typeof CUBES)[string][number];
export interface Dim { axis: string; member?: string; typed?: string }

/** Base role of a sub-role: 200401 (non-current investments / total) belongs to 200400. */
export const baseRole = (code: string) => (ROLES[code] ? code : `${code.slice(0, 5)}0`);
export const elrOf = (code: string) => ROLES[baseRole(code)]?.elr ?? '';

/** English label: the role's presentation label when given, else the standard label, else the name split into words. */
export function label(el: string, role?: string): string {
  if (role) { const p = (PRES[role] ?? []).find((r) => r[0] === el); if (p) return clean(p[2]); }
  return clean(LABELS[el] ?? el.replace(/([a-z])([A-Z])/g, '$1 $2'));
}
const clean = (s: string) => s.replace(/\s*\[(Abstract|Table|Axis|Member|Line items|Domain|Text Block)\]\s*$/i, '').replace(/ explanatory$/i, '').trim();

/** Every cube (dimensional table) an element is a line item of, across roles. */
const BY_ITEM = new Map<string, Cube[]>();
const BY_TABLE = new Map<string, Cube[]>();
for (const [code, list] of Object.entries(CUBES)) for (const c of list) {
  for (const it of c.items) BY_ITEM.set(it, [...(BY_ITEM.get(it) ?? []), c]);
  BY_TABLE.set(c.table, [...(BY_TABLE.get(c.table) ?? []), c]);
  void code;
}
export const cubesOf = (el: string) => BY_ITEM.get(el) ?? [];
/** The dimensional version of a table (the one with axes), e.g. DetailsOfNoncurrentInvestmentsTable. */
export const cube = (table: string) => (BY_TABLE.get(table) ?? []).find((c) => c.axes.length) ?? BY_TABLE.get(table)?.[0];

export const isTyped = (axis: string) => !!concept(axis)?.typedDomain;
export const axisDefault = (axis: string) => AXIS_DEFAULTS[axis] ?? null;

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
export function checkDims(el: string, dims: Dim[] = []): string | null {
  const cs = cubesOf(el);
  if (!cs.length) return dims.length ? `${el} is not part of any table, so it can't carry ${dims.map((d) => d.axis).join(', ')}` : null;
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
    if (AXIS_DEFAULTS[d.axis] === d.member) return `${d.member} is the default of ${d.axis} and is never written`;
  }
  for (const a of c.axes) if (!dims.some((d) => d.axis === a.axis) && (isTyped(a.axis) || !AXIS_DEFAULTS[a.axis])) return `${el} in ${c.table} needs ${a.axis}`;
  for (const t of c.notAll[el] ?? []) {
    const ex = NOT_ALL[t] ?? {};
    const hit = Object.entries(ex).every(([axis, ms]) => {
      const d = dims.find((x) => x.axis === axis);
      const m = d?.member ?? AXIS_DEFAULTS[axis];
      return !!m && ms.includes(m);
    });
    if (hit && Object.keys(ex).length) return `${el} can't be reported for ${dims.map((d) => d.member ?? d.typed).join(', ') || 'the total'} (${t})`;
  }
  return null;
}

/** Elements MCA marks "mandatory" (unconditionally) in a role; and those that must not be negative. */
export const mandatoryIn = (role: string) => RULES.mandatory[baseRole(role)] ?? [];
const NON_NEG = new Set(RULES.nonNegative);
export const mustBeNonNegative = (el: string) => NON_NEG.has(el);
const COUNTRIES = new Set(RULES.countries.map((c) => c.toUpperCase()));
export const isCountry = (s: string) => COUNTRIES.has(s.trim().toUpperCase());

/** Line items MCA requires for each member used in a table (generic business rule 2). */
const TABLE_ALIAS: Record<string, string> = {
  DetailsOfDirectorsSigningBalanceSheetTable: 'DetailsOfDirectorsSigningFinancialStatementsTable',
  DetailsOfManagerSigningBalanceSheetTable: 'DetailsOfManagerSigningFinancialStatementsTable',
  DetailsOfContractsArrangementsTransactionsNotAtArmsLengthWithRelatedPartyTable: 'DetailsOfContractsArrangementsTransactionsNotAtArmsLengthBasisTable',
  DetailsOfMaterialContractsArrangementsTransactionsAtArmsLengthWithRelatedPartyTable: 'DetailsOfMaterialContractsArrangementsTransactionsAtArmsLengthBasisTable',
};
const TABLE_ITEMS = new Map(Object.entries(RULES.tableItems).map(([t, v]) => [TABLE_ALIAS[t] ?? t, v]));
// The KMP table's rule names its items with labels the 2016 package spells differently; stated here from the rule's text.
TABLE_ITEMS.set('DisclosureOfKeyManagerialPersonnelsAndDirectorsAndRemunerationToKeyManagerialPersonnelsAndDirectorsTable', {
  items: ['NameOfKeyManagerialPersonnelOrDirector', 'DateOfBirthOfKeyManagerialPersonnelOrDirector', 'DesignationOfKeyManagerialPersonnelOrDirector', 'QualificationOfKeyManagerialPersonnelOrDirector', 'SharesHeldByKeyManagerialPersonnelOrDirector', 'GrossSalaryToKeyManagerialPersonnelOrDirector', 'KeyManagerialPersonnelOrDirectorRemuneration'],
});
export function requiredItems(table: string): string[] {
  const r = TABLE_ITEMS.get(table);
  const c = cube(table);
  if (!r || !c) return [];
  const real = (el: string) => !!concept(el) && !concept(el)!.abstract && c.items.includes(el);
  if (r.all) return c.items.filter((el) => real(el) && !(r.except ?? []).includes(el));
  return (r.items ?? []).filter(real);
}

/** Generic business rule 3 exemptions: a parent member that needn't be given with its children, and vice versa. */
const EX_PARENT = new Set(RULES.exemptParent.map(([t, a, m]) => `${t}|${a}|${m}`));
const EX_CHILD = new Set(RULES.exemptChild.map(([t, a, p, c]) => `${t}|${a}|${p}|${c}`));
export const parentExempt = (table: string, axis: string, member: string) => EX_PARENT.has(`${table}|${axis}|${member}`);
export const childExempt = (table: string, axis: string, parent: string, child: string) => EX_CHILD.has(`${table}|${axis}|${parent}|${child}`);
const CALC_EXEMPT = new Set(RULES.calcExempt);
export const calcExempt = (abstract: string) => CALC_EXEMPT.has(abstract);

/** Calculation arcs of a role (parent → [child, weight]). */
export function calcTree(role: string): Map<string, [string, number][]> {
  const m = new Map<string, [string, number][]>();
  const e = elrOf(role);
  for (const [p, c, w] of CALC[e] ?? CALC[`Notes${e}`] ?? CALC[`Disclosures${e}`] ?? []) m.set(p, [...(m.get(p) ?? []), [c, w]]);
  return m;
}

/** Presentation rows of a role: [element, depth, label], abstracts included (headings). */
export const presentation = (role: string) => PRES[role] ?? [];
