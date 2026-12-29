/**
 * Integrata: MCA Watch — new MCA documents (found by the extension on the MCA portal, the daily server check, or added
 * here), the AI's reading, and its proposals: apply or dismiss each. Nothing changes for firms until a proposal is
 * applied (a rule change) or the draft update is published under Regulatory updates. Server: services/watch.ts.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { fmtDate } from '../lib/format';
import { Alert, Badge, Button, Empty, Modal, Spinner } from '../components/ui';
import { DropZone } from '../components/DropZone';

interface Row { id: string; sourceLabel: string; title: string; url: string | null; issuedOn: string | null; via: string; status: string; foundAt: string; hasDocument: boolean; relevant: boolean | null; impact: string | null; proposals: number; open: number }
interface Proposal { index: number; kind: 'REG_UPDATE' | 'RULE_CHANGE' | 'FORM_CHANGE' | 'TAXONOMY'; label: string; what?: string; code?: string; patch?: Record<string, unknown>; draft?: any; action: { status: string; ref?: string | null; by: string; at: string; note?: string | null } | null }
interface Item extends Row { foundBy: string | null; pageUrl: string | null; error: string | null; model: string | null; analysedAt: string | null; documentRead: boolean | null; reading: any; proposals: Proposal[] & any; textPreview: string | null }
interface Overview { aiMode: string; sources: { url: string; label: string; enabled: boolean; why?: string }[]; mcaPages: { url: string; label: string }[]; items: Row[] }

const STATUS: Record<string, [string, 'neutral' | 'info' | 'success' | 'warning' | 'error' | 'accent']> = {
  NEW: ['Waiting for the document', 'neutral'], READY: ['Ready to read', 'info'], ANALYSED: ['To review', 'warning'], DONE: ['Done', 'success'], IGNORED: ['Ignored', 'neutral'], FAILED: ['Reading failed', 'error'],
};
const KIND: Record<Proposal['kind'], string> = { REG_UPDATE: 'Update for firms', RULE_CHANGE: 'Rule change', FORM_CHANGE: 'Form change (developer)', TAXONOMY: 'XBRL change (developer)' };
const FILTERS = [{ key: 'ANALYSED,READY,NEW,FAILED', label: 'Open' }, { key: 'DONE', label: 'Done' }, { key: 'IGNORED', label: 'Ignored' }, { key: '', label: 'All' }];

export function PlatformWatch() {
  const [filter, setFilter] = useState(FILTERS[0].key);
  const { data, error, reload } = useLoad<Overview>(`/platform/watch${filter ? `?status=${filter}` : ''}`);
  const [open, setOpen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'info' | 'error' | 'success'; text: string }>();
  if (error) return <div className="page"><Alert kind="error">{error}</Alert></div>;
  if (!data) return <Spinner />;
  const check = async () => {
    setBusy(true); setMsg(undefined);
    try {
      const out = await api<{ url: string; ok: boolean; found?: number; added?: number; error?: string }[]>('/platform/watch/check', { body: {} });
      setMsg({ kind: out.every((o) => o.ok) ? 'success' : 'error', text: out.map((o) => `${new URL(o.url).hostname}: ${o.ok ? `${o.found} listed, ${o.added} new` : o.error}`).join(' · ') || 'No server sources switched on.' });
      reload();
    } catch (e: any) { setMsg({ kind: 'error', text: e.message }); } finally { setBusy(false); }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>MCA Watch</h1><p className="muted">New MCA notifications, circulars, notices and XBRL releases, read by AI{data.aiMode === 'stand-in' ? ' (stand-in reading — no AI key set)' : ''}. Apply or dismiss each proposal; nothing reaches firms until you do.</p></div>
        <div className="head-actions">
          <Button variant="secondary" busy={busy} onClick={check}>Check server sources now</Button>
          <Button onClick={() => setAdding(true)}>Add a document</Button>
        </div>
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <section className="card pad" style={{ marginBottom: 14 }}>
        <p className="small" style={{ margin: 0 }}>
          <b>How items arrive.</b> MCA’s site refuses servers, so MCA pages come through the Statutra Chrome extension: open one of these pages on the MCA portal and press <i>Send MCA updates</i> in the extension —{' '}
          {data.mcaPages.map((p, i) => <span key={p.url}>{i ? ', ' : ''}<a href={p.url} target="_blank" rel="noreferrer">{p.label}</a></span>)}.
          {' '}Checked by the server every morning at 07:00: {data.sources.map((s, i) => <span key={s.url}>{i ? '; ' : ''}{s.label}{s.enabled ? '' : <span className="muted"> (off — {s.why})</span>}</span>)}.
        </p>
      </section>
      <div className="seg" style={{ marginBottom: 10 }}>{FILTERS.map((f) => <button key={f.label} className={`seg-btn ${filter === f.key ? 'active' : ''}`} onClick={() => setFilter(f.key)}>{f.label}</button>)}</div>
      <section className="card">
        {!data.items.length ? <Empty>Nothing here.</Empty> : (
          <table className="table compact"><thead><tr><th>Document</th><th>Found</th><th>Status</th><th>Proposals</th></tr></thead>
            <tbody>{data.items.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => setOpen(r.id)}>
                <td><b>{r.title}</b><span className="muted small block">{r.sourceLabel}{r.issuedOn ? ` · ${fmtDate(r.issuedOn)}` : ''}{r.relevant === false ? ' · not relevant to private companies / OPCs' : ''}</span></td>
                <td className="small nowrap">{fmtDate(r.foundAt)}<span className="muted block">{r.via === 'EXTENSION' ? 'Extension' : r.via === 'SERVER' ? 'Server check' : 'Added by hand'}</span></td>
                <td><Badge tone={STATUS[r.status]?.[1] ?? 'neutral'}>{STATUS[r.status]?.[0] ?? r.status}</Badge>{r.impact === 'HIGH' && <span className="small overdue block">High impact</span>}</td>
                <td className="small">{r.proposals ? `${r.open} of ${r.proposals} open` : '—'}</td>
              </tr>
            ))}</tbody></table>
        )}
      </section>
      {open && <ItemModal id={open} onClose={() => setOpen(undefined)} onChanged={reload} />}
      {adding && <AddModal onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); reload(); setOpen(id); }} />}
    </div>
  );
}

function ItemModal({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { data: it, error, reload } = useLoad<Item>(`/platform/watch/${id}`);
  const [busy, setBusy] = useState<string>();
  const [err, setErr] = useState<string>();
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setErr(undefined);
    try { await fn(); reload(); onChanged(); } catch (e: any) { setErr(e.details ? `${e.message}: ${Object.values(e.details).join('; ')}` : e.message); } finally { setBusy(undefined); }
  };
  const r = it?.reading;
  return (
    <Modal title={it?.title ?? 'Document'} size="xl" onClose={onClose}
      footer={it && <>
        {it.status !== 'IGNORED' && it.status !== 'DONE' && <Button variant="ghost" busy={busy === 'ignore'} onClick={() => run('ignore', () => api(`/platform/watch/${id}/status`, { body: { status: 'IGNORED' } }))}>Ignore</Button>}
        {it.status === 'IGNORED' && <Button variant="ghost" onClick={() => run('reopen', () => api(`/platform/watch/${id}/status`, { body: { status: 'READY' } }))}>Reopen</Button>}
        {['NEW', 'READY', 'FAILED', 'ANALYSED'].includes(it.status) && <Button variant={it.status === 'ANALYSED' ? 'secondary' : 'primary'} busy={busy === 'read'} onClick={() => run('read', () => api(`/platform/watch/${id}/read`, { body: {} }))}>{it.status === 'ANALYSED' ? 'Read again' : 'Read with AI'}</Button>}
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </>}>
      {error ? <Alert kind="error">{error}</Alert> : !it ? <Spinner /> : (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>
            {it.sourceLabel}{it.issuedOn ? ` · listed ${fmtDate(it.issuedOn)}` : ''} · found {fmtDate(it.foundAt)} by {it.foundBy ?? it.via.toLowerCase()}
            {it.url && <> · <a href={it.url} target="_blank" rel="noreferrer">Open on the source site</a></>}
            {it.hasDocument && it.textPreview === null && <> · <a href={`/api/platform/watch/${id}/document`} target="_blank" rel="noreferrer">Open the PDF</a></>}
          </p>
          {err && <Alert kind="error">{err}</Alert>}
          {it.error && it.status === 'FAILED' && <Alert kind="error">Last reading failed: {it.error}</Alert>}
          {!it.hasDocument && it.status !== 'DONE' && (
            <div style={{ marginBottom: 12 }}>
              <Alert kind="warning">Statutra doesn’t have the document yet{it.url?.includes('mca.gov.in') ? ' (MCA refuses servers — open the page with the extension, or download it and drop it here)' : ''}. A reading from the title alone is only a pointer.</Alert>
              <DropZone accept="application/pdf" busy={busy === 'doc' ? 'Uploading…' : undefined} onFiles={(f) => run('doc', () => { const fd = new FormData(); fd.append('file', f[0]); return api(`/platform/watch/${id}/document`, { body: fd }); })}>the PDF</DropZone>
            </div>
          )}
          {r && (
            <section style={{ marginBottom: 12 }}>
              <h4 style={{ margin: '4px 0' }}>{r.relevant ? 'What it changes' : 'Not relevant to private companies / OPCs'}</h4>
              <p style={{ margin: '4px 0' }}>{r.summary}</p>
              <p className="small muted" style={{ margin: 0 }}>
                {r.why}{r.source ? ` · ${r.source}` : ''}{r.effectiveFrom ? ` · effective ${fmtDate(r.effectiveFrom)}` : ''} · read {fmtDate(it.analysedAt)} by {it.model === 'stand-in' ? 'the stand-in (no AI key)' : it.model}{it.documentRead === false ? ' from the title only' : ''}
              </p>
            </section>
          )}
          {it.proposals.length > 0 && (
            <>
              <h4 style={{ margin: '12px 0 6px' }}>Proposals</h4>
              <Alert kind="info">Check each against the document. Applying a rule change changes due dates for every firm (reversible under Built-in rules); an update for firms is created as a draft for you to publish.</Alert>
              {it.proposals.map((p: Proposal) => (
                <div key={p.index} className="card pad" style={{ marginBottom: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <div className="grow">
                      <Badge tone={p.kind === 'RULE_CHANGE' ? 'warning' : p.kind === 'REG_UPDATE' ? 'info' : 'neutral'}>{KIND[p.kind]}</Badge>{' '}
                      <b>{p.kind === 'REG_UPDATE' ? p.draft.title : p.label}</b>
                      {p.kind === 'REG_UPDATE' && <p className="small" style={{ margin: '4px 0' }}>{p.draft.summary}{p.draft.actions?.length ? <span className="block muted">Firms should: {p.draft.actions.join(' · ')}</span> : null}</p>}
                      {p.kind === 'RULE_CHANGE' && <pre className="small" style={{ whiteSpace: 'pre-wrap', margin: '4px 0' }}>{JSON.stringify(p.patch, null, 2)}</pre>}
                      {(p.kind === 'FORM_CHANGE' || p.kind === 'TAXONOMY') && <p className="small" style={{ margin: '4px 0' }}>{p.what}</p>}
                      {p.action && (
                        <p className="small" style={{ margin: '4px 0' }}>
                          <Badge tone={p.action.status === 'APPLIED' ? 'success' : 'neutral'}>{p.action.status === 'APPLIED' ? 'Applied' : 'Dismissed'}</Badge> by {p.action.by} on {fmtDate(p.action.at)}
                          {p.kind === 'REG_UPDATE' && p.action.status === 'APPLIED' && <> — <Link to="/platform/updates">publish it under Regulatory updates</Link></>}
                          {p.kind === 'RULE_CHANGE' && p.action.status === 'APPLIED' && <> — <Link to="/platform/rules">see Built-in rules</Link></>}
                          {(p.kind === 'FORM_CHANGE' || p.kind === 'TAXONOMY') && p.action.status === 'APPLIED' && p.action.note && <><pre className="small" style={{ whiteSpace: 'pre-wrap' }}>{p.action.note}</pre><Button small variant="ghost" onClick={() => navigator.clipboard.writeText(p.action!.note!)}>Copy developer brief</Button></>}
                        </p>
                      )}
                    </div>
                    {!p.action && (
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <Button small variant="ghost" busy={busy === `d${p.index}`} onClick={() => run(`d${p.index}`, () => api(`/platform/watch/${id}/dismiss`, { body: { index: p.index } }))}>Dismiss</Button>
                        <Button small busy={busy === `a${p.index}`} onClick={() => {
                          if (p.kind === 'RULE_CHANGE' && !window.confirm(`Change rule ${p.code} for every firm?`)) return;
                          run(`a${p.index}`, () => api(`/platform/watch/${id}/apply`, { body: { index: p.index } }));
                        }}>{p.kind === 'REG_UPDATE' ? 'Create draft update' : p.kind === 'RULE_CHANGE' ? 'Apply rule change' : 'Make developer brief'}</Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
          {r && r.relevant && !it.proposals.length && <p className="small muted">No changes proposed.</p>}
        </>
      )}
    </Modal>
  );
}

function AddModal({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const [v, setV] = useState({ title: '', url: '', issuedOn: '', text: '' });
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const save = async () => {
    setBusy(true); setErr(undefined);
    try {
      const fd = new FormData();
      for (const [k, x] of Object.entries(v)) if (x) fd.append(k, x);
      if (file) fd.append('file', file);
      const out = await api<{ id: string }>('/platform/watch', { body: fd });
      onAdded(out.id);
    } catch (e: any) { setErr(e.details ? `${e.message}: ${Object.values(e.details).join('; ')}` : e.message); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal title="Add a document to MCA Watch" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={v.title.trim().length < 5 || (!v.url && !v.text && !file)} onClick={save}>Add</Button></>}>
      {err && <Alert kind="error">{err}</Alert>}
      <div className="stack" style={{ gap: 10 }}>
        <label>Title<input value={v.title} onChange={set('title')} placeholder="e.g. Companies (Accounts) Amendment Rules, 2026" /></label>
        <label>Link (optional)<input value={v.url} onChange={set('url')} placeholder="https://www.mca.gov.in/…" /></label>
        <label>Issued on (optional)<input type="date" value={v.issuedOn} onChange={set('issuedOn')} /></label>
        <label>Text (optional)<textarea rows={5} value={v.text} onChange={set('text')} placeholder="Paste the notification text — or attach the PDF below." /></label>
        <DropZone accept="application/pdf" onFiles={(f) => setFile(f[0])}>{file ? file.name : 'the PDF (optional)'}</DropZone>
      </div>
    </Modal>
  );
}
