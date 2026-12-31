/**
 * Files people send for reading: PDF and images go to the AI as they are; Excel (.xlsx), CSV and Word (.docx)
 * are turned into plain text here first (sheets as tab-separated rows, Word paragraphs and tables as lines),
 * so the same readers work on accounts kept in Excel or reports written in Word.
 */
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

/** A file that can't be read for a reason the person can fix (shown to them as it is). */
export class FileError extends Error {}

export type FileKind = 'pdf' | 'image' | 'sheet' | 'csv' | 'word';

const IMAGES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const SHEET_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const WORD_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Largest text sent to the AI (characters) and largest unpacked Office file accepted (bytes). */
export const MAX_TEXT = 600_000;
const MAX_UNPACKED = 80 * 1024 * 1024;

export const ACCEPT_HINT = 'Use a PDF, an image (PNG, JPG), an Excel file (.xlsx, .csv) or a Word file (.docx)';
export const ACCEPT_EXT = '.pdf,.png,.jpg,.jpeg,.webp,.xlsx,.csv,.docx';

/** What a file is, from its type and (when the browser sent a generic type) its name. Old .xls / .doc → null. */
export function kindOf(mime: string, name = ''): FileKind | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (IMAGES[mime]) return 'image';
  if (mime === SHEET_MIME || ext === 'xlsx') return 'sheet';
  if (mime === WORD_MIME || ext === 'docx') return 'word';
  if (mime === 'text/csv' || ext === 'csv') return 'csv';
  return null;
}

/** The refusal for a file that can't be read, naming the fix for old Office formats. */
export function refusal(name = ''): string {
  if (/\.xls$/i.test(name)) return 'Old Excel files (.xls) can’t be read. Open it in Excel and save it as .xlsx, then try again.';
  if (/\.doc$/i.test(name)) return 'Old Word files (.doc) can’t be read. Open it in Word and save it as .docx, then try again.';
  return ACCEPT_HINT;
}

export const extensionOf = (kind: FileKind, mime: string) =>
  kind === 'image' ? IMAGES[mime] ?? 'png' : kind === 'sheet' ? 'xlsx' : kind === 'word' ? 'docx' : kind;

export const storedType = (kind: FileKind, mime: string) =>
  kind === 'sheet' ? SHEET_MIME : kind === 'word' ? WORD_MIME : kind === 'csv' ? 'text/csv' : kind === 'pdf' ? 'application/pdf' : mime;

async function unpackedSize(buf: Buffer): Promise<JSZip> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(buf); } catch { throw new FileError('This file is damaged or not really an Office file.'); }
  let total = 0;
  zip.forEach((_p, f) => { total += (f as any)._data?.uncompressedSize ?? 0; });
  if (total > MAX_UNPACKED) throw new FileError('This file is too large to read. Split it, or remove sheets that aren’t needed.');
  return zip;
}

const cellText = (c: ExcelJS.Cell): string => {
  const v: any = c.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && 'result' in v) return v.result === undefined || v.result === null ? '' : v.result instanceof Date ? v.result.toISOString().slice(0, 10) : String(v.result);
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((r: any) => r.text).join('');
  if (typeof v === 'object' && 'text' in v) return String(v.text);
  if (typeof v === 'object' && 'error' in v) return '';
  return String(v);
};
const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim();

/** Excel workbook → the visible sheets as rows of cell texts (formulas give their results), for code that reads tables. */
export async function sheetRows(buf: Buffer): Promise<{ name: string; rows: string[][] }[]> {
  await unpackedSize(buf);
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as any); } catch { throw new FileError('This Excel file couldn’t be opened. Save it again as .xlsx and retry.'); }
  return wb.worksheets.filter((ws) => !ws.state || ws.state === 'visible').map((ws) => {
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, rn) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (c, col) => { cells[col - 1] = clean(cellText(c)); });
      rows[rn - 1] = Array.from(cells, (c) => c ?? '');
    });
    return { name: ws.name, rows: Array.from(rows, (r) => r ?? []) };
  });
}

/** CSV → rows of cells. */
export const csvRows = (buf: Buffer): string[][] => csvText(buf).split('\n').map((l) => l.split('\t'));

/** Excel workbook → text: one block per visible sheet, rows as tab-separated cells (formulas give their results). */
export async function sheetText(buf: Buffer): Promise<string> {
  await unpackedSize(buf);
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as any); } catch { throw new FileError('This Excel file couldn’t be opened. Save it again as .xlsx and retry.'); }
  const out: string[] = [];
  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== 'visible') continue;
    const rows: string[] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (c, col) => { cells[col - 1] = clean(cellText(c)); });
      const line = Array.from(cells, (c) => c ?? '').join('\t').replace(/\t+$/, '');
      if (line.trim()) rows.push(line);
    });
    if (rows.length) out.push(`=== Sheet: ${ws.name} ===\n${rows.join('\n')}`);
  }
  return out.join('\n\n');
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);

/** WordprocessingML body → text: paragraphs as lines, tables as rows of cells joined by " | ". Pure. */
export function wordXmlText(xml: string): string {
  const out: string[] = [];
  let line = '';
  let cell = '';
  let row: string[] = [];
  let depth = 0; // table nesting
  let inText = false;
  const re = /<(\/?)(w:tbl|w:tr|w:tc|w:p|w:t|w:tab|w:br|w:cr)\b[^>]*?(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  const endPara = () => {
    if (depth > 0) { cell += (cell && line ? ' ' : '') + line.trim(); }
    else if (line.trim()) out.push(line.trim());
    line = '';
  };
  while ((m = re.exec(xml))) {
    const [, close, tag, self, text] = m;
    if (text !== undefined) { if (inText) line += decode(text); continue; }
    if (tag === 'w:t') { inText = !close && !self; continue; }
    if (tag === 'w:tab') { if (!close) line += '\t'; continue; }
    if (tag === 'w:br' || tag === 'w:cr') { if (!close) line += ' '; continue; }
    if (tag === 'w:p') { if (close || self) endPara(); continue; }
    if (tag === 'w:tbl') { if (!close) { if (line.trim()) endPara(); depth++; } else depth = Math.max(0, depth - 1); continue; }
    if (depth !== 1) {
      // Nested table: keep its text inside the outer cell.
      if (tag === 'w:tc' && close) cell += ' ';
      continue;
    }
    if (tag === 'w:tr') { if (close) { if (row.some((c) => c)) out.push(row.join(' | ')); row = []; } continue; }
    if (tag === 'w:tc') { if (close) { row.push(cell.replace(/\s+/g, ' ').trim()); cell = ''; } else cell = ''; continue; }
  }
  if (line.trim()) out.push(line.trim());
  return out.join('\n');
}

/** Word (.docx) → text: the body, then headers/footers/footnotes are ignored. */
export async function wordText(buf: Buffer): Promise<string> {
  const zip = await unpackedSize(buf);
  const doc = zip.file('word/document.xml');
  if (!doc) throw new FileError('This isn’t a Word document (.docx).');
  return wordXmlText(await doc.async('string'));
}

export function csvText(buf: Buffer): string {
  const s = buf.toString('utf8').replace(/^\uFEFF/, '');
  // Commas outside quotes become cell breaks (tabs); the quotes themselves are dropped.
  return s.split(/\r?\n/).map((l) => {
    let out = ''; let q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) out += '\t'; else out += ch; }
    return out;
  }).filter((l) => l.trim()).join('\n');
}

export interface ReadableFile { kind: FileKind; mime: string; name: string; buffer: Buffer }

/** Text of an Excel / CSV / Word file (null for PDF and images), cut to MAX_TEXT with a note. */
export async function textOf(f: ReadableFile): Promise<string | null> {
  const text = f.kind === 'sheet' ? await sheetText(f.buffer) : f.kind === 'word' ? await wordText(f.buffer) : f.kind === 'csv' ? csvText(f.buffer) : null;
  if (text === null) return null;
  if (!text.trim()) throw new FileError('This file has no text in it to read.');
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n[… the rest of the file was cut: it is too long to read at once]` : text;
}

const LABEL: Record<FileKind, string> = { pdf: 'PDF', image: 'image', sheet: 'Excel workbook', csv: 'CSV file', word: 'Word document' };

/** The content block the AI reads: the PDF or image itself, or the file's text as a plain-text document. */
export async function contentBlock(f: ReadableFile): Promise<any> {
  const text = await textOf(f);
  if (text !== null) {
    return { type: 'document', title: `${f.name || 'file'} (${LABEL[f.kind]}, as text)`, source: { type: 'text', media_type: 'text/plain', data: text } };
  }
  const data = f.buffer.toString('base64');
  return f.kind === 'pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'image', source: { type: 'base64', media_type: f.mime, data } };
}
