import { describe, it, expect } from 'vitest';
import { aoc4Instance, type XbrlData } from '../src/xbrl/aoc4.js';
import { costDefaults, costAuditorCategory, type CostDefaultsIn } from '../src/xbrl/costDefaults.js';
import { notes, factKey } from '../src/xbrl/notes.js';
import { pack, withPack } from '../src/xbrl/pack.js';
import { writeFileSync } from 'node:fs';
import { costDemoNotes } from '../src/xbrl/costDemo.js';

const co = <T>(fn: () => T) => withPack('cost2019', fn);
const input = (): CostDefaultsIn => ({
  fy: 2025, firstYear: false, indAs: false,
  company: { cin: 'U72900TN2015PTC101234', name: 'Kaveri Software Private Limited', registeredOffice: '12, Anna Salai, Chennai 600002', corporateOffice: null, email: 'cs@kaveri.example' },
  filing: { rounding: 'Lakhs', boardDate: '2026-08-10', qualified: false, reportDate: '2026-08-12', place: 'Chennai', cra2Srn: 'a12345678' },
  auditor: { category: 'Firm of cost accountants', firmName: 'Iyer & Associates', frn: '000123', partner: 'Ravi Iyer', membership: 'M-45678', pan: 'aaafi1234k', address: 'Chennai', email: 'ravi@iyer.example', products: 'Software services — 9983' },
});
const product = (n: number, sector: string, name: string, revenue: number) => {
  const row = [{ axis: 'IdentificationOfManufacturedProductOrServiceAxis', typed: String(n) }];
  return {
    [factKey('SelectSectorForClassifyingManufacturedProductOrService', 'CY', row)]: sector,
    [factKey('WhetherPreviousYearFiguresAreReported', 'CY', row)]: 'true',
    [factKey('NameOfManufacturedProductOrService', 'CY', row)]: name,
    [factKey('UnitOfMeasurementForManufacturedProductOrService', 'CY', row)]: 'Man hours',
    [factKey('NetOperationalRevenueOfManufacturedProductOrService', 'CY', row)]: String(revenue),
    [factKey('NetOperationalRevenueOfManufacturedProductOrService', 'PY', row)]: String(revenue - 1000000),
    [factKey('WhetherManufacturedProductOrServiceCoveredUnderCostAudit', 'CY', row)]: 'true',
  };
};
const data = (n: Record<string, string>): XbrlData => ({
  fy: 2025, firstYear: false,
  company: { cin: 'U72900TN2015PTC101234', name: 'Kaveri Software Private Limited', address: '', incorporationDate: '2015-06-10', category: '', listed: false, industry: '' },
  details: { rounding: 'Lakhs', employees: null, boardMeetingDate: null, cashFlowMethod: '', booksElectronic: false, sustainabilityReport: false },
  figures: {}, extra: {}, par: null, notes: n, size: { opc: false, small: false }, signatories: { directors: [], cs: null, cfo: null }, auditor: null,
});

describe('CRA-4 — Costing Taxonomy 2019', () => {
  it('the pack: all 23 sections from MCA’s package, the schema address from the filing manual', () => co(() => {
    expect(pack().schemaRef).toBe('http://www.mca.gov.in/XBRL/2018/04/01/Taxonomy/CAR/in-cost-aud-2018-04-01.xsd');
    expect(pack().cyOnly).toEqual(['100100', '100200', '100300', '100310', '100410', '100420']);
    const keys = notes().map((n) => n.key);
    expect(keys).toHaveLength(23);
    expect(keys).toEqual(expect.arrayContaining(['100100', '100200', '100300', '100320', '100340a', '100420']));
    // The products table carries each section's own line items.
    const items = (k: string) => (notes().find((n) => n.key === k)!.parts.find((p) => p.kind === 'table') as any).items.length;
    expect(items('100340')).toBeGreaterThan(items('100320'));
  }));
  it('records: company, years, the cost auditor as row 1', () => co(() => {
    const d = costDefaults(input());
    const row = [{ axis: 'GeneralDetailsOfCostAuditorAxis', typed: '1' }];
    expect(d[factKey('AddressOfCorporateOfficeOfCompany', 'CY')]).toBe('12, Anna Salai, Chennai 600002');
    expect(d[factKey('DateOfStartOfFirstPreviousFinancialYear', 'CY')]).toBe('2024-04-01');
    expect(d[factKey('MembershipNumberOfMemberSigningReport', 'CY', row)]).toBe('45678');
    expect(d[factKey('CategoryOfCostAuditor', 'CY', row)]).toBe('Firm');
    expect(d[factKey('SRNNumberOfFormCRA2', 'CY', row)]).toBe('A12345678');
    expect(costAuditorCategory('Cost accountant in practice (sole proprietor)')).toBe('Sole Proprietor');
    expect(costAuditorCategory('LLP of cost accountants')).toBe('LLP');
  }));
  it('the instance: schema, typed rows in in-cost-par, English text, a service company has no manufactured-product sections', () => co(() => {
    const out = aoc4Instance(data({ ...costDefaults(input()), ...product(1, 'Service', 'Software services', 90000000) }));
    expect(out.xml).toContain('xlink:href="http://www.mca.gov.in/XBRL/2018/04/01/Taxonomy/CAR/in-cost-aud-2018-04-01.xsd"');
    expect(out.xml).toContain('xmlns:in-cost-par="http://www.icmai.in/xbrl/2018-04-01/in-cost-par"');
    expect(out.xml).toMatch(/<xbrldi:typedMember dimension="in-cost:GeneralDetailsOfCostAuditorAxis"><in-cost-par:DetailsOfCostAuditorDomain>1<\/in-cost-par:DetailsOfCostAuditorDomain>/);
    expect(out.xml).toMatch(/<in-cost:NameOfCompany contextRef="[^"]+" xml:lang="en">Kaveri Software Private Limited</);
    expect(out.xml).toContain('<!-- CRA-4 instance document');
    const st = (k: string) => out.statuses.find((s) => s.key === k)?.status;
    expect(st('100330')).toBe('na');
    expect(st('100341')).toBe('required');
    expect(out.issues.filter((i) => /not in the|not a valid/.test(i.text))).toEqual([]);
  }));
  it('MCA’s rules: the cost auditor’s report observations, and required sections still empty, are flagged', () => co(() => {
    const out = aoc4Instance(data(costDefaults(input())));
    expect(out.issues.some((i) => i.level === 'fix' && i.section.startsWith('[100320]'))).toBe(true);
    expect(out.coverage.some((c) => c.key === '100100' && c.status === 'todo')).toBe(true);
  }));
  it('a complete cost audit report has nothing left to fix (and is the file checked with MCA’s tool)', () => co(() => {
    const out = aoc4Instance(data({ ...costDefaults(input()), ...costDemoNotes() }));
    writeFileSync(process.env.CRA4_COMPLETE_OUT ?? '/tmp/cra4-complete.xml', out.xml);
    expect(out.issues.filter((i) => i.level === 'fix').map((i) => `${i.section}: ${i.text}`)).toEqual([]);
  }));
});
