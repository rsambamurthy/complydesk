/** Administration → Integrations: API keys and webhooks (integrations.manage). */
import { Router } from 'express';
import { z } from 'zod';
import { h, audit } from '../lib/core.js';
import { requirePerm } from '../auth/session.js';
import { parse } from '../lib/parse.js';
import { secretsAvailable } from '../lib/secrets.js';
import * as svc from '../services/integrations.js';

export const integrationsRouter = Router();
integrationsRouter.use(requirePerm('integrations.manage'));
const tid = (req: any) => req.staff!.tenant.id as string;

integrationsRouter.get('/', h(async (req, res) => res.json({
  keys: await svc.listKeys(tid(req)), webhooks: await svc.listEndpoints(tid(req)), events: svc.EVENTS,
  keyPrefix: svc.KEY_PREFIX, secretsAvailable: secretsAvailable(),
})));
integrationsRouter.post('/keys', h(async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(2, 'Name the key after the system that uses it').max(80) }), req.body);
  const k = await svc.createKey(tid(req), req.staff!.user.id, b.name);
  await audit(req, 'api_key.create', 'api_key', k.id, { name: k.name });
  res.status(201).json(k);
}));
integrationsRouter.delete('/keys/:id', h(async (req, res) => {
  await svc.revokeKey(tid(req), req.params.id);
  await audit(req, 'api_key.revoke', 'api_key', req.params.id);
  res.json({ ok: true });
}));
integrationsRouter.post('/webhooks', h(async (req, res) => {
  const w = await svc.createEndpoint(tid(req), parse(svc.endpointInput, req.body));
  await audit(req, 'webhook.create', 'webhook', w.id, { url: w.url, events: w.events });
  res.status(201).json(w);
}));
integrationsRouter.put('/webhooks/:id', h(async (req, res) => {
  const b = parse(svc.endpointInput, req.body);
  await svc.updateEndpoint(tid(req), req.params.id, b);
  await audit(req, 'webhook.update', 'webhook', req.params.id, b);
  res.json({ ok: true });
}));
integrationsRouter.delete('/webhooks/:id', h(async (req, res) => {
  await svc.deleteEndpoint(tid(req), req.params.id);
  await audit(req, 'webhook.delete', 'webhook', req.params.id);
  res.json({ ok: true });
}));
integrationsRouter.get('/webhooks/:id/deliveries', h(async (req, res) => res.json(await svc.deliveries(tid(req), req.params.id))));
integrationsRouter.post('/webhooks/:id/test', h(async (req, res) => res.json(await svc.testEndpoint(req.staff!.tenant, req.params.id))));
integrationsRouter.post('/deliveries/:id/resend', h(async (req, res) => res.json(await svc.resend(tid(req), req.params.id))));
