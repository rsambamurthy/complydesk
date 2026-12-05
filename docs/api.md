# Public API and webhooks

Integrata Standard §4. Administration → Integrations (permission `integrations.manage`, Firm Admin).

## API (`/api/v1`)
- Keys: `cd_…`, made under Integrations, shown once, stored as SHA-256 (`api_keys`); revoke at any time.
  `Authorization: Bearer cd_…`. Code: `routes/v1.ts` (api-kit `bearerAuth`), `services/integrations.ts`.
- Read-only for now: `GET /clients`, `/clients/:id`, `/filings` (`clientId`, `status`, `dueFrom`, `dueTo`), `/filings/:id`.
  Lists: `page`, `pageSize` (max 200), `total`; `?since=` (ISO 8601) for polling by `updatedAt`.
- camelCase JSON, UPPER_SNAKE codes, ISO dates; errors `{ error, code, details }` (`API_KEY_MISSING`, `API_KEY_INVALID`,
  `NOT_FOUND`, `INVALID_INPUT`, `RATE_LIMITED`). 300 requests / min per network.
- OpenAPI 3.1 at `/api/v1/openapi.json`, generated from the same zod schemas (`ROUTES`). Breaking changes only in a new version.
- Writes (when added) take `Idempotency-Key` (api-kit `idempotency`).

## Webhooks
- Endpoints with the events they want (`webhook_endpoints`; signing secret sealed with SECRETS_KEY, shown once).
- Events (`EVENTS` in services/integrations.ts): `client.created`, `filing.filed`, `filing.approved`,
  `filing.resubmission_requested`, `meeting.held` (+ `webhook.tested` from the Test button).
- Envelope `{ id, event, product: "complydesk", tenant, occurredAt, data }`; headers `X-Integrata-Event / -Delivery /
  -Timestamp / -Signature: sha256=HMAC(secret, timestamp + "." + body)`. Receivers check with api-kit `verifyWebhook`.
- Delivery is a pg-boss job per attempt; failures retry at 1 min, 5 min, 30 min, 2 h, 6 h, then give up. Every attempt
  is in `webhook_deliveries` (Integrations → Deliveries, with Send again).
- Smoke: `scripts/smoke-api.ts`.
