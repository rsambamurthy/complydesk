/**
 * Public API /api/v1 (API keys) and webhooks end to end. Needs the API running (JOBS may be on) and a fresh seed.
 * Run: npx tsx scripts/smoke-api.ts
 */
import http from 'node:http';
import { verifyWebhook } from '@integrata/api-kit';
const BASE = process.env.BASE ?? 'http://localhost:4000/api';
class Agent {
  cookie = '';
  async call(path: string, opts: { method?: string; body?: any; expect?: number; bearer?: string } = {}) {
    const headers: Record<string, string> = { 'X-Requested-With': 'fetch', cookie: this.cookie, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) };
    if (opts.bearer !== undefined) { delete headers['X-Requested-With']; delete headers.cookie; if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`; }
    const r = await fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0];
    const data: any = await r.json().catch(() => ({}));
    if (opts.expect ? r.status !== opts.expect : !r.ok) throw new Error(`${opts.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(data)}`);
    return data;
  }
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('✓', m); };
const login = async (email: string) => { const a = new Agent(); await a.call('/auth/login', { body: { workspace: 'demo', email, password: 'Demo@12345' } }); return a; };
const admin = await login('admin@demo.in');
const exec = await login('karthik@demo.in');
const anon = new Agent();

await exec.call('/admin/integrations', { expect: 403 });
ok(true, 'Integrations is for Firm Admins (integrations.manage)');

// Keys
const k = await admin.call('/admin/integrations/keys', { body: { name: 'Our ERP' }, expect: 201 });
ok(/^cd_[\w-]{30,}$/.test(k.key) && k.key.startsWith(k.shown), 'a key is shown once (cd_…)');
let e = await anon.call('/v1/clients', { bearer: '', expect: 401 });
ok(e.code === 'API_KEY_MISSING', 'no key → 401 API_KEY_MISSING');
e = await anon.call('/v1/clients', { bearer: 'cd_' + 'x'.repeat(40), expect: 401 });
ok(e.code === 'API_KEY_INVALID', 'wrong key → 401 API_KEY_INVALID');
const list = await anon.call('/v1/clients', { bearer: k.key });
ok(list.total === 4 && list.items.length === 4 && list.page === 1 && list.pageSize === 50, `clients: ${list.total}, paged`);
const kav = list.items.find((c: any) => c.cin === 'U72900TN2015PTC101234');
ok(kav && kav.companyType === 'PRIVATE' && /T/.test(kav.updatedAt), 'camelCase fields, UPPER_SNAKE codes, ISO dates');
ok((await anon.call(`/v1/clients/${kav.id}`, { bearer: k.key })).name === kav.name, 'one client');
e = await anon.call('/v1/clients/nope', { bearer: k.key, expect: 404 });
ok(e.code === 'NOT_FOUND', 'unknown id → 404');
const f = await anon.call(`/v1/filings?clientId=${kav.id}&status=OPEN&pageSize=2`, { bearer: k.key });
ok(f.items.length === 2 && f.total > 2 && f.items[0].financialYear.startsWith('FY '), `filings for a client: ${f.total} open, 2 per page`);
const p2 = await anon.call(`/v1/filings?clientId=${kav.id}&status=OPEN&pageSize=2&page=2`, { bearer: k.key });
ok(p2.items[0].id !== f.items[0].id, 'page 2 is the next ones');
const future = await anon.call(`/v1/filings?since=${encodeURIComponent(new Date(Date.now() + 3600_000).toISOString())}`, { bearer: k.key });
ok(future.total === 0, '?since= returns only what changed after');
e = await anon.call('/v1/filings?pageSize=500', { bearer: k.key, expect: 400 });
ok(e.code === 'INVALID_INPUT', 'pageSize over 200 → 400');
const spec = await anon.call('/v1/openapi.json', { bearer: '' });
ok(spec.openapi?.startsWith('3.1') && spec.paths['/filings'] && spec.paths['/clients/{id}'], 'OpenAPI 3.1 document');

// Webhooks: a local receiver
const got: { body: string; headers: http.IncomingHttpHeaders }[] = [];
const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push({ body: b, headers: req.headers }); res.writeHead(200).end('ok'); }); });
await new Promise<void>((r) => server.listen(4999, r));
const w = await admin.call('/admin/integrations/webhooks', { body: { url: 'http://localhost:4999/hook', events: ['client.created', 'filing.filed'] }, expect: 201 });
ok(w.secret.startsWith('whsec_'), 'webhook added; signing secret shown once');
const t = await admin.call(`/admin/integrations/webhooks/${w.id}/test`, { method: 'POST' });
ok(t.status === 'DELIVERED' && t.httpStatus === 200, 'test event delivered');
await admin.call('/clients', { body: { cin: 'U74999TN2024PTC170001', name: 'Hook Test Private Limited', companyType: 'PRIVATE', incorporationDate: '2024-05-01' } });
for (let i = 0; i < 40 && got.length < 2; i++) await new Promise((r) => setTimeout(r, 250));
const ev = got.map((g) => ({ g, j: JSON.parse(g.body) })).find((x) => x.j.event === 'client.created');
ok(ev && ev.j.product === 'complydesk' && ev.j.tenant === 'demo' && ev.j.data.cin === 'U74999TN2024PTC170001', 'client.created arrives in the Integrata envelope');
const v = verifyWebhook({ secret: w.secret, body: ev!.g.body, header: (n) => ev!.g.headers[n] as string | undefined });
ok(v.ok, 'signature checks out (X-Integrata-Signature)');
const log = await admin.call(`/admin/integrations/webhooks/${w.id}/deliveries`);
ok(log.length >= 2 && log.every((d: any) => d.status === 'DELIVERED'), 'delivery log');
server.close();

const dead = await admin.call('/admin/integrations/webhooks', { body: { url: 'http://localhost:4998/none', events: ['client.created'] }, expect: 201 });
const dt = await admin.call(`/admin/integrations/webhooks/${dead.id}/test`, { method: 'POST' });
ok(dt.status === 'FAILED' && dt.nextAt, 'a failed delivery is retried later');

// Revoke
await admin.call(`/admin/integrations/keys/${k.id}`, { method: 'DELETE' });
await anon.call('/v1/clients', { bearer: k.key, expect: 401 });
ok(true, 'a revoked key stops working');
console.log('\nAPI smoke passed');
