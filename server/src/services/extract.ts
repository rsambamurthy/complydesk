/**
 * Reading documents into forms: upload → read (AI) → a person reviews → apply through the normal services.
 * Nothing is written to the client master or a filing until `apply` / `attach`, and every write goes through
 * services/clients.ts with the shared validators, exactly as if typed.
 */
import { and, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, schema, HttpError, notFound, logger } from '../lib/core.js';
import type { StaffCtx } from '../auth/session.js';
import { storage } from '../lib/storage.js';
import { auditorInput, clientInput, clientShape, personInput, personShape, shareholderInput, fieldErrors } from '../lib/validators.js';
import { DOC_TYPES, type DocType } from '../extract/doctypes.js';
import { normalise, nameMatch, type Context } from '../extract/normalise.js';
import { readDocument, readCertificate, readerName } from '../extract/reader.js';
import { assertFeature } from './subscription.js';
import { extensionOf, FileError, kindOf, refusal, storedType } from '../extract/fileText.js';
import { getClient, createClient, updateClient, peopleSvc, shareholdersSvc, auditorsSvc, setYear } from './clients.js';
import { syncClient, rulesFor } from '../compliance/sync.js';
import { addEvent } from './obligations.js';
import { saveInputs } from './eforms.js';
import { BS_LINES, fsKey, linesOf, type Col, type StatementsKind } from '../financials/statements.js';

/** Filings that carry financial statements. */
export const AOC4_CODES = ['AOC4', 'AOC4_OPC', 'AOC4_XBRL', 'AOC4_CFS'];

const { extractions: x, attachments, obligations, people, shareholders, auditors } = schema;
export const dailyLimit = () => Number(process.env.EXTRACT_DAILY_LIMIT) || 200;
/** Reading documents is on when the AI key is set and the firm hasn't switched AI off (Administration → Settings). */
/** AI reading is on: the key is set, the firm hasn't switched it off, and (when known) the plan includes it. */
export const extractEnabled = (t: { settings: { aiEnabled?: boolean } }, plan?: { ai: boolean }) => readerName() !== null && t.settings.aiEnabled !== false && plan?.ai !== false;
export const AI_OFF = 'Reading documents with AI is off (switched off for your firm, or the AI key isn’t set up) — enter the details by hand.';

/** Documents read per workspace per day (AI calls cost money). Shared by reading and the reviewer check. Pages read from the MCA portal by the extension don't count. */
export async function assertDailyLimit(tenantId: string) {
  await assertFeature(tenantId, 'ai');
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(x).where(and(eq(x.tenantId, tenantId), gte(x.createdAt, today), sql`coalesce(${x.model}, '') <> 'mca-portal'`));
  if (n >= dailyLimit()) throw new HttpError(429, `Your workspace has read ${n} documents today — the daily limit. Try again tomorrow.`);
}

/** Context that sharpens the checks: the client's CIN, the filing's form. */
async function contextFor(tenantId: string, clientId?: string | null, obligationId?: string | null) {
  if (obligationId) {
    const [o] = await db.select().from(obligations).where(and(eq(obligations.id, obligationId), eq(obligations.tenantId, tenantId)));
    if (!o) throw notFound('Filing not found');
    const c = await getClient(tenantId, o.clientId);
    return { clientId: c.id, obligationId: o.id, ctx: { clientCin: c.cin, obligationForm: o.form, obligationFy: o.fy, paidUpOnRecord: c.paidUpCapital === null ? null : Number(c.paidUpCapital), filesXbrl: !!c.flags?.xbrl } as Context };
  }
  if (clientId) { const c = await getClient(tenantId, clientId); return { clientId: c.id, obligationId: null, ctx: { clientCin: c.cin } }; }
  return { clientId: null, obligationId: null, ctx: {} };
}

export async function readUpload(staff: StaffCtx, input: { docType: DocType; file: { buffer: Buffer; mimetype: string; originalname: string; size: number }; clientId?: string | null; obligationId?: string | null }) {
  if (!extractEnabled(staff.tenant)) throw new HttpError(503, AI_OFF);
  if (DOC_TYPES[input.docType].hidden) throw new HttpError(400, 'Pick what kind of document this is');
  const kind = kindOf(input.file.mimetype, input.file.originalname);
  if (!kind) throw new HttpError(400, refusal(input.file.originalname));
  const mime = storedType(kind, input.file.mimetype);
  const tenantId = staff.tenant.id;
  await assertDailyLimit(tenantId);
  const { clientId, obligationId, ctx } = await contextFor(tenantId, input.clientId, input.obligationId);
  let guide = '';
  if (input.docType === 'BOARD_PAPERS') {
    if (!clientId) throw new HttpError(400, 'Open the client first, then read its board papers');
    Object.assign(ctx, await eventContext(tenantId, clientId));
    guide = 'Filing codes you may use:\n' + (ctx as Context).eventRules!.map((r) => `${r.code} — ${r.form}: ${r.title} (${r.event ?? ''})`).join('\n');
  }

  const ext = extensionOf(kind, mime);
  const key = `${tenantId}/extract/${randomUUID()}.${ext}`;
  await (await storage()).put(key, input.file.buffer, mime);
  const fileName = input.file.originalname.replace(/[^\w.\- ()&]+/g, '_').slice(0, 150) || `document.${ext}`;
  const [row] = await db.insert(x).values({ tenantId, userId: staff.user.id, docType: input.docType, clientId, obligationId, fileName, contentType: mime, size: input.file.size, storageKey: key, status: 'READ' }).returning();
  try {
    const out = await readDocument(input.docType, input.file.buffer, mime, guide, fileName);
    const read = normalise(input.docType, out.raw, ctx);
    await db.update(x).set({ result: read as any, model: out.model, inputTokens: out.inputTokens ?? null, outputTokens: out.outputTokens ?? null }).where(eq(x.id, row.id));
    return { id: row.id, docType: input.docType, fileName, ...read };
  } catch (e: any) {
    logger.error({ err: e?.message ?? e }, 'document read failed');
    await db.update(x).set({ status: 'FAILED', error: String(e?.message ?? e).slice(0, 500) }).where(eq(x.id, row.id));
    if (e instanceof FileError) throw new HttpError(400, e.message);
    throw new HttpError(502, 'Couldn’t read this document. Try a clearer copy, or type the details in.');
  }
}

/** What board papers are matched against: the firm's event filings, the client's people and its calendar. */
async function eventContext(tenantId: string, clientId: string) {
  const [client] = await db.select({ companyType: schema.clients.companyType }).from(schema.clients).where(eq(schema.clients.id, clientId));
  // Only the filings for this kind of client (an LLP's partner change is Form 4, not DIR-12).
  const eventRules = (await rulesFor(tenantId)).filter((r) => r.due.kind === 'AFTER_EVENT' && r.active !== false && (!r.applies?.types?.length || r.applies.types.includes(client?.companyType ?? 'PRIVATE')))
    .map((r) => ({ code: r.code, form: r.form, title: r.title, event: r.event ?? null, days: (r.due as { days: number }).days }));
  const ppl = await db.select({ id: people.id, name: people.name, din: people.din, designation: people.designation, ceasedOn: people.ceasedOn }).from(people).where(eq(people.clientId, clientId));
  const existing = await db.select({ ruleCode: obligations.ruleCode, eventDate: obligations.eventDate, personId: obligations.personId }).from(obligations).where(and(eq(obligations.clientId, clientId), isNotNull(obligations.eventDate)));
  return { eventRules, people: ppl, existing };
}

/** Paid-up capital on file for the client of a filing (the statements' share capital is checked against it). */
export async function paidUpFor(tenantId: string, obligationId: string) {
  const { clientId, ctx } = await contextFor(tenantId, null, obligationId);
  return { clientId: clientId!, amount: (ctx as Context).paidUpOnRecord ?? null };
}

/** A read waiting to be checked (e.g. MCA master data sent by the extension), for the review screen. */
export async function openRead(staff: StaffCtx, id: string) {
  const row = await getRead(staff.tenant.id, id);
  if (!staff.permissions.has(DOC_TYPES[row.docType as DocType].perm)) throw new HttpError(403, 'You don’t have permission to do this');
  return { id: row.id, docType: row.docType, fileName: row.fileName, clientId: row.clientId, ...(row.result as object) };
}

async function getRead(tenantId: string, id: string) {
  const [row] = await db.select().from(x).where(and(eq(x.id, id), eq(x.tenantId, tenantId)));
  if (!row) throw notFound('Document not found');
  if (row.status === 'FAILED') throw new HttpError(400, 'This document wasn’t read');
  if (row.status === 'APPLIED' || row.status === 'ATTACHED') throw new HttpError(409, 'This document has already been used');
  return row;
}

/** Keeps the read document as a file on the client (or filing) it filled in. */
async function attachTo(staff: StaffCtx, row: typeof x.$inferSelect, entity: 'client' | 'obligation', entityId: string, clientId: string, status: 'APPLIED' | 'ATTACHED') {
  if (row.storageKey) await db.insert(attachments).values({ tenantId: row.tenantId, clientId, entity, entityId, fileName: row.fileName, contentType: row.contentType, size: row.size, storageKey: row.storageKey, uploadedById: staff.user.id, uploadedByName: staff.user.name });
  await db.update(x).set({ status, clientId }).where(eq(x.id, row.id));
}

/** Validates every row first (so nothing is half-saved); errors come back as { "directors.1.din": "…" }. */
function check<T extends z.ZodTypeAny>(schemaOf: T, value: unknown, prefix: string, errs: Record<string, string>): z.output<T> | null {
  const r = schemaOf.safeParse(value);
  if (r.success) return r.data;
  for (const [k, v] of Object.entries(fieldErrors(r.error))) errs[`${prefix}.${k}`] = v;
  return null;
}
const fail = (errs: Record<string, string>) => { if (Object.keys(errs).length) throw new HttpError(400, 'Please check the highlighted fields', errs); };
const rows = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, any>[];
const keep = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''));

/** Adds directors / KMP not already on file (same DIN, or same name when there's no DIN). */
async function addPeople(tenantId: string, clientId: string, list: z.output<typeof personInput>[]) {
  const have = await db.select().from(people).where(eq(people.clientId, clientId));
  let added = 0;
  for (const p of list) {
    if (have.some((h) => (p.din && h.din === p.din) || (!p.din && nameMatch(h.name, p.name) >= 0.99))) continue;
    await peopleSvc.add(tenantId, clientId, p, { sync: false }); added++;
  }
  return added;
}

export async function applyRead(staff: StaffCtx, id: string, body: Record<string, any>) {
  const tenantId = staff.tenant.id;
  const row = await getRead(tenantId, id);
  const docType = row.docType as DocType;
  if (!staff.permissions.has(DOC_TYPES[docType].perm)) throw new HttpError(403, 'You don’t have permission to do this');
  const errs: Record<string, string> = {};
  const clientId: string | null = body.clientId ?? row.clientId;
  if (clientId) await getClient(tenantId, clientId);

  switch (docType) {
    case 'MCA_MASTER':
    case 'INCORPORATION': {
      const directors = rows(body.directors).map((d, i) => check(personInput, d, `directors.${i}`, errs));
      if (clientId) {
        const changes = check(clientShape.partial(), keep(body.client ?? {}), 'client', errs);
        fail(errs);
        if (changes && Object.keys(changes).length) await updateClient(tenantId, clientId, changes);
        const added = await addPeople(tenantId, clientId, directors as any);
        await syncClient(tenantId, clientId);
        await attachTo(staff, row, 'client', clientId, clientId, 'APPLIED');
        return { clientId, added };
      }
      const client = check(clientInput, { ...body.client, ownerId: body.client?.ownerId ?? null }, 'client', errs);
      fail(errs);
      const c = await createClient(tenantId, client!, { sync: false });
      const added = await addPeople(tenantId, c.id, directors as any);
      await syncClient(tenantId, c.id);
      await attachTo(staff, row, 'client', c.id, c.id, 'APPLIED');
      return { clientId: c.id, added, created: true };
    }
    case 'MGT7': {
      if (!clientId) throw new HttpError(400, 'Which client is this for?');
      const holders = rows(body.shareholders).map((s, i) => check(shareholderInput, s, `shareholders.${i}`, errs));
      const directors = rows(body.directors).map((d, i) => check(personInput, d, `directors.${i}`, errs));
      const auditor = body.auditor ? check(auditorInput, { current: true, ...body.auditor }, 'auditor', errs) : null;
      const fy = Number(body.fy);
      if (body.agmDate && !(fy >= 2000 && fy <= 2100)) errs.fy = 'Which financial year is this return for?';
      fail(errs);
      if (body.replaceShareholders && holders.length) await db.delete(shareholders).where(and(eq(shareholders.clientId, clientId), eq(shareholders.tenantId, tenantId)));
      for (const s of holders) await shareholdersSvc.add(tenantId, clientId, s!, { sync: false });
      const added = await addPeople(tenantId, clientId, directors as any);
      if (auditor) {
        const have = await db.select().from(auditors).where(eq(auditors.clientId, clientId));
        if (!have.some((a) => (auditor.frn && a.frn === auditor.frn) || nameMatch(a.firmName, auditor.firmName) >= 0.75)) await auditorsSvc.add(tenantId, clientId, auditor, { sync: false });
      }
      if (body.agmDate) await setYear(tenantId, clientId, fy, { agmDate: body.agmDate });
      await syncClient(tenantId, clientId);
      await attachTo(staff, row, 'client', clientId, clientId, 'APPLIED');
      return { clientId, added, shareholders: holders.length };
    }
    case 'FINANCIALS': {
      if (!clientId) throw new HttpError(400, 'Which client is this for?');
      const c = await getClient(tenantId, clientId);
      const changes = check(clientShape.partial(), keep({ paidUpCapital: body.paidUpCapital, smallCompany: typeof body.smallCompany === 'boolean' ? body.smallCompany : undefined, flags: body.flags ? { ...c.flags, ...body.flags } : undefined }), 'client', errs);
      fail(errs);
      if (Object.keys(changes!).length) await updateClient(tenantId, clientId, changes!);
      await attachTo(staff, row, 'client', clientId, clientId, 'APPLIED');
      return { clientId };
    }
    case 'AUDITOR': {
      if (!clientId) throw new HttpError(400, 'Which client is this for?');
      const a = check(auditorInput, body.auditor, 'auditor', errs);
      fail(errs);
      if (a!.current) await db.update(auditors).set({ current: false }).where(and(eq(auditors.clientId, clientId), eq(auditors.tenantId, tenantId)));
      await auditorsSvc.add(tenantId, clientId, a!);
      await attachTo(staff, row, 'client', clientId, clientId, 'APPLIED');
      return { clientId };
    }
    case 'BOARD_PAPERS': {
      if (!clientId) throw new HttpError(400, 'Which client is this for?');
      const list = rows(body.events);
      if (!list.length) throw new HttpError(400, 'Tick at least one filing');
      const ppl = await db.select().from(people).where(eq(people.clientId, clientId));
      const newPeople = new Map<string, z.output<typeof personInput>>();
      list.forEach((e, i) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(e.eventDate ?? '')) errs[`events.${i}.eventDate`] = 'Enter the date';
        if (e.personAction === 'ADD') {
          const p = check(personInput, { ...e.person, appointedOn: e.eventDate }, `events.${i}.person`, errs);
          if (p) newPeople.set(p.din ?? p.name.toLowerCase(), p);
        }
        if (e.personAction === 'CEASE' && !ppl.some((p) => p.id === e.personId)) errs[`events.${i}.person`] = 'Pick a director of this client';
        if (e.personId && e.personAction !== 'CEASE' && !ppl.some((p) => p.id === e.personId)) errs[`events.${i}.person`] = 'Pick a director of this client';
      });
      fail(errs);
      const made = new Map<string, string>();
      let peopleAdded = 0; let peopleCeased = 0; let added = 0; let skipped = 0;
      for (const [k, p] of newPeople) {
        const have = ppl.find((h) => (p.din && h.din === p.din) || nameMatch(h.name, p.name) >= 0.99);
        made.set(k, have?.id ?? (await peopleSvc.add(tenantId, clientId, p, { sync: false })).id);
        if (!have) peopleAdded++;
      }
      for (const e of list) {
        let personId: string | null = e.personId ?? null;
        if (e.personAction === 'ADD') personId = made.get(e.person?.din || String(e.person?.name ?? '').trim().toLowerCase()) ?? null;
        if (e.personAction === 'CEASE') {
          const who = ppl.find((p) => p.id === e.personId)!;
          if (!who.ceasedOn) { await db.update(people).set({ ceasedOn: e.eventDate }).where(eq(people.id, who.id)); who.ceasedOn = e.eventDate; peopleCeased++; }
        }
        try { await addEvent(tenantId, clientId, { ruleCode: e.ruleCode, eventDate: e.eventDate, label: String(e.summary ?? e.ruleCode).slice(0, 180), personId }); added++; }
        catch (x) { if (x instanceof HttpError && x.status === 409) skipped++; else throw x; }
      }
      await syncClient(tenantId, clientId);
      await attachTo(staff, row, 'client', clientId, clientId, 'APPLIED');
      return { clientId, added, skipped, peopleAdded, peopleCeased };
    }
    case 'FIN_STATEMENTS': {
      // The figures go on the AOC-4 filing (its form data), through the form pack like typed values.
      const obligationId: string | null = body.obligationId ?? row.obligationId;
      if (!obligationId) throw new HttpError(400, 'Open the AOC-4 filing, then read its financial statements');
      const [ob] = await db.select().from(obligations).where(and(eq(obligations.id, obligationId), eq(obligations.tenantId, tenantId)));
      if (!ob || !AOC4_CODES.includes(ob.ruleCode)) throw new HttpError(400, 'Financial statements go on an AOC-4 filing');
      // Standalone or consolidated: as chosen; AOC-4 CFS carries only consolidated statements.
      const kind: StatementsKind = ob.ruleCode === 'AOC4_CFS' || body.statements === 'consolidated' ? 'consolidated' : 'standalone';
      if (kind === 'consolidated' && ob.ruleCode !== 'AOC4_CFS') {
        const c = await getClient(tenantId, ob.clientId);
        if (ob.ruleCode !== 'AOC4_XBRL' || !c.flags?.consolidated) throw new HttpError(400, 'Consolidated statements go on AOC-4 CFS, or on AOC-4 XBRL for a client marked as having subsidiaries, associates or joint ventures');
      }
      const values: Record<string, string> = {};
      const bsKeys = new Set(BS_LINES.map((l) => l.key));
      for (const l of linesOf(kind)) for (const y of (bsKeys.has(l.key) ? ['cy', 'py', 'py0'] : ['cy', 'py']) as Col[]) {
        const v = body.figures?.[l.key]?.[y];
        if (v === null || v === undefined || v === '') { values[fsKey(l.key, y, kind)] = ''; continue; }
        const x = Number(String(v).replace(/,/g, ''));
        if (!Number.isFinite(x)) { errs[`fs.${l.key}`] = 'Enter a number'; continue; }
        values[fsKey(l.key, y, kind)] = String(Math.round(x));
      }
      fail(errs);
      await saveInputs(tenantId, ob.id, values);
      if (body.filesXbrl === true) {
        const c = await getClient(tenantId, ob.clientId);
        if (!c.flags?.xbrl) await updateClient(tenantId, c.id, { flags: { ...c.flags, xbrl: true } });
      }
      await attachTo(staff, row, 'obligation', ob.id, ob.clientId, 'APPLIED');
      return { clientId: ob.clientId, obligationId: ob.id };
    }
    case 'SRN_CHALLAN':
      throw new HttpError(400, 'A challan is attached to its filing, not applied');
    case 'DRAFT_FORM':
      throw new HttpError(400, 'Draft forms are checked from the filing');
  }
}

/** Keeps the document on a filing (the challan) — the SRN / dates are then used in the filing's own step. */
export async function attachRead(staff: StaffCtx, id: string, obligationId: string) {
  const row = await getRead(staff.tenant.id, id);
  const { clientId } = await contextFor(staff.tenant.id, null, obligationId);
  await attachTo(staff, row, 'obligation', obligationId, clientId!, 'ATTACHED');
  return { ok: true };
}

/** DSC certificate files: holder + expiry, matched to the client's directors. No AI, nothing stored. */
export async function readDscFiles(tenantId: string, clientId: string, files: { buffer: Buffer; originalname: string }[]) {
  await getClient(tenantId, clientId);
  const list = await db.select({ id: people.id, name: people.name, dscExpiry: people.dscExpiry }).from(people).where(and(eq(people.clientId, clientId), sql`${people.ceasedOn} is null`));
  return files.map((f) => {
    try {
      const c = readCertificate(f.buffer);
      const best = list.map((p) => ({ p, score: nameMatch(p.name, c.holder ?? '') })).sort((a, b) => b.score - a.score)[0];
      return { file: f.originalname, ...c, personId: best && best.score >= 0.5 ? best.p.id : null, currentExpiry: best && best.score >= 0.5 ? best.p.dscExpiry : null };
    } catch (e: any) { return { file: f.originalname, error: e.message as string }; }
  });
}

export async function applyDsc(tenantId: string, clientId: string, updates: { personId: string; dscExpiry: string }[]) {
  await getClient(tenantId, clientId);
  const ids = updates.map((u) => u.personId);
  const mine = ids.length ? await db.select({ id: people.id }).from(people).where(and(eq(people.clientId, clientId), inArray(people.id, ids))) : [];
  if (mine.length !== new Set(ids).size) throw new HttpError(400, 'Pick directors of this client');
  for (const u of updates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(u.dscExpiry)) throw new HttpError(400, 'Expiry date missing');
    await db.update(people).set({ dscExpiry: u.dscExpiry }).where(eq(people.id, u.personId));
  }
  await syncClient(tenantId, clientId);
  return { updated: updates.length };
}

/** Nightly: drops files of documents read but never used (after 3 days). */
export async function purgeUnused() {
  const cutoff = new Date(Date.now() - 3 * 86400_000);
  const old = await db.select({ id: x.id, key: x.storageKey }).from(x).where(and(inArray(x.status, ['READ', 'FAILED']), isNotNull(x.storageKey), lt(x.createdAt, cutoff)));
  const st = await storage();
  for (const o of old) { await st.remove(o.key!).catch(() => {}); await db.update(x).set({ storageKey: null }).where(eq(x.id, o.id)); }
  return old.length;
}

export const docTypeList = () => Object.entries(DOC_TYPES).filter(([, d]) => !d.hidden).map(([key, d]) => ({ key, label: d.label, hint: d.hint, perm: d.perm }));
