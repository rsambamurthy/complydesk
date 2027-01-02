/**
 * AOC-4 / LLP Form 8 trial balance (Form 8: the Part B heads instead of Schedule III lines): upload the client's trial balance (Excel / CSV — a Tally export works) for this year and the
 * previous year, check the Schedule III line suggested for each ledger (choices are kept for the client and reused next
 * year), see the statements they make with the checks, and use them as the filing's financial statements. On AOC-4 XBRL a
 * ledger on employee benefits, finance costs, other expenses or other income also picks a note item (Salaries and wages,
 * Rent…) so the notes' break-ups come from the ledgers. Server: services/trialBalance.ts, financials/trialBalance.ts, financials/tbNotes.ts. Documented in docs/trial-balance.md.
 */
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { num } from '../lib/format';
import { Alert, Badge, Button, Spinner } from './ui';
import { DropZone } from './DropZone';

type Year = 'cy' | 'py';
interface LedgerRow { name: string; key: string; group: string | null; net: number; line: string | null; saved: boolean; noteItem?: string | null; noteSaved?: boolean }
interface YearView { year: Year; fileName: string; uploadedAt: string; dr: number; cr: number; difference: number; ledgers: LedgerRow[]; unmapped: number }
interface View {
  years: YearView[];
  lines: { key: string; label: string; total: boolean; cy: number | null; py: number | null; nowCy: number | null; nowPy: number | null }[];
  checks: { level: 'fix' | 'look'; text: string }[];
  targets: { key: string; label: string }[];
  /** AOC-4 XBRL: note items a ledger on each line may go to (else null). */
  noteItems: Record<string, { key: string; label: string }[]> | null;
  read?: { ledgers: number; headings: number; columns: { name: string; amount: string; group?: string } };
}
const YEAR: Record<Year, string> = { cy: 'This year', py: 'Previous year' };
const amt = (n: number | null) => (n === null ? '—' : num(Math.abs(n)) + (n < 0 ? ' Cr' : n > 0 ? ' Dr' : ''));
const rs = (n: number | null) => (n === null ? '—' : num(n));
/** The line's other ledgers go to its rest item (shown as the "no break-up" choice). */
const REST: Record<string, string> = { employee: 'Other employee related expenses', finance: 'Other borrowing costs', otherExpenses: 'Miscellaneous expenses', otherIncome: 'Miscellaneous other income' };

export function TrialBalance({ obligationId, onApplied }: { obligationId: string; onApplied: () => void }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [year, setYear] = useState<Year>('cy');
  const [filter, setFilter] = useState<'all' | 'open' | 'suggested'>('all');
  const [done, setDone] = useState<string | null>(null);
  const url = `/obligations/${obligationId}/tb`;
  useEffect(() => { api<View>(url).then(setV, (e) => setErr(e.message)); }, [url]);
  const run = async (what: string, fn: () => Promise<View | void>) => {
    setBusy(what); setErr(null); setDone(null);
    try { const out = await fn(); if (out) setV(out); } catch (e) { setErr(e instanceof ApiError ? e.message : (e as Error).message); } finally { setBusy(null); }
  };
  const yv = v?.years.find((y) => y.year === year);
  const rows = useMemo(() => (yv?.ledgers ?? []).filter((l) => filter === 'all' || (filter === 'open' ? !l.line : !l.saved && !!l.line)), [yv, filter]);
  if (!v) return err ? <Alert kind="error">{err}</Alert> : <Spinner />;

  const upload = (files: File[]) => run('upload', async () => { const fd = new FormData(); fd.append('file', files[0]); return api<View>(`${url}?year=${year}`, { body: fd }); });
  const setLine = (l: LedgerRow, line: string) => run(`map:${l.key}`, () => api<View>(`${url}/map`, { method: 'PUT', body: { map: { [l.name]: line || null } } }));
  const setItem = (l: LedgerRow, item: string) => run(`map:${l.key}`, () => api<View>(`${url}/map`, { method: 'PUT', body: { notes: { [l.name]: item || null } } }));
  const confirmAll = () => run('confirm', () => api<View>(`${url}/map`, { method: 'PUT', body: {
    map: Object.fromEntries((yv?.ledgers ?? []).filter((l) => l.line && !l.saved).map((l) => [l.name, l.line])),
    ...(v?.noteItems ? { notes: Object.fromEntries((yv?.ledgers ?? []).filter((l) => l.noteItem && !l.noteSaved).map((l) => [l.name, l.noteItem])) } : {}),
  } }));
  const apply = () => run('apply', async () => {
    const out = await api<{ notes: { written: number; lines: string[] } | null }>(`${url}/apply`, { body: {} });
    setDone(`The figures are now the filing’s financial statements${out.notes ? `, and the notes’ break-ups of ${out.notes.lines.length} line${out.notes.lines.length === 1 ? '' : 's'} come from the ledgers` : ''}. Check them below.`);
    onApplied();
  });
  const unsaved = (yv?.ledgers ?? []).filter((l) => (l.line && !l.saved) || (v?.noteItems && l.noteItem && !l.noteSaved)).length;
  const unmapped = v.years.reduce((s, y) => s + y.unmapped, 0);
  const changes = v.lines.filter((l) => (v.years.some((y) => y.year === 'cy') && l.cy !== l.nowCy) || (v.years.some((y) => y.year === 'py') && l.py !== l.nowPy)).length;

  return (
    <section className="card pad" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }} className="grow">Trial balance</h3>
        <div className="seg" role="tablist">{(['cy', 'py'] as Year[]).map((y) => (
          <button key={y} role="tab" aria-selected={year === y} className={`btn btn-sm ${year === y ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setYear(y)}>
            {YEAR[y]}{v.years.find((x) => x.year === y) ? ' ✓' : ''}
          </button>
        ))}</div>
      </div>
      <p className="muted small" style={{ margin: '6px 0 10px' }}>
        Upload the client’s trial balance (Excel or CSV — from Tally: Display → Trial Balance, with ledgers, exported to Excel). Each ledger is matched to a line of the
        balance sheet or profit and loss; change any match, and it is remembered for this client next year. The year’s profit is added to reserves.
        {v.noteItems && <> For the XBRL notes, ledgers on employee benefits, finance costs, other expenses and other income also go to a note item (Salaries and wages, Rent, Audit fee…);
          once a line has one, its other ledgers go to that line’s “miscellaneous” item so the break-up always adds up.</>}
      </p>
      {err && <Alert kind="error">{err}</Alert>}
      {done && <Alert kind="success">{done}</Alert>}

      {!yv ? (
        <DropZone accept=".xlsx,.csv" onFiles={upload} busy={busy === 'upload' ? 'Reading the trial balance…' : undefined}>{YEAR[year]}’s trial balance (.xlsx or .csv)</DropZone>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <span className="small"><strong>{yv.fileName}</strong> · {yv.ledgers.length} ledgers · debits {num(yv.dr)} · credits {num(yv.cr)}</span>
            {Math.abs(yv.difference) > 1 ? <Badge tone="error">Doesn’t balance by {num(Math.abs(yv.difference))}</Badge> : <Badge tone="success">Balances</Badge>}
            {yv.unmapped > 0 && <Badge tone="warning">{yv.unmapped} without a line</Badge>}
            <span className="grow" />
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} style={{ width: 'auto' }}>
              <option value="all">All ledgers</option><option value="open">Without a line</option><option value="suggested">Suggested, not confirmed</option>
            </select>
            {unsaved > 0 && <Button small variant="secondary" busy={busy === 'confirm'} onClick={confirmAll}>Confirm {unsaved} suggestion{unsaved === 1 ? '' : 's'}</Button>}
            <Button small variant="ghost" busy={busy === 'remove'} onClick={() => run('remove', () => api<View>(`${url}?year=${year}`, { method: 'DELETE' }))}>Remove</Button>
          </div>
          {v.read && <p className="small muted" style={{ margin: '0 0 6px' }}>Read {v.read.ledgers} ledgers from columns “{v.read.columns.name}” and “{v.read.columns.amount}”{v.read.headings ? `; ${v.read.headings} group rows were taken as headings over their ledgers` : ''}.</p>}
          <div className="table-wrap" style={{ maxHeight: 420, overflow: 'auto' }}><table className="table compact">
            <thead><tr><th>Ledger</th><th>Group</th><th className="num">Balance</th><th style={{ width: '30%' }}>Line in the statements</th>{v.noteItems && <th style={{ width: '26%' }}>Note item (XBRL)</th>}</tr></thead>
            <tbody>{rows.map((l) => (
              <tr key={l.key + l.net}>
                <td>{l.name}</td><td className="small muted">{l.group ?? ''}</td><td className="num nowrap">{amt(l.net)}</td>
                <td>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <select value={l.line ?? ''} disabled={busy === `map:${l.key}`} className={!l.line ? 'needs-check' : ''} onChange={(e) => setLine(l, e.target.value)}>
                      <option value="">— choose —</option>
                      {v.targets.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                    </select>
                    {l.line && !l.saved && <span className="small muted nowrap">suggested</span>}
                  </div>
                </td>
                {v.noteItems && <td>{l.line && v.noteItems[l.line] ? (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <select value={l.noteItem ?? ''} disabled={busy === `map:${l.key}`} onChange={(e) => setItem(l, e.target.value)}>
                      <option value="">— none yet —</option>
                      {v.noteItems[l.line].map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}
                      <option value="-">{REST[l.line]} (no break-up)</option>
                    </select>
                    {l.noteItem && !l.noteSaved && <span className="small muted nowrap">suggested</span>}
                  </div>
                ) : <span className="small muted">—</span>}</td>}
              </tr>
            ))}</tbody>
          </table></div>
        </>
      )}

      {v.years.length > 0 && (
        <>
          <h4 style={{ margin: '16px 0 6px' }}>Statements from the trial balance <span className="small muted" style={{ fontWeight: 400 }}>(lines with an amount, and the totals)</span></h4>
          {v.checks.filter((c) => c.level === 'fix').length > 0 && <Alert kind="error"><ul style={{ margin: 0, paddingInlineStart: 18 }}>{v.checks.filter((c) => c.level === 'fix').map((c) => <li key={c.text}>{c.text}</li>)}</ul></Alert>}
          {v.checks.filter((c) => c.level === 'look').length > 0 && <Alert kind="warning"><ul style={{ margin: 0, paddingInlineStart: 18 }}>{v.checks.filter((c) => c.level === 'look').map((c) => <li key={c.text}>{c.text}</li>)}</ul></Alert>}
          <div className="table-wrap" style={{ maxHeight: 420, overflow: 'auto' }}><table className="table compact">
            <thead><tr><th>Line</th><th className="num">This year</th><th className="num">Previous year</th><th className="num">Now on the filing (this year)</th></tr></thead>
            <tbody>{v.lines.filter((l) => l.total || ['pbt', 'pat'].includes(l.key) || [l.cy, l.py, l.nowCy, l.nowPy].some((x) => x !== null && x !== 0)).map((l) => (
              <tr key={l.key} style={l.total ? { fontWeight: 600 } : undefined}>
                <td>{l.label}</td><td className="num">{rs(l.cy)}</td><td className="num">{rs(l.py)}</td>
                <td className={`num ${l.nowCy !== l.cy && l.cy !== null ? 'warn-text' : 'muted'}`}>{rs(l.nowCy)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10 }}>
            <span className="small muted grow">{unmapped ? `Choose a line for the ${unmapped} remaining ledger${unmapped === 1 ? '' : 's'} first.` : changes ? `${changes} line${changes === 1 ? '' : 's'} differ from the filing’s statements.` : 'Same as the filing’s statements.'}</span>
            <Button busy={busy === 'apply'} disabled={!!unmapped} onClick={apply}>Use as the financial statements</Button>
          </div>
        </>
      )}
    </section>
  );
}
