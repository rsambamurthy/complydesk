/**
 * The XBRL workbook: every note / section of an AOC-4 XBRL or CRA-4 document as an Excel workbook, prefilled
 * from what Statutra holds, for the firm or the auditor to fill in and upload back. Pure (no database).
 *
 * Layout per note sheet (column A is hidden and carries the markers the upload reads):
 *   A1 "#note:<key>"; per part a row "#part:<key>", a hidden row "#cols" with a code per column
 *   (fields: "label", "p:CY" … ; tables: "ax:<Axis>", "v:<layer>|<El>|<P>"), a heading row "#head", then the rows.
 *   Field rows carry "el:<El>" in column A. Table rows need no marker: any row with a value until the next part.
 * Blank cells mean "no value": uploading replaces each note in the workbook as a whole (as saving it on screen does).
 */
import ExcelJS from 'exceljs';
import type { Note, NoteValue, Row, Cell, Item, P, Status, TablePart, FieldsPart } from './notes.js';
import { NUMERIC_TYPES, encode } from './notes.js';
import { toDate } from '../extract/normalise.js';
import { BS_LINES, linesOf, type Col, type StatementsKind } from '../financials/statements.js';

export const WORKBOOK_VERSION = '1';
const PERIOD_LABEL: Record<P, string> = { CY: 'Current year', PY: 'Previous year', PY0: 'Start of previous year' };
const GREY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F4F7' } } as const;
const HEAD = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F4F1' } } as const;
const BLANK_ROWS = 25;

export interface WorkbookMeta { obligationId: string; form: string; client: string; fyLabel: string; pack: string; packTitle: string; nature: string }
export interface WorkbookNote { note: Note; status: Status; value: NoteValue }
export interface WorkbookIn {
  meta: WorkbookMeta;
  notes: WorkbookNote[];
  /** Elements the statements and records report (shown, not read back). */
  fixed: Map<string, Record<string, string>>;
  /** AOC-4: the financial statements as the form pack holds them (fs.* / cfs.* values). */
  statements?: { kind: StatementsKind; values: Record<string, string>; opening: boolean };
  firstYear?: boolean;
}

const sheetName = (s: string, used: Set<string>) => {
  let base = s.replace(/[[\]:*?/\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
  let n = 2; let name = base;
  while (used.has(name.toLowerCase())) { const sfx = ` (${n++})`; name = base.slice(0, 31 - sfx.length) + sfx; }
  used.add(name.toLowerCase());
  return name;
};

/** Unique labels for an axis's members (dropdown text ↔ member). */
export function memberLabels(ax: { members: { member: string; label: string; depth: number }[] }): { toLabel: Map<string, string>; toMember: Map<string, string> } {
  const toLabel = new Map<string, string>(); const toMember = new Map<string, string>(); const seen = new Map<string, number>();
  for (const m of ax.members) {
    const base = m.label.replace(/\s+/g, ' ').trim().slice(0, 240);
    const k = base.toLowerCase(); const n = (seen.get(k) ?? 0) + 1; seen.set(k, n);
    const label = n === 1 ? base : `${base} (${n})`;
    toLabel.set(m.member, label); toMember.set(label.toLowerCase(), m.member);
  }
  return { toLabel, toMember };
}

const periodsOf = (it: Item, firstYear?: boolean) => it.periods.filter((p) => !firstYear || p === 'CY');

/** A stored value as the cell shows it: numbers as numbers, dates as dates, Yes / No. */
function toCell(it: Item, s: string | undefined): ExcelJS.CellValue {
  if (s === undefined || s === '') return null;
  if (NUMERIC_TYPES.has(it.type)) { const n = Number(s); return Number.isFinite(n) ? n : s; }
  if (it.type === 'boolean') return /^(true|yes)$/i.test(s) ? 'Yes' : /^(false|no)$/i.test(s) ? 'No' : s;
  if (it.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(s)) { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); }
  return s;
}

/** A cell as Statutra stores it (string), or null when blank; `bad` when it can't be one. */
export function fromCell(type: string, v: ExcelJS.CellValue): { value: string | null; bad?: string } {
  let x: any = v;
  if (x && typeof x === 'object' && !(x instanceof Date)) {
    if ('result' in x) x = x.result;
    else if ('richText' in x) x = x.richText.map((r: any) => r.text).join('');
    else if ('text' in x) x = x.text;
    else if ('error' in x) return { value: null, bad: 'The cell has an Excel error' };
  }
  if (x === null || x === undefined || (typeof x === 'string' && !x.trim())) return { value: null };
  if (NUMERIC_TYPES.has(type)) {
    const n = typeof x === 'number' ? x : Number(String(x).replace(/[,\s₹]/g, '').replace(/^\((.*)\)$/, '-$1'));
    if (!Number.isFinite(n)) return { value: null, bad: 'Enter a number' };
    return { value: String(type === 'monetary' ? Math.round(n * 100) / 100 : n) };
  }
  if (type === 'boolean') {
    const s = String(x).trim().toLowerCase();
    if (s === 'yes' || s === 'true' || x === true) return { value: 'true' };
    if (s === 'no' || s === 'false' || x === false) return { value: 'false' };
    return { value: null, bad: 'Yes or No' };
  }
  if (type === 'date') {
    if (x instanceof Date) return { value: x.toISOString().slice(0, 10) };
    const d = toDate(String(x));
    return d ? { value: d } : { value: null, bad: 'Enter a date (dd/mm/yyyy)' };
  }
  if (x instanceof Date) return { value: x.toISOString().slice(0, 10) };
  return { value: String(x).trim() };
}

/** Lists for dropdowns live on a hidden sheet; returns the range formula of a list. */
function lister(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('_lists', { state: 'veryHidden' });
  const cache = new Map<string, string>();
  let col = 0;
  return (values: string[]) => {
    const key = values.join('\u0001');
    const hit = cache.get(key);
    if (hit) return hit;
    col++;
    values.forEach((v, i) => { ws.getCell(i + 1, col).value = v; });
    const letter = ws.getColumn(col).letter;
    const f = `'_lists'!$${letter}$1:$${letter}$${Math.max(values.length, 1)}`;
    cache.set(key, f);
    return f;
  };
}

function validate(cell: ExcelJS.Cell, it: Item, list: (v: string[]) => string) {
  if (it.type === 'boolean') cell.dataValidation = { type: 'list', allowBlank: true, formulae: ['"Yes,No"'], showErrorMessage: true, errorTitle: 'Yes or No', error: 'Pick Yes or No' };
  else if (it.enum?.length) cell.dataValidation = { type: 'list', allowBlank: true, formulae: [list(it.enum)], showErrorMessage: true, error: 'Pick a value from the list' };
  if (it.type === 'date') cell.numFmt = 'dd-mmm-yyyy';
  else if (it.type === 'monetary') cell.numFmt = '#,##0.00;[Red]-#,##0.00';
  else if (it.type === 'percent') cell.numFmt = '0.00%';
}

function fieldsBlock(ws: ExcelJS.Worksheet, part: FieldsPart, value: Record<string, Cell>, fixed: WorkbookIn['fixed'], firstYear: boolean | undefined, list: (v: string[]) => string) {
  const periods = (['CY', 'PY', 'PY0'] as P[]).filter((p) => part.items.some((i) => periodsOf(i, firstYear).includes(p)));
  const codes = ['', 'label', ...periods.map((p) => `p:${p}`), 'note'];
  ws.addRow(['#cols', ...codes.slice(1)]).hidden = true;
  const head = ws.addRow(['#head', 'Item', ...periods.map((p) => PERIOD_LABEL[p]), 'Note']);
  head.font = { bold: true }; head.eachCell((c, i) => { if (i > 1) c.fill = HEAD; });
  for (const it of part.items) {
    const r = ws.addRow([it.heading ? '' : `el:${it.el}`, `${'  '.repeat(it.depth ?? 0)}${it.label}${it.mandatory ? ' *' : ''}`]);
    if (it.heading) { r.font = { bold: true }; continue; }
    const fx = fixed.get(it.el);
    const ps = periodsOf(it, firstYear);
    periods.forEach((p, i) => {
      const cell = r.getCell(3 + i);
      if (!ps.includes(p)) { cell.fill = GREY; return; }
      if (fx) { cell.value = toCell(it, fx[p]); cell.font = { italic: true, color: { argb: 'FF667085' } }; cell.fill = GREY; return; }
      cell.value = toCell(it, value[it.el]?.[p]);
      validate(cell, it, list);
    });
    if (fx) r.getCell(3 + periods.length).value = 'From the statements / records — change it there';
    else if (it.enum?.length) r.getCell(3 + periods.length).value = 'Pick from the list';
  }
}

function tableBlock(ws: ExcelJS.Worksheet, part: TablePart, rows: Row[], firstYear: boolean | undefined, list: (v: string[]) => string) {
  const layers = part.layers ? part.layers.members : [{ member: '_', label: '' }];
  const cols: { code: string; head: string; it?: Item; axis?: TablePart['axes'][number]; labels?: ReturnType<typeof memberLabels> }[] = [];
  for (const ax of part.axes) cols.push({ code: `ax:${ax.axis}`, head: ax.typed ? `${ax.label} (row no.)` : ax.label, axis: ax, labels: ax.typed ? undefined : memberLabels(ax) });
  const req = new Set(part.required);
  for (const l of layers) for (const it of part.items) {
    if (it.heading) continue;
    for (const p of periodsOf(it, firstYear)) cols.push({ code: `v:${l.member}|${it.el}|${p}`, head: [l.label, `${it.label}${req.has(it.el) || it.mandatory ? ' *' : ''}`, it.periods.length > 1 ? PERIOD_LABEL[p] : ''].filter(Boolean).join(' · '), it });
  }
  ws.addRow(['#cols', ...cols.map((c) => c.code)]).hidden = true;
  const head = ws.addRow(['#head', ...cols.map((c) => c.head)]);
  head.font = { bold: true }; head.alignment = { wrapText: true, vertical: 'top' };
  head.eachCell((c, i) => { if (i > 1) c.fill = HEAD; });
  const fill = (r: ExcelJS.Row, row: Row | null) => cols.forEach((c, i) => {
    const cell = r.getCell(2 + i);
    if (c.axis) {
      const m = row?.dims[c.axis.axis];
      if (c.axis.typed) { cell.value = m ? Number(String(m).replace(/^#/, '')) : null; }
      else {
        cell.value = m ? c.labels!.toLabel.get(m) ?? m : null;
        cell.dataValidation = { type: 'list', allowBlank: true, formulae: [list([...c.labels!.toLabel.values()])], showErrorMessage: true, error: 'Pick a value from the list' };
      }
      return;
    }
    const [layer, el, p] = c.code.slice(2).split('|');
    cell.value = row ? toCell(c.it!, row.cells[layer]?.[el]?.[p as P]) : null;
    validate(cell, c.it!, list);
  });
  for (const row of rows) fill(ws.addRow(['']), row);
  for (let i = 0; i < BLANK_ROWS; i++) fill(ws.addRow(['']), null);
}

/** The workbook for a document: a read-me sheet, the statements (AOC-4), then one sheet per note that applies. */
export async function buildWorkbook(input: WorkbookIn): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Statutra';
  const used = new Set<string>(['_lists', '_meta', 'read me']);
  const readMe = wb.addWorksheet('Read me');
  const list = lister(wb);
  const meta = wb.addWorksheet('_meta', { state: 'veryHidden' });
  for (const [k, v] of Object.entries({ ...input.meta, version: WORKBOOK_VERSION })) meta.addRow([k, v]);

  readMe.columns = [{ width: 4 }, { width: 70 }, { width: 14 }, { width: 34 }];
  readMe.addRow(['', `${input.meta.form} — ${input.meta.client} — ${input.meta.fyLabel}`]).font = { bold: true, size: 14 };
  readMe.addRow(['', `${input.meta.packTitle}${input.meta.nature === 'consolidated' ? ' · consolidated document' : ''} · prepared by Statutra`]);
  readMe.addRow([]);
  for (const line of [
    'Fill in the sheets and upload this workbook on the filing’s form pack (XBRL → Upload workbook).',
    'Values already in Statutra are filled in. Grey cells come from the statements or the records, or are not reported: they are not read back.',
    'Items marked * are required by MCA. Pick from the drop-down lists where a cell has one; dates as dd/mm/yyyy; amounts in rupees.',
    'In tables, add rows in the blank rows under each table (insert more rows if you need them). Clearing a cell removes the value.',
    'Uploading replaces the notes in this workbook with what it holds. Don’t rename sheets or move the first column; it is hidden on purpose.',
  ]) readMe.addRow(['', line]).alignment = { wrapText: true };
  readMe.addRow([]);
  readMe.addRow(['', 'Sheet', 'Status']).font = { bold: true };

  const link = (name: string, title: string, status: string) => {
    const r = readMe.addRow(['', { text: title, hyperlink: `#'${name.replace(/'/g, "''")}'!B1` }, status]);
    r.getCell(2).font = { color: { argb: 'FF0F766E' }, underline: true };
  };

  if (input.statements) {
    const name = sheetName(input.statements.kind === 'consolidated' ? 'Statements (consolidated)' : 'Statements', used);
    const ws = wb.addWorksheet(name);
    const { kind, values, opening } = input.statements;
    const pfx = kind === 'consolidated' ? 'cfs' : 'fs';
    ws.columns = [{ width: 4, hidden: true }, { width: 52 }, { width: 18 }, { width: 18 }, { width: 18 }];
    ws.addRow([`#statements:${kind}`, 'Financial statements (Schedule III)']).font = { bold: true, size: 13 };
    ws.addRow(['', 'Whole rupees. Totals are checked against the lines. These figures feed the balance sheet and profit and loss in the XBRL file.']);
    const cs: Col[] = opening ? ['cy', 'py', 'py0'] : ['cy', 'py'];
    ws.addRow(['#cols', 'label', ...cs.map((c) => `y:${c}`)]).hidden = true;
    const head = ws.addRow(['#head', 'Line', 'Current year', 'Previous year', ...(opening ? ['Start of previous year'] : [])]);
    head.font = { bold: true }; head.eachCell((c, i) => { if (i > 1) c.fill = HEAD; });
    const bs = new Set(BS_LINES.map((l) => l.key));
    for (const l of linesOf(kind)) {
      const r = ws.addRow([`line:${l.key}`, l.label]);
      if (l.total) r.font = { bold: true };
      cs.forEach((c, i) => {
        const cell = r.getCell(3 + i);
        if (c === 'py0' && !bs.has(l.key)) { cell.fill = GREY; return; }
        const v = values[`${pfx}.${l.key}.${c}`];
        cell.value = v === undefined || v === '' ? null : Number(v);
        cell.numFmt = '#,##0;[Red]-#,##0';
      });
    }
    link(name, 'Financial statements', 'Required');
  }

  for (const { note, status, value } of input.notes) {
    if (status === 'na') continue;
    const name = sheetName(`${note.role} ${note.title}`, used);
    const ws = wb.addWorksheet(name);
    ws.getColumn(1).hidden = true;
    ws.getColumn(1).width = 4;
    ws.getColumn(2).width = 56;
    for (let c = 3; c <= 60; c++) ws.getColumn(c).width = 18;
    ws.addRow([`#note:${note.key}`, `[${note.role}] ${note.title}`]).font = { bold: true, size: 13 };
    ws.addRow(['', status === 'required' ? 'Required for this company' : 'Fill in if it applies']).font = { italic: true, color: { argb: 'FF667085' } };
    for (const part of note.parts) {
      ws.addRow([]);
      ws.addRow([`#part:${part.key}`, part.title]).font = { bold: true };
      if (part.kind === 'fields') fieldsBlock(ws, part, (value[part.key] as Record<string, Cell>) ?? {}, input.fixed, input.firstYear, list);
      else tableBlock(ws, part, (value[part.key] as Row[]) ?? [], input.firstYear, list);
    }
    link(name, `[${note.role}] ${note.title}`, status === 'required' ? 'Required' : 'Optional');
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export interface WorkbookProblem { where: string; text: string }
export interface WorkbookRead {
  meta: Record<string, string>;
  /** Per note in the workbook: its value, ready for encode(). */
  notes: Map<string, NoteValue>;
  statements?: { kind: StatementsKind; values: Record<string, string> };
  problems: WorkbookProblem[];
  skipped: string[];
}

const textOf = (v: ExcelJS.CellValue) => fromCell('string', v).value ?? '';

/** Reads an uploaded workbook back: per note sheet a structured value, and every cell that isn't valid (by sheet and cell). */
export async function readWorkbook(buf: Buffer, notes: Note[], opts: { firstYear?: boolean } = {}): Promise<WorkbookRead> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as any); } catch { throw new Error('This isn’t an Excel workbook (.xlsx).'); }
  const meta: Record<string, string> = {};
  wb.getWorksheet('_meta')?.eachRow((r) => { meta[textOf(r.getCell(1).value)] = textOf(r.getCell(2).value); });
  const problems: WorkbookProblem[] = [];
  const skipped: string[] = [];
  const out = new Map<string, NoteValue>();
  let statements: WorkbookRead['statements'];
  const byKey = new Map(notes.map((n) => [n.key, n]));

  for (const ws of wb.worksheets) {
    const a1 = textOf(ws.getCell(1, 1).value);
    const at = (r: number, c: number) => `${ws.name}!${ws.getColumn(c).letter}${r}`;

    if (a1.startsWith('#statements:')) {
      const kind = a1.slice(12) === 'consolidated' ? 'consolidated' : 'standalone';
      const pfx = kind === 'consolidated' ? 'cfs' : 'fs';
      const values: Record<string, string> = {};
      let codes: string[] = [];
      const known = new Set(linesOf(kind).map((l) => l.key));
      const bs = new Set(BS_LINES.map((l) => l.key));
      ws.eachRow((r, rn) => {
        const a = textOf(r.getCell(1).value);
        if (a === '#cols') { codes = (r.values as any[]).slice(1).map((v) => textOf(v)); return; }
        if (!a.startsWith('line:')) return;
        const line = a.slice(5);
        if (!known.has(line)) return;
        codes.forEach((code, i) => {
          if (!code.startsWith('y:')) return;
          const y = code.slice(2) as Col;
          if (y === 'py0' && !bs.has(line)) return;
          const v = fromCell('monetary', r.getCell(i + 1).value);
          if (v.bad) problems.push({ where: at(rn, i + 1), text: v.bad });
          else values[`${pfx}.${line}.${y}`] = v.value === null ? '' : String(Math.round(Number(v.value)));
        });
      });
      statements = { kind, values };
      continue;
    }

    if (!a1.startsWith('#note:')) continue;
    const note = byKey.get(a1.slice(6));
    if (!note) { skipped.push(ws.name); continue; }
    const value: NoteValue = {};
    const where = new Map<string, string>();   // encode() error key → cell
    let part: FieldsPart | TablePart | undefined;
    let codes: string[] = [];
    let rowIndex = 0;
    const lastRow = ws.rowCount;
    for (let rn = 2; rn <= lastRow; rn++) {
      const r = ws.getRow(rn);
      const a = textOf(r.getCell(1).value);
      if (a.startsWith('#part:')) {
        part = note.parts.find((p) => p.key === a.slice(6));
        codes = []; rowIndex = 0;
        if (part) value[part.key] = part.kind === 'fields' ? {} : [];
        continue;
      }
      if (!part) continue;
      if (a === '#cols') { codes = []; r.eachCell({ includeEmpty: true }, (c, col) => { codes[col] = textOf(c.value); }); continue; }
      if (!codes.length || a === '#head' || a.startsWith('#')) continue;
      if (part.kind === 'fields') {
        if (!a.startsWith('el:')) continue;
        const el = a.slice(3);
        const it = part.items.find((i) => i.el === el && !i.heading);
        if (!it) continue;
        const cell: Cell = {};
        codes.forEach((code, col) => {
          if (!code?.startsWith('p:')) return;
          const p = code.slice(2) as P;
          if (!periodsOf(it, opts.firstYear).includes(p)) return;
          const v = fromCell(it.type, r.getCell(col).value);
          if (v.bad) { problems.push({ where: at(rn, col), text: v.bad }); return; }
          if (v.value !== null) cell[p] = v.value;
          where.set(`${part!.key}.${el}.${p}`, at(rn, col));
        });
        (value[part.key] as Record<string, Cell>)[el] = cell;
        continue;
      }
      // Table row: skip blank rows; dims from the axis columns, cells from the value columns.
      const tp = part;
      let any = false;
      const row: Row = { dims: {}, cells: {} };
      const ri = rowIndex;
      codes.forEach((code, col) => {
        if (!code) return;
        const raw = r.getCell(col).value;
        if (code.startsWith('ax:')) {
          const ax = tp.axes.find((x) => x.axis === code.slice(3));
          if (!ax) return;
          const s = textOf(raw);
          if (!s) return;
          any = true;
          where.set(`${tp.key}.${ri}.${ax.axis}`, at(rn, col));
          if (ax.typed) {
            const n = Number(s.replace(/^#/, ''));
            if (!Number.isInteger(n) || n < 1) { problems.push({ where: at(rn, col), text: 'Enter a row number (1, 2, 3 …)' }); return; }
            row.dims[ax.axis] = `#${n}`;
          } else {
            const m = memberLabels(ax).toMember.get(s.toLowerCase()) ?? (ax.members.some((x) => x.member === s) ? s : undefined);
            if (!m) { problems.push({ where: at(rn, col), text: `“${s.slice(0, 60)}” is not in the list` }); return; }
            row.dims[ax.axis] = m;
          }
          return;
        }
        if (!code.startsWith('v:')) return;
        const [layer, el, p] = code.slice(2).split('|');
        const it = tp.items.find((i) => i.el === el);
        if (!it) return;
        const v = fromCell(it.type, raw);
        if (v.bad) { any = true; problems.push({ where: at(rn, col), text: v.bad }); return; }
        if (v.value === null) return;
        any = true;
        ((row.cells[layer] ??= {})[el] ??= {})[p as P] = v.value;
        where.set(`${tp.key}.${ri}.${layer}.${el}.${p}`, at(rn, col));
      });
      if (!any) continue;
      where.set(`${tp.key}.${ri}`, `${ws.name}!row ${rn}`);
      // A row with values but no choice on an axis: let encode() name the missing choice at the axis cell.
      for (const ax of tp.axes) if (!row.dims[ax.axis] && !where.has(`${tp.key}.${ri}.${ax.axis}`)) {
        const col = codes.indexOf(`ax:${ax.axis}`);
        where.set(`${tp.key}.${ri}.${ax.axis}`, col > 0 ? at(rn, col) : `${ws.name}!row ${rn}`);
      }
      (value[tp.key] as Row[]).push(row);
      rowIndex++;
    }
    // Checks every value as saving the note does; problems point at their cells.
    const { errors } = encode(note, value);
    for (const [k, text] of Object.entries(errors)) problems.push({ where: where.get(k) ?? ws.name, text });
    out.set(note.key, value);
  }
  return { meta, notes: out, statements, problems, skipped };
}
