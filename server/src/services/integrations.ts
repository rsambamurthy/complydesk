/**
 * Integrations (Integrata Standard §4): workspace API keys for the public API (`cd_…`, api-kit), webhook endpoints and
 * events. Events are `object.past_tense_verb` in the api-kit envelope, signed with X-Integrata-* headers, delivered by
 * a pg-boss job with the kit's retry schedule; every attempt is in the delivery log (Administration → Integrations).
 */
import { and, desc, eq, isNull } from 'drizzle-orm';
import { envelope, newApiKey, newEventId, newSigningSecret, postWebhook, retryDelay, webhookHeaders, checkTarget, TARGET_MESSAGES } from '@integrata/api-kit';
import { z } from 'zod';
import { db, schema, HttpError, logger } from '../lib/core.js';
import { assertSecrets, box } from '../lib/secrets.js';
import type { Tenant } from '../db/schema.js';

const { apiKeys, webhookEndpoints: ep, webhookDeliveries: dl } = schema;
export const KEY_PREFIX = 'cd';
export const PRODUCT = 'complydesk';

/** Every event ComplyDesk sends, with what it means (shown when choosing events for a webhook). */
export const EVENTS: Record<string, string> = {
  'client.created': 'A client company was added',
  'filing.filed': 'A filing was filed with MCA (SRN entered)',
  'filing.approved': 'MCA approved a filing',
  'filing.resubmission_requested': 'MCA asked for a filing to be resubmitted',
  'meeting.held': 'A board or general meeting was marked held',
};

// ---- API keys ---------------------------------------------------------------------------------------------------
export async function listKeys(tenantId: string) {
  return db.select({ id: apiKeys.id, name: apiKeys.name, shown: apiKeys.shown, lastUsedAt: apiKeys.lastUsedAt, revokedAt: apiKeys.revokedAt, createdAt: apiKeys.createdAt })
    .from(apiKeys).where(eq(apiKeys.tenantId, tenantId)).orderBy(desc(apiKeys.createdAt));
}
export async function createKey(tenantId: string, userId: string, name: string) {
  const k = newApiKey(KEY_PREFIX);
  const [row] = await db.insert(apiKeys).values({ tenantId, name, keyHash: k.hash, shown: k.shown, createdById: userId }).returning();
  return { id: row.id, name: row.name, shown: row.shown, key: k.key };
}
export async function revokeKey(tenantId: string, id: string) {
  const [row] = await db.update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.id, id), eq(apiKeys.tenantId, tenantId), isNull(apiKeys.revokedAt))).returning();
  if (!row) throw new HttpError(404, 'API key not found');
}
/** The workspace a live key belongs to (bearerAuth lookup); notes when it was last used. */
export async function tenantForKey(hash: string): Promise<Tenant | null> {
  const [row] = await db.select({ k: apiKeys, t: schema.tenants }).from(apiKeys).innerJoin(schema.tenants, eq(schema.tenants.id, apiKeys.tenantId))
    .where(and(eq(apiKeys.keyHash, hash), isNull(apiKeys.revokedAt)));
  if (!row) return null;
  if (!row.k.lastUsedAt || Date.now() - row.k.lastUsedAt.getTime() > 60_000) await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.k.id));
  return row.t;
}

// ---- Webhooks ---------------------------------------------------------------------------------------------------
export const endpointInput = z.object({
  url: z.string().trim().url('Enter the full address, starting https://').max(500),
  events: z.array(z.enum(Object.keys(EVENTS) as [string, ...string[]])).min(1, 'Pick at least one event'),
  active: z.boolean().default(true),
});

export async function listEndpoints(tenantId: string) {
  return db.select({ id: ep.id, url: ep.url, events: ep.events, active: ep.active, createdAt: ep.createdAt }).from(ep).where(eq(ep.tenantId, tenantId)).orderBy(ep.createdAt);
}
export async function createEndpoint(tenantId: string, input: z.output<typeof endpointInput>) {
  assertSecrets('Webhooks');
  const bad = await checkTarget(input.url);
  if (bad) throw new HttpError(400, TARGET_MESSAGES[bad], { url: TARGET_MESSAGES[bad] });
  const secret = newSigningSecret();
  const [row] = await db.insert(ep).values({ tenantId, url: input.url, events: input.events, active: input.active, secretEnc: box.seal(secret) }).returning();
  return { id: row.id, url: row.url, events: row.events, active: row.active, secret };
}
export async function updateEndpoint(tenantId: string, id: string, input: z.output<typeof endpointInput>) {
  const bad = await checkTarget(input.url);
  if (bad) throw new HttpError(400, TARGET_MESSAGES[bad], { url: TARGET_MESSAGES[bad] });
  const [row] = await db.update(ep).set({ url: input.url, events: input.events, active: input.active }).where(and(eq(ep.id, id), eq(ep.tenantId, tenantId))).returning({ id: ep.id });
  if (!row) throw new HttpError(404, 'Webhook not found');
}
export async function deleteEndpoint(tenantId: string, id: string) {
  const [row] = await db.delete(ep).where(and(eq(ep.id, id), eq(ep.tenantId, tenantId))).returning({ id: ep.id });
  if (!row) throw new HttpError(404, 'Webhook not found');
}
export async function deliveries(tenantId: string, endpointId: string) {
  return db.select({ id: dl.id, eventId: dl.eventId, event: dl.event, attempt: dl.attempt, status: dl.status, httpStatus: dl.httpStatus, error: dl.error, ms: dl.ms, nextAt: dl.nextAt, createdAt: dl.createdAt, updatedAt: dl.updatedAt })
    .from(dl).where(and(eq(dl.tenantId, tenantId), eq(dl.endpointId, endpointId))).orderBy(desc(dl.createdAt)).limit(100);
}

/** Queue delivery jobs; set by jobs.ts so this module doesn't import the job queue (no cycle). */
let queue: (deliveryId: string, startAfter?: Date) => Promise<void> = async (id) => { await deliver(id); };
export const useQueue = (q: typeof queue) => { queue = q; };

/** Send an event to every active endpoint of the workspace that listens for it. Never throws (the work is done already). */
export async function emit(tenant: Pick<Tenant, 'id' | 'slug'>, event: string, data: unknown, only?: string) {
  try {
    const targets = (await db.select().from(ep).where(and(eq(ep.tenantId, tenant.id), eq(ep.active, true))))
      .filter((e) => (only ? e.id === only : e.events.includes(event)));
    if (!targets.length) return;
    const msg = envelope({ event, product: PRODUCT, tenant: tenant.slug, data, id: newEventId() });
    const body = JSON.stringify(msg);
    for (const t of targets) {
      const [d] = await db.insert(dl).values({ tenantId: tenant.id, endpointId: t.id, eventId: msg.id, event, body }).returning({ id: dl.id });
      await queue(d.id);
    }
  } catch (err) { logger.error({ err, event }, 'webhook emit failed'); }
}

/** One attempt (the job): sign, post, log; on failure plan the next try (1 min → 6 h) or give up. */
export async function deliver(deliveryId: string) {
  const [d] = await db.select().from(dl).where(eq(dl.id, deliveryId));
  if (!d || d.status === 'DELIVERED' || d.status === 'GAVE_UP') return;
  const [e] = await db.select().from(ep).where(eq(ep.id, d.endpointId));
  if (!e) return;
  const headers = webhookHeaders({ secret: box.open(e.secretEnc), body: d.body, event: d.event, delivery: d.id, product: 'ComplyDesk' });
  const r = await postWebhook(e.url, d.body, headers);
  const wait = r.ok ? null : retryDelay(d.attempt);
  await db.update(dl).set({
    status: r.ok ? 'DELIVERED' : wait ? 'FAILED' : 'GAVE_UP', httpStatus: r.status, response: r.response?.slice(0, 2000) ?? null, error: r.error, ms: r.ms,
    nextAt: wait ? new Date(Date.now() + wait * 1000) : null, updatedAt: new Date(),
  }).where(eq(dl.id, d.id));
  if (wait) {
    const [next] = await db.insert(dl).values({ tenantId: d.tenantId, endpointId: d.endpointId, eventId: d.eventId, event: d.event, body: d.body, attempt: d.attempt + 1 }).returning({ id: dl.id });
    await queue(next.id, new Date(Date.now() + wait * 1000));
  }
}

/** Send the same event again now (from the delivery log). */
export async function resend(tenantId: string, deliveryId: string) {
  const [d] = await db.select().from(dl).where(and(eq(dl.id, deliveryId), eq(dl.tenantId, tenantId)));
  if (!d) throw new HttpError(404, 'Delivery not found');
  const [next] = await db.insert(dl).values({ tenantId, endpointId: d.endpointId, eventId: d.eventId, event: d.event, body: d.body, attempt: 1 }).returning({ id: dl.id });
  await deliver(next.id);
  return (await db.select().from(dl).where(eq(dl.id, next.id)))[0];
}

/** A test event to one endpoint, delivered now. */
export async function testEndpoint(tenant: Tenant, endpointId: string) {
  const [e] = await db.select().from(ep).where(and(eq(ep.id, endpointId), eq(ep.tenantId, tenant.id)));
  if (!e) throw new HttpError(404, 'Webhook not found');
  const msg = envelope({ event: 'webhook.tested', product: PRODUCT, tenant: tenant.slug, data: { message: 'A test from ComplyDesk' } });
  const [d] = await db.insert(dl).values({ tenantId: tenant.id, endpointId: e.id, eventId: msg.id, event: msg.event, body: JSON.stringify(msg) }).returning({ id: dl.id });
  await deliver(d.id);
  return (await db.select().from(dl).where(eq(dl.id, d.id)))[0];
}
