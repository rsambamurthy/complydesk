/**
 * Notes → XBRL facts — pure. Takes the note values (stored keys, with defaults from the records underneath), the facts
 * already built from the statements (aoc4.ts), and produces the note facts with what MCA's validator derives or demands:
 * layers (carrying = gross − accumulated), calculation parents, parent members of an axis (generic rule 3), zero for
 * mandatory amounts left blank, and the checks — required notes and line items, totals that must agree with the balance
 * sheet, previous-year figures, non-negative amounts, countries, numbered rows in order. Tested in tests/xbrlNotes.test.ts.
 */
import { costDerivedTotals } from './costToolRules.js';
import { isConsolidated, pack, perPack } from './pack.js';
import { checkCalculations, concept, dimSig, type Fact, type Issue, type Period } from './instance.js';
import { notes, parseKey, type Note, type NoteCtx, type Status, type TablePart } from './notes.js';
import { TABLE_RULES } from './aoc4.toolrules.generated.js';
import { calcKey, checkDims, cube, hasPlainHome, childrenOf, cubesOf, elrOf, conditionalIn, isCountry, mandatoryIn, members, mustBeNonNegative, parentExempt, type Dim } from './taxonomy.js';

const NUMERIC = new Set(['monetary', 'shares', 'perShare', 'decimal', 'percent', 'pure', 'integer']);

export interface NotesIn {
  values: Record<string, string>; base: Fact[]; firstYear: boolean; opc: boolean; small: boolean;
  /** The company's second financial year (Ind AS rule 16 doesn't ask it for an opening balance sheet). */
  secondYear?: boolean;
}
/** Ind AS: the company adopted Ind AS for the first time this year (answer in [610900]). */
export const adoptsIndAsFirstTime = (values: Record<string, string>) => pack().id === 'indas2017' && /^(true|yes)$/i.test(values['WhetherCompanyHasAdoptedIndAsFirstTime@CY'] ?? '');
const isTransitionItem = (note: Note, el: string) => note.parts.some((p) => p.kind === 'fields' && p.items.some((i) => i.el === el && i.transition));
export interface NoteStatus { key: string; title: string; status: Status; facts: number; why?: string }

/** The context a note's status is decided on: current-year statement figures and answers already given. */
export function noteCtx(values: Record<string, string>, base: Fact[], d: { firstYear: boolean; opc: boolean; small: boolean }): NoteCtx {
  const fig = (el: string) => { const f = base.find((x) => x.concept === el && x.period === 'CY' && !x.dims?.length); return typeof f?.value === 'number' ? f.value : null; };
  const answer = (el: string) => values[`${el}@CY`] ?? (base.find((x) => x.concept === el && x.period === 'CY' && !x.dims?.length)?.value?.toString() ?? null);
  const answers = (el: string) => Object.entries(values).filter(([k, v]) => v !== '' && (k.startsWith(`${el}@CY|`) || k === `${el}@CY`)).map(([, v]) => v);
  return { fig, answer, answers, ...d };
}

function coerce(el: string, raw: string): Fact['value'] | null {
  const c = concept(el);
  if (!c) return null;
  if (NUMERIC.has(c.type)) { const n = Number(raw.replace(/,/g, '')); return Number.isFinite(n) ? n : null; }
  if (c.type === 'boolean') return /^(true|yes)$/i.test(raw);
  return raw;
}
const titleOf = (n: Note) => `[${n.role}] ${n.title}`;

export function buildNoteFacts(input: NotesIn): { facts: Fact[]; issues: Issue[]; statuses: NoteStatus[] } {
  const { values, base } = input;
  const ctx = noteCtx(values, base, input);
  const issues: Issue[] = [];
  const out: Fact[] = [];
  const has = new Map<string, Fact>();                      // el@P|dims → fact (base and notes)
  const keyOf = (el: string, p: Period, dims?: Dim[]) => `${el}@${p}|${dimSig(dims)}`;
  for (const f of base) has.set(keyOf(f.concept, f.period, f.dims), f);
  const add = (f: Fact) => { const k = keyOf(f.concept, f.period, f.dims); if (has.has(k)) return false; has.set(k, f); out.push(f); return true; };
  const num = (el: string, p: Period, dims?: Dim[]) => { const v = has.get(keyOf(el, p, dims))?.value; return typeof v === 'number' ? v : null; };
  const years: Period[] = input.firstYear ? ['CY'] : ['PY', 'CY'];
  const firstTime = adoptsIndAsFirstTime(values);
  // The opening balance sheet is being given (first-time adopter, past its second year, with opening figures entered).
  const openingGiven = (note: Note) => firstTime && !input.firstYear && !input.secondYear && out.some((f) => f.period === 'PY0' && f.section === titleOf(note) && !f.dims?.length);

  const statuses: NoteStatus[] = [];
  const gateNo = pack().id === 'indas2017';
  for (const note of notes()) {
    const status = note.status(ctx);
    const section = titleOf(note);
    const before = out.length;
    if (status === 'na') { statuses.push({ key: note.key, title: note.title, status, facts: 0, why: note.why }); continue; }

    // 1. Values typed (or defaulted from the records) for this note.
    for (const [k, raw] of Object.entries(values)) {
      const f = parseKey(k);
      if (!f || !inNote(note, f.el, f.dims)) continue;
      if (input.firstYear && f.p !== 'CY') continue;
      if (f.p === 'PY0' && !firstTime && isTransitionItem(note, f.el)) continue;   // opening balance sheet: first-time adopters only
      const v = coerce(f.el, raw);
      if (v === null) { issues.push({ level: 'fix', section, concept: f.el, text: `${f.el}: “${raw}” is not a valid value` }); continue; }
      add({ section, concept: f.el, period: f.p, value: v, dims: f.dims.length ? f.dims : undefined });
    }

    // 2. Derived amounts: layers, calculation parents within each row, parent members along each axis.
    for (const part of note.parts) if (part.kind === 'table') derive(part, section, out, has, add, keyOf, num);
    deriveCalc(note, section, out, add, num);

    // 3. Mandatory amounts reported as 0 when blank (required notes only); other mandatory items must be given.
    if (status === 'required') {
      const zero: string[] = []; const no: string[] = [];
      for (const el of new Set([...mandatoryIn(note.role), ...(note.mandatory ?? [])])) {
        const c = concept(el);
        if (!c || c.abstract || (cubesOf(el).length && !hasPlainHome(el)) || !inNote(note, el, [])) continue;
        // MCA's tool v5.1 asks for the previous year of every mandatory amount and yes/no answer outside the
        // current-year-only roles (e.g. "Whether company is subsidiary company" for both years); text: current year.
        const both = NUMERIC.has(c.type) || c.type === 'boolean';
        const periods: Period[] = both && !isCyOnly(note.role) ? [...years, ...(NUMERIC.has(c.type) && openingGiven(note) && isTransitionItem(note, el) ? ['PY0' as Period] : [])] : ['CY'];
        for (const p of periods) {
          if (has.has(keyOf(el, p))) continue;
          if (NUMERIC.has(c.type)) {
            // A total left blank whose parts are reported (in any role) is their sum, not 0.
            const parts = calcSum(el, p, num);
            if (parts !== null) add({ section, concept: el, period: p, value: parts, derived: true });
            else { add({ section, concept: el, period: p, value: 0, derived: true }); zero.push(el); }
          }
          // Ind AS asks "Whether there are any …" for every note: unanswered is reported as No, and flagged.
          else if (gateNo && c.type === 'boolean' && el.startsWith('Whether')) { add({ section, concept: el, period: p, value: false, derived: true }); if (p === 'CY') no.push(el); }
          else if (p === 'CY') issues.push({ level: 'fix', section, concept: el, text: `${labelOf(note, el)} is required.` });
          else if (has.has(keyOf(el, 'CY'))) issues.push({ level: 'fix', section, concept: el, text: `${labelOf(note, el)} (previous year) is required.` });
        }
      }
      if (no.length) issues.push({ level: 'look', section, text: `${no.length === 1 ? `“${labelOf(note, no[0])}”` : `${no.length} yes/no questions`} not answered — reported as No.` });
      if (zero.length) issues.push({ level: 'look', section, text: `${new Set(zero).size} mandatory amount${new Set(zero).size === 1 ? '' : 's'} left blank reported as 0.` });
    }

    // 3b. Mandatory when the note's yes/no question is answered Yes (MCA's conditional rules).
    for (const [el, gate] of conditionalIn(note.role)) {
      if (has.get(keyOf(gate, 'CY'))?.value !== true) continue;
      const c = concept(el);
      if (!c || c.abstract || !inNote(note, el, [])) continue;
      const given = cubesOf(el).length ? out.some((f) => f.concept === el && f.period === 'CY') : has.has(keyOf(el, 'CY')) || has.has(keyOf(el, 'PY'));
      if (!given) issues.push({ level: 'fix', section, concept: el, text: `${labelOf(note, el)} is required because “${labelOf(note, gate)}” is Yes.` });
    }

    // 4. Table rules: required line items for every row used (rule 2), numbered rows in order (rule 4).
    for (const part of note.parts) if (part.kind === 'table') tableRules(part, section, out, has, keyOf, issues);
    // Required amounts reported as 0 on the rows roll up to the rows' totals too (MCA's tool asks for them on every row).
    for (const part of note.parts) if (part.kind === 'table') derive(part, section, out, has, add, keyOf, num);
    // CRA-4: count only facts given (typed, read, or from the records) — a cost audit report section with nothing
    // entered stays "to do" though its blanks are reported as 0. AOC-4: a nil note (all 0) counts as done.
    const mine = out.slice(before);
    statuses.push({ key: note.key, title: note.title, status, facts: pack().id === 'cost2019' ? mine.filter((f) => !f.derived).length : mine.length, why: note.why });
    if (status === 'required') for (const need of note.needs ?? []) {
      if (need.when && !need.when(ctx)) continue;
      const part = note.parts.find((p) => p.kind === 'table' && p.table === need.table) as TablePart | undefined;
      const axes = new Set(part?.axes.map((a) => a.axis) ?? []);
      const rows = out.some((f) => !f.derived && part?.items.some((i) => i.el === f.concept) && f.dims?.some((d) => axes.has(d.axis)));
      if (!rows) issues.push({ level: 'fix', section, text: `${note.title}: add ${need.label}.` });
    }
  }

  // 4b. Ind AS business rule 16: a first-time adopter gives the balance sheet at the date of transition (start of last
  // year) for every figure it gives this year or last year — not in the company's first or second financial year.
  if (firstTime) {
    const bs = notes().find((n) => n.key === '110000');
    if (bs && !input.firstYear && !input.secondYear) {
      const sec = titleOf(bs);
      // A balance sheet line reported as 0 (a mandatory line left blank) is 0 at the date of transition too (MCA's tool
      // asks for the opening figure of every line given this year).
      for (const f of [...out]) if (!f.dims?.length && f.period === 'CY' && f.derived && f.value === 0 && concept(f.concept)?.periodType === 'i' && inNote(bs, f.concept, []) && !has.has(keyOf(f.concept, 'PY0'))) add({ ...f, period: 'PY0' });
      const given = new Set(out.filter((f) => f.section === sec && !f.dims?.length && (f.period === 'CY' || f.period === 'PY') && concept(f.concept)?.periodType === 'i' && concept(f.concept)?.type === 'monetary' && (isTransitionItem(bs, f.concept) || !f.derived)).map((f) => f.concept));
      const missing = [...given].filter((el) => !has.has(keyOf(el, 'PY0')));
      if (missing.length) issues.push({ level: 'fix', section: sec, text: `First-time Ind AS adoption: the opening balance sheet (start of last year) needs ${missing.length === 1 ? labelOf(bs, missing[0]) : `${missing.length} figures, e.g. ${missing.slice(0, 3).map((el) => labelOf(bs, el)).join(', ')}`} (rule 16).` });
    }
    const fta = notes().find((n) => n.key === '610900');
    if (fta && !has.has(keyOf('EquityAsPerIndianGaap', 'CY')) && !has.has(keyOf('EquityAsPerIndianGaap', 'PY')))
      issues.push({ level: 'fix', section: titleOf(fta), concept: 'EquityAsPerIndianGaap', text: 'First-time Ind AS adoption: equity as per Indian GAAP is required (reconciliation to Ind AS equity).' });
    // MCA's tool: the reconciliations (equity, comprehensive income, profit) as per Indian GAAP → adjustments → as per
    // Ind AS are required for the current year when the company adopts Ind AS for the first time; a figure given for
    // the previous year needs the current year too.
    const recon = ['EquityAsPerIndianGaap', 'IndAsAdjustmentForEquity', 'EquityAsPerIndAs', 'ComprehensiveIncomeAsPerIndianGaap', 'IndAsAdjustmentForComprehensiveIncome', 'ComprehensiveIncomeAsPerIndAs', 'ProfitLossForThePeriodAsPerIndianGaap', 'IndAsAdjustmentForProfitLossForThePeriod', 'ProfitLossForThePeriodAsPerIndAs'];
    if (fta) {
      const missing = recon.filter((el) => concept(el) && !has.has(keyOf(el, 'CY')));
      if (missing.length && !(missing.length === recon.length && !has.has(keyOf('EquityAsPerIndianGaap', 'PY'))))
        issues.push({ level: 'fix', section: titleOf(fta), text: `First-time Ind AS adoption (current year): ${missing.map((el) => labelOf(fta, el)).join(', ')} ${missing.length === 1 ? 'is' : 'are'} required.` });
      else if (missing.length === recon.length) issues.push({ level: 'fix', section: titleOf(fta), text: 'First-time Ind AS adoption: give the reconciliations of equity, comprehensive income and profit (as per Indian GAAP, Ind AS adjustments, as per Ind AS) for the current year.' });
    }
  }

  // 5. Totals that must agree with the statements.
  // Ind AS (MCA's tool): income tax on continuing operations whenever tax expense isn't zero — the whole tax expense
  // when nothing is discontinued; the statement of Ind AS compliance for both years (the same statement).
  if (pack().id === 'indas2017') for (const p of years) {
    const tax = num('TaxExpense', p);
    const sec = notes().find((n) => n.parts.some((pt) => pt.items.some((i) => i.el === 'IncomeTaxExpenseContinuingOperations')));
    if (tax !== null && tax !== 0 && num('IncomeTaxExpenseContinuingOperations', p) === null && sec && num('IncomeTaxExpenseDiscontinuedOperations', p) === null)
      add({ section: titleOf(sec), concept: 'IncomeTaxExpenseContinuingOperations', period: p, value: tax, derived: true });
    const st = has.get(keyOf('StatementOfIndAsComplianceExplanatory', 'CY'));
    if (p === 'PY' && st && !has.has(keyOf('StatementOfIndAsComplianceExplanatory', 'PY'))) add({ ...st, period: 'PY', derived: true });
  }

  // A last pass of totals: parts that came from a later note (e.g. equity share capital at the opening date, from the
  // share capital note) give earlier notes' totals for that date too.
  // Not a first-time adopter: no opening balance sheet, so no totals at the opening date there.
  for (const note of notes()) if (statuses.find((x) => x.key === note.key)?.status !== 'na')
    deriveCalc(note, titleOf(note), out, (f) => (f.period === 'PY0' && !firstTime && isTransitionItem(note, f.concept) ? false : add(f)), num);
  // First-time adopter: a balance sheet line worked out as 0 is 0 at the date of transition too.
  const bsNote = notes().find((n) => n.key === '110000');
  if (firstTime && bsNote && !input.firstYear && !input.secondYear)
    for (const f of [...out]) if (!f.dims?.length && f.period === 'CY' && f.value === 0 && concept(f.concept)?.periodType === 'i' && inNote(bsNote, f.concept, []) && !has.has(keyOf(f.concept, 'PY0'))) add({ ...f, period: 'PY0', derived: true });

  // Until the statements are read every balance-sheet figure is a nil placeholder: nothing to agree with yet.
  const statementsRead = input.base.some((f) => !f.dims?.length && typeof f.value === 'number' && f.value !== 0 && concept(f.concept)?.type === 'monetary');
  if (statementsRead) for (const note of notes()) for (const tie of note.ties ?? []) {
    if (statuses.find((s) => s.key === note.key)?.status === 'na') continue;
    for (const p of years) {
      const target = num(tie.equals, p);
      const total = tieTotal(tie, p, has, keyOf);
      if (target === null) continue;   // no statement figure yet: the statements' own checks say so
      if (Math.abs((total ?? 0) - (target ?? 0)) > 1) issues.push({ level: 'fix', section: titleOf(note), concept: tie.el, text: `${tie.label}: ${fmt(total ?? 0)} in the note vs ${fmt(target ?? 0)} (${p === 'CY' ? 'current' : 'previous'} year).` });
    }
  }

  // 6. Calculation consistency within every row, previous year for amounts, signs, countries.
  const noteRoles = [...new Set(notes().map((n) => elrRole(n.role)).filter(Boolean))] as string[];
  if (pack().id === 'cost2019') {
    for (const f of costDerivedTotals(out)) add(f);
    // Costing Taxonomy: the same items sit in the product and the service statements, so each role's calculations
    // apply to that section's facts only; and, as MCA's tool does, a total left out of a product row isn't flagged.
    for (const r of noteRoles) {
      const sec = sectionForElr(r);
      issues.push(...checkCalculations(out.filter((f) => f.section === sec || !f.dims?.length), [r], 1, ['CY', 'PY'], { dims: true, section: () => sec })
        .filter((i) => !i.text.includes('needs at least one') && !(i.text.includes('is missing but its parts') && i.text.includes(' for '))));
    }
  } else {
    // AOC-4 (as MCA's tool v5.1 does): the notes' calculations take the statement figures too — a statement line whose
    // note gives a break-up must agree with it, and a non-zero line needs at least one of its parts (statement lines
    // only; a dimensional row without parts isn't flagged).
    const notesAndStatements = [...base.filter((f) => !has.has(keyOf(f.concept, f.period, f.dims)) || has.get(keyOf(f.concept, f.period, f.dims)) === f), ...out];
    issues.push(...checkCalculations(notesAndStatements, noteRoles, 1, firstTime ? ['CY', 'PY', 'PY0'] : ['CY', 'PY'], { dims: true, section: (r) => sectionForElr(r) }));
  }
  // MCA's tool: a movement in a table (dividend, issue of shares …) entered for the current year needs the previous
  // year too — reported as 0 when there was none, and flagged so the CS checks it.
  if (pack().id !== 'cost2019' && !input.firstYear) {
    const filled = new Set<string>();
    for (const f of [...out]) {
      const c = concept(f.concept);
      if (f.period !== 'CY' || typeof f.value !== 'number' || (!f.dims?.length && !f.derived) || f.dims?.some((d) => d.typed) || c?.type !== 'monetary' || c.periodType !== 'd') continue;
      const note = notes().find((n) => titleOf(n) === f.section);
      if (!note || isCyOnly(note.role) || has.has(keyOf(f.concept, 'PY', f.dims))) continue;
      add({ ...f, period: 'PY', value: 0, derived: true }); filled.add(labelOf(note, f.concept));
    }
    if (filled.size) issues.push({ level: 'look', section: 'Notes', text: `Previous year reported as 0 for ${[...filled].slice(0, 4).join(', ')}${filled.size > 4 ? '…' : ''} (entered for the current year only).` });
  }

  // MCA's tool (parent-child rule for every axis): an amount reported in a table at an axis's total needs at least one
  // of the members under it — e.g. tangible assets by sub-class (owned / leased), receivables by security.
  if (pack().id !== 'cost2019') {
    const seen = new Set<string>();
    for (const note of notes()) for (const part of note.parts) {
      if (part.kind !== 'table') continue;
      const amounts = new Set(part.items.filter((i) => NUMERIC.has(i.type) && i.type !== 'perShare' && i.type !== 'percent').map((i) => i.el));
      for (const f of out) {
        if (!amounts.has(f.concept) || typeof f.value !== 'number' || f.value === 0 || (f.period !== 'CY' && f.period !== 'PY') || !f.dims?.some((d) => part.axes.some((a) => a.axis === d.axis))) continue;
        for (const ax of part.axes) {
          if (ax.typed || f.dims.some((d) => d.axis === ax.axis)) continue;
          const def = AXIS_DEFAULT(ax.axis);
          // (MCA's exemption from adding up doesn't remove the need for a member: the tool asks for one anyway.)
          if (!def) continue;
          const kids = childrenOf(part.table, ax.axis, def);
          if (!kids.length || kids.some((m) => has.has(keyOf(f.concept, f.period, [...f.dims!, { axis: ax.axis, member: m }])))) continue;
          const k = `${f.concept}|${f.period}|${ax.axis}`;
          if (seen.has(k)) continue; seen.add(k);
          issues.push({ level: 'fix', section: f.section, concept: f.concept, text: `${labelOf(note, f.concept)} (${f.period === 'CY' ? 'current' : f.period === 'PY' ? 'previous' : 'opening'} year): give the break-up by ${axisLabel(ax.axis)} (e.g. ${kids.slice(0, 3).map((m) => memberLabel(m)).join(', ')}).` });
        }
      }
    }
  }

  // MCA's tool: tables that must be given — for each date a statement line is > 0 / ≠ 0, when a question is answered
  // Yes, or for the current year (rules generated from the tool: aoc4.toolrules.generated.ts).
  issues.push(...toolTableChecks([...base, ...out], years, num, keyOf, has));

  // MCA's tool: a consolidated document gives its subsidiaries (C&I: details of subsidiaries table).
  if (isConsolidated() && pack().id === 'ci2016' && !out.some((f) => f.concept === 'NameOfSubsidiaryConsolidated'))
    issues.push({ level: 'fix', section: 'Notes', concept: 'NameOfSubsidiaryConsolidated', text: 'Consolidated financial statements: give the subsidiaries consolidated (name, country, ownership and voting power).' });
  // … and, when consolidated statements apply, every entity in them (parent, subsidiaries …: net assets and profit share).
  if (isConsolidated() && pack().id === 'ci2016' && has.get(keyOf('WhetherConsolidatedFinancialStatementsIsApplicableOnCompany', 'CY'))?.value === true && !out.some((f) => f.concept === 'NameOfEntityConsolidated'))
    issues.push({ level: 'fix', section: 'Notes', concept: 'NameOfEntityConsolidated', text: 'Consolidated financial statements: give the entities consolidated — the parent and each subsidiary, with net assets and share in profit (as in Form AOC-1).' });
  // MCA's tool: "Yes" to shareholders holding more than 5% needs the shareholders for that year.
  for (const p of years) {
    const yes = has.get(keyOf('WhetherThereAreAnyShareholdersHoldingMoreThanFivePerCentSharesInCompany', p))?.value === true;
    if (yes && !out.some((f) => f.concept === 'NumberOfSharesHeldInCompany' && f.period === p))
      issues.push({ level: 'fix', section: 'Notes', concept: 'NumberOfSharesHeldInCompany', text: `Shareholders holding more than 5% (${p === 'CY' ? 'current' : 'previous'} year): answered Yes, so give the shareholders and their holdings for that year.` });
  }
  // MCA's tool: a shareholder (more than 5%) resident in India needs a CIN or a PAN.
  for (const f of out) {
    if (f.concept !== 'CountryOfIncorporationOrResidenceOfShareholder' || String(f.value).toUpperCase() !== 'INDIA') continue;
    const ids = ['CINOfShareholder', 'PANOfShareholder', 'PermanentAccountNumberOfShareholder'];
    if (ids.some((el) => has.get(keyOf(el, f.period, f.dims))?.value)) continue;
    const name = has.get(keyOf('NameOfShareholder', f.period, f.dims))?.value ?? 'A shareholder';
    issues.push({ level: 'fix', section: f.section, concept: 'PANOfShareholder', text: `${name}: PAN (or CIN, for a company) is needed — the shareholder is in India.` });
  }
  if (!input.firstYear) for (const f of out) {
    const c = concept(f.concept);
    if (c?.type !== 'monetary' || f.dims?.length || f.period !== 'CY' || f.section.includes('[201900]') || cubesOf(f.concept).length) continue;
    if (!has.has(keyOf(f.concept, 'PY'))) issues.push({ level: 'fix', section: f.section, concept: f.concept, text: `${f.concept}: previous-year figure is needed too (rule 6).` });
  }
  for (const f of out) {
    if (typeof f.value === 'number' && f.value < 0 && mustBeNonNegative(f.concept)) issues.push({ level: 'fix', section: f.section, concept: f.concept, text: `${f.concept} must not be negative.` });
    if (/^CountryOfIncorporationOrResidence/.test(f.concept) && typeof f.value === 'string' && !isCountry(f.value)) issues.push({ level: 'fix', section: f.section, concept: f.concept, text: `“${f.value}” is not a country name MCA accepts (e.g. INDIA).` });
  }
  return { facts: out.filter((f) => !checkDims(f.concept, f.dims ?? [])), issues: dedupe(issues), statuses };
}

const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const isCyOnly = (role: string) => pack().cyOnly.includes(role);

/** MCA's "Item(s) for … table should be present" rules, on the facts about to be written. */
function toolTableChecks(facts: Fact[], years: Period[], num: Num, keyOf: KeyOf, has: Has): Issue[] {
  const out: Issue[] = [];
  const rules = TABLE_RULES[pack().id] ?? [];
  const tableName = (t: string) => t.replace(/Table$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  for (const r of rules) {
    if (r.standalone && isConsolidated()) continue;
    const c = cube(r.table);
    // Only tables of this document (the consolidated statements' tables aren't in a standalone one, and so on).
    const home = notes().find((n) => n.parts.some((pt) => pt.kind === 'table' && pt.table === r.table));
    if (!c || !home) continue;
    const items = new Set(c.items);
    const given = (p: Period) => facts.some((f) => f.period === p && items.has(f.concept) && (!c.axes.length || f.dims?.some((d) => c.axes.some((a) => a.axis === d.axis))));
    const periods: Period[] = r.when === 'current' || r.currentOnly ? ['CY'] : years;
    for (const p of periods) {
      let why = '';
      if (r.when === 'value') {
        const hit = (r.items ?? []).find((el) => { const v = num(el, p); return v !== null && (r.op === 'gz' ? v > 0 : v !== 0); });
        if (!hit) continue;
        why = `${hit} is ${r.op === 'gz' ? 'more than' : 'not'} zero`;
      } else if (r.when === 'yes') {
        if (!(r.flags ?? []).length || !(r.flags ?? []).every((fl) => has.get(keyOf(fl, p))?.value === true)) continue;
        why = `the answer is Yes`;
      } else why = 'MCA asks for it every year';
        if (!given(p)) out.push({ level: 'fix', section: titleOf(home), concept: r.table, text: `Give the ${tableName(r.table)} table (${p === 'CY' ? 'current' : 'previous'} year): ${why}.` });
    }
  }
  return out;
}
const axisLabel = (axis: string) => (pack().LABELS[axis] ?? axis).replace(/ \[Axis\]$/, '').toLowerCase();
const memberLabel = (m: string) => (pack().LABELS[m] ?? m).replace(/ \[Member\]$/, '').toLowerCase();

/** Calculation arcs of every role, by parent and by child (cached per pack). */
const calcIndex = perPack((pk) => {
  const kids = new Map<string, [string, number][][]>();
  const parents = new Map<string, { parent: string; siblings: string[] }[]>();
  for (const arcs of Object.values(pk.CALC)) {
    const byParent = new Map<string, [string, number][]>();
    for (const [p, c, w] of arcs) byParent.set(p, [...(byParent.get(p) ?? []), [c, w]]);
    for (const [p, cs] of byParent) {
      kids.set(p, [...(kids.get(p) ?? []), cs]);
      for (const [c] of cs) parents.set(c, [...(parents.get(c) ?? []), { parent: p, siblings: cs.map(([x]) => x) }]);
    }
  }
  return { kids, parents };
});
/** The sum of `el`'s parts in the first role where any part is reported (statement level), or null. */
function calcSum(el: string, p: Period, num: Num): number | null {
  for (const cs of calcIndex().kids.get(el) ?? []) {
    const vals = cs.map(([c, w]) => { const v = num(c, p); return v === null ? null : v * w; }).filter((v): v is number => v !== null);
    if (vals.length && vals.some((v) => v !== 0)) return round(vals.reduce((a, b) => a + b, 0));
  }
  return null;
}
/** The calculation role checked with a note. C&I's balance sheet and P&L are checked with the statements (aoc4.ts). */
const elrRole = (role: string) => (pack().id === 'ci2016' && ['BalanceSheet', 'StatementOfProfitAndLoss'].includes(elrOf(role)) ? null : calcKey(role));
const sectionForElr = (calcRole: string) => { const n = notes().find((x) => elrRole(x.role) === calcRole); return n ? titleOf(n) : calcRole; };
function labelOf(note: Note, el: string) { for (const p of note.parts) { const i = p.items.find((x) => x.el === el); if (i) return i.label; } return el; }
function dedupe(list: Issue[]) { const seen = new Set<string>(); return list.filter((i) => { const k = `${i.level}|${i.text}`; if (seen.has(k)) return false; seen.add(k); return true; }); }

/** Is this element (with these dimensions) one of the note's own? */
function inNote(note: Note, el: string, dims: Dim[]): boolean {
  for (const p of note.parts) {
    if (!p.items.some((i) => i.el === el)) continue;
    if (p.kind === 'fields') { if (!dims.length) return true; continue; }
    const axes = new Set([...p.axes.map((a) => a.axis), ...(p.layers ? [p.layers.axis] : [])]);
    if (dims.every((d) => axes.has(d.axis))) return true;
  }
  return false;
}

type Has = Map<string, Fact>;
type KeyOf = (el: string, p: Period, dims?: Dim[]) => string;
type Num = (el: string, p: Period, dims?: Dim[]) => number | null;

/** Layers, then parent members (sums of their children) for amounts, so every level MCA asks for is there. */
function derive(part: TablePart, section: string, out: Fact[], has: Has, add: (f: Fact) => boolean, keyOf: KeyOf, num: Num) {
  const amounts = new Set(part.items.filter((i) => NUMERIC.has(i.type) && i.type !== 'perShare' && i.type !== 'percent').map((i) => i.el));
  const rows = () => out.filter((f) => amounts.has(f.concept) && f.dims?.length && part.axes.some((a) => f.dims!.some((d) => d.axis === a.axis)));
  if (part.layers) {
    const L = part.layers;
    const seen = new Set<string>();
    for (const f of rows()) {
      const rest = f.dims!.filter((d) => d.axis !== L.axis);
      const k = `${f.concept}|${f.period}|${dimSig(rest)}`;
      if (seen.has(k)) continue; seen.add(k);
      let sum = 0; let any = false;
      for (const [m, w] of Object.entries(L.computed.weights)) { const v = num(f.concept, f.period, [...rest, { axis: L.axis, member: m }]); if (v !== null) { sum += w * v; any = true; } }
      // Depreciation / amortisation sits in the accumulated layer as a positive amount; in the carrying amount it reduces.
      if (any) add({ section, concept: f.concept, period: f.period, value: round(sum), dims: rest.length ? rest : undefined, derived: true });
    }
  }
  // Descriptions of a row ("description of other financial assets class …") go up to the row's parent members too:
  // MCA's tool asks for them wherever the class's amounts are totalled (the parent-child rule covers every item).
  const texts = new Set(part.items.filter((i) => /^Description/.test(i.el) && (i.type === 'string' || i.type === 'text')).map((i) => i.el));
  for (let pass = 0; pass < 6 && texts.size; pass++) {
    let added = 0;
    for (const ax of part.axes.filter((a) => !a.typed)) {
      const groups = new Map<string, { el: string; p: Period; dims: Dim[]; vals: string[] }>();
      for (const f of out) {
        if (!texts.has(f.concept) || typeof f.value !== 'string') continue;
        const d = f.dims?.find((x) => x.axis === ax.axis);
        const parent = d?.member ? memberParent(part.table, ax.axis, d.member) : null;
        if (!parent) continue;
        const rest = f.dims!.filter((x) => x.axis !== ax.axis);
        if (AXIS_DEFAULT(ax.axis) === parent && !rest.length) continue;    // never up to a context with no dimensions
        const dims = AXIS_DEFAULT(ax.axis) === parent ? rest : [...rest, { axis: ax.axis, member: parent }];
        const k = `${f.concept}|${f.period}|${dimSig(dims)}`;
        const g = groups.get(k) ?? { el: f.concept, p: f.period, dims, vals: [] };
        if (!g.vals.includes(f.value)) g.vals.push(f.value);
        groups.set(k, g);
      }
      for (const g of groups.values()) {
        if (has.has(keyOf(g.el, g.p, g.dims)) || checkDims(g.el, g.dims)) continue;
        if (add({ section, concept: g.el, period: g.p, value: g.vals.join('; '), dims: g.dims, derived: true })) added++;
      }
    }
    if (!added) break;
  }
  // Parent members along each explicit axis (generic rule 3), repeated until nothing new (tables with several axes).
  for (let pass = 0; pass < 6; pass++) {
    let added = 0;
    for (const ax of part.axes.filter((a) => !a.typed)) {
      const groups = new Map<string, { el: string; p: Period; rest: Dim[]; parent: string; kids: number[] }>();
      for (const f of out) {
        if (!amounts.has(f.concept) || typeof f.value !== 'number') continue;
        const d = f.dims?.find((x) => x.axis === ax.axis);
        if (!d?.member) continue;
        const parent = memberParent(part.table, ax.axis, d.member);
        if (!parent) continue;
        const rest = f.dims!.filter((x) => x.axis !== ax.axis);
        const k = `${f.concept}|${f.period}|${dimSig(rest)}|${parent}`;
        const g = groups.get(k) ?? { el: f.concept, p: f.period, rest, parent, kids: [] };
        g.kids.push(f.value); groups.set(k, g);
      }
      for (const g of groups.values()) {
        // A parent exempt from adding up (e.g. owned and leased assets) is still worked out when only one member under
        // it is given — then the total is unambiguous (MCA's tool asks for the class totals).
        if (parentExempt(part.table, ax.axis, g.parent) && g.kids.length !== 1) continue;
        const isDefault = AXIS_DEFAULT(ax.axis) === g.parent;
        const dims = isDefault ? g.rest : [...g.rest, { axis: ax.axis, member: g.parent }];
        if (has.has(keyOf(g.el, g.p, dims))) continue;
        // Only children directly under the parent count; deeper levels roll up first.
        const direct = childrenOf(part.table, ax.axis, g.parent).map((m) => num(g.el, g.p, [...g.rest, { axis: ax.axis, member: m }])).filter((v): v is number => v !== null);
        if (!direct.length) continue;
        const f: Fact = { section, concept: g.el, period: g.p, value: round(direct.reduce((s, v) => s + v, 0)), dims: dims.length ? dims : undefined, derived: true };
        if (checkDims(f.concept, f.dims ?? [])) continue;
        if (add(f)) added++;
      }
    }
    if (!added) break;
  }
}
const AXIS_DEFAULT = (axis: string) => pack().AXIS_DEFAULTS[axis] ?? null;
const PARENTS = new Map<string, string | null>();
function memberParent(table: string, axis: string, member: string) {
  const k = `${pack().id}|${table}|${axis}|${member}`;
  if (!PARENTS.has(k)) PARENTS.set(k, members(table, axis).find((m) => m.member === member)?.parent ?? null);
  return PARENTS.get(k)!;
}
const round = (n: number) => Math.round(n * 100) / 100;

/** Calculation parents left blank are worked out from their parts, row by row (e.g. changes in reserves, total disposals). */
function deriveCalc(note: Note, section: string, out: Fact[], add: (f: Fact) => boolean, num: Num) {
  const role = elrRole(note.role);
  if (!role) return;
  const arcs = pack().CALC[role] ?? [];
  const kids = new Map<string, [string, number][]>();
  for (const [p, c, w] of arcs) kids.set(p, [...(kids.get(p) ?? []), [c, w]]);
  // Parents in order of height (leaves' parents first), so a total is only worked out once its parts are.
  const height = new Map<string, number>();
  const h = (el: string): number => { if (height.has(el)) return height.get(el)!; const ks = kids.get(el); const v = ks ? 1 + Math.max(...ks.map(([c]) => h(c))) : 0; height.set(el, v); return v; };
  const order = [...kids.entries()].sort((a, b) => h(a[0]) - h(b[0]));
  for (let pass = 0; pass < 3; pass++) {
    let added = 0;
    const ctxs = new Map<string, { p: Period; dims?: Dim[] }>();
    for (const f of out) if (typeof f.value === 'number' && f.section === section) ctxs.set(`${f.period}|${dimSig(f.dims)}`, { p: f.period, dims: f.dims });
    // Statement-level parts reported elsewhere (e.g. equity share capital at the opening date, from the share capital
    // note) give this role's totals for that date too.
    const childEls = new Set(arcs.map(([, c]) => c));
    for (const f of out) if (typeof f.value === 'number' && !f.dims?.length && childEls.has(f.concept)) ctxs.set(`${f.period}|`, { p: f.period, dims: undefined });
    for (const { p, dims } of ctxs.values()) for (const [parent, children] of order) {
      if (num(parent, p, dims) !== null) continue;
      const vals = children.map(([c, w]) => { const v = num(c, p, dims); return v === null ? null : v * w; }).filter((v): v is number => v !== null);
      if (!vals.length) continue;
      const f: Fact = { section, concept: parent, period: p, value: round(vals.reduce((s, v) => s + v, 0)), dims, derived: true };
      if (checkDims(parent, dims ?? []) || !inNote(note, parent, dims ?? [])) continue;
      if (add(f)) added++;
    }
    if (!added) break;
  }
}

function tableRules(part: TablePart, section: string, out: Fact[], has: Has, keyOf: KeyOf, issues: Issue[]) {
  const axisSet = new Set(part.axes.map((a) => a.axis));
  const rowSigs = new Map<string, Dim[]>();
  for (const f of out) {
    if (f.derived || !part.items.some((i) => i.el === f.concept) || !f.dims?.length) continue;
    // Costing Taxonomy: a row is this section's only when something was entered in this section (the product axis is
    // shared by every section; MCA's tool checks a section's line items only where the section has the row).
    if (pack().id === 'cost2019' && f.section !== section) continue;
    const rowDims = f.dims.filter((d) => axisSet.has(d.axis));
    if (rowDims.length !== part.axes.length) continue;                       // a parent / total row, derived
    if (part.layers && !f.dims.some((d) => d.axis === part.layers!.axis)) continue;
    rowSigs.set(dimSig(rowDims), rowDims);
  }
  for (const [, dims] of rowSigs) {
    const where = dims.map((d) => d.typed ? `row ${d.typed}` : labelMember(part, d)).join(' · ');
    for (const el of part.required) {
      const item = part.items.find((i) => i.el === el);
      if (!item) continue;
      const p: Period = item.periods.includes('CY') ? 'CY' : item.periods[0];
      const layerDims = part.layers ? part.layers.members.map((m) => [...dims, { axis: part.layers!.axis, member: m.member }]) : [];
      const found = has.has(keyOf(el, p, dims)) || layerDims.some((d) => has.has(keyOf(el, p, d)));
      if (found) continue;
      // A required amount left blank is reported as 0, like a mandatory statement line — flagged so the CS checks it.
      if (item.type === 'monetary' && !part.layers) {
        const rowPeriods = new Set(out.filter((f) => f.section === section && f.dims && dimSig(f.dims.filter((d) => axisSet.has(d.axis))) === dimSig(dims)).map((f) => f.period));
        for (const per of item.periods.filter((x) => rowPeriods.has(x))) {
          const f: Fact = { section, concept: el, period: per, value: 0, dims, derived: true };
          out.push(f); has.set(keyOf(el, per, dims), f);
        }
        issues.push({ level: 'look', section, concept: el, text: `${part.title} (${where}): ${item.label} is required by MCA and was blank — reported as 0.` });
      } else issues.push({ level: 'fix', section, concept: el, text: `${part.title} (${where}): ${item.label} is required.` });
    }
  }
  // Numbered rows (members 1…n, or typed rows) must run in order without gaps.
  for (const ax of part.axes) {
    const used = [...rowSigs.values()].map((ds) => ds.find((d) => d.axis === ax.axis)).filter(Boolean) as Dim[];
    const nums = ax.typed ? used.map((d) => Number(d.typed)) : ax.sequence ? used.map((d) => ax.members.findIndex((m) => m.member === d.member) + 1) : [];
    const set = [...new Set(nums)].filter((n) => n > 0).sort((a, b) => a - b);
    if (set.some((n, i) => n !== i + 1)) issues.push({ level: 'fix', section, text: `${part.title}: rows must be numbered 1, 2, 3… without gaps (rule 4).` });
  }
}
const labelMember = (part: TablePart, d: Dim) => part.axes.find((a) => a.axis === d.axis)?.members.find((m) => m.member === d.member)?.label ?? d.member ?? '';

/** The total a tie compares: the axis's first-level members, or — where one isn't given — its children, and so on down. */
function tieTotal(tie: NonNullable<Note['ties']>[number], p: Period, has: Has, keyOf: KeyOf): number | null {
  const fixed: Dim[] = [...(tie.where ?? []), ...(tie.layer ? [layerDim(tie)] : [])].filter(Boolean) as Dim[];
  if (!tie.axis) { const v = has.get(keyOf(tie.el, p, fixed))?.value; return typeof v === 'number' ? v : null; }
  const fixedSig = new Set(fixed.map((d) => `${d.axis}=${d.member}`));
  const rows = [...has.values()].filter((f) => f.concept === tie.el && f.period === p && typeof f.value === 'number' && f.dims?.some((d) => d.axis === tie.axis)
    && [...fixedSig].every((k) => f.dims!.some((d) => `${d.axis}=${d.member}` === k)));
  if (!rows.length) return null;
  // Other axes (e.g. secured / unsecured): use the least broken-down rows, adding up their groups.
  const extras = (f: Fact) => f.dims!.filter((d) => d.axis !== tie.axis && !fixedSig.has(`${d.axis}=${d.member}`));
  const least = Math.min(...rows.map((f) => extras(f).length));
  const groups = new Map<string, Fact[]>();
  for (const f of rows) if (extras(f).length === least) { const g = dimSig(extras(f)); groups.set(g, [...(groups.get(g) ?? []), f]); }
  const table = tableOfAxis(tie.axis);
  const def = AXIS_DEFAULT(tie.axis);
  const top = table && def ? childrenOf(table, tie.axis, def) : [];
  let total = 0;
  for (const g of groups.values()) {
    const byMember = new Map<string, number>();
    let typedTotal = 0; let typed = false;
    for (const f of g) { const d = f.dims!.find((x) => x.axis === tie.axis)!; if (d.typed) { typedTotal += f.value as number; typed = true; } else byMember.set(d.member!, f.value as number); }
    if (typed) { total += typedTotal; continue; }
    const sumUnder = (m: string): number | null => {
      if (byMember.has(m)) return byMember.get(m)!;
      const kids = table ? childrenOf(table, tie.axis!, m) : [];
      const vals = kids.map(sumUnder).filter((v): v is number => v !== null);
      return vals.length ? vals.reduce((s, v) => s + v, 0) : null;
    };
    total += top.map(sumUnder).filter((v): v is number => v !== null).reduce((s, v) => s + v, 0);
  }
  return total;
}
function tableOfAxis(axis: string) {
  for (const n of notes()) for (const p of n.parts) if (p.kind === 'table' && (p.axes.some((a) => a.axis === axis) || p.layers?.axis === axis)) return p.table;
  return null;
}
function layerDim(tie: NonNullable<Note['ties']>[number]): Dim | null {
  if (!tie.layer) return null;
  // The carrying amount is the axis default — not written, so no dimension.
  return AXIS_DEFAULT(LAYER_AXIS[tie.el] ?? '') === tie.layer ? null : { axis: LAYER_AXIS[tie.el], member: tie.layer };
}
const LAYER_AXIS: Record<string, string> = {
  TangibleAssets: 'CarryingAmountAccumulatedDepreciationAndGrossCarryingAmountAxis',
  IntangibleAssets: 'CarryingAmountAccumulatedAmortizationAndImpairmentAndGrossCarryingAmountAxis',
};
