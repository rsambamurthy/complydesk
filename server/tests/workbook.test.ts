import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { notes, decode, encode, factKey, type NoteValue } from '../src/xbrl/notes.js';
import { noteDefaults } from '../src/xbrl/noteDefaults.js';
import { buildWorkbook, readWorkbook, fromCell, memberLabels, type WorkbookIn } from '../src/xbrl/workbook.js';
import { withPack } from '../src/xbrl/pack.js';

const META = { obligationId: 'ob-1', form: 'AOC-4 XBRL', client: 'Demo Software Pvt Ltd', fyLabel: 'FY 2025-26', pack: 'ci2016', packTitle: 'C&I taxonomy 2016', nature: 'standalone' };
const keysIn = () => {
  const k = noteDefaults({
    fy: 2025, firstYear: false, opc: false, small: true, privateCo: true,
    members: [{ name: 'Anita Rao', pan: 'ABCPR1234K', shareClass: 'EQUITY', shares: 30000, faceValue: 10 }, { name: 'Suresh Iyer', shareClass: 'EQUITY', shares: 20000, faceValue: 10 }],
    authorisedCapital: 1000000, sharesPy: 50000, sharesPyOpening: 50000,
    officers: [{ name: 'Anita Rao', din: '01234567', pan: 'ABCPR1234K', dob: '1975-04-02', designation: 'MANAGING_DIRECTOR' }],
    signers: [{ name: 'Anita Rao', din: '01234567', designation: 'Managing Director', date: '2026-08-20' }], boardMeetings: 4, boardReportDate: '2026-08-20',
    pat: { cy: 225000, py: 200000 }, csr: 0, paidUp: 500000, reserves: 1200000, borrowings: 300000, revenue: 9000000, pbt: 300000,
  } as any);
  return k;
};
const input = (keys: Record<string, string>): WorkbookIn => ({
  meta: META, fixed: new Map([['ShareCapital', { CY: '500000', PY: '500000' }]]),
  notes: notes().map((note) => ({ note, status: 'required' as const, value: decode(note, keys) })),
  statements: { kind: 'standalone', values: { 'fs.shareCapital.cy': '500000', 'fs.shareCapital.py': '400000', 'fs.revenue.cy': '9000000' }, opening: false },
});
const keysOf = (vals: Map<string, NoteValue>) => {
  const out: Record<string, string> = {};
  for (const [key, v] of vals) Object.assign(out, encode(notes().find((n) => n.key === key)!, v).keys);
  return out;
};

describe('XBRL workbook', () => {
  it('round-trips every note: what goes out comes back as the same values', async () => {
    const keys = keysIn();
    const original: Record<string, string> = {};
    for (const n of notes()) Object.assign(original, encode(n, decode(n, keys)).keys);
    expect(Object.keys(original).length).toBeGreaterThan(20);
    const buf = await buildWorkbook(input(keys));
    const read = await readWorkbook(buf, notes());
    expect(read.problems).toEqual([]);
    expect(read.meta).toMatchObject({ obligationId: 'ob-1', pack: 'ci2016', version: '1' });
    expect(read.notes.size).toBe(notes().length);
    expect(keysOf(read.notes)).toEqual(original);
    expect(read.statements).toEqual({ kind: 'standalone', values: expect.objectContaining({ 'fs.shareCapital.cy': '500000', 'fs.shareCapital.py': '400000', 'fs.revenue.cy': '9000000', 'fs.reserves.cy': '' }) });
  });

  it('reads what a person typed, including new table rows, and points at bad cells', async () => {
    const buf = await buildWorkbook(input({}));
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as any);
    // Find a fields part with a boolean, and a table with an explicit axis.
    let boolCell: ExcelJS.Cell | undefined; let tableSheet: ExcelJS.Worksheet | undefined; let tableRow = 0; let axisCol = 0; let numCol = 0;
    for (const ws of wb.worksheets) {
      if (!String(ws.getCell(1, 1).value ?? '').startsWith('#note:')) continue;
      let codes: string[] = [];
      ws.eachRow((r, rn) => {
        const a = String(r.getCell(1).value ?? '');
        if (a === '#cols') { codes = []; r.eachCell({ includeEmpty: true }, (c, col) => { codes[col] = String(c.value ?? ''); }); return; }
        if (!boolCell && a.startsWith('el:') && codes.includes('p:CY')) {
          const dv = r.getCell(codes.indexOf('p:CY')).dataValidation;
          if (dv?.formulae?.[0] === '"Yes,No"') boolCell = r.getCell(codes.indexOf('p:CY'));
        }
        if (!tableSheet && !a && codes.some((c) => c?.startsWith('ax:')) && !r.getCell(2).value) {
          const ax = codes.findIndex((c) => c?.startsWith('ax:'));
          const v = codes.findIndex((c, i) => c?.startsWith('v:') && /\|CY$/.test(c) && String(r.getCell(i).numFmt ?? '').startsWith('#,##0.00'));
          const dv = r.getCell(ax).dataValidation;
          if (v > 0 && dv?.type === 'list') { tableSheet = ws; tableRow = rn; axisCol = ax; numCol = v; }
        }
      });
    }
    expect(boolCell && tableSheet).toBeTruthy();
    boolCell!.value = 'maybe';
    const lists = wb.getWorksheet('_lists')!;
    const f = String(tableSheet!.getRow(tableRow).getCell(axisCol).dataValidation!.formulae![0]);
    const col = /\$([A-Z]+)\$1/.exec(f)![1];
    tableSheet!.getRow(tableRow).getCell(axisCol).value = String(lists.getCell(`${col}1`).value);
    tableSheet!.getRow(tableRow).getCell(numCol).value = 'twelve';
    tableSheet!.getRow(tableRow + 1).getCell(axisCol).value = 'Not a real member';
    const bad = await readWorkbook(Buffer.from(await wb.xlsx.writeBuffer()), notes());
    const texts = bad.problems.map((p) => `${p.where}: ${p.text}`);
    expect(texts).toContain(`${boolCell!.worksheet.name}!${boolCell!.address}: Yes or No`);
    expect(texts.some((t) => t.startsWith(`${tableSheet!.name}!`) && t.endsWith('Enter a number'))).toBe(true);
    expect(texts.some((t) => t.includes('“Not a real member” is not in the list'))).toBe(true);
  });

  it('converts cells the way Statutra stores values', () => {
    expect(fromCell('monetary', '(1,23,456.789)')).toEqual({ value: '-123456.79' });
    expect(fromCell('monetary', { formula: 'A1*2', result: 10 } as any)).toEqual({ value: '10' });
    expect(fromCell('boolean', 'yes')).toEqual({ value: 'true' });
    expect(fromCell('date', '31/03/2026')).toEqual({ value: '2026-03-31' });
    expect(fromCell('date', new Date(Date.UTC(2026, 2, 31)))).toEqual({ value: '2026-03-31' });
    expect(fromCell('date', '2026-31-03').bad).toBeTruthy();
    expect(fromCell('string', '  ')).toEqual({ value: null });
  });

  it('makes duplicate member labels unique', () => {
    const l = memberLabels({ members: [{ member: 'A', label: 'Others', depth: 0 }, { member: 'B', label: 'Others', depth: 1 }] });
    expect([...l.toLabel.values()]).toEqual(['Others', 'Others (2)']);
    expect(l.toMember.get('others (2)')).toBe('B');
  });

  it('works for the cost audit report too', async () => {
    await withPack('cost2019', async () => {
      const buf = await buildWorkbook({ meta: { ...META, form: 'CRA-4', pack: 'cost2019' }, fixed: new Map(), notes: notes().map((note) => ({ note, status: 'optional' as const, value: {} })) });
      const r = await readWorkbook(buf, notes());
      expect(r.problems).toEqual([]);
      expect(r.notes.size).toBe(notes().length);
      expect(r.statements).toBeUndefined();
      void factKey;
    });
  });
});
