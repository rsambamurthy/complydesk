/** Firm settings: the filing workflow and the daily reminder email (with a preview of today's). */
import { useState } from 'react';
import { api } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { Alert, Spinner } from '../../components/ui';
import { Fields, useRecordForm } from '../../components/RecordForm';
import { useSession } from '../../lib/session';
import { fmtDate } from '../../lib/format';

interface S { reminderDays: number[]; reminderOverdue: boolean; reminderClientUsers: boolean; requireReview: boolean; requireClientApproval: boolean; blockOnCheckErrors: boolean; monthlyClientReport: boolean; whatsappEnabled: boolean; requireMfa: boolean; aiEnabled: boolean }
interface Item { group: string; text: string; date: string; link: string }
const GROUP: Record<string, string> = { overdue: 'Overdue', review: 'Waiting for your review', approval: 'Waiting for your approval', due: 'Coming up', minutes: 'Minutes to sign', dsc: 'DSC expiring' };

export function Settings() {
  const { data, error, reload } = useLoad<S>('/admin/settings');
  const { can, me } = useSession();
  if (error) return <div className="page"><Alert kind="error">{error}</Alert></div>;
  if (!data) return <Spinner />;
  return (
    <div className="page">
      <div className="page-head"><div><h1>Settings</h1><p className="muted">How filings move through your firm, and the daily reminder email.</p></div></div>
      <SettingsForm s={data} edit={can('tenant.settings')} onSaved={reload} />
      <Preview />
      {can("tenant.settings") && me?.plan?.whatsapp !== false && <WhatsAppLog />}
    </div>
  );
}

function SettingsForm({ s, edit, onSaved }: { s: S; edit: boolean; onSaved: () => void }) {
  const form = useRecordForm({ ...s, reminderDays: s.reminderDays.join(', ') });
  // Features the plan doesn't include are hidden (Integrata Standard); a trial has everything.
  const { me } = useSession();
  const planAi = me?.plan?.ai !== false, planWhatsapp = me?.plan?.whatsapp !== false;
  const [ok, setOk] = useState(false);
  return (
    <section className="card pad stack">
      <h3 style={{ margin: 0 }}>Filing workflow</h3>
      <p className="muted small" style={{ margin: 0 }}>To do → Collecting data → Drafted → {form.values.requireReview && 'With reviewer → '}{form.values.requireClientApproval && 'With client → '}Ready to file → Filed (SRN) → Approved by MCA</p>
      <fieldset disabled={!edit} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <Fields form={form} fields={[
          { key: 'requireReview', label: 'A reviewer checks every filing before it is filed (maker-checker)', type: 'checkbox', wide: true, help: 'Reviewers are Partners and Firm Admins; whoever drafted a filing can’t approve it.' },
          { key: 'requireClientApproval', label: 'The client approves every filing before it is filed', type: 'checkbox', wide: true, help: 'The client’s Client Admin approves from their login — or your team records an approval received by email.' },
          { key: 'blockOnCheckErrors', label: 'No approval or filing while the pre-filing check has things to fix', type: 'checkbox', wide: true, help: 'Things to fix (red) must be cleared first: correct the records or the draft and check again. Partners and firm admins can still approve with a written reason, kept in the filing’s history. Things to look at (amber) never block.' },
        ]} />
        <h3 style={{ margin: '10px 0 0' }}>Daily reminder email (08:30)</h3>
        <Fields form={form} fields={[
          { key: 'reminderDays', label: 'Remind this many days before the due date', help: 'Comma-separated, e.g. 15, 7, 1. Use 0 for “due today”.' },
          { key: 'reminderOverdue', label: 'Include overdue items every day until they’re done', type: 'checkbox', wide: true },
          { key: 'reminderClientUsers', label: 'Also email client users about their own company', type: 'checkbox', wide: true, help: 'Filings waiting for a client’s approval are always sent to that client’s approver.' },
        ]} />
        <h3 style={{ margin: '10px 0 0' }}>Client compliance report</h3>
        <Fields form={form} fields={[
          { key: 'monthlyClientReport', label: 'Email each client its compliance report on the 1st of every month', type: 'checkbox', wide: true, help: 'Goes to the client’s accounts / company email and its client users. You can also send it any time from the client’s page (Compliance report).' },
        ]} />
        <h3 style={{ margin: '10px 0 0' }}>Sign-in security</h3>
        <Fields form={form} fields={[
          { key: 'requireMfa', label: 'Every team member must use two-factor authentication', type: 'checkbox', wide: true, help: 'Each person sets it up in My account (an authenticator app such as Google or Microsoft Authenticator) the next time they sign in. Client users are not affected.' },
        ]} />
        {planAi && <><h3 style={{ margin: '10px 0 0' }}>AI</h3>
        <Fields form={form} fields={[
          { key: 'aiEnabled', label: 'Use AI to read documents, draft minutes and resolutions, and answer help questions', type: 'checkbox', wide: true, help: 'Names, CINs and DINs are replaced with placeholders before meeting facts go to the AI, and put back in the draft. Switched off, everything still works by hand: you type the details, draft from the agenda, and Help searches the manual.' },
        ]} />
        </>}
        {planWhatsapp && <><h3 style={{ margin: '10px 0 0' }}>WhatsApp</h3>
        <Fields form={form} fields={[
          { key: 'whatsappEnabled', label: 'Send WhatsApp messages to client users who agreed to them', type: 'checkbox', wide: true, help: 'Approval requests when a filing reaches the client, document requests, and reminders (approvals waiting 2+ days, documents due). Add mobiles and consent under Users.' },
        ]} /></>}
      </fieldset>
      {form.error && <Alert kind="error">{form.error}</Alert>}
      {ok && <Alert kind="success">Saved.</Alert>}
      {edit && <div><button className="btn btn-primary" disabled={form.busy} onClick={() => form.submit(async (v) => {
        const days = String(v.reminderDays ?? '').split(/[,\s]+/).filter(Boolean).map(Number);
        if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 90)) throw new Error('Days must be whole numbers from 0 to 90');
        await api('/admin/settings', { method: 'PUT', body: { reminderDays: days, reminderOverdue: !!v.reminderOverdue, reminderClientUsers: !!v.reminderClientUsers, requireReview: !!v.requireReview, requireClientApproval: !!v.requireClientApproval, blockOnCheckErrors: !!v.blockOnCheckErrors, monthlyClientReport: !!v.monthlyClientReport, whatsappEnabled: !!v.whatsappEnabled, requireMfa: !!v.requireMfa, aiEnabled: !!v.aiEnabled } });
        setOk(true); onSaved();
      })}>Save settings</button></div>}
    </section>
  );
}

/** WhatsApp: whether Integrata has set it up, the templates, and the last messages. */
export function WhatsAppLog() {
  const { data } = useLoad<{ configured: boolean; templates: { key: string; name: string; example: string }[]; log: { id: string; to: string; template: string; status: string; error: string | null; createdAt: string; name: string | null }[] }>('/admin/whatsapp');
  if (!data) return null;
  return (
    <section className="card pad stack">
      <h3 style={{ margin: 0 }}>WhatsApp messages</h3>
      {!data.configured && <Alert kind="info">WhatsApp isn’t connected yet — messages are recorded here but not sent. Integrata connects the WhatsApp Business number.</Alert>}
      {!data.log.length ? <p className="muted small" style={{ margin: 0 }}>No messages yet.</p> : (
        <table className="table compact"><thead><tr><th>When</th><th>To</th><th>Message</th><th>Result</th></tr></thead>
          <tbody>{data.log.slice(0, 30).map((m) => <tr key={m.id} style={{ cursor: 'default' }}><td className="small">{new Date(m.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td className="small">{m.name ?? ''} <span className="muted">+{m.to}</span></td><td className="small">{({ approval: 'Approval request', documents: 'Document request', reminder: 'Reminder' } as Record<string, string>)[m.template] ?? m.template}</td>
            <td className="small">{m.status === 'SENT' ? <span className="ok-text">Sent</span> : m.status === 'LOGGED' ? <span className="muted">Recorded (not connected)</span> : <span className="overdue" title={m.error ?? ''}>Failed</span>}</td></tr>)}</tbody></table>
      )}
    </section>
  );
}

function Preview() {
  const { data, error } = useLoad<Item[]>('/admin/reminders/preview');
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string }>();
  return (
    <section className="card pad stack">
      <div className="toolbar" style={{ padding: 0 }}><h3 style={{ margin: 0 }}>Your reminder email today</h3><span className="grow" />
        <button className="btn btn-secondary btn-sm" disabled={!data?.length} onClick={async () => {
          setMsg(undefined);
          try { const r = await api('/admin/reminders/send-me', { method: 'POST' }); setMsg({ kind: 'success', text: `Sent ${r.items} item(s) to ${r.to}.` }); }
          catch (e: any) { setMsg({ kind: 'error', text: e.message }); }
        }}>Send it to me now</button></div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {!data ? <Spinner /> : data.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Nothing for you today — no email would be sent.</p> : (
        Object.entries(GROUP).filter(([g]) => data.some((i) => i.group === g)).map(([g, l]) => (
          <div key={g}><strong className={g === 'overdue' ? 'overdue' : ''}>{l}</strong>
            <ul style={{ margin: '4px 0 8px', paddingInlineStart: 18 }}>{data.filter((i) => i.group === g).map((i, n) => <li key={n} className="small">{i.text}</li>)}</ul></div>
        ))
      )}
      <p className="muted small" style={{ margin: 0 }}>Each person gets one email a day, only when something is due, overdue or waiting for them. Anyone can turn theirs off under Users (“Daily reminder email”). Checked {fmtDate(new Date().toISOString().slice(0, 10))}.</p>
    </section>
  );
}
