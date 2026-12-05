import { useState } from 'react';
import { api } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { fmtDateTime } from '../../lib/format';
import { Alert, Badge, Modal, Spinner } from '../../components/ui';
import { RecordModal } from '../../components/RecordForm';

interface Key { id: string; name: string; shown: string; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }
interface Hook { id: string; url: string; events: string[]; active: boolean; createdAt: string }
interface Delivery { id: string; eventId: string; event: string; attempt: number; status: string; httpStatus: number | null; error: string | null; ms: number | null; nextAt: string | null; createdAt: string }
interface Data { keys: Key[]; webhooks: Hook[]; events: Record<string, string>; keyPrefix: string; secretsAvailable: boolean }

const STATUS_TONE: Record<string, 'success' | 'warning' | 'error' | 'neutral'> = { DELIVERED: 'success', FAILED: 'warning', GAVE_UP: 'error', PENDING: 'neutral' };
const STATUS_LABEL: Record<string, string> = { DELIVERED: 'Delivered', FAILED: 'Failed — will retry', GAVE_UP: 'Gave up', PENDING: 'Waiting' };

/** Administration → Integrations: API keys for the public API and webhooks for events (Integrata Standard §4). */
export function Integrations() {
  const d = useLoad<Data>('/admin/integrations');
  const [newKey, setNewKey] = useState(false);
  const [shown, setShown] = useState<{ title: string; value: string; note: string }>();
  const [hook, setHook] = useState<Hook | 'new'>();
  const [log, setLog] = useState<Hook>();
  if (d.error) return <div className="page"><Alert kind="error">{d.error}</Alert></div>;
  if (!d.data) return <Spinner />;
  const { keys, webhooks, events, keyPrefix } = d.data;
  const eventOptions = Object.entries(events).map(([value, label]) => ({ value, label: `${value} — ${label}` }));
  return (
    <div className="page">
      <div className="page-head"><div><h1>Integrations</h1><p className="muted">Connect other systems: read your clients and calendar through the API, and get events as they happen.</p></div>
        <div className="head-actions"><a className="btn btn-secondary" href="/api/v1/openapi.json" target="_blank" rel="noreferrer">API reference (OpenAPI)</a></div></div>

      <section className="card pad stack">
        <div className="row-between"><h3 style={{ margin: 0 }}>API keys</h3><button className="btn btn-primary btn-sm" onClick={() => setNewKey(true)}>Create key</button></div>
        <p className="muted small" style={{ margin: 0 }}>Send a key as <code className="mono">Authorization: Bearer {keyPrefix}_…</code> to <code className="mono">/api/v1</code>. A key reads every client in this workspace; it is shown once.</p>
        {keys.length === 0 ? <p className="muted small">No keys yet.</p> : (
          <div className="table-wrap"><table className="table static">
            <thead><tr><th>Name</th><th>Key</th><th>Last used</th><th>Status</th><th /></tr></thead>
            <tbody>{keys.map((k) => (
              <tr key={k.id}>
                <td>{k.name}<span className="muted small block">Created {fmtDateTime(k.createdAt)}</span></td>
                <td className="mono small">{k.shown}…</td>
                <td className="small">{fmtDateTime(k.lastUsedAt)}</td>
                <td>{k.revokedAt ? <Badge tone="error">Revoked</Badge> : <Badge tone="success">Active</Badge>}</td>
                <td className="actions">{!k.revokedAt && <button className="link-btn danger" onClick={async () => { if (!confirm(`Revoke “${k.name}”? Systems using it stop working at once.`)) return; await api(`/admin/integrations/keys/${k.id}`, { method: 'DELETE' }); d.reload(); }}>Revoke</button>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>

      <section className="card pad stack" style={{ marginTop: 16 }}>
        <div className="row-between"><h3 style={{ margin: 0 }}>Webhooks</h3><button className="btn btn-primary btn-sm" disabled={!d.data.secretsAvailable} onClick={() => setHook('new')}>Add webhook</button></div>
        <p className="muted small" style={{ margin: 0 }}>ComplyDesk posts each event as JSON to your address, signed: check <code className="mono">X-Integrata-Signature</code> = sha256 HMAC of <code className="mono">timestamp.body</code> with the webhook’s secret. Failed deliveries are retried for about 9 hours.</p>
        {!d.data.secretsAvailable && <Alert kind="info">Webhooks need SECRETS_KEY on the server — ask Integrata.</Alert>}
        {webhooks.length === 0 ? <p className="muted small">No webhooks yet.</p> : (
          <div className="table-wrap"><table className="table static">
            <thead><tr><th>Address</th><th>Events</th><th>Status</th><th /></tr></thead>
            <tbody>{webhooks.map((w) => (
              <tr key={w.id}>
                <td className="mono small break">{w.url}</td>
                <td className="small">{w.events.join(', ')}</td>
                <td>{w.active ? <Badge tone="success">On</Badge> : <Badge>Paused</Badge>}</td>
                <td className="actions nowrap">
                  <button className="link-btn" onClick={async () => { const r = await api<Delivery>(`/admin/integrations/webhooks/${w.id}/test`, { method: 'POST' }); alert(r.status === 'DELIVERED' ? `Delivered (HTTP ${r.httpStatus}, ${r.ms} ms)` : `Not delivered: ${r.error ?? `HTTP ${r.httpStatus}`}`); }}>Test</button>{' · '}
                  <button className="link-btn" onClick={() => setLog(w)}>Deliveries</button>{' · '}
                  <button className="link-btn" onClick={() => setHook(w)}>Edit</button>
                </td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>

      {newKey && <RecordModal title="Create API key" saveLabel="Create" initial={{}} fields={[{ key: 'name', label: 'Name', required: true, help: 'The system that will use it, e.g. “Our ERP”.' }]}
        onSave={async (v) => { const k = await api<{ key: string }>('/admin/integrations/keys', { body: { name: v.name } }); d.reload(); setShown({ title: 'Your new API key', value: k.key, note: 'Copy it now: it is shown only this once. Store it like a password.' }); }}
        onClose={() => setNewKey(false)} />}

      {hook && <RecordModal title={hook === 'new' ? 'Add webhook' : 'Edit webhook'} initial={hook === 'new' ? { active: true, events: Object.keys(events) } : hook}
        fields={[
          { key: 'url', label: 'Address', required: true, placeholder: 'https://…', wide: true },
          { key: 'events', label: 'Events', type: 'checks', options: eventOptions, wide: true },
          { key: 'active', label: 'Send events (untick to pause)', type: 'checkbox' },
        ]}
        danger={hook !== 'new' ? { label: 'Delete webhook', onClick: async () => { await api(`/admin/integrations/webhooks/${hook.id}`, { method: 'DELETE' }); d.reload(); } } : undefined}
        onSave={async (v) => {
          const body = { url: v.url, events: v.events ?? [], active: !!v.active };
          if (hook === 'new') { const w = await api<{ secret: string }>('/admin/integrations/webhooks', { body }); setShown({ title: 'Webhook signing secret', value: w.secret, note: 'Copy it now into the receiving system: it is shown only this once.' }); }
          else await api(`/admin/integrations/webhooks/${hook.id}`, { method: 'PUT', body });
          d.reload();
        }}
        onClose={() => setHook(undefined)} />}

      {shown && <Modal title={shown.title} onClose={() => setShown(undefined)} footer={<button className="btn btn-primary" onClick={() => setShown(undefined)}>I’ve saved it</button>}>
        <Alert kind="warning">{shown.note}</Alert>
        <p className="mono break" style={{ fontSize: 15 }}>{shown.value}</p>
        <button className="btn btn-secondary btn-sm" onClick={() => navigator.clipboard?.writeText(shown.value)}>Copy</button>
      </Modal>}

      {log && <DeliveryLog hook={log} onClose={() => setLog(undefined)} />}
    </div>
  );
}

function DeliveryLog({ hook, onClose }: { hook: Hook; onClose: () => void }) {
  const list = useLoad<Delivery[]>(`/admin/integrations/webhooks/${hook.id}/deliveries`);
  return (
    <Modal title="Deliveries" size="xl" onClose={onClose}>
      <p className="muted small mono break">{hook.url}</p>
      {!list.data ? <Spinner /> : list.data.length === 0 ? <p className="muted">Nothing sent yet.</p> : (
        <div className="table-wrap"><table className="table static compact">
          <thead><tr><th>When</th><th>Event</th><th>Try</th><th>Result</th><th /></tr></thead>
          <tbody>{list.data.map((x) => (
            <tr key={x.id}>
              <td className="small nowrap">{fmtDateTime(x.createdAt)}</td>
              <td className="small">{x.event}<span className="muted block mono">{x.eventId}</span></td>
              <td className="small">{x.attempt}</td>
              <td><Badge tone={STATUS_TONE[x.status] ?? 'neutral'}>{STATUS_LABEL[x.status] ?? x.status}</Badge>
                <span className="muted small block">{x.httpStatus ? `HTTP ${x.httpStatus}` : ''}{x.ms != null ? ` · ${x.ms} ms` : ''}{x.error ? ` · ${x.error}` : ''}{x.nextAt ? ` · next try ${fmtDateTime(x.nextAt)}` : ''}</span></td>
              <td className="actions"><button className="link-btn" onClick={async () => { await api(`/admin/integrations/deliveries/${x.id}/resend`, { method: 'POST' }); list.reload(); }}>Send again</button></td>
            </tr>))}</tbody>
        </table></div>
      )}
    </Modal>
  );
}
