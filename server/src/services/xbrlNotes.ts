/**
 * AOC-4 XBRL notes on a filing: the list (status of every note), one note to edit (its parts, values, what the records
 * give, figures from the statements shown read-only, its issues), saving a note, and reading the notes to accounts with
 * AI (proposed values a person reviews, then applies). Values live in obligations.xbrl_notes (keys as xbrl/notes.ts);
 * a blank value clears what the records would give.
 */
import { costDemoNotes } from '../xbrl/costDemo.js';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema, HttpError, logger } from '../lib/core.js';
import { storage } from '../lib/storage.js';
import { aiModeFor } from '../lib/ai.js';
import type { StaffCtx } from '../auth/session.js';
import { buildAoc4Xbrl } from '../xbrl/aoc4.js';
import { belongsTo, decode, encode, notes, noteByKey, parseKey, type Note, type NoteValue } from '../xbrl/notes.js';
import { buildWorkbook, readWorkbook } from '../xbrl/workbook.js';
import { saveInputs } from './eforms.js';
import { fyLabel } from '../compliance/dates.js';
import { readNotes, toKeys, type ReadFact } from '../extract/notesReader.js';
import { assertDailyLimit } from './extract.js';
import { inPack, notesSources, xbrlData } from './xbrl.js';
import { adoptsIndAsFirstTime } from '../xbrl/noteFacts.js';
import { replaceUnder } from '../financials/tbNotes.js';
import { isConsolidated, nature, pack } from '../xbrl/pack.js';
import { extensionOf, FileError, kindOf, refusal, storedType } from '../extract/fileText.js';

const { obligations: o, extractions: x, attachments } = schema;

async function built(tenantId: string, obligationId: string) {
  const { data, clientId } = await xbrlData(tenantId, obligationId);
  const out = buildAoc4Xbrl(data);
  // Elements the statements and records already report (no dimensions): shown on the notes, not typed again.
  const fixed = new Map<string, Record<string, string>>();
  for (const f of out.base) if (!f.dims?.length) (fixed.get(f.concept) ?? fixed.set(f.concept, {}).get(f.concept)!)[f.period] = String(f.value);
  return { data, clientId, out, fixed };
}
const issuesFor = (issues: { level: string; section: string; text: string }[], role: string) => issues.filter((i) => i.section.startsWith(`[${role}]`));

/** Every note with its status, for the list on the form pack page. */
export const listNotes = (staff: StaffCtx, obligationId: string) => inPack(staff.tenant.id, obligationId, () => listNotesIn(staff, obligationId));
async function listNotesIn(staff: StaffCtx, obligationId: string) {
  const { out, data } = await built(staff.tenant.id, obligationId);
  const saved = Object.keys(data.notes).length;
  return {
    aiEnabled: !!aiModeFor(staff.tenant) && staff.plan.ai !== false, taxonomy: pack().title, nature: nature(),
    notes: out.statuses.map((s) => {
      const note = noteByKey(s.key)!;
      const is = issuesFor(out.issues, note.role);
      return { key: s.key, role: note.role, title: s.title, status: s.status, why: s.why ?? null, facts: s.facts, fixes: is.filter((i) => i.level === 'fix').length, looks: is.filter((i) => i.level === 'look').length };
    }),
    values: saved,
  };
}

/** One note to edit. */
export const getNote = (tenantId: string, obligationId: string, key: string) => inPack(tenantId, obligationId, () => getNoteIn(tenantId, obligationId, key));
async function getNoteIn(tenantId: string, obligationId: string, key: string) {
  const note = noteByKey(key);
  if (!note) throw new HttpError(404, 'Note not found');
  const { out, data, fixed } = await built(tenantId, obligationId);
  const status = out.statuses.find((s) => s.key === key)!;
  const is = issuesFor(out.issues, note.role);
  const src = await notesSources(tenantId, obligationId);
  const fixedHere: Record<string, Record<string, string>> = {};
  for (const p of note.parts) if (p.kind === 'fields') for (const i of p.items) if (fixed.has(i.el)) fixedHere[i.el] = fixed.get(i.el)!;
  return {
    key: note.key, role: note.role, title: note.title, status: status.status, why: note.why ?? null, prefilled: note.prefilled ?? null,
    parts: note.parts, value: decode(note, data.notes), defaults: decode(note, src.defaults), fixed: fixedHere,
    fixes: is.filter((i) => i.level === 'fix').map((i) => i.text), looks: is.filter((i) => i.level === 'look').map((i) => i.text),
    facts: status.facts, firstYear: data.firstYear,
    openingBalanceSheet: adoptsIndAsFirstTime(data.notes) && !data.firstYear && !data.secondYear,
  };
}

/** A note's keys replaced in what the filing holds: values equal to the records' are not stored, records' values cleared on purpose are kept as blank. */
function replaceNote(saved: Record<string, string>, defaults: Record<string, string>, note: Note, keys: Record<string, string>) {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(saved)) if (!belongsTo(note, k)) next[k] = v;
  for (const [k, v] of Object.entries(keys)) if (defaults[k] !== v) next[k] = v;
  for (const k of Object.keys(defaults)) if (belongsTo(note, k) && !(k in keys)) next[k] = '';
  return next;
}

/** Saves one note: its keys are replaced; values the records would give but the person cleared are kept as blank. */
export const saveNote = (tenantId: string, obligationId: string, key: string, value: NoteValue) => inPack(tenantId, obligationId, () => saveNoteIn(tenantId, obligationId, key, value));
async function saveNoteIn(tenantId: string, obligationId: string, key: string, value: NoteValue) {
  const note = noteByKey(key);
  if (!note) throw new HttpError(404, 'Note not found');
  const src = await notesSources(tenantId, obligationId);
  const { keys, errors } = encode(note, value ?? {});
  if (Object.keys(errors).length) throw new HttpError(400, 'Please check the highlighted values', Object.fromEntries(Object.entries(errors).slice(0, 20)));
  const next = replaceNote(src.saved, src.defaults, note, keys);
  await db.update(o).set({ [isConsolidated() ? 'xbrlNotesCfs' : 'xbrlNotes']: next, updatedAt: new Date() }).where(eq(o.id, src.ob.id));
  return getNoteIn(tenantId, obligationId, key);
}

/** Reads the notes to accounts (PDF, image, Excel or Word) with AI; returns proposed values per note — nothing is saved yet. */
export const readNotesDocument = (staff: StaffCtx, obligationId: string, file: { buffer: Buffer; mimetype: string; originalname: string; size: number }) => inPack(staff.tenant.id, obligationId, () => readNotesDocumentIn(staff, obligationId, file));
async function readNotesDocumentIn(staff: StaffCtx, obligationId: string, file: { buffer: Buffer; mimetype: string; originalname: string; size: number }) {
  if (!aiModeFor(staff.tenant)) throw new HttpError(503, 'Reading documents is switched off for your workspace.');
  const kind = kindOf(file.mimetype, file.originalname);
  if (!kind) throw new HttpError(400, refusal(file.originalname));
  const mime = storedType(kind, file.mimetype);
  const tenantId = staff.tenant.id;
  await assertDailyLimit(tenantId);
  const { out, data, clientId, fixed } = await built(tenantId, obligationId);
  const applying = notes().filter((n) => out.statuses.find((s) => s.key === n.key)?.status !== 'na');
  const fixedSet = new Set(fixed.keys());
  const ext = extensionOf(kind, mime);
  const storageKey = `${tenantId}/extract/${randomUUID()}.${ext}`;
  await (await storage()).put(storageKey, file.buffer, mime);
  const fileName = file.originalname.replace(/[^\w.\- ()&]+/g, '_').slice(0, 150) || `notes.${ext}`;
  const [row] = await db.insert(x).values({ tenantId, userId: staff.user.id, docType: 'NOTES_TO_ACCOUNTS', clientId, obligationId, fileName, contentType: mime, size: file.size, storageKey, status: 'READ' }).returning();
  try {
    const r = await readNotes(file.buffer, mime, applying, fixedSet, () => (pack().id === 'cost2019' ? notesFixtureCost() : pack().id === 'indas2017' ? notesFixtureIndAs() : notesFixture(data.fy)), fileName);
    const t = toKeys(r.facts, applying, fixedSet);
    await db.update(x).set({ result: { kept: t.kept, dropped: t.dropped.length } as any, model: r.model, inputTokens: r.inputTokens ?? null, outputTokens: r.outputTokens ?? null, status: 'APPLIED' }).where(eq(x.id, row.id));
    await db.insert(attachments).values({ tenantId, clientId, entity: 'obligation', entityId: obligationId, fileName, contentType: mime, size: file.size, storageKey, uploadedById: staff.user.id, uploadedByName: staff.user.name });
    const perNote = applying.map((n) => ({ key: n.key, title: n.title, count: Object.keys(t.keys).filter((k) => belongsTo(n, k)).length, changes: Object.entries(t.keys).filter(([k, v]) => belongsTo(n, k) && data.notes[k] !== v).length })).filter((n) => n.count);
    return { readId: row.id, keys: t.keys, notes: perNote, kept: t.kept, left: t.dropped.slice(0, 20).map((d) => `${d.fact.element}: ${d.why}`), leftCount: t.dropped.length };
  } catch (e: any) {
    logger.error({ err: e?.message ?? e }, 'notes read failed');
    await db.update(x).set({ status: 'FAILED', error: String(e?.message ?? e).slice(0, 500) }).where(eq(x.id, row.id));
    if (e instanceof FileError) throw new HttpError(400, e.message);
    throw new HttpError(502, 'Couldn’t read this document. Try a clearer copy, or type the notes in.');
  }
}

/** Applies values a person accepted from a read: checked again against the notes, merged over what was saved. */
export const applyNoteValues = (tenantId: string, obligationId: string, keys: Record<string, string>, only?: string[]) => inPack(tenantId, obligationId, () => applyNoteValuesIn(tenantId, obligationId, keys, only));
async function applyNoteValuesIn(tenantId: string, obligationId: string, keys: Record<string, string>, only?: string[]) {
  const src = await notesSources(tenantId, obligationId);
  const chosen = notes().filter((n) => !only?.length || only.includes(n.key));
  const next = { ...src.saved };
  let applied = 0;
  for (const [k, v] of Object.entries(keys ?? {})) {
    const f = parseKey(k);
    const note = f && chosen.find((n) => belongsTo(n, k));
    if (!note || typeof v !== 'string' || v.length > 100_000) continue;
    const enc = encode(note, decode(note, { [k]: v }));
    if (!(k in enc.keys)) continue;
    next[k] = enc.keys[k]; applied++;
  }
  await db.update(o).set({ [isConsolidated() ? 'xbrlNotesCfs' : 'xbrlNotes']: next, updatedAt: new Date() }).where(eq(o.id, src.ob.id));
  return { applied };
}

/**
 * Replaces the break-up of statement totals (e.g. OtherExpenses) with new values: every non-dimensional value under those
 * totals in the calculation linkbase is cleared for the periods written, then `values` are set (checked like any note).
 * Used by the trial balance (services/trialBalance.ts) so parts from an earlier AI read can't leave the totals unequal.
 */
export const replaceBreakups = (tenantId: string, obligationId: string, values: Record<string, string>, totals: string[], periods: string[]) =>
  inPack(tenantId, obligationId, async () => {
    const src = await notesSources(tenantId, obligationId);
    // Values are checked like any note value before they go in.
    const ok: Record<string, string> = {};
    for (const [k, v] of Object.entries(values)) {
      const note = notes().find((n) => belongsTo(n, k));
      const enc = note && encode(note, decode(note, { [k]: v }));
      if (enc && k in enc.keys) ok[k] = enc.keys[k];
    }
    const { next, cleared } = replaceUnder(src.saved, ok, totals, periods);
    const written = Object.keys(ok).length;
    await db.update(o).set({ xbrlNotes: next, updatedAt: new Date() }).where(eq(o.id, src.ob.id));
    return { written, cleared };
  });

/** Demo / test answers for EXTRACT_DRIVER=mock, CRA-4: the complete demo cost audit report (xbrl/costDemo.ts) as read facts. */
function notesFixtureCost(): ReadFact[] {
  const out: ReadFact[] = [];
  for (const [key, value] of Object.entries(costDemoNotes())) {
    const f = parseKey(key);
    const note = f && notes().find((n) => belongsTo(n, key));
    if (!f || !note) continue;
    out.push({ note: note.role, element: f.el, period: f.p === 'PY0' ? 'PY_OPENING' : f.p, value, dims: f.dims.length ? f.dims.map((d) => (d.typed ? { axis: d.axis, row: Number(d.typed) } : { axis: d.axis, member: d.member ?? null })) : undefined });
  }
  return out;
}

/** Demo / test answers for EXTRACT_DRIVER=mock, Ind AS: an accounting-policy note and a few balance sheet lines. */
function notesFixtureIndAs(): ReadFact[] {
  return [
    { note: '610100', element: 'DisclosureOfSummaryOfSignificantAccountingPoliciesExplanatory', period: 'CY', value: 'The financial statements are prepared in accordance with Indian Accounting Standards (Ind AS) notified under Section 133 of the Companies Act, 2013.' },
    { note: '110000', element: 'LoansNoncurrent', period: 'CY', value: 150000 },
    { note: '110000', element: 'LoansNoncurrent', period: 'PY', value: 120000 },
    { note: '110000', element: 'BankBalanceOtherThanCashAndCashEquivalents', period: 'CY', value: 400000 },
    { note: '110000', element: 'BankBalanceOtherThanCashAndCashEquivalents', period: 'PY', value: 350000 },
  ];
}

/** Demo / test answers for EXTRACT_DRIVER=mock: a few notes of a small trading company. */
function notesFixture(fy: number): ReadFact[] {
  void fy;
  return [
    { note: '200800', element: 'DisclosureOfAccountingPoliciesChangeInAccountingPoliciesAndChangesInEstimatesExplanatoryTextBlock', period: 'CY', value: 'The financial statements are prepared under the historical cost convention on the accrual basis, in accordance with the Accounting Standards notified under Section 133 of the Companies Act, 2013.' },
    { note: '201200', element: 'DisclosureOfEmployeeBenefitsExplanatoryTextBlock', period: 'CY', value: 'Gratuity is provided on an actuarial basis; contributions to provident fund are charged to the statement of profit and loss.' },
    { note: '300100', element: 'DisclosureOfRevenueExplanatoryTextBlock', period: 'CY', value: 'Revenue from the sale of goods is recognised when the significant risks and rewards of ownership pass to the buyer.' },
    { note: '200200', element: 'Reserves', period: 'CY', dims: [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }], value: 2500000 },
    { note: '200200', element: 'Reserves', period: 'PY', dims: [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }], value: 1800000 },
    { note: '200200', element: 'Reserves', period: 'PY_OPENING', dims: [{ axis: 'ComponentsOfReservesAxis', member: 'SurplusMember' }], value: 1200000 },
    { note: '300500', element: 'PaymentsToAuditor', period: 'CY', value: 75000 },
    { note: '300500', element: 'PaymentsToAuditor', period: 'PY', value: 60000 },
    { note: '300500', element: 'Rent', period: 'CY', value: 480000 },
    { note: '300500', element: 'Rent', period: 'PY', value: 420000 },
  ];
}

/** The document as an Excel workbook (statements for AOC-4, then every note that applies), prefilled. */
export const notesWorkbook = (tenantId: string, obligationId: string) => inPack(tenantId, obligationId, () => notesWorkbookIn(tenantId, obligationId));
async function notesWorkbookIn(tenantId: string, obligationId: string) {
  const { out, data, fixed } = await built(tenantId, obligationId);
  const src = await notesSources(tenantId, obligationId);
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...src.defaults, ...src.saved })) if (v !== '') merged[k] = v;
  const c = src.ctx.client as any;
  const cost = pack().id === 'cost2019';
  const form = cost ? 'CRA-4' : 'AOC-4 XBRL';
  const buffer = await buildWorkbook({
    meta: { obligationId, form, client: c.name, fyLabel: fyLabel(src.ob.fy), pack: pack().id, packTitle: pack().title, nature: nature() },
    notes: out.statuses.map((st) => { const note = noteByKey(st.key)!; return { note, status: st.status, value: decode(note, merged) }; }),
    fixed, firstYear: data.firstYear,
    statements: cost ? undefined : { kind: nature(), values: (src.ob.formData ?? {}) as Record<string, string>, opening: pack().id === 'indas2017' },
  });
  const fileName = `${form} ${isConsolidated() ? 'consolidated ' : ''}${c.name} ${fyLabel(src.ob.fy)}.xlsx`.replace(/[^\w .&-]/g, '');
  return { buffer, fileName };
}

/** Uploads a filled workbook: every cell is checked first; nothing is saved unless all of it is right. */
export const importNotesWorkbook = (tenantId: string, obligationId: string, file: { buffer: Buffer; originalname: string }) => inPack(tenantId, obligationId, () => importNotesWorkbookIn(tenantId, obligationId, file));
async function importNotesWorkbookIn(tenantId: string, obligationId: string, file: { buffer: Buffer; originalname: string }) {
  if (kindOf((file as any).mimetype ?? '', file.originalname) !== 'sheet') throw new HttpError(400, refusal(file.originalname).startsWith('Old') ? refusal(file.originalname) : 'Upload the Statutra workbook (.xlsx) downloaded from this filing');
  const { out, data } = await built(tenantId, obligationId);
  let read;
  try { read = await readWorkbook(file.buffer, notes(), { firstYear: data.firstYear }); }
  catch (e: any) { throw new HttpError(400, e?.message ?? 'This workbook couldn’t be opened'); }
  if (read.meta.obligationId !== obligationId) throw new HttpError(400, read.meta.obligationId ? 'This workbook is for another filing. Download the workbook from this filing and fill that in.' : 'This isn’t a Statutra workbook. Download it from this filing (XBRL → Download workbook) and fill that in.');
  if (read.meta.pack !== pack().id || read.meta.nature !== nature()) throw new HttpError(400, `This workbook was made for the ${read.meta.nature ?? 'other'} document in ${read.meta.packTitle ?? 'another taxonomy'}. Download it again for this document.`);
  if (read.problems.length) throw new HttpError(400, `${read.problems.length} cell${read.problems.length === 1 ? '' : 's'} to fix in the workbook — nothing was saved`, Object.fromEntries(read.problems.slice(0, 20).map((p, i) => [`${i + 1}. ${p.where}`, p.text])));
  let statementsSaved = 0;
  if (read.statements && pack().id !== 'cost2019') {
    if (read.statements.kind !== nature()) throw new HttpError(400, 'The statements in this workbook are for the other document');
    const fd = (await notesSources(tenantId, obligationId)).ob.formData ?? {};
    const changed = Object.fromEntries(Object.entries(read.statements.values).filter(([k, v]) => ((fd as any)[k] ?? '') !== v));
    if (Object.keys(changed).length) await saveInputs(tenantId, obligationId, changed);
    statementsSaved = Object.keys(changed).length;
  }
  // Notes after the statements, so values equal to the new figures aren't stored twice.
  const src = await notesSources(tenantId, obligationId);
  let next = { ...src.saved };
  const summary: { key: string; title: string; values: number }[] = [];
  const skipped = [...read.skipped];
  for (const [key, value] of read.notes) {
    const note = noteByKey(key)!;
    if (out.statuses.find((s) => s.key === key)?.status === 'na') { skipped.push(`[${note.role}] ${note.title}`); continue; }
    const { keys } = encode(note, value);
    next = replaceNote(next, src.defaults, note, keys);
    summary.push({ key, title: `[${note.role}] ${note.title}`, values: Object.keys(keys).length });
  }
  await db.update(o).set({ [isConsolidated() ? 'xbrlNotesCfs' : 'xbrlNotes']: next, updatedAt: new Date() }).where(eq(o.id, src.ob.id));
  return { notes: summary, values: summary.reduce((s, n) => s + n.values, 0), statements: statementsSaved, skipped };
}
