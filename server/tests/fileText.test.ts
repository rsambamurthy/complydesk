import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { contentBlock, csvText, FileError, kindOf, refusal, sheetText, textOf, wordText, wordXmlText } from '../src/extract/fileText.js';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const p = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const tc = (t: string) => `<w:tc><w:tcPr/>${p(t)}</w:tc>`;
const tr = (...cells: string[]) => `<w:tr>${cells.map(tc).join('')}</w:tr>`;

async function docx(body: string) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function xlsx() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Balance Sheet');
  ws.addRow(['Particulars', 'Note', '31 Mar 2026', '31 Mar 2025']);
  ws.addRow(['Share capital', 2, 500000, 500000]);
  ws.addRow(['Reserves and surplus', 3, 1200000, 975000]);
  ws.addRow(['Total', null, { formula: 'C2+C3', result: 1700000 }, { formula: 'D2+D3', result: 1475000 }]);
  const hidden = wb.addWorksheet('Workings');
  hidden.state = 'hidden';
  hidden.addRow(['secret working']);
  wb.addWorksheet('Empty');
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('file kinds', () => {
  it('tells files apart by type, or by name when the browser sends a generic type', () => {
    expect(kindOf('application/pdf')).toBe('pdf');
    expect(kindOf('image/jpeg')).toBe('image');
    expect(kindOf('application/octet-stream', 'FS 2025-26.XLSX')).toBe('sheet');
    expect(kindOf('application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('word');
    expect(kindOf('application/vnd.ms-excel', 'tb.csv')).toBe('csv');
    expect(kindOf('application/vnd.ms-excel', 'old.xls')).toBeNull();
    expect(kindOf('application/zip', 'x.zip')).toBeNull();
  });
  it('names the fix for old Office files', () => {
    expect(refusal('accounts.xls')).toMatch(/save it as \.xlsx/);
    expect(refusal('report.doc')).toMatch(/save it as \.docx/);
    expect(refusal('a.zip')).toMatch(/PDF/);
  });
});

describe('Excel', () => {
  it('gives visible sheets as rows of tab-separated cells, formulas as their results', async () => {
    const t = await sheetText(await xlsx());
    expect(t).toContain('=== Sheet: Balance Sheet ===');
    expect(t).toContain('Share capital\t2\t500000\t500000');
    expect(t).toContain('Total\t\t1700000\t1475000');
    expect(t).not.toContain('secret working');
    expect(t).not.toContain('Empty');
  });
  it('refuses a file that is not a workbook', async () => {
    await expect(sheetText(Buffer.from('not a zip'))).rejects.toBeInstanceOf(FileError);
  });
});

describe('Word', () => {
  it('gives paragraphs as lines and tables as rows of cells', () => {
    const xml = `<w:document ${W}><w:body>${p('Notes forming part of the financial statements')}${p('2. Share capital &amp; reserves')}<w:tbl>${tr('Particulars', '2026', '2025')}${tr('Authorised', '10,00,000', '10,00,000')}</w:tbl>${p('3. Reserves')}</w:body></w:document>`;
    expect(wordXmlText(xml).split('\n')).toEqual([
      'Notes forming part of the financial statements', '2. Share capital & reserves',
      'Particulars | 2026 | 2025', 'Authorised | 10,00,000 | 10,00,000', '3. Reserves',
    ]);
  });
  it('keeps a nested table inside its outer cell and joins a cell’s paragraphs', () => {
    const inner = `<w:tbl>${tr('a', 'b')}</w:tbl>`;
    const xml = `<w:tbl><w:tr><w:tc>${p('one')}${p('two')}</w:tc><w:tc>${inner}${p('')}</w:tc></w:tr></w:tbl>`;
    expect(wordXmlText(xml)).toBe('one two | a b');
  });
  it('reads a .docx file and refuses one without a body', async () => {
    expect(await wordText(await docx(p('Hello')))).toBe('Hello');
    const zip = new JSZip(); zip.file('x.txt', 'x');
    await expect(wordText(await zip.generateAsync({ type: 'nodebuffer' }))).rejects.toThrow(/isn’t a Word document/);
  });
});

describe('CSV and the block the AI reads', () => {
  it('turns commas outside quotes into cell breaks', () => {
    expect(csvText(Buffer.from('\uFEFFLedger,Debit,Credit\r\n"Sundry debtors, North",1000,\r\n\r\n'))).toBe('Ledger\tDebit\tCredit\nSundry debtors, North\t1000\t');
  });
  it('sends Office files as a plain-text document and PDFs as they are', async () => {
    const b = await contentBlock({ kind: 'sheet', mime: 'x', name: 'fs.xlsx', buffer: await xlsx() });
    expect(b).toMatchObject({ type: 'document', title: 'fs.xlsx (Excel workbook, as text)', source: { type: 'text', media_type: 'text/plain' } });
    const pdf = await contentBlock({ kind: 'pdf', mime: 'application/pdf', name: 'a.pdf', buffer: Buffer.from('%PDF') });
    expect(pdf.source).toMatchObject({ type: 'base64', media_type: 'application/pdf' });
  });
  it('refuses an Office file with no text', async () => {
    await expect(textOf({ kind: 'word', mime: '', name: 'blank.docx', buffer: await docx('<w:p/>') })).rejects.toThrow(/no text/);
  });
});
