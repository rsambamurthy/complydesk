/**
 * The public API, /api/v1 (Integrata Standard §4.2), with workspace API keys (`Authorization: Bearer cd_…`, made under
 * Administration → Integrations). Read-only for now: clients and their filings, paged (`page`, `pageSize` ≤ 200,
 * `total`) and pollable (`?since=`). camelCase JSON, UPPER_SNAKE codes, ISO 8601 dates, errors { error, code, details }.
 * OpenAPI 3.1 at /api/v1/openapi.json is generated from the same zod schemas.
 */
import { Router, type Request } from 'express';
import { and, asc, count, eq, gte, ilike, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ApiError, bearerAuth, listAnswer, ListQuery, openApi, pageOf, type ApiRoute } from '@integrata/api-kit';
import { db, schema, h } from '../lib/core.js';
import { KEY_PREFIX, tenantForKey } from '../services/integrations.js';
import { fyLabel } from '../compliance/dates.js';
import type { Tenant } from '../db/schema.js';

const { clients: c, obligations: o } = schema;
declare global { namespace Express { interface Request { apiTenant?: Tenant } } }
const tenantOf = (req: Request) => req.apiTenant!;

// ---- Shapes (also the OpenAPI document) --------------------------------------------------------------------------
const Client = z.object({
  id: z.string(), cin: z.string(), name: z.string(), companyType: z.enum(['PRIVATE', 'OPC', 'PUBLIC', 'LLP']), smallCompany: z.boolean(),
  incorporationDate: z.string().nullable(), email: z.string().nullable(), status: z.string(), createdAt: z.string(), updatedAt: z.string(),
});
const Filing = z.object({
  id: z.string(), clientId: z.string(), ruleCode: z.string(), form: z.string(), title: z.string(),
  financialYear: z.string().describe('e.g. FY 2025-26'), period: z.string().nullable(), dueDate: z.string(), provisional: z.boolean(),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'FILED', 'NOT_APPLICABLE']),
  stage: z.enum(['TODO', 'DATA', 'DRAFTED', 'REVIEW', 'CLIENT', 'READY', 'FILED', 'RESUBMIT', 'APPROVED', 'NA']),
  srn: z.string().nullable(), filedOn: z.string().nullable(), updatedAt: z.string(),
});
const page = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item), total: z.number(), page: z.number(), pageSize: z.number() });
const ClientQuery = ListQuery.extend({ q: z.string().max(100).optional().describe('Name or CIN contains') });
const FilingQuery = ListQuery.extend({
  clientId: z.string().optional(), status: z.enum(['OPEN', 'IN_PROGRESS', 'FILED', 'NOT_APPLICABLE']).optional(),
  dueFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), dueTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const clientOut = (x: typeof c.$inferSelect): z.infer<typeof Client> => ({
  id: x.id, cin: x.cin, name: x.name, companyType: x.companyType as 'PRIVATE' | 'OPC' | 'PUBLIC' | 'LLP', smallCompany: x.smallCompany,
  incorporationDate: x.incorporationDate, email: x.email, status: x.status, createdAt: x.createdAt.toISOString(), updatedAt: x.updatedAt.toISOString(),
});
const filingOut = (x: typeof o.$inferSelect): z.infer<typeof Filing> => ({
  id: x.id, clientId: x.clientId, ruleCode: x.ruleCode, form: x.form, title: x.title, financialYear: fyLabel(x.fy), period: x.periodLabel || null,
  dueDate: x.dueDate, provisional: x.provisional, status: x.status as any, stage: x.stage as any, srn: x.srn, filedOn: x.filedOn, updatedAt: x.updatedAt.toISOString(),
});

function parseQuery<T extends z.ZodTypeAny>(s: T, q: unknown): z.output<T> {
  const r = s.safeParse(q);
  if (!r.success) throw new ApiError(400, r.error.issues[0]?.message ?? 'Invalid query', 'INVALID_INPUT', r.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
}
const notFound = (what: string) => new ApiError(404, `${what} not found`, 'NOT_FOUND');

export const ROUTES: ApiRoute[] = [
  { method: 'get', path: '/clients', summary: 'List client companies', tags: ['Clients'], query: ClientQuery, response: page(Client) },
  { method: 'get', path: '/clients/:id', summary: 'One client company', tags: ['Clients'], response: Client },
  { method: 'get', path: '/filings', summary: 'List filings and meetings on the compliance calendar', tags: ['Filings'], query: FilingQuery, response: page(Filing) },
  { method: 'get', path: '/filings/:id', summary: 'One filing', tags: ['Filings'], response: Filing },
];
const spec = () => openApi({
  title: 'Statutra API', version: '1.0.0', keyPrefix: KEY_PREFIX, serverUrl: '/api/v1', routes: ROUTES,
  description: 'Client companies and their compliance calendar. Create a key under Administration → Integrations; send it as Authorization: Bearer cd_…. Events go to your webhooks, signed with X-Integrata-Signature.',
});

export const v1Router = Router();
v1Router.get('/openapi.json', (_req, res) => res.json(spec()));
v1Router.use(bearerAuth<Tenant>({ prefix: KEY_PREFIX, lookup: (hash) => tenantForKey(hash), attach: (req, t) => { req.apiTenant = t; } }));

v1Router.get('/clients', h(async (req, res) => {
  const q = parseQuery(ClientQuery, req.query);
  const where: (SQL | undefined)[] = [eq(c.tenantId, tenantOf(req).id)];
  if (q.since) where.push(gte(c.updatedAt, new Date(q.since)));
  if (q.q) where.push(or(ilike(c.name, `%${q.q}%`), ilike(c.cin, `%${q.q}%`)));
  const w = and(...where);
  const [{ n }] = await db.select({ n: count() }).from(c).where(w);
  const rows = await db.select().from(c).where(w).orderBy(asc(c.updatedAt), asc(c.id)).limit(pageOf(q).limit).offset(pageOf(q).offset);
  res.json(listAnswer(rows.map(clientOut), n, q));
}));
v1Router.get('/clients/:id', h(async (req, res) => {
  const [row] = await db.select().from(c).where(and(eq(c.id, req.params.id), eq(c.tenantId, tenantOf(req).id)));
  if (!row) throw notFound('Client');
  res.json(clientOut(row));
}));
v1Router.get('/filings', h(async (req, res) => {
  const q = parseQuery(FilingQuery, req.query);
  const where: (SQL | undefined)[] = [eq(o.tenantId, tenantOf(req).id), eq(o.stale, false)];
  if (q.clientId) where.push(eq(o.clientId, q.clientId));
  if (q.status) where.push(eq(o.status, q.status));
  if (q.dueFrom) where.push(gte(o.dueDate, q.dueFrom));
  if (q.dueTo) where.push(sql`${o.dueDate} <= ${q.dueTo}`);
  if (q.since) where.push(gte(o.updatedAt, new Date(q.since)));
  const w = and(...where);
  const [{ n }] = await db.select({ n: count() }).from(o).where(w);
  const rows = await db.select().from(o).where(w).orderBy(asc(o.updatedAt), asc(o.id)).limit(pageOf(q).limit).offset(pageOf(q).offset);
  res.json(listAnswer(rows.map(filingOut), n, q));
}));
v1Router.get('/filings/:id', h(async (req, res) => {
  const [row] = await db.select().from(o).where(and(eq(o.id, req.params.id), eq(o.tenantId, tenantOf(req).id)));
  if (!row) throw notFound('Filing');
  res.json(filingOut(row));
}));
v1Router.use((_req, _res, next) => next(new ApiError(404, 'No such API', 'NOT_FOUND')));
