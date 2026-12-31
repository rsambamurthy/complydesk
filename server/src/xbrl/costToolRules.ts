/**
 * MCA's business rules for the Costing Taxonomy 2019 as its validation tool (v3.2) runs them, evaluated on the facts
 * Statutra is about to write — so a CRA-4 file is checked here the way MCA will check it. The rules are data
 * (cost2019.toolrules.generated.ts, from the tool's own rule script); this file says what each kind of rule means.
 * Pure (facts in, issues out). Kinds the taxonomy checks already cover (dimensions, sequence, sector sections) are
 * listed in COVERED_ELSEWHERE. Tests: tests/costToolRules.test.ts; checked against the real tool with
 * scripts/mca-validator/run.sh.
 */
import type { Fact, Issue } from './instance.js';
import type { Dim } from './taxonomy.js';
import { cube, label as taxLabel } from './taxonomy.js';
import { pack } from './pack.js';
import { TOOL_MLI, TOOL_NON_NEGATIVE, TOOL_RULES, type ToolRule } from './cost2019.toolrules.generated.js';
import { concept } from './instance.js';

/** Rule kinds Statutra already enforces another way (taxonomy dimensions, sequential rows, sector sections, schema). */
export const COVERED_ELSEWHERE = new Set([
  'checkAxisMandatoryInTable', 'validateOrderForAllAxis', 'validateInstanceDocumentForManufacturedProductOrService', 'validateDecimalPlacesAndCurrencyCAR2012',
]);

const PRODUCT_AXIS = 'IdentificationOfManufacturedProductOrServiceAxis';
const SECTOR = 'SelectSectorForClassifyingManufacturedProductOrService';
type P = 'CY' | 'PY';

export interface ToolRulesIn {
  facts: Fact[];
  /** Issues already found (so a missing item isn't reported twice). */
  existing?: Issue[];
  firstYear?: boolean;
  rules?: ToolRule[];
}

const clean = (s: string) => s.replace(/\s*\[(text block|abstract)\]/gi, '').replace(/\s+/g, ' ').trim();
const lbl = (el: string) => clean(taxLabel(el));
const lc1 = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const periodOf = (s?: string): P => (/^prev/i.test(s ?? '') ? 'PY' : 'CY');
const num = (v: Fact['value'] | undefined): number | null => {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const truthy = (v: Fact['value'] | undefined) => v === true || /^(true|yes)$/i.test(String(v ?? ''));
const near = (a: number, b: number) => Math.abs(a - b) <= 0.005 * Math.max(1, Math.abs(a), Math.abs(b)) / 100 + 0.001;
const dimKey = (dims?: Dim[]) => (dims ?? []).map((d) => `${d.axis}=${d.member ?? `#${d.typed}`}`).sort().join(',');
const sameDims = (a?: Dim[], b?: Dim[]) => dimKey(a) === dimKey(b);
const rowOf = (dims: Dim[] | undefined, axis: string) => dims?.find((d) => d.axis === axis)?.typed ?? null;
const fmtDate = (s: string) => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const addMonths = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monthsBetween = (a: string, b: string) => { const x = new Date(`${a}T00:00:00Z`); const y = new Date(addDays(b, 1) + 'T00:00:00Z'); return (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + y.getUTCMonth() - x.getUTCMonth(); };

/** Role code of a rule's link (its last segment is the role's extended link id). */
function roleOfUrl(url: string): string | null {
  const id = url.split('/').pop() ?? '';
  for (const [code, r] of Object.entries(pack().ROLES as Record<string, { elr?: string }>)) if (r.elr === id) return code;
  return null;
}

export function costToolChecks(input: ToolRulesIn): Issue[] {
  const { facts } = input;
  const issues: Issue[] = [];
  const seen = new Set<string>();
  const byEl = new Map<string, Fact[]>();
  for (const f of facts) (byEl.get(f.concept) ?? byEl.set(f.concept, []).get(f.concept)!).push(f);
  const all = (el: string, p?: P) => (byEl.get(el) ?? []).filter((f) => !p || f.period === p);
  const simple = (el: string, p: P) => all(el, p).find((f) => !f.dims?.length);
  const at = (el: string, p: P, dims?: Dim[]) => all(el, p).find((f) => sameDims(f.dims, dims));
  const sectionOf = (code: string) => {
    const f = facts.find((x) => x.section.startsWith(`[${code}]`));
    if (f) return f.section;
    const r = (pack().ROLES as Record<string, { title: string }>)[code];
    return r ? `[${code}] ${r.title}` : `[${code}]`;
  };
  const prevReported = !input.firstYear && all('WhetherPreviousYearFiguresAreReported', 'CY').some((f) => truthy(f.value));
  const years: P[] = prevReported ? ['CY', 'PY'] : ['CY'];
  const existingText = (input.existing ?? []).filter((i) => i.level === 'fix').map((i) => `${i.section}\u0001${i.text.toLowerCase()}`);
  const alreadyMissing = (section: string, el: string) => existingText.some((t) => t.startsWith(`${section}\u0001`) && t.includes(lc1(lbl(el)).toLowerCase()) && /required|missing/.test(t));
  const rowName = (axis: string, n: string) => (axis === PRODUCT_AXIS ? `Product / service ${n}` : axis === 'GeneralDetailsOfCostAuditorAxis' ? `Cost auditor ${n}` : `${clean(taxLabel(axis)).replace(/ axis$/i, '')} ${n}`);
  const where = (dims?: Dim[]) => {
    const parts = (dims ?? []).map((d) => (d.typed ? rowName(d.axis, d.typed) : clean(taxLabel(d.member!))));
    return parts.length ? `${parts.join(', ')}: ` : '';
  };
  const yearWord = (p: P) => (p === 'PY' ? ' (previous year)' : '');
  const push = (code: string, text: string, concept?: string, missing?: string) => {
    const section = sectionOf(code);
    if (missing && alreadyMissing(section, missing)) return;
    const k = `${section}|${text}`;
    if (seen.has(k)) return;
    seen.add(k);
    issues.push({ level: 'fix', section, text, concept });
  };
  const require = (code: string, el: string, p: P, dims?: Dim[], why = '') => {
    if (at(el, p, dims)) return;
    push(code, `${where(dims)}${lbl(el)}${yearWord(p)} is required${why}.`, el, el);
  };
  const rows = (axis: string) => [...new Set(facts.map((f) => rowOf(f.dims, axis)).filter((x): x is string => !!x))].sort((a, b) => Number(a) - Number(b));
  const sectorOf = (row: string) => {
    const f = all(SECTOR, 'CY').find((x) => rowOf(x.dims, PRODUCT_AXIS) === row);
    return f ? String(f.value) : null;
  };
  const sectorMatches = (row: string, want: string) => {
    const s = (sectorOf(row) ?? '').toLowerCase().replace(/\s+/g, '');
    return s === want.toLowerCase().replace(/\s+/g, '');
  };
  const tableFacts = (code: string | null, table: string, p?: P) => {
    const axes = new Set((cube(table)?.axes ?? []).map((a) => a.axis));
    return facts.filter((f) => (!p || f.period === p) && (!code || f.section.startsWith(`[${code}]`)) && f.dims?.some((d) => axes.has(d.axis)));
  };
  const productRowDims = (row: string): Dim[] => [{ axis: PRODUCT_AXIS, typed: row }];
  const compare = (code: string, a: Fact, b: Fact, text: string) => {
    const x = num(a.value), y = num(b.value);
    if (x === null || y === null) { if (String(a.value) !== String(b.value)) push(code, text); return; }
    if (!near(x, y)) push(code, text);
  };

  for (const r of input.rules ?? TOOL_RULES) {
    const a = r.args;
    const code = r.section || '100200';
    switch (r.fn) {
      case 'mandatoryCheckOnlyForCurrentYear2019':
      case 'mandatoryCheckOnlyForCurrentYear':
        require(code, a[0], 'CY');
        break;
      case 'validateRequiredForCAR':
      case 'validateMandatoryFor100370AND100400Roles':
        for (const p of years) require(code, a[0], p);
        break;
      case 'mandateInCaseYesIsSelectedForELR100360':
        for (const p of years) require(code, a[0], p);
        break;
      case 'validateShareCapitalForIndianCompany': {
        const cin = String(simple(a[1], 'CY')?.value ?? '');
        if (/^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/.test(cin)) require(code, a[0], 'CY', undefined, ' for an Indian company');
        break;
      }
      case 'mandatoryLineItemBasedOnDate': {
        const [el, dateEl, date, axis] = a;
        const d = String(simple(dateEl, 'CY')?.value ?? '');
        if (!d || d <= date) break;
        for (const n of rows(axis)) require(code, el, 'CY', [{ axis, typed: n }]);
        break;
      }
      case 'mandatoryLineItemBasedOnDepTagValue': {
        const [el, dep, val, axis, , , sector] = a;
        for (const n of rows(axis)) {
          const dims = [{ axis, typed: n }];
          const g = at(dep, 'CY', dims);
          if (!g || String(truthy(g.value)) !== val || (sector && !sectorMatches(n, sector === 'ManufacturedProduct' ? 'Manufactured product' : sector))) continue;
          require(code, el, 'CY', dims, ` (covered under cost audit)`);
        }
        break;
      }
      case 'mandatoryIfParticularValueIsGivenForDependentTag': {
        const [el, val, dep] = a;
        for (const g of all(dep, 'CY')) {
          const v = typeof g.value === 'boolean' ? String(g.value) : String(g.value);
          if (v.toLowerCase() !== val.toLowerCase() && String(truthy(g.value)) !== val) continue;
          require(code, el, 'CY', g.dims, ` because “${lbl(dep)}” is ${val === 'true' ? 'Yes' : val === 'false' ? 'No' : `“${val}”`}`);
        }
        break;
      }
      case 'mandatoryIfCorrespondingItemIsEntered': {
        const [x, y] = a;
        const hx = !!simple(x, 'CY'), hy = !!simple(y, 'CY');
        if (hx !== hy) push(code, `${lbl(hx ? y : x)} is required when ${lc1(lbl(hx ? x : y))} is given.`, hx ? y : x, hx ? y : x);
        break;
      }
      case 'validateMandatoryForCorrespodingElementGTZ': {
        const [x, y] = a;
        for (const g of all(y)) if ((num(g.value) ?? 0) > 0 && !at(x, g.period as P, g.dims)) push(code, `${where(g.dims)}${lbl(x)}${yearWord(g.period as P)} is required because ${lc1(lbl(y))} is more than zero.`, x);
        break;
      }
      case 'shouldBeEqualToOtherElementsValue': {
        const [x, y] = a;
        for (const f of all(x)) {
          if (f.derived) continue;
          const g = at(y, f.period as P, f.dims);
          if (g) compare(code, f, g, `${where(f.dims)}${lbl(x)}${yearWord(f.period as P)} should equal ${lc1(lbl(y))}.`);
        }
        break;
      }
      case 'shouldBeEqualToOtherElementsValueForProductOrService': {
        const [, x, yService, , yProduct] = a;
        for (const f of all(x)) {
          const n = rowOf(f.dims, PRODUCT_AXIS);
          if (!n) continue;
          const y = sectorMatches(n, 'Service') ? yService : yProduct;
          const g = at(y, f.period as P, productRowDims(n));
          if (g) compare(code, f, g, `${rowName(PRODUCT_AXIS, n)}: ${lc1(lbl(x))}${yearWord(f.period as P)} in the profitability statement should equal ${lc1(lbl(y))} in the abridged cost statement.`);
        }
        break;
      }
      case 'shouldBeEqualToOtherNonTabElementValue': {
        const [sumEl, el, per] = a;
        const p = periodOf(per);
        const parts = all(sumEl, p).filter((f) => f.dims?.length);
        const t = simple(el, p);
        if (!parts.length || !t || num(t.value) === null) break;
        const s = parts.reduce((z, f) => z + (num(f.value) ?? 0), 0);
        if (!near(s, num(t.value)!)) push(code, `${lbl(el)}${yearWord(p)} (${num(t.value)}) should equal the total ${lc1(lbl(sumEl))} of the products and services (${s}).`, el);
        break;
      }
      case 'ValidateSumOfAllDimensionalEqualToSimple': {
        const [dimEl, el, per] = a;
        const p = periodOf(per);
        // Rows reported as 0 count as a break-up for MCA's tool too.
        const parts = all(dimEl, p).filter((f) => f.dims?.length);
        if (!parts.length) break;
        const t = simple(el, p);
        const s = parts.reduce((z, f) => z + (num(f.value) ?? 0), 0);
        if (!t) push(code, `${lbl(el)}${yearWord(p)}: the total for the company is required, as the break-up is given.`, el);
        else if (num(t.value) !== null && !near(s, num(t.value)!)) push(code, `${lbl(el)}${yearWord(p)} (${num(t.value)}) should equal the sum of its break-up (${s}).`, el);
        break;
      }
      case 'validateSumBasedOnDomainIDBigDecimal': {
        const [el, sector, detailAxis, el2, productAxis, per] = a;
        const p = periodOf(per);
        for (const n of rows(productAxis)) {
          if (!sectorMatches(n, sector)) continue;
          const parts = all(el, p).filter((f) => rowOf(f.dims, productAxis) === n && f.dims?.some((d) => d.axis === detailAxis));
          if (!parts.length) continue;
          const t = at(el2, p, [{ axis: productAxis, typed: n }]);
          const s = parts.reduce((z, f) => z + (num(f.value) ?? 0), 0);
          if (t && num(t.value) !== null && !near(s, num(t.value)!)) push(code, `${rowName(productAxis, n)}: the details of ${lc1(lbl(el))}${yearWord(p)} add up to ${s}; the abridged cost statement says ${num(t.value)}.`, el);
        }
        break;
      }
      case 'mandateTableIfSumGTZ':
      case 'validateTableMandatoryGTZForMember2015ManufacturedProduct': {
        const [el, sector, detailAxis, table, per] = r.fn === 'mandateTableIfSumGTZ' ? a : [a[4], 'Manufactured product', a[6], a[1], a[5]];
        const p = periodOf(per);
        if (p === 'PY' && !prevReported) break;
        for (const n of rows(PRODUCT_AXIS)) {
          if (!sectorMatches(n, sector)) continue;
          const t = at(el, p, productRowDims(n));
          if ((num(t?.value) ?? 0) <= 0) continue;
          const has = facts.some((f) => f.period === p && rowOf(f.dims, PRODUCT_AXIS) === n && f.dims?.some((d) => d.axis === detailAxis));
          if (!has) push(code, `${rowName(PRODUCT_AXIS, n)}: the ${lc1(clean(taxLabel(table)).replace(/ table$/i, ''))}${yearWord(p)} are required, as ${lc1(lbl(el))} is more than zero.`, el);
        }
        break;
      }
      case 'validateTableMandatoryGTZ': {
        const [, table, url, , el] = a;
        const c = roleOfUrl(url);
        if ((num(simple(el, 'CY')?.value) ?? 0) > 0 && !tableFacts(c, table, 'CY').length) push(c ?? code, `The ${lc1(clean(taxLabel(table)).replace(/ table$/i, ''))} are required, as ${lc1(lbl(el))} is more than zero.`, el);
        break;
      }
      case 'validateTableMandatoryInCaseYES': {
        const [, table, url, gate] = a;
        const c = roleOfUrl(url);
        if (truthy(simple(gate, 'CY')?.value) && !tableFacts(c, table, 'CY').length) push(c ?? code, `The ${lc1(clean(taxLabel(table)).replace(/ table$/i, ''))} are required because “${lbl(gate)}” is Yes.`, gate);
        break;
      }
      case 'mandatoryTableCheck': {
        const [, url, table] = a;
        const c = roleOfUrl(url);
        // The tool looks for the table anywhere in the document (the product table is shared by several sections).
        if (!tableFacts(null, table, 'CY').length) push(c ?? code, `${clean(taxLabel(table)).replace(/ table$/i, '')}: at least one row is required.`);
        break;
      }
      case 'checkForChildMemberIfTablePresent': {
        const [, axis, table, , ...members] = a;
        const tf = facts.filter((f) => f.dims?.some((d) => d.axis === axis));
        if (tf.length && !tf.some((f) => f.dims!.some((d) => d.axis === axis && members.includes(d.member ?? '')))) push(code, `${clean(taxLabel(table)).replace(/ table$/i, '')}: give at least one ${lc1(clean(taxLabel(axis)).replace(/ axis$/i, ''))}.`);
        break;
      }
      case 'validateAtleastOneDimensionalMemberIsYes': {
        const [el, axis] = a;
        const fs = all(el, 'CY').filter((f) => rowOf(f.dims, axis));
        if (fs.length && !fs.some((f) => truthy(f.value))) push(code, `${lbl(el)}: Yes is required for at least one product or service.`, el);
        break;
      }
      case 'mandateCostAccountingPolicyAbstract': {
        const items = ((pack().PRES['100310'] ?? []) as unknown as [string, ...unknown[]][]).map((x) => x[0]).filter((el) => !/Abstract$/.test(el));
        const missing = items.filter((el) => !simple(el, 'CY'));
        if (missing.length) push('100310', `Cost accounting policy: every item is required — ${missing.length} still empty (${missing.slice(0, 3).map((el) => lc1(lbl(el))).join('; ')}${missing.length > 3 ? '; …' : ''}).`);
        break;
      }
      case 'validateMandatoryForCETAInCaseOfProduct':
        for (const n of rows(PRODUCT_AXIS)) if (sectorMatches(n, 'Manufactured product')) {
          const covered = truthy(at('WhetherManufacturedProductOrServiceCoveredUnderCostAudit', 'CY', productRowDims(n))?.value);
          if (covered) require('100320', a[0], 'CY', productRowDims(n), ' for a manufactured product');
        }
        break;
      case 'validateMandatoryForSubHeadingOfCETAInCaseOfProduct':
        for (const f of all(a[1], 'CY')) if (!at(a[0], 'CY', f.dims)) push(code, `${where(f.dims)}${lbl(a[0])} is required when ${lc1(lbl(a[1]))} is given.`, a[0], a[0]);
        break;
      case 'checkIfValueEntered':
        for (const f of all(a[0])) if (String(f.value ?? '').trim()) { push(code, `${where(f.dims)}${lbl(a[0])} must be left blank (MCA's tool doesn't accept a value).`, a[0]); break; }
        break;
      case 'validateNumberOfDigits':
        for (const f of all(a[0])) if (String(f.value ?? '').trim() && !new RegExp(`^\\d{${a[1]}}$`).test(String(f.value).trim())) push(code, `${where(f.dims)}${lbl(a[0])} must be ${a[1]} digits.`, a[0]);
        break;
      case 'validateMaxNumberOfDigits':
        for (const f of all(a[0])) if (String(f.value ?? '').trim() && !new RegExp(`^\\d{1,${a[1]}}$`).test(String(f.value).trim())) push(code, `${where(f.dims)}${lbl(a[0])} must be at most ${a[1]} digits.`, a[0]);
        break;
      case 'checkIfValidSRN':
        for (const f of all(a[0])) if (!/^[A-Z]\d{8}$/.test(String(f.value ?? '').trim())) push(code, `${where(f.dims)}${lbl(a[0])} “${f.value}” is not a valid SRN — one capital letter and 8 digits (e.g. A12345678).`, a[0]);
        break;
      case 'checkIfValidPAN':
        for (const f of all(a[0])) if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(String(f.value ?? '').trim())) push(code, `${where(f.dims)}${lbl(a[0])} “${f.value}” is not a valid PAN.`, a[0]);
        break;
      case 'validateDifferentValueItem': {
        if (a.length === 2) {
          const vals = all(a[1]).map((f) => String(f.value).trim()).filter(Boolean);
          const dup = vals.find((v, i) => vals.indexOf(v) !== i);
          if (dup) push(code, `${lbl(a[1])} “${dup}” is entered for more than one row; each must be different.`, a[1]);
        } else {
          const own = String(simple(a[2], 'CY')?.value ?? '').trim();
          for (const f of all(a[1])) if (own && String(f.value).trim() === own) push(code, `${where(f.dims)}${lbl(a[1])} can't be the company's own CIN.`, a[1]);
        }
        break;
      }
      case 'validateInCaseCountryIndia': {
        const [, country, cin, pan] = a;
        for (const f of all(country, 'CY')) {
          if (!/^india$/i.test(String(f.value).trim())) continue;
          if (!at(cin, 'CY', f.dims) && !at(pan, 'CY', f.dims)) push(code, `${where(f.dims)}${lbl(cin)} or ${lc1(lbl(pan))} is required for a related party in India.`, cin);
        }
        break;
      }
      case 'blockElementAgainstMembers': {
        const [el, axis, ...members] = a;
        for (const f of all(el)) if (f.dims?.some((d) => d.axis === axis && members.includes(d.member ?? '')) && (num(f.value) ?? 1) !== 0) push(code, `${lbl(el)} can't be given under ${clean(taxLabel(f.dims.find((d) => d.axis === axis)!.member!))}.`, el);
        break;
      }
      case 'isDateGreaterThanEqualForDiffAxis': {
        const [, x, y] = a;
        const t = simple(y, 'CY');
        if (!t) break;
        for (const f of all(x, 'CY')) if (String(f.value) < String(t.value)) push(code, `${where(f.dims)}${lbl(x)} (${fmtDate(String(f.value))}) can't be before the ${lc1(lbl(y))} (${fmtDate(String(t.value))}).`, x);
        break;
      }
      case 'validateDateOfEndOfReportingPeriod': {
        const [x, y] = a;
        const fx = simple(x, 'CY'), fy = simple(y, 'CY');
        if (fx && fy && String(fx.value) < String(fy.value)) push(code, `${lbl(x)} (${fmtDate(String(fx.value))}) can't be before the ${lc1(lbl(y))} (${fmtDate(String(fy.value))}).`, x);
        break;
      }
      case 'validateDateDifferenceForSpecificCase': {
        const [end, start] = a;
        const e = simple(end, 'CY'), s = simple(start, 'CY');
        if (e && s && String(e.value) > addMonths(String(s.value), 18)) push(code, `${lbl(start)} to ${lc1(lbl(end))} can't be more than 18 months.`, end);
        break;
      }
      case 'validateDateDifferenceEqualToPeriod2015': {
        const [start, end, dur] = a;
        const s = simple(start, 'CY'), e = simple(end, 'CY'), d = simple(dur, 'CY');
        if (s && e && d && num(d.value) !== monthsBetween(String(s.value), String(e.value))) push(code, `${lbl(dur)} should be ${monthsBetween(String(s.value), String(e.value))} (from the start and end dates), not ${d.value}.`, dur);
        break;
      }
      case 'shouldBeLessThanOneDay': {
        const [x, y] = a;
        const fx = simple(x, 'CY'), fy = simple(y, 'CY');
        if (fx && fy && String(fx.value) !== addDays(String(fy.value), -1)) push(code, `${lbl(x)} should be the day before the ${lc1(lbl(y))}.`, x);
        break;
      }
      case 'dateShouldBeOnOrAfterPeriod': {
        const f = simple(a[0], 'CY');
        if (f && String(f.value) < a[1]) push(code, `Costing Taxonomy 2019 is for years starting on or after ${fmtDate(a[1])}.`, a[0]);
        break;
      }
      case 'shouldBeINR': {
        const f = simple(a[0], 'CY');
        if (f && String(f.value).trim().toUpperCase() !== 'INR') push(code, `${lbl(a[0])} should be INR.`, a[0]);
        break;
      }
      case 'validateCINofFCRN':
      case 'validateCinOfCompany': {
        const f = simple('CorporateIdentityNumberOrForeignCompanyRegistrationNumber', 'CY');
        if (f && !/^([LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}|F\d{5})$/.test(String(f.value).trim())) push('100200', `The CIN / FCRN “${f.value}” is not valid.`, f.concept);
        break;
      }
      case 'validateNumberOfCostAuditorsForReportingPeriod': {
        const n = num(simple('NumberOfCostAuditorsForReportingPeriod', 'CY')?.value);
        const members = new Set(all('MembershipNumberOfMemberSigningReport', 'CY').map((f) => String(f.value).trim()).filter(Boolean));
        if (n !== null && members.size < n) push('100200', `Number of cost auditors is ${n}, but ${members.size} cost auditor${members.size === 1 ? ' is' : 's are'} given (counted by the signing member's membership number).`, 'NumberOfCostAuditorsForReportingPeriod');
        break;
      }
      default:
        break;
    }
  }
  // Amounts and counts MCA's tool says can't be negative.
  for (const el of TOOL_NON_NEGATIVE) for (const f of all(el)) if ((num(f.value) ?? 0) < 0) {
    const code = f.section.match(/^\[(\w+)\]/)?.[1] ?? '100200';
    push(code, `${where(f.dims)}${lbl(el)}${yearWord(f.period as P)} can't be negative.`, el);
  }
  return issues;
}

/** Rule kinds in the tool's script that this file evaluates (the rest are listed in COVERED_ELSEWHERE). */
export const EVALUATED = new Set([
  'mandatoryCheckOnlyForCurrentYear2019', 'mandatoryCheckOnlyForCurrentYear', 'validateRequiredForCAR', 'validateMandatoryFor100370AND100400Roles', 'mandateInCaseYesIsSelectedForELR100360',
  'validateShareCapitalForIndianCompany', 'mandatoryLineItemBasedOnDate', 'mandatoryLineItemBasedOnDepTagValue', 'mandatoryIfParticularValueIsGivenForDependentTag', 'mandatoryIfCorrespondingItemIsEntered',
  'validateMandatoryForCorrespodingElementGTZ', 'shouldBeEqualToOtherElementsValue', 'shouldBeEqualToOtherElementsValueForProductOrService', 'shouldBeEqualToOtherNonTabElementValue',
  'ValidateSumOfAllDimensionalEqualToSimple', 'validateSumBasedOnDomainIDBigDecimal', 'mandateTableIfSumGTZ', 'validateTableMandatoryGTZForMember2015ManufacturedProduct', 'validateTableMandatoryGTZ',
  'validateTableMandatoryInCaseYES', 'mandatoryTableCheck', 'checkForChildMemberIfTablePresent', 'validateAtleastOneDimensionalMemberIsYes', 'mandateCostAccountingPolicyAbstract',
  'validateMandatoryForCETAInCaseOfProduct', 'validateMandatoryForSubHeadingOfCETAInCaseOfProduct', 'checkIfValueEntered', 'validateNumberOfDigits', 'validateMaxNumberOfDigits', 'checkIfValidSRN',
  'checkIfValidPAN', 'validateDifferentValueItem', 'validateInCaseCountryIndia', 'blockElementAgainstMembers', 'isDateGreaterThanEqualForDiffAxis', 'validateDateOfEndOfReportingPeriod',
  'validateDateDifferenceForSpecificCase', 'validateDateDifferenceEqualToPeriod2015', 'shouldBeLessThanOneDay', 'dateShouldBeOnOrAfterPeriod', 'shouldBeINR', 'validateCINofFCRN', 'validateCinOfCompany',
  'validateNumberOfCostAuditorsForReportingPeriod',
]);

const NUMERIC_TYPES = new Set(['monetary', 'shares', 'perShare', 'decimal', 'percent', 'pure', 'integer', 'nonNegativeInteger']);
/**
 * MCA's tool checks a table's mandatory line items in every period a row has: a row with previous-year amounts needs
 * its text items (names, descriptions) in the previous year too. Statutra keeps text for the current year only, so
 * those are repeated into the previous year when written (derived facts).
 */
export function costPeriodCopies(facts: Fact[]): Fact[] {
  const out: Fact[] = [];
  const has = new Set(facts.map((f) => `${f.concept}|${f.period}|${dimKey(f.dims)}`));
  const pyRows = new Set(facts.filter((f) => f.period === 'PY' && f.dims?.length).map((f) => `${f.section}|${dimKey(f.dims)}`));
  const roles = pack().ROLES as Record<string, { elr?: string }>;
  for (const f of facts) {
    if (f.period !== 'CY' || !f.dims?.length || !pyRows.has(`${f.section}|${dimKey(f.dims)}`)) continue;
    const code = f.section.match(/^\[(\w+)\]/)?.[1] ?? '';
    const mli = TOOL_MLI[roles[code]?.elr ?? ''] ?? {};
    const c = concept(f.concept);
    if (!c || NUMERIC_TYPES.has(c.type) || !Object.values(mli).some((items) => items.includes(f.concept))) continue;
    const k = `${f.concept}|PY|${dimKey(f.dims)}`;
    if (has.has(k)) continue;
    has.add(k);
    out.push({ ...f, period: 'PY', derived: true });
  }
  return out;
}

/**
 * Company totals MCA requires that are the sum of the product / service rows (e.g. net operational revenue): when only
 * the rows are given, the total is worked out (derived facts), as the tool expects it with the break-up.
 */
export function costDerivedTotals(facts: Fact[]): Fact[] {
  const out: Fact[] = [];
  for (const r of TOOL_RULES) {
    if (r.fn !== 'ValidateSumOfAllDimensionalEqualToSimple') continue;
    const [dimEl, el] = r.args;
    for (const p of ['CY', 'PY'] as const) {
      if (facts.some((f) => f.concept === el && f.period === p && !f.dims?.length) || out.some((f) => f.concept === el && f.period === p)) continue;
      const parts = facts.filter((f) => f.concept === dimEl && f.period === p && f.dims?.length && !f.derived);
      if (!parts.length) continue;
      const total = parts.reduce((z, f) => z + (num(f.value) ?? 0), 0);
      const section = parts[0].section;
      out.push({ section, concept: el, period: p, value: Math.round(total * 100) / 100, derived: true });
    }
  }
  return out;
}
