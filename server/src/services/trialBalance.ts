/**
 * Trial balance on an AOC-4 filing: upload (Excel / CSV, e.g. a Tally export) for the current or previous year, map each
 * ledger to a Schedule III line (suggested; the firm's choices are kept per client and reused next year), then use the
 * figures as the filing's financial statements (the same form data the statements screen and AI reading fill).
 * On AOC-4 XBRL a ledger can also go to a note item (Salaries and wages, Rent…) so the notes' break-ups come from the ledgers
 * too (financials/tbNotes.ts). Pure logic: financials/trialBalance.ts, financials/tbNotes.ts. Documented in docs/trial-balance.md.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db, schema, HttpError } from '../lib/core.js';
import { getObligation } from './obligations.js';
import { saveInputs } from './eforms.js';
import { csvRows, FileError, kindOf, refusal, sheetRows } from '../extract/fileText.js';
import { buildFigures, ledgerKey, parseTrialBalance, suggestLine, toFigures, TARGETS, type Built, type Ledger } from '../financials/trialBalance.js';
import { checkStatements, figuresFromFormData, fsKey, LINE, linesOf, type Year } from '../financials/statements.js';
import { isNoteLine, itemsFor, LINE_TOTAL, noteValues, suggestItem, validItem, type NotePack } from '../financials/tbNotes.js';
import { inPack } from './xbrl.js';
import { replaceBreakups } from './xbrlNotes.js';
import { pack } from '../xbrl/pack.js';
import { buildLlpFigures, checkLlp, LLP_LINE, LLP_LINES, LLP_TARGETS, llpFromFormData, llpKey, suggestLlpLine, toLlpFigures } from '../financials/llpStatements.js';

const { obligations: o, tbMappings: m } = schema;
/** Filings whose statements a trial balance can fill: AOC-4 (standalone statements; not the consolidated AOC-4 CFS) and
 * LLP Form 8 (Part B heads, financials/llpStatements.ts). */
const TB_FORMS = ['AOC4', 'AOC4_OPC', 'AOC4_XBRL', 'LLP8'];
type Figs = Record<string, { cy: number | null; py: number | null }>;
/** The statements a filing's trial balance fills: Schedule III lines (AOC-4) or Form 8 heads (LLP). */
function kitFor(ruleCode: string) {
  if (ruleCode === 'LLP8') return {
    targets: LLP_TARGETS, suggest: suggestLlpLine, build: buildLlpFigures, toFigures: (b: Partial<Record<Year, any>>) => toLlpFigures(b) as Figs,
    lines: LLP_LINES.map((l) => ({ key: l.key, label: l.label, total: !!l.total })), current: (fd: Record<string, string>) => llpFromFormData(fd) as Figs,
    key: llpKey, keep: ['reserves', 'pbt', 'pat', 'toReserves'], label: (k: string) => LLP_LINE[k]?.label ?? k,
  };
  return {
    targets: TARGETS, suggest: suggestLine, build: buildFigures, toFigures: (b: Partial<Record<Year, any>>) => toFigures(b) as Figs,
    lines: linesOf('standalone').map((l) => ({ key: l.key, label: l.label, total: !!l.total })), current: (fd: Record<string, string>) => figuresFromFormData(fd) as Figs,
    key: (line: string, y: Year) => fsKey(line, y), keep: ['pbt', 'pat', 'reserves'], label: (k: string) => LINE[k]?.label ?? k,
  };
}
/** Partners' totals at the year end (LLP Form 8 checks the contribution against Form 11). */
async function partnerTotals(tenantId: string, clientId: string, fy: number) {
  const end = `${fy + 1}-03-31`;
  const ps = (await db.select().from(schema.people).where(and(eq(schema.people.tenantId, tenantId), eq(schema.people.clientId, clientId))))
    .filter((p) => (p.designation === 'DESIGNATED_PARTNER' || p.designation === 'PARTNER') && (!p.appointedOn || p.appointedOn <= end) && (!p.ceasedOn || p.ceasedOn > end));
  const sum = (k: 'contributionAgreed' | 'contributionReceived') => (ps.length && ps.every((p) => p[k] !== null) ? ps.reduce((s, p) => s + Number(p[k]), 0) : null);
  return { obligation: sum('contributionAgreed'), received: sum('contributionReceived') };
}
const YEARS: Year[] = ['cy', 'py'];
type Stored = { fileName: string; uploadedAt: string; ledgers: Ledger[]; dr: number; cr: number };

async function filing(tenantId: string, obligationId: string) {
  const ob = await getObligation(tenantId, obligationId);
  if (!TB_FORMS.includes(ob.ruleCode)) throw new HttpError(400, 'A trial balance fills the financial statements of an AOC-4 or LLP Form 8 filing');
  const [row] = await db.select({ tb: o.tb, formData: o.formData }).from(o).where(and(eq(o.id, ob.id), eq(o.tenantId, tenantId)));
  return { ob, tb: (row?.tb ?? {}) as Record<string, Stored>, formData: (row?.formData ?? {}) as Record<string, string> };
}

async function mappings(tenantId: string, clientId: string) {
  const rows = await db.select({ ledger: m.ledger, line: m.line, noteItem: m.noteItem }).from(m).where(and(eq(m.tenantId, tenantId), eq(m.clientId, clientId)));
  return { lines: new Map(rows.map((r) => [r.ledger, r.line])), items: new Map(rows.filter((r) => r.noteItem).map((r) => [r.ledger, r.noteItem!])) };
}

/** The taxonomy whose note items apply (AOC-4 XBRL only; C&I 2016 or Ind AS), or null. */
async function notePack(tenantId: string, ob: { id: string; ruleCode: string }): Promise<NotePack | null> {
  if (ob.ruleCode !== 'AOC4_XBRL') return null;
  const id = await inPack(tenantId, ob.id, async () => pack().id);
  return id === 'ci2016' || id === 'indas2017' ? id : null;
}

/** How each ledger's line and note item are chosen: the firm's saved choice, else the suggestion. */
function choosers(saved: Awaited<ReturnType<typeof mappings>>, np: NotePack | null, kit: ReturnType<typeof kitFor>) {
  // A saved choice that isn't one of these statements' lines (e.g. the client changed type) goes back to the suggestion.
  const lineOf = (l: Ledger) => { const s = saved.lines.get(ledgerKey(l.name)); return s && kit.targets.includes(s) ? s : kit.suggest(l); };
  const itemOf = (l: Ledger, line: string | null) => {
    if (!np || !isNoteLine(line)) return null;
    const s = saved.items.get(ledgerKey(l.name));
    return s && validItem(s, line, np) ? s : suggestItem(l, line, np);
  };
  return { lineOf, itemOf };
}

/** The trial balances with each ledger's line (saved or suggested), the figures they give, and the checks. */
export async function tbView(tenantId: string, obligationId: string) {
  const { ob, tb, formData } = await filing(tenantId, obligationId);
  const saved = await mappings(tenantId, ob.clientId);
  const np = await notePack(tenantId, ob);
  const kit = kitFor(ob.ruleCode);
  const { lineOf, itemOf } = choosers(saved, np, kit);
  const built: Partial<Record<Year, Built>> = {};
  const years = YEARS.filter((y) => tb[y]).map((y) => {
    const t = tb[y];
    const b = kit.build(t.ledgers, lineOf);
    built[y] = b;
    return {
      year: y, fileName: t.fileName, uploadedAt: t.uploadedAt, dr: t.dr, cr: t.cr, difference: b.difference,
      ledgers: t.ledgers.map((l) => {
        const k = ledgerKey(l.name); const line = lineOf(l);
        return { ...l, key: k, line, saved: saved.lines.has(k), noteItem: itemOf(l, line), noteSaved: saved.items.has(k) };
      }),
      unmapped: b.unmapped.length,
    };
  });
  const figures = kit.toFigures(built);
  const current = kit.current(formData);
  const lines = kit.lines.map((l) => ({
    key: l.key, label: l.label, total: l.total,
    cy: figures[l.key]?.cy ?? (built.cy ? 0 : null), py: figures[l.key]?.py ?? (built.py ? 0 : null),
    nowCy: current[l.key]?.cy ?? null, nowPy: current[l.key]?.py ?? null,
  }));
  const checks = !years.length ? [] : ob.ruleCode === 'LLP8' ? checkLlp(figures, await partnerTotals(tenantId, ob.clientId, ob.fy)) : checkStatements(figures);
  // Note items by line (AOC-4 XBRL): what a ledger on that line may go to; the rest of the line goes to its rest item.
  const noteItems = np ? Object.fromEntries((Object.keys(LINE_TOTAL) as (keyof typeof LINE_TOTAL)[]).map((line) => [line, itemsFor(line, np).map((i) => ({ key: i.key, label: i.label }))])) : null;
  return {
    obligationId: ob.id, years, lines, checks, noteItems,
    targets: kit.targets.map((k) => ({ key: k, label: k === 'openingStock' ? (ob.ruleCode === 'LLP8' ? 'Opening stock (for increase / decrease in stocks)' : 'Opening stock (for change in inventories)') : k === 'leaveOut' ? 'Leave out' : kit.label(k) })),
  };
}

/** Uploads a trial balance for a year (replacing that year's). */
export async function uploadTb(tenantId: string, obligationId: string, year: Year, file: { buffer: Buffer; mimetype: string; originalname: string }) {
  const { ob, tb } = await filing(tenantId, obligationId);
  const kind = kindOf(file.mimetype, file.originalname);
  if (kind !== 'sheet' && kind !== 'csv') throw new HttpError(400, kind ? 'Upload the trial balance as Excel (.xlsx) or CSV — export it from Tally or your accounting software.' : refusal(file.originalname));
  let sheets: { name: string; rows: unknown[][] }[];
  try { sheets = kind === 'csv' ? [{ name: 'CSV', rows: csvRows(file.buffer) }] : await sheetRows(file.buffer); }
  catch (e) { throw new HttpError(400, e instanceof FileError ? e.message : 'This file couldn’t be opened'); }
  let parsed: ReturnType<typeof parseTrialBalance> | null = null;
  let why = 'The file has no sheets';
  for (const s of sheets) {
    try { const p = parseTrialBalance(s.rows); if (p.ledgers.length) { parsed = p; break; } why = `No ledger balances found on sheet “${s.name}”`; }
    catch (e: any) { why = e?.message ?? why; }
  }
  if (!parsed) throw new HttpError(400, why);
  if (parsed.ledgers.length > 5000) throw new HttpError(400, 'More than 5,000 ledgers — upload the trial balance grouped (condensed) instead');
  const fileName = file.originalname.replace(/[^\w.\- ()&]+/g, '_').slice(0, 150);
  const next = { ...tb, [year]: { fileName, uploadedAt: new Date().toISOString(), ledgers: parsed.ledgers, dr: parsed.dr, cr: parsed.cr } };
  await db.update(o).set({ tb: next, updatedAt: new Date() }).where(eq(o.id, ob.id));
  return { ...(await tbView(tenantId, obligationId)), read: { ledgers: parsed.ledgers.length, headings: parsed.headings, columns: parsed.columns } };
}

export async function removeTb(tenantId: string, obligationId: string, year: Year) {
  const { ob, tb } = await filing(tenantId, obligationId);
  const next = { ...tb }; delete next[year];
  await db.update(o).set({ tb: next, updatedAt: new Date() }).where(eq(o.id, ob.id));
  return tbView(tenantId, obligationId);
}

/** Saves the firm's choice of line for ledgers (by name) for this client; null goes back to the suggestion. */
export async function mapLedgers(tenantId: string, obligationId: string, map: Record<string, string | null>, notes: Record<string, string | null> = {}) {
  const { ob } = await filing(tenantId, obligationId);
  const kit = kitFor(ob.ruleCode);
  const set: { ledger: string; line: string }[] = []; const clear: string[] = [];
  for (const [name, line] of Object.entries(map)) {
    const k = ledgerKey(name);
    if (!k) continue;
    if (line === null || line === '') { clear.push(k); continue; }
    if (!kit.targets.includes(line)) throw new HttpError(400, `“${line}” is not a line of the statements`);
    set.push({ ledger: k, line });
  }
  if (clear.length) await db.delete(m).where(and(eq(m.tenantId, tenantId), eq(m.clientId, ob.clientId), inArray(m.ledger, clear)));
  for (const s of set) {
    // A new line clears the note item (it belonged to the old line's break-up).
    await db.insert(m).values({ tenantId, clientId: ob.clientId, ledger: s.ledger, line: s.line })
      .onConflictDoUpdate({ target: [m.clientId, m.ledger], set: { line: s.line, noteItem: null, updatedAt: new Date() } });
  }
  if (Object.keys(notes).length) await mapNoteItems(tenantId, ob, notes);
  return tbView(tenantId, obligationId);
}

/** Saves the note item for ledgers (by name); null goes back to the suggestion, "-" keeps the ledger in the line's rest. */
async function mapNoteItems(tenantId: string, ob: { id: string; clientId: string; ruleCode: string }, notes: Record<string, string | null>) {
  const np = await notePack(tenantId, ob);
  if (!np) throw new HttpError(400, 'Note items are for AOC-4 XBRL filings');
  const { tb } = await filing(tenantId, ob.id);
  const saved = await mappings(tenantId, ob.clientId);
  const byKey = new Map<string, Ledger>();
  for (const y of YEARS) for (const l of tb[y]?.ledgers ?? []) byKey.set(ledgerKey(l.name), l);
  for (const [name, item] of Object.entries(notes)) {
    const k = ledgerKey(name);
    const l = byKey.get(k);
    if (!k || !l) continue;
    const line = saved.lines.get(k) ?? suggestLine(l);
    if (item !== null && item !== '' && !validItem(item, line, np)) throw new HttpError(400, `“${name}” is on ${line ? LINE[line]?.label ?? line : 'no line'} — choose one of that line’s note items`);
    const noteItem = item === null || item === '' ? null : item;
    if (!line) continue;
    await db.insert(m).values({ tenantId, clientId: ob.clientId, ledger: k, line, noteItem })
      .onConflictDoUpdate({ target: [m.clientId, m.ledger], set: { noteItem, updatedAt: new Date() } });
  }
}

/** Uses the trial balance figures as the filing's statements (for the years uploaded). Every ledger must have a line. */
export async function applyTb(tenantId: string, obligationId: string) {
  const v = await tbView(tenantId, obligationId);
  if (!v.years.length) throw new HttpError(400, 'Upload a trial balance first');
  const open = v.years.filter((y) => y.unmapped);
  if (open.length) throw new HttpError(400, `Choose a line for every ledger first (${open.map((y) => `${y.unmapped} in ${y.year === 'cy' ? 'this year' : 'the previous year'}`).join(', ')}) — or choose “Leave out”.`);
  const { ob, tb } = await filing(tenantId, obligationId);
  const kit = kitFor(ob.ruleCode);
  const values: Record<string, string> = {};
  for (const y of v.years) for (const l of v.lines) {
    const x = y.year === 'cy' ? l.cy : l.py;
    values[kit.key(l.key, y.year)] = x === null || x === 0 && !l.total && !kit.keep.includes(l.key) ? '' : String(x);
  }
  await saveInputs(tenantId, obligationId, values);
  // AOC-4 XBRL: the break-ups of the lines whose ledgers have note items.
  type NotesApplied = { written: number; cleared: number; lines: string[] };
  let notes = null as NotesApplied | null;
  const np = await notePack(tenantId, ob);
  if (np) {
    const { lineOf, itemOf } = choosers(await mappings(tenantId, ob.clientId), np, kit);
    for (const y of v.years) {
      const period = y.year === 'cy' ? 'CY' : 'PY';
      const r = noteValues(tb[y.year].ledgers, lineOf, itemOf, np, period);
      if (!r.lines.length) continue;
      const done = await replaceBreakups(tenantId, obligationId, r.values, r.lines.map((l) => LINE_TOTAL[l]), [period]);
      notes = { written: (notes?.written ?? 0) + done.written, cleared: (notes?.cleared ?? 0) + done.cleared, lines: [...new Set([...(notes?.lines ?? []), ...r.lines])] };
    }
  }
  return { applied: v.years.map((y) => y.year), checks: v.checks, notes };
}
