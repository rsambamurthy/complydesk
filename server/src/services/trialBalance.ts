/**
 * Trial balance on an AOC-4 filing: upload (Excel / CSV, e.g. a Tally export) for the current or previous year, map each
 * ledger to a Schedule III line (suggested; the firm's choices are kept per client and reused next year), then use the
 * figures as the filing's financial statements (the same form data the statements screen and AI reading fill).
 * Pure logic: financials/trialBalance.ts. Documented in docs/trial-balance.md.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db, schema, HttpError } from '../lib/core.js';
import { getObligation } from './obligations.js';
import { saveInputs } from './eforms.js';
import { csvRows, FileError, kindOf, refusal, sheetRows } from '../extract/fileText.js';
import { buildFigures, ledgerKey, parseTrialBalance, suggestLine, toFigures, TARGETS, type Built, type Ledger } from '../financials/trialBalance.js';
import { checkStatements, figuresFromFormData, fsKey, LINE, linesOf, type Year } from '../financials/statements.js';

const { obligations: o, tbMappings: m } = schema;
/** Filings whose statements a trial balance can fill: AOC-4 (standalone statements; not the consolidated AOC-4 CFS). */
const TB_FORMS = ['AOC4', 'AOC4_OPC', 'AOC4_XBRL'];
const YEARS: Year[] = ['cy', 'py'];
type Stored = { fileName: string; uploadedAt: string; ledgers: Ledger[]; dr: number; cr: number };

async function filing(tenantId: string, obligationId: string) {
  const ob = await getObligation(tenantId, obligationId);
  if (!TB_FORMS.includes(ob.ruleCode)) throw new HttpError(400, 'A trial balance fills the financial statements of an AOC-4 filing');
  const [row] = await db.select({ tb: o.tb, formData: o.formData }).from(o).where(and(eq(o.id, ob.id), eq(o.tenantId, tenantId)));
  return { ob, tb: (row?.tb ?? {}) as Record<string, Stored>, formData: (row?.formData ?? {}) as Record<string, string> };
}

async function mappings(tenantId: string, clientId: string) {
  const rows = await db.select({ ledger: m.ledger, line: m.line }).from(m).where(and(eq(m.tenantId, tenantId), eq(m.clientId, clientId)));
  return new Map(rows.map((r) => [r.ledger, r.line]));
}

/** The trial balances with each ledger's line (saved or suggested), the figures they give, and the checks. */
export async function tbView(tenantId: string, obligationId: string) {
  const { ob, tb, formData } = await filing(tenantId, obligationId);
  const saved = await mappings(tenantId, ob.clientId);
  const lineOf = (l: Ledger) => saved.get(ledgerKey(l.name)) ?? suggestLine(l);
  const built: Partial<Record<Year, Built>> = {};
  const years = YEARS.filter((y) => tb[y]).map((y) => {
    const t = tb[y];
    const b = buildFigures(t.ledgers, lineOf);
    built[y] = b;
    return {
      year: y, fileName: t.fileName, uploadedAt: t.uploadedAt, dr: t.dr, cr: t.cr, difference: b.difference,
      ledgers: t.ledgers.map((l) => { const k = ledgerKey(l.name); return { ...l, key: k, line: saved.get(k) ?? suggestLine(l), saved: saved.has(k) }; }),
      unmapped: b.unmapped.length,
    };
  });
  const figures = toFigures(built);
  const current = figuresFromFormData(formData);
  const lines = linesOf('standalone').map((l) => ({
    key: l.key, label: l.label, total: !!l.total,
    cy: figures[l.key]?.cy ?? (built.cy ? 0 : null), py: figures[l.key]?.py ?? (built.py ? 0 : null),
    nowCy: current[l.key]?.cy ?? null, nowPy: current[l.key]?.py ?? null,
  }));
  const checks = years.length ? checkStatements(figures) : [];
  return {
    obligationId: ob.id, years, lines, checks,
    targets: TARGETS.map((k) => ({ key: k, label: k === 'openingStock' ? 'Opening stock (for change in inventories)' : k === 'leaveOut' ? 'Leave out' : LINE[k]?.label ?? k })),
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
export async function mapLedgers(tenantId: string, obligationId: string, map: Record<string, string | null>) {
  const { ob } = await filing(tenantId, obligationId);
  const set: { ledger: string; line: string }[] = []; const clear: string[] = [];
  for (const [name, line] of Object.entries(map)) {
    const k = ledgerKey(name);
    if (!k) continue;
    if (line === null || line === '') { clear.push(k); continue; }
    if (!TARGETS.includes(line)) throw new HttpError(400, `“${line}” is not a line of the statements`);
    set.push({ ledger: k, line });
  }
  if (clear.length) await db.delete(m).where(and(eq(m.tenantId, tenantId), eq(m.clientId, ob.clientId), inArray(m.ledger, clear)));
  for (const s of set) {
    await db.insert(m).values({ tenantId, clientId: ob.clientId, ledger: s.ledger, line: s.line })
      .onConflictDoUpdate({ target: [m.clientId, m.ledger], set: { line: s.line, updatedAt: new Date() } });
  }
  return tbView(tenantId, obligationId);
}

/** Uses the trial balance figures as the filing's statements (for the years uploaded). Every ledger must have a line. */
export async function applyTb(tenantId: string, obligationId: string) {
  const v = await tbView(tenantId, obligationId);
  if (!v.years.length) throw new HttpError(400, 'Upload a trial balance first');
  const open = v.years.filter((y) => y.unmapped);
  if (open.length) throw new HttpError(400, `Choose a line for every ledger first (${open.map((y) => `${y.unmapped} in ${y.year === 'cy' ? 'this year' : 'the previous year'}`).join(', ')}) — or choose “Leave out”.`);
  const values: Record<string, string> = {};
  for (const y of v.years) for (const l of v.lines) {
    const x = y.year === 'cy' ? l.cy : l.py;
    values[fsKey(l.key, y.year)] = x === null || x === 0 && !l.total && !['pbt', 'pat', 'reserves'].includes(l.key) ? '' : String(x);
  }
  await saveInputs(tenantId, obligationId, values);
  return { applied: v.years.map((y) => y.year), checks: v.checks };
}
