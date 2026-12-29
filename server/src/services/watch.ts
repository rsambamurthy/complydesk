/**
 * MCA Watch: new MCA documents in, proposals out — Integrata applies each one.
 *
 *  1. Found: links from a listing page sent by the browser extension (MCA blocks servers, a person's browser isn't
 *     blocked), the daily server check of sources that answer servers (WATCH_SOURCES), or added by Integrata by hand.
 *     New items only (unique key); the extension also uploads the PDF it can open.
 *  2. Read: Claude reads the document with the list of built-in rules and answers in one tool call (watch/analyse.ts);
 *     without a key a stand-in reading, marked as such.
 *  3. Proposals: a draft regulatory update, rule changes, form changes, XBRL changes. Applying one is Integrata's step:
 *     a draft update (published from Regulatory updates as before), a rule change through services/rules.ts (history,
 *     every workspace re-synced), a developer brief for form / XBRL changes. Dismissing one is recorded too.
 * Documented in docs/mca-watch.md; smoke scripts/smoke-watch.ts.
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, HttpError, notFound, logger } from '../lib/core.js';
import { storage } from '../lib/storage.js';
import { aiMode, callTool } from '../lib/ai.js';
import { linksFromHtml, pickItems, hostAllowed, itemKey, sourceOf, SOURCE_LABEL, type PageLink, type PickedItem } from '../watch/items.js';
import { WATCH_RULES, WATCH_TOOL, developerBrief, mergeRule, mockReading, rulesList, toProposals, type Proposal, type Reading } from '../watch/analyse.js';
import { platformRules, ruleInput, savePlatformRule } from './rules.js';
import type { WatchItem } from '../db/schema.js';
import { saveUpdate, updateInput } from './regulatory.js';

const { watchItems: w } = schema;
const MAX_DOC = 15 * 1024 * 1024;
const DOC_TYPES = ['application/pdf', 'text/html', 'text/plain'];
const dailyAiLimit = () => Number(process.env.WATCH_AI_DAILY_LIMIT ?? 40);

/** Listing pages the server checks itself. MCA's own pages refuse servers, so they come through the extension. */
export const WATCH_SOURCES: { url: string; label: string; enabled: boolean; why?: string }[] = [
  { url: 'https://in.xbrl.org/', label: 'XBRL India (ICAI) — taxonomy drafts and announcements', enabled: true },
  { url: 'https://egazette.gov.in/', label: 'e-Gazette', enabled: false, why: 'Its certificate chain is incomplete; switch on once the intermediate certificate is added (NODE_EXTRA_CA_CERTS)' },
];
/** Pages a person opens on the MCA portal for the extension to send (shown in the extension and the console). */
export const MCA_PAGES = [
  { url: 'https://www.mca.gov.in/content/mca/global/en/acts-rules/ebooks/notifications.html', label: 'Notifications' },
  { url: 'https://www.mca.gov.in/content/mca/global/en/acts-rules/ebooks/circulars.html', label: 'Circulars' },
  { url: 'https://www.mca.gov.in/content/mca/global/en/notifications-tender/news-updates/notices.html', label: 'Notices and news' },
  { url: 'https://www.mca.gov.in/XBRL/', label: 'XBRL (taxonomy, business rules, validation tool)' },
];

// ---- 1. Found -------------------------------------------------------------------------------------------------
export const linksInput = z.object({
  pageUrl: z.string().trim().url().max(2000),
  links: z.array(z.object({ text: z.string().max(1000).default(''), href: z.string().max(2000), row: z.string().max(1000).optional() })).max(2000),
});

/** New items from a listing page; returns all picked, which are new, and which still need their document. */
export async function addLinks(via: 'EXTENSION' | 'SERVER', foundBy: string, input: z.output<typeof linksInput>) {
  if (!hostAllowed(input.pageUrl)) throw new HttpError(400, 'Only MCA, e-Gazette and XBRL India pages are watched');
  const picked = pickItems(input.links as PageLink[], input.pageUrl);
  if (!picked.length) return { found: 0, added: [] as { id: string; key: string; url: string; title: string }[], needDocument: [] as { id: string; url: string }[] };
  const added = await insertNew(picked, via, foundBy, input.pageUrl);
  const keys = picked.map((p) => p.key);
  const waiting = await db.select({ id: w.id, url: w.url }).from(w).where(and(inArray(w.key, keys), eq(w.status, 'NEW')));
  return { found: picked.length, added, needDocument: waiting.filter((x) => x.url && /\.pdf(\?|$)/i.test(x.url)).slice(0, 20) as { id: string; url: string }[] };
}

export async function waitingForDocument(id: string) {
  const [it] = await db.select({ status: w.status, storageKey: w.storageKey }).from(w).where(eq(w.id, id));
  return !!it && it.status === 'NEW' && !it.storageKey;
}

async function insertNew(items: PickedItem[], via: string, foundBy: string, pageUrl: string | null) {
  if (!items.length) return [];
  return db.insert(w).values(items.map((p) => ({ source: p.source, key: p.key, title: p.title, url: p.url, issuedOn: p.issuedOn, via, foundBy, pageUrl })))
    .onConflictDoNothing({ target: w.key }).returning({ id: w.id, key: w.key, url: w.url, title: w.title }) as Promise<{ id: string; key: string; url: string; title: string }[]>;
}

/** The document of an item (the extension's download of the PDF, or Integrata's upload). */
export async function attachDocument(id: string, file: { buffer: Buffer; mimetype: string }) {
  const [it] = await db.select().from(w).where(eq(w.id, id));
  if (!it) throw notFound('Item not found');
  if (file.buffer.length > MAX_DOC) throw new HttpError(400, 'The document is larger than 15 MB');
  const type = file.mimetype.split(';')[0];
  if (!DOC_TYPES.includes(type) && !(type === 'application/octet-stream' && file.buffer.subarray(0, 5).toString() === '%PDF-')) throw new HttpError(400, 'A PDF, HTML or text document');
  const pdf = type === 'application/pdf' || file.buffer.subarray(0, 5).toString() === '%PDF-';
  if (pdf) {
    const key = `platform/watch/${randomUUID()}.pdf`;
    await (await storage()).put(key, file.buffer, 'application/pdf');
    await db.update(w).set({ storageKey: key, contentType: 'application/pdf', status: it.status === 'NEW' || it.status === 'FAILED' ? 'READY' : it.status }).where(eq(w.id, id));
  } else {
    const text = type === 'text/html' ? linksText(file.buffer.toString('utf8')) : file.buffer.toString('utf8');
    await db.update(w).set({ text: text.slice(0, 200_000), contentType: 'text/plain', status: it.status === 'NEW' || it.status === 'FAILED' ? 'READY' : it.status }).where(eq(w.id, id));
  }
  return getItem(id);
}
const linksText = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export const manualInput = z.object({
  title: z.string().trim().min(5, 'Give it a title').max(300),
  url: z.string().trim().url('Enter a link').max(2000).nullish().or(z.literal('')).transform((v) => v || null),
  issuedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal('')).transform((v) => v || null),
  text: z.string().max(200_000).nullish().transform((v) => v?.trim() || null),
});
/** Added by Integrata: a title, a link and/or pasted text and/or a PDF. */
export async function addManual(by: string, input: z.output<typeof manualInput>, file?: { buffer: Buffer; mimetype: string }) {
  if (!input.text && !file && !input.url) throw new HttpError(400, 'Give a link, paste the text or attach the PDF');
  const key = input.url ? itemKey(input.url, input.title) : itemKey('', `${input.title} ${randomUUID()}`);
  const [dup] = input.url ? await db.select({ id: w.id }).from(w).where(eq(w.key, key)) : [];
  if (dup) throw new HttpError(409, 'This document is already in MCA Watch', { url: 'Already added' });
  const [row] = await db.insert(w).values({
    source: input.url ? sourceOf(input.url) : 'OTHER', key, title: input.title, url: input.url, issuedOn: input.issuedOn, via: 'MANUAL', foundBy: by,
    text: input.text, contentType: input.text ? 'text/plain' : null, status: input.text ? 'READY' : 'NEW',
  }).returning();
  if (file) await attachDocument(row.id, file);
  return getItem(row.id);
}

/** The daily server check: each enabled source's listing page → new items; documents fetched where the host answers. */
export async function checkSources() {
  const out: { url: string; ok: boolean; found?: number; added?: number; error?: string }[] = [];
  for (const s of WATCH_SOURCES.filter((x) => x.enabled)) {
    try {
      const html = await fetchText(s.url);
      const r = await addLinks('SERVER', 'server', { pageUrl: s.url, links: linksFromHtml(html) });
      for (const it of r.needDocument.slice(0, 10)) await fetchDocument(it.id, it.url).catch((e) => logger.warn({ err: e.message, url: it.url }, 'watch: document fetch failed'));
      out.push({ url: s.url, ok: true, found: r.found, added: r.added.length });
    } catch (e) {
      out.push({ url: s.url, ok: false, error: (e as Error).message });
      logger.warn({ err: (e as Error).message, url: s.url }, 'watch: source check failed');
    }
  }
  return out;
}

const UA = 'Statutra-MCA-Watch/1.0 (+mailto:info@integratatech.ai)';
async function fetchText(url: string) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).hostname}`);
  return (await r.text()).slice(0, 3_000_000);
}
async function fetchDocument(id: string, url: string) {
  if (!hostAllowed(url)) return;
  const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  await attachDocument(id, { buffer: buf, mimetype: r.headers.get('content-type') ?? 'application/octet-stream' });
}

// ---- 2. Read ----------------------------------------------------------------------------------------------------
async function aiReadsToday() {
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(w).where(and(gte(w.analysedAt, today), sql`coalesce(${w.model}, '') not in ('', 'stand-in')`));
  return n;
}

/** Reads one item (its PDF, its text, or — with neither — its title and link only, said so in the reading). */
export async function analyse(id: string) {
  const [it] = await db.select().from(w).where(eq(w.id, id));
  if (!it) throw notFound('Item not found');
  if (it.status === 'DONE' || it.status === 'IGNORED') throw new HttpError(400, 'This item is closed');
  const rules = (await platformRules()).filter((r) => r.active);
  const codes = new Set(rules.map((r) => r.code));
  const mode = aiMode();
  let reading: Reading; let model: string;
  try {
    if (mode !== 'claude') {
      reading = mockReading(it.title, it.text ?? '');
      model = 'stand-in';
    } else {
      if ((await aiReadsToday()) >= dailyAiLimit()) throw new HttpError(429, `MCA Watch has read ${dailyAiLimit()} documents today — the daily limit (WATCH_AI_DAILY_LIMIT).`);
      const content: any[] = [];
      if (it.storageKey) content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: (await (await storage()).read(it.storageKey)).toString('base64') } });
      const head = `Title: ${it.title}\nSource: ${SOURCE_LABEL[it.source as keyof typeof SOURCE_LABEL] ?? it.source}${it.url ? `\nLink: ${it.url}` : ''}${it.issuedOn ? `\nListed on: ${it.issuedOn}` : ''}`;
      const body = it.text ? `\n<document>\n${it.text.slice(0, 80_000)}\n</document>` : it.storageKey ? '' : '\n(Only the title and link are available — say so in "why" and keep the reading to what the title states.)';
      content.push({ type: 'text', text: `${head}${body}\n\nBuilt-in compliance rules (code: form — title | current values):\n${rulesList(rules)}\n\nRead it and call record_reading.` });
      const r = await callTool<Reading>({ system: [{ text: WATCH_RULES }], tool: WATCH_TOOL, maxTokens: 4000, timeoutMs: 180_000, messages: [{ role: 'user', content }] });
      reading = r.input; model = r.model;
    }
    const proposals = toProposals(reading, codes);
    await db.update(w).set({ analysis: { reading, proposals, documentRead: !!(it.storageKey || it.text) }, model, error: null, status: 'ANALYSED', analysedAt: new Date() }).where(eq(w.id, id));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    logger.error({ err: (e as Error).message, id }, 'watch: reading failed');
    await db.update(w).set({ status: 'FAILED', error: String((e as Error).message).slice(0, 500) }).where(eq(w.id, id));
    throw new HttpError(502, 'Couldn’t read this document. Try again, or attach the PDF.');
  }
  return getItem(id);
}

/** The daily job: check server sources, then read what is waiting (documents first), within the AI limit. */
export async function runDaily() {
  const sources = await checkSources();
  const waiting = await db.select({ id: w.id }).from(w).where(inArray(w.status, ['READY', 'NEW'])).orderBy(sql`case when ${w.status} = 'READY' then 0 else 1 end`, w.foundAt).limit(15);
  let read = 0;
  for (const x of waiting) {
    try { await analyse(x.id); read++; } catch (e) { if (e instanceof HttpError && e.status === 429) break; }
  }
  return { sources, read };
}

// ---- 3. Proposals -------------------------------------------------------------------------------------------
const proposalsOf = (it: WatchItem) => ((it.analysis?.proposals ?? []) as Proposal[]);

/** Applies one proposal. Rule changes go live for every firm (through services/rules.ts, with history). */
export async function applyProposal(id: string, index: number, by: string) {
  const [it] = await db.select().from(w).where(eq(w.id, id));
  if (!it) throw notFound('Item not found');
  const p = proposalsOf(it)[index];
  if (!p) throw notFound('Proposal not found');
  if (it.actions[index]) throw new HttpError(400, 'Already done');
  let ref: string | null = null; let note: string | null = null;
  if (p.kind === 'REG_UPDATE') {
    const d = p.draft;
    const input = updateInput.parse({ title: d.title, source: d.source || SOURCE_LABEL[it.source as keyof typeof SOURCE_LABEL], url: it.url, issuedOn: d.issuedOn ?? it.issuedOn, effectiveFrom: d.effectiveFrom, summary: d.summary.length >= 20 ? d.summary : `${d.summary} — see the source document.`, actions: d.actions.join('\n') || null, applies: d.applies, forms: d.forms, impact: d.impact });
    ref = (await saveUpdate(null, input, by)).id;
    note = 'Draft regulatory update created — check and publish it under Regulatory updates.';
  } else if (p.kind === 'RULE_CHANGE') {
    const cur = (await platformRules()).find((r) => r.code === p.code);
    if (!cur) throw new HttpError(400, `Rule ${p.code} no longer exists`);
    const merged = mergeRule({ form: cur.form, title: cur.title, law: cur.law, applies: cur.applies, due: cur.due, lateFee: cur.lateFee, event: cur.event, notes: cur.notes, effectiveFrom: cur.effectiveFrom, effectiveTo: cur.effectiveTo, active: cur.active }, p.patch);
    const parsed = ruleInput.safeParse(merged);
    if (!parsed.success) throw new HttpError(400, 'The proposed change isn’t a valid rule — edit the rule by hand under Compliance rules', Object.fromEntries(parsed.error.issues.slice(0, 20).map((i) => [i.path.join('.') || 'rule', i.message])));
    await savePlatformRule(p.code, { ...parsed.data, notes: [cur.notes, `Changed from MCA Watch: ${it.title}`].filter(Boolean).join('\n').slice(0, 2000) }, by);
    ref = p.code; note = 'Rule changed for every firm (history kept; revert under Compliance rules).';
  } else {
    note = developerBrief(p, it);
  }
  const actions = { ...it.actions, [index]: { status: 'APPLIED', ref, by, at: new Date().toISOString(), note } };
  await db.update(w).set({ actions, status: closedIf(it, actions) }).where(eq(w.id, id));
  return getItem(id);
}

export async function dismissProposal(id: string, index: number, by: string, note?: string | null) {
  const [it] = await db.select().from(w).where(eq(w.id, id));
  if (!it) throw notFound('Item not found');
  if (!proposalsOf(it)[index]) throw notFound('Proposal not found');
  if (it.actions[index]) throw new HttpError(400, 'Already done');
  const actions = { ...it.actions, [index]: { status: 'DISMISSED', by, at: new Date().toISOString(), note: note ?? null } };
  await db.update(w).set({ actions, status: closedIf(it, actions) }).where(eq(w.id, id));
  return getItem(id);
}
/** Every proposal handled → DONE. */
const closedIf = (it: WatchItem, actions: Record<string, unknown>) => (proposalsOf(it).every((_, i) => actions[i]) ? 'DONE' : it.status);

export async function setStatus(id: string, status: 'IGNORED' | 'READY', by: string) {
  const [it] = await db.select().from(w).where(eq(w.id, id));
  if (!it) throw notFound('Item not found');
  const next = status === 'READY' ? (it.storageKey || it.text ? 'READY' : 'NEW') : 'IGNORED';
  await db.update(w).set({ status: next, error: null, actions: status === 'IGNORED' ? { ...it.actions, ignored: { status: 'IGNORED', by, at: new Date().toISOString() } } : it.actions }).where(eq(w.id, id));
  return getItem(id);
}

// ---- Reading the list --------------------------------------------------------------------------------------
export async function listItems(status?: string) {
  const rows = await db.select().from(w).where(status ? inArray(w.status, status.split(',')) : undefined).orderBy(desc(w.foundAt)).limit(300);
  return rows.map(summary);
}
const summary = (it: WatchItem) => ({
  id: it.id, source: it.source, sourceLabel: SOURCE_LABEL[it.source as keyof typeof SOURCE_LABEL] ?? it.source, title: it.title, url: it.url, issuedOn: it.issuedOn,
  via: it.via, status: it.status, foundAt: it.foundAt, hasDocument: !!(it.storageKey || it.text), relevant: it.analysis?.reading?.relevant ?? null,
  impact: it.analysis?.reading?.impact ?? null, proposals: proposalsOf(it).length, open: proposalsOf(it).filter((_, i) => !it.actions[i]).length,
});
export async function getItem(id: string) {
  const [it] = await db.select().from(w).where(eq(w.id, id));
  if (!it) throw notFound('Item not found');
  return { ...summary(it), foundBy: it.foundBy, pageUrl: it.pageUrl, error: it.error, model: it.model, analysedAt: it.analysedAt, reading: it.analysis?.reading ?? null, documentRead: it.analysis?.documentRead ?? null, proposals: proposalsOf(it).map((p, i) => ({ ...p, index: i, action: it.actions[i] ?? null })), textPreview: it.text?.slice(0, 2000) ?? null };
}
export async function documentOf(id: string) {
  const [it] = await db.select().from(w).where(eq(w.id, id));
  if (!it?.storageKey) throw notFound('No document');
  return { key: it.storageKey, fileName: `${it.title.replace(/[^\w.\- ()&]+/g, '_').slice(0, 100)}.pdf` };
}
export const watchOverview = () => ({ sources: WATCH_SOURCES, mcaPages: MCA_PAGES, aiMode: aiMode() ? (aiMode() === 'claude' ? 'claude' : 'stand-in') : 'stand-in' });
