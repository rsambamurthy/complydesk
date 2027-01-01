/**
 * AOC-4 XBRL notes (standalone, in the filing's taxonomy: C&I 2016 or Ind AS 2017): every note with its status, one note to edit (plain fields and
 * tables, as the taxonomy defines them), and reading the notes to accounts with AI — proposed values the CS reviews,
 * then applies; or the whole document as an Excel workbook to fill in and upload back. What the records give is filled in already; figures the statements carry show read-only.
 * Server: services/xbrlNotes.ts, xbrl/notes.ts. Documented in docs/xbrl.md.
 */
import { READ_ACCEPT, READ_HINT } from '../lib/files';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { Alert, Badge, Button, Modal, Spinner } from './ui';
import { DropZone } from './DropZone';

type P = 'CY' | 'PY' | 'PY0';
type Cell = Partial<Record<P, string>>;
interface Item { el: string; label: string; type: string; periods: P[]; mandatory?: boolean; enum?: string[]; depth?: number; heading?: boolean; transition?: boolean }
/** The XBRL tag behind a line, shown on hover: element name, data type, periods, whether MCA requires it. */
const tagDetails = (it: Item) => `Tag: ${it.el}\nType: ${it.type}\nPeriods: ${it.periods.join(', ')}${it.mandatory ? '\nRequired by MCA' : ''}`;
interface RowAxis { axis: string; label: string; typed?: boolean; sequence?: boolean; members: { member: string; label: string; depth: number }[] }
interface FieldsPart { kind: 'fields'; key: string; title: string; items: Item[] }
interface TablePart {
  kind: 'table'; key: string; title: string; table: string; axes: RowAxis[]; items: Item[]; required: string[]; help?: string;
  layers?: { axis: string; members: { member: string; label: string }[]; computed: { member: string; label: string } };
}
type Part = FieldsPart | TablePart;
interface Row { dims: Record<string, string>; cells: Record<string, Record<string, Cell>> }
type Value = Record<string, Record<string, Cell> | Row[]>;
interface NoteRow { key: string; role: string; title: string; status: 'required' | 'optional' | 'na'; why: string | null; facts: number; fixes: number; looks: number }
interface NoteDetail {
  key: string; title: string; status: NoteRow['status']; why: string | null; prefilled: string | null; parts: Part[]; value: Value; defaults: Value;
  fixed: Record<string, Partial<Record<P, string>>>; fixes: string[]; looks: string[]; facts: number; firstYear: boolean;
  /** Ind AS: whether the company adopted Ind AS for the first time (then the balance sheet has an opening column). */
  openingBalanceSheet?: boolean;
}

const PERIOD: Record<P, string> = { CY: 'This year', PY: 'Last year', PY0: 'Start of last year' };
const NUMERIC = new Set(['monetary', 'shares', 'perShare', 'decimal', 'percent', 'pure', 'integer']);
const STATUS = { required: ['Required', 'warning'], optional: ['If applicable', 'neutral'], na: ['Not applicable', 'neutral'] } as const;
const MANY = 12;

type Doc = 'standalone' | 'consolidated';
/** A notes URL for the document being worked on (standalone by default; `?doc=consolidated` for attachment 2). */
const notesUrl = (obligationId: string, doc: Doc, rest = '', query = '') => {
  const q = [query, doc === 'consolidated' ? 'doc=consolidated' : ''].filter(Boolean).join('&');
  return `/obligations/${obligationId}/xbrl/notes${rest}${q ? `?${q}` : ''}`;
};

export function XbrlNotes({ obligationId, onSaved, doc = 'standalone', form = 'AOC-4 XBRL' }: { obligationId: string; onSaved: () => void; doc?: Doc; form?: string }) {
  const cost = form === 'CRA-4';
  const [v, setV] = useState(0);
  const { data, error } = useLoad<{ aiEnabled: boolean; taxonomy?: string; notes: NoteRow[]; values: number }>(notesUrl(obligationId, doc, '', `v=${v}`));
  const [open, setOpen] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [workbook, setWorkbook] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const changed = () => { setV((x) => x + 1); onSaved(); };
  if (error) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Spinner />;
  const required = data.notes.filter((n) => n.status === 'required');
  const shown = showAll ? data.notes : data.notes.filter((n) => n.status !== 'na' && (n.status === 'required' || n.facts > 0 || n.fixes > 0));
  const todo = required.filter((n) => !n.facts || n.fixes).length;
  return (
    <section className="card pad" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }} className="grow">{cost ? 'Cost audit report (XBRL)' : doc === 'consolidated' ? 'Consolidated notes to accounts (XBRL)' : 'Notes to accounts (XBRL)'}</h3>
        <span className="small muted">{required.length} required · {todo ? `${todo} still to complete` : 'all complete'}</span>
        <Button small variant="secondary" onClick={() => setWorkbook(true)}>Excel workbook</Button>
        {data.aiEnabled && <Button small variant="secondary" onClick={() => setReading(true)}>{cost ? 'Read the cost audit report with AI' : 'Read the notes with AI'}</Button>}
      </div>
      <p className="muted small" style={{ margin: '6px 0 10px' }}>
        Each note follows MCA's {data.taxonomy ?? 'C&I taxonomy 2016'}. Share capital, directors and KMP, the board's report and the yes/no questions are filled in from the client's records; check them and add the rest. Figures already in the statements are not typed again.
      </p>
      <div className="table-wrap"><table className="table compact">
        <tbody>{shown.map((n) => (
          <tr key={n.key} className="clickable" onClick={() => setOpen(n.key)}>
            <td style={{ width: 130 }}><Badge tone={n.status === 'required' && (!n.facts || n.fixes) ? 'warning' : n.facts && !n.fixes ? 'success' : STATUS[n.status][1]}>{n.status === 'required' && n.facts && !n.fixes ? 'Complete' : STATUS[n.status][0]}</Badge></td>
            <td><strong>[{n.role}] {n.title}</strong>{n.why && n.status !== 'optional' && <div className="small muted">{n.why}</div>}</td>
            <td className="small nowrap" style={{ textAlign: 'right' }}>{n.facts ? `${n.facts} value${n.facts === 1 ? '' : 's'}` : <span className="muted">Empty</span>}{n.fixes > 0 && <div className="overdue">{n.fixes} to fix</div>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <p className="small" style={{ margin: '8px 0 0' }}><a href="#" onClick={(e) => { e.preventDefault(); setShowAll((s) => !s); }}>{showAll ? 'Show only the notes that matter here' : `Show all ${data.notes.length} notes`}</a></p>
      {open && <NoteModal obligationId={obligationId} doc={doc} noteKey={open} onClose={() => setOpen(null)} onSaved={changed} />}
      {reading && <ReadNotesModal obligationId={obligationId} doc={doc} onClose={() => setReading(false)} onApplied={changed} />}
      {workbook && <WorkbookModal obligationId={obligationId} doc={doc} cost={cost} onClose={() => setWorkbook(false)} onApplied={changed} />}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
function NoteModal({ obligationId, doc, noteKey, onClose, onSaved }: { obligationId: string; doc: Doc; noteKey: string; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<NoteDetail | null>(null);
  const [value, setValue] = useState<Value>({});
  const [err, setErr] = useState<string | null>(null);
  const [fieldErrs, setFieldErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const load = (x: NoteDetail) => { setD(x); setValue(x.value ?? {}); setDirty(false); };
  useEffect(() => { api<NoteDetail>(notesUrl(obligationId, doc, `/${noteKey}`)).then(load, (e) => setErr(e.message)); }, [obligationId, noteKey, doc]);
  const setPart = (key: string, pv: Value[string]) => { setValue((v) => ({ ...v, [key]: pv })); setDirty(true); };
  const save = async () => {
    setBusy(true); setErr(null); setFieldErrs({});
    try { load(await api<NoteDetail>(notesUrl(obligationId, doc, `/${noteKey}`), { method: 'PUT', body: { value } })); onSaved(); }
    catch (e) { setErr((e as Error).message); if (e instanceof ApiError && e.details) setFieldErrs(e.details); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={d ? d.title : 'Note'} size="xl" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button busy={busy} disabled={!dirty} onClick={save}>Save note</Button></>}>
      {!d ? (err ? <Alert kind="error">{err}</Alert> : <Spinner />) : (
        <>
          {d.why && <p className="muted small" style={{ marginTop: 0 }}><Badge tone={STATUS[d.status][1]}>{STATUS[d.status][0]}</Badge> {d.why}</p>}
          {d.prefilled && <Alert kind="info">{d.prefilled}</Alert>}
          {err && <Alert kind="error">{err}{Object.keys(fieldErrs).length > 0 && <ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{Object.entries(fieldErrs).map(([k, m]) => <li key={k}>{labelOf(d, k)}: {m}</li>)}</ul>}</Alert>}
          {d.fixes.length > 0 && <Alert kind="error"><strong>Needed before filing</strong><ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{d.fixes.map((t) => <li key={t}>{t}</li>)}</ul></Alert>}
          {d.looks.length > 0 && <Alert kind="warning"><ul style={{ margin: 0, paddingInlineStart: 18 }}>{d.looks.map((t) => <li key={t}>{t}</li>)}</ul></Alert>}
          {dirty && <p className="small warn-text">Unsaved changes — the checks above refresh when you save.</p>}
          {d.parts.map((p) => (d.openingBalanceSheet || p.kind !== 'fields' ? p : { ...p, items: p.items.map((i) => (i.transition ? { ...i, periods: i.periods.filter((x) => x !== 'PY0') } : i)) })).map((p) => p.kind === 'fields'
            ? <FieldsEditor key={p.key} part={p} value={(value[p.key] as Record<string, Cell>) ?? {}} defaults={(d.defaults[p.key] as Record<string, Cell>) ?? {}} fixed={d.fixed} firstYear={d.firstYear} onChange={(x) => setPart(p.key, x)} />
            : <TableEditor key={p.key} part={p} rows={(value[p.key] as Row[]) ?? []} defaults={(d.defaults[p.key] as Row[]) ?? []} firstYear={d.firstYear} onChange={(x) => setPart(p.key, x)} />)}
        </>
      )}
    </Modal>
  );
}
const labelOf = (d: NoteDetail, k: string) => {
  const [part, el, p] = k.split('.');
  const item = d.parts.find((x) => x.key === part)?.items.find((i) => i.el === el);
  return `${item?.label ?? el}${p && PERIOD[p as P] ? ` (${PERIOD[p as P].toLowerCase()})` : ''}`;
};
const periodsFor = (it: Item, firstYear: boolean) => it.periods.filter((p) => !firstYear || p === 'CY');

/** Plain fields: required ones first; the rest behind "more" when there are many. */
function FieldsEditor({ part, value, defaults, fixed, firstYear, onChange }: { part: FieldsPart; value: Record<string, Cell>; defaults: Record<string, Cell>; fixed: NoteDetail['fixed']; firstYear: boolean; onChange: (v: Record<string, Cell>) => void }) {
  const items = part.items;
  const filled = (it: Item) => Object.values(value[it.el] ?? {}).some((x) => x !== undefined && x !== '') || !!fixed[it.el];
  const many = items.filter((i) => !i.heading).length > MANY;
  const [more, setMore] = useState(!many);
  const visible = more ? items : items.filter((i) => !i.heading && (i.mandatory || filled(i)));
  const periods = useMemo(() => (['PY0', 'PY', 'CY'] as P[]).filter((p) => items.some((i) => periodsFor(i, firstYear).includes(p))), [items, firstYear]);
  const set = (el: string, p: P, s: string) => onChange({ ...value, [el]: { ...(value[el] ?? {}), [p]: s } });
  if (!items.length) return null;
  return (
    <div style={{ marginBottom: 16 }}>
      <h4 style={{ margin: '12px 0 6px' }}>{part.title}</h4>
      <div className="table-wrap"><table className="table compact">
        <thead><tr><th>Item</th>{periods.map((p) => <th key={p} style={{ width: 200 }}>{PERIOD[p]}</th>)}</tr></thead>
        <tbody>{visible.map((it) => it.heading
          ? <tr key={it.el}><td colSpan={periods.length + 1} className="small" style={{ paddingInlineStart: 8 + (it.depth ?? 0) * 10, fontWeight: 600 }}>{it.label}</td></tr>
          : (
            <tr key={it.el}>
              <td style={{ paddingInlineStart: 8 + (it.depth ?? 0) * 10 }} title={tagDetails(it)}>{it.label}{it.mandatory && <span className="overdue" title="MCA requires this"> *</span>}{hint(it)}</td>
              {periods.map((p) => (
                <td key={p}>{!periodsFor(it, firstYear).includes(p) ? null
                  : fixed[it.el]?.[p] !== undefined ? <span className="small muted" title="From the financial statements">{fmtFixed(fixed[it.el][p]!)} · statements</span>
                  : <Input item={it} value={value[it.el]?.[p] ?? ''} fromRecords={!!defaults[it.el]?.[p] && defaults[it.el]?.[p] === value[it.el]?.[p]} onChange={(s) => set(it.el, p, s)} />}</td>
              ))}
            </tr>
          ))}</tbody>
      </table></div>
      {many && <p className="small" style={{ margin: '4px 0 0' }}><a href="#" onClick={(e) => { e.preventDefault(); setMore((m) => !m); }}>{more ? 'Show only required and filled-in items' : `Show all ${items.filter((i) => !i.heading).length} items`}</a></p>}
    </div>
  );
}
const fmtFixed = (s: string) => (Number.isFinite(Number(s)) ? Number(s).toLocaleString('en-IN') : s);
const hint = (it: Item) => (it.type === 'percent' ? <span className="small muted"> (as a decimal: 0.25 = 25%)</span> : null);

/** A table: one row per member picked on its axes (or numbered rows), with its line items — per layer where it has layers. */
function TableEditor({ part, rows, defaults, firstYear, onChange }: { part: TablePart; rows: Row[]; defaults: Row[]; firstYear: boolean; onChange: (r: Row[]) => void }) {
  const [openRow, setOpenRow] = useState<number | null>(null);
  const layerKeys = part.layers ? part.layers.members.map((m) => m.member) : ['_'];
  const addRow = () => {
    const dims: Record<string, string> = {};
    for (const ax of part.axes) {
      if (ax.typed || ax.sequence) { const used = rows.map((r) => Number((r.dims[ax.axis] ?? '#0').replace('#', ''))).filter(Number.isFinite); dims[ax.axis] = ax.typed ? `#${Math.max(0, ...used) + 1}` : ax.members[rows.length]?.member ?? ax.members[0]?.member ?? ''; }
      else dims[ax.axis] = ax.members[0]?.member ?? '';
    }
    onChange([...rows, { dims, cells: {} }]); setOpenRow(rows.length);
  };
  const update = (i: number, r: Row) => onChange(rows.map((x, j) => (j === i ? r : x)));
  const summary = (r: Row) => part.axes.map((ax) => (ax.typed ? `Row ${r.dims[ax.axis]?.replace('#', '')}` : ax.members.find((m) => m.member === r.dims[ax.axis])?.label ?? '—')).join(' · ');
  // What the row is about: a name if it has one (cost auditor, product, related party), else the first text value.
  const firstText = (r: Row) => {
    const c = r.cells[layerKeys[0]] ?? r.cells._ ?? {};
    const text = part.items.filter((i) => !NUMERIC.has(i.type) && i.type !== 'boolean' && c[i.el]?.CY);
    const it = text.find((i) => /^Name/.test(i.el)) ?? text[0];
    return it ? c[it.el]!.CY : null;
  };
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px 0 6px' }}>
        <h4 style={{ margin: 0 }} className="grow">{part.title}</h4>
        <Button small variant="secondary" onClick={addRow}>Add row</Button>
      </div>
      {part.help && <p className="small muted" style={{ margin: '0 0 6px' }}>{part.help}</p>}
      {!rows.length ? <p className="small muted">No rows yet.</p> : (
        <div className="table-wrap"><table className="table compact">
          <tbody>{rows.map((r, i) => (
            <tr key={i}>
              <td>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <a href="#" className="grow" onClick={(e) => { e.preventDefault(); setOpenRow(openRow === i ? null : i); }}><strong>{summary(r)}</strong>{firstText(r) && <span className="muted"> — {firstText(r)}</span>}</a>
                  <Button small variant="danger-ghost" onClick={() => { onChange(rows.filter((_, j) => j !== i)); setOpenRow(null); }}>Remove</Button>
                </div>
                {openRow === i && <RowEditor part={part} row={r} base={defaults.find((x) => sameDims(x, r))} firstYear={firstYear} onChange={(x) => update(i, x)} />}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

const sameDims = (a: Row, b: Row) => Object.keys(a.dims).length === Object.keys(b.dims).length && Object.entries(a.dims).every(([k, v]) => b.dims[k] === v);

function RowEditor({ part, row, base, firstYear, onChange }: { part: TablePart; row: Row; base?: Row; firstYear: boolean; onChange: (r: Row) => void }) {
  const layerKeys = part.layers ? part.layers.members.map((m) => m.member) : ['_'];
  const [layer, setLayer] = useState(layerKeys[0]);
  const cells = row.cells[layer] ?? {};
  const required = new Set(part.required);
  const filled = (it: Item) => Object.values(cells[it.el] ?? {}).some((x) => x);
  const [more, setMore] = useState(part.items.length <= MANY);
  const items = part.items.filter((i) => !i.heading && (more || required.has(i.el) || i.mandatory || filled(i)));
  const periods = (['PY0', 'PY', 'CY'] as P[]).filter((p) => part.items.some((i) => periodsFor(i, firstYear).includes(p)));
  const setCell = (el: string, p: P, s: string) => onChange({ ...row, cells: { ...row.cells, [layer]: { ...cells, [el]: { ...(cells[el] ?? {}), [p]: s } } } });
  return (
    <div style={{ padding: '8px 0 4px' }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        {part.axes.filter((ax) => !ax.typed).map((ax) => (
          <label key={ax.axis} className="small">{ax.label}<br />
            <select value={row.dims[ax.axis] ?? ''} onChange={(e) => onChange({ ...row, dims: { ...row.dims, [ax.axis]: e.target.value } })}>
              {ax.members.map((m) => <option key={m.member} value={m.member}>{'\u00a0'.repeat(Math.max(0, m.depth - 1) * 2)}{m.label}</option>)}
            </select>
          </label>
        ))}
      </div>
      {part.layers && (
        <div className="small" style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
          {part.layers.members.map((m) => <Button key={m.member} small variant={layer === m.member ? 'primary' : 'ghost'} onClick={() => setLayer(m.member)}>{m.label}</Button>)}
          <span className="muted" style={{ alignSelf: 'center' }}>{part.layers.computed.label} is worked out.</span>
        </div>
      )}
      <table className="table compact">
        <thead><tr><th>Item</th>{periods.map((p) => <th key={p} style={{ width: 190 }}>{PERIOD[p]}</th>)}</tr></thead>
        <tbody>{items.map((it) => (
          <tr key={it.el}>
            <td>{it.label}{(required.has(it.el) || it.mandatory) && <span className="overdue" title="MCA requires this for every row"> *</span>}{hint(it)}</td>
            {periods.map((p) => <td key={p}>{periodsFor(it, firstYear).includes(p) && <Input item={it} value={cells[it.el]?.[p] ?? ''} fromRecords={!!cells[it.el]?.[p] && base?.cells[layer]?.[it.el]?.[p] === cells[it.el]?.[p]} onChange={(s) => setCell(it.el, p, s)} />}</td>)}
          </tr>
        ))}</tbody>
      </table>
      {part.items.length > MANY && <p className="small" style={{ margin: '4px 0 0' }}><a href="#" onClick={(e) => { e.preventDefault(); setMore((m) => !m); }}>{more ? 'Show only required and filled-in items' : `Show all ${part.items.length} items`}</a></p>}
    </div>
  );
}

function Input({ item, value, fromRecords, onChange }: { item: Item; value: string; fromRecords?: boolean; onChange: (s: string) => void }) {
  const title = fromRecords ? 'From the client’s records — change it if the accounts say otherwise' : undefined;
  const style = { width: '100%', ...(fromRecords ? { background: 'var(--ig-info-bg)' } : {}) };
  if (item.type === 'boolean') return <select style={style} title={title} value={value} onChange={(e) => onChange(e.target.value)}><option value="">—</option><option value="true">Yes</option><option value="false">No</option></select>;
  if (item.enum?.length) return <select style={style} title={title} value={value} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{item.enum.map((x) => <option key={x}>{x}</option>)}</select>;
  if (item.type === 'date') return <input type="date" style={style} title={title} value={value} onChange={(e) => onChange(e.target.value)} />;
  if (item.type === 'text') return <textarea rows={value.length > 200 ? 6 : 3} style={style} title={title} value={value} onChange={(e) => onChange(e.target.value)} />;
  return <input style={{ ...style, ...(NUMERIC.has(item.type) ? { textAlign: 'right' as const } : {}) }} inputMode={NUMERIC.has(item.type) ? 'decimal' : undefined} title={title} value={value} onChange={(e) => onChange(e.target.value)} />;
}

// ---------------------------------------------------------------------------------------------------------------------
interface ReadResult { readId: string; keys: Record<string, string>; notes: { key: string; title: string; count: number; changes: number }[]; kept: number; left: string[]; leftCount: number }

function ReadNotesModal({ obligationId, doc, onClose, onApplied }: { obligationId: string; doc: Doc; onClose: () => void; onApplied: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [r, setR] = useState<ReadResult | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<number | null>(null);
  const read = async (files: File[]) => {
    setBusy(true); setErr(null);
    try {
      const fd = new FormData(); fd.append('file', files[0]);
      const out = await api<ReadResult>(notesUrl(obligationId, doc, '/read'), { body: fd });
      setR(out); setPick(new Set(out.notes.map((n) => n.key)));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const apply = async () => {
    if (!r) return;
    setBusy(true); setErr(null);
    try { const out = await api<{ applied: number }>(notesUrl(obligationId, doc, '/apply'), { body: { keys: r.keys, only: [...pick] } }); setDone(out.applied); onApplied(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Read the notes to accounts" size="wide" onClose={onClose}
      footer={done !== null ? <Button onClick={onClose}>Done</Button> : <><Button variant="ghost" onClick={onClose}>Cancel</Button>{r && <Button busy={busy} disabled={!pick.size} onClick={apply}>Apply to {pick.size} note{pick.size === 1 ? '' : 's'}</Button>}</>}>
      {err && <Alert kind="error">{err}</Alert>}
      {done !== null ? <Alert kind="success">{done} value{done === 1 ? '' : 's'} applied. Open each note to check them, then save if you change anything.</Alert>
        : !r ? (
          <>
            <p className="small muted" style={{ marginTop: 0 }}>Upload the audited financial statements with their notes, or the cost audit report — a PDF, images, the Excel workbook or the Word file they were prepared in. The AI proposes values for each note; nothing is saved until you apply them, and you can still edit every note afterwards. The file is kept on this filing.</p>
            <DropZone accept={READ_ACCEPT} onFiles={read} busy={busy ? 'Reading the notes… this can take a few minutes for a long PDF.' : undefined}>{READ_HINT}</DropZone>
          </>
        ) : (
          <>
            <p className="small" style={{ marginTop: 0 }}>{r.kept} value{r.kept === 1 ? '' : 's'} found. Pick the notes to apply — values you already saved in those notes are replaced where the document has them.</p>
            <div className="table-wrap"><table className="table compact"><tbody>{r.notes.map((n) => (
              <tr key={n.key}>
                <td style={{ width: 30 }}><input type="checkbox" checked={pick.has(n.key)} onChange={(e) => { const s = new Set(pick); if (e.target.checked) s.add(n.key); else s.delete(n.key); setPick(s); }} /></td>
                <td>{n.title}</td><td className="small nowrap" style={{ textAlign: 'right' }}>{n.count} value{n.count === 1 ? '' : 's'}{n.changes > 0 && <span className="muted"> · {n.changes} new or changed</span>}</td>
              </tr>
            ))}</tbody></table></div>
            {r.leftCount > 0 && <Alert kind="warning"><strong>{r.leftCount} value{r.leftCount === 1 ? '' : 's'} left out</strong> (not a valid place in the taxonomy, or already in the statements):<ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{r.left.map((t) => <li key={t} className="small">{t}</li>)}</ul></Alert>}
          </>
        )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
interface WorkbookResult { notes: { key: string; title: string; values: number }[]; values: number; statements: number; skipped: string[] }
/** Download the document as an Excel workbook (prefilled), fill it in, upload it back: checked cell by cell, all or nothing. */
function WorkbookModal({ obligationId, doc, cost, onClose, onApplied }: { obligationId: string; doc: Doc; cost: boolean; onClose: () => void; onApplied: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cells, setCells] = useState<[string, string][]>([]);
  const [r, setR] = useState<WorkbookResult | null>(null);
  const href = `/api${notesUrl(obligationId, doc).replace('/xbrl/notes', '/xbrl/workbook.xlsx')}`;
  const upload = async (files: File[]) => {
    setBusy(true); setErr(null); setCells([]);
    try {
      const fd = new FormData(); fd.append('file', files[0]);
      const out = await api<WorkbookResult>(notesUrl(obligationId, doc).replace('/xbrl/notes', '/xbrl/workbook'), { body: fd });
      setR(out); onApplied();
    } catch (e) { setErr((e as Error).message); if (e instanceof ApiError && e.details) setCells(Object.entries(e.details)); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="Excel workbook" size="wide" onClose={onClose} footer={<Button variant={r ? 'primary' : 'ghost'} onClick={onClose}>{r ? 'Done' : 'Close'}</Button>}>
      {r ? (
        <>
          <Alert kind="success">Workbook uploaded: {r.values} value{r.values === 1 ? '' : 's'} in {r.notes.length} note{r.notes.length === 1 ? '' : 's'}{r.statements ? `, ${r.statements} statement figure${r.statements === 1 ? '' : 's'} changed` : ''}. The checks on the form pack are refreshed.</Alert>
          {r.skipped.length > 0 && <Alert kind="warning">Not read (they don’t apply to this company now): {r.skipped.join(', ')}</Alert>}
        </>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          <p className="small muted" style={{ margin: 0 }}>
            {cost ? 'Every section of the cost audit report' : 'The financial statements and every note that applies'} in one Excel file, with what Statutra already holds filled in.
            Send it to the client’s accountant or auditor, or fill it in yourself, then upload it here. Drop-down lists show the allowed choices; items marked * are required.
          </p>
          <div><a className="btn btn-secondary" href={href}>1. Download the workbook</a></div>
          <div className="small"><strong>2. Upload the filled workbook</strong> — every cell is checked first; nothing is saved unless all of it is right. Uploading replaces the notes in the workbook with what it holds.</div>
          {err && <Alert kind="error">{err}{cells.length > 0 && <ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{cells.map(([k, m]) => <li key={k} className="small">{k.replace(/^\d+\. /, '')}: {m}</li>)}</ul>}</Alert>}
          <DropZone accept=".xlsx" onFiles={upload} busy={busy ? 'Checking the workbook…' : undefined}>The filled workbook (.xlsx)</DropZone>
        </div>
      )}
    </Modal>
  );
}
