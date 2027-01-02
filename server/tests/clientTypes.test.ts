import { describe, it, expect } from 'vitest';
import { clientInput } from '../src/lib/validators.js';

const base = { name: 'Example', smallCompany: false, flags: {} };
const issues = (v: Record<string, unknown>) => { const r = clientInput.safeParse({ ...base, ...v }); return r.success ? [] : r.error.issues.map((i) => i.message); };

describe('client types: public companies and LLPs', () => {
  it('a public company needs PLC in its CIN and can’t be small', () => {
    expect(issues({ cin: 'U72900TN2010PLC123456', companyType: 'PUBLIC' })).toEqual([]);
    expect(issues({ cin: 'L72900TN2010PLC123456', companyType: 'PUBLIC' })).toEqual([]);
    expect(issues({ cin: 'U72900TN2010PTC123456', companyType: 'PUBLIC' })).toEqual(['A public company’s CIN contains “PLC”']);
    expect(issues({ cin: 'U72900TN2010PLC123456', companyType: 'PUBLIC', smallCompany: true })[0]).toMatch(/can’t be a small company/);
  });
  it('an LLP uses its LLPIN', () => {
    expect(issues({ cin: 'aab-1234', companyType: 'LLP' })).toEqual([]);
    expect(issues({ cin: 'U72900TN2010PTC123456', companyType: 'LLP' })).toEqual(['An LLPIN looks like AAB-1234']);
    expect(issues({ cin: 'AAB-1234', companyType: 'PRIVATE' })).toContain('This is an LLPIN — choose LLP as the type');
    expect(issues({ cin: 'AB-12', companyType: 'LLP' })[0]).toMatch(/CIN should look like/);
  });
});
