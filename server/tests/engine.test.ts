import { describe, expect, it } from 'vitest';
import { CATALOGUE } from '../src/compliance/catalogue.js';
import { obligationsFor, nextKycFy, eventObligation, lateFeeEstimate, type EngineInput } from '../src/compliance/engine.js';
import { firstFy, agmLastDate } from '../src/compliance/dates.js';

const pvt = { companyType: 'PRIVATE', smallCompany: false, incorporationDate: '2015-06-10', flags: {} };
const run = (over: Partial<EngineInput>) => obligationsFor({ client: pvt, people: [], year: {}, rules: CATALOGUE, fy: 2025, ...over });
const byCode = (list: ReturnType<typeof run>, code: string) => list.filter((o) => o.ruleCode === code);

describe('financial years', () => {
  it('first FY runs to the next 31 March when incorporated Jan–Mar', () => {
    expect(firstFy('2025-06-01')).toBe(2025);
    expect(firstFy('2026-02-15')).toBe(2026);
    expect(agmLastDate(2025, false)).toBe('2026-09-30');
    expect(agmLastDate(2025, true)).toBe('2026-12-31');
  });
});

describe('private company, not small', () => {
  it('has 4 board meetings, AGM, AOC-4, MGT-7 and MBP-1', () => {
    const l = run({});
    expect(byCode(l, 'BM_QUARTERLY').map((o) => o.dueDate)).toEqual(['2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31']);
    expect(byCode(l, 'AGM')[0].dueDate).toBe('2026-09-30');
    expect(byCode(l, 'MGT7A')).toHaveLength(0);
    expect(byCode(l, 'AOC4_OPC')).toHaveLength(0);
    expect(byCode(l, 'DPT3')).toHaveLength(0); // flag off
  });
  it('AOC-4 / MGT-7 are provisional until the AGM date is known', () => {
    const before = run({});
    expect(byCode(before, 'AOC4')[0]).toMatchObject({ dueDate: '2026-10-30', provisional: true });
    expect(byCode(before, 'MGT7')[0]).toMatchObject({ dueDate: '2026-11-29', provisional: true });
    const after = run({ year: { agmDate: '2026-09-15' } });
    expect(byCode(after, 'AOC4')[0]).toMatchObject({ dueDate: '2026-10-15', provisional: false });
    expect(byCode(after, 'MGT7')[0]).toMatchObject({ dueDate: '2026-11-14', provisional: false });
  });
  it('cost audit: CRA-2 by 27 September of the year, CRA-4 by 27 October after it; AOC-4 CFS for a group company not in XBRL', () => {
    expect(byCode(run({}), 'CRA2')).toHaveLength(0);
    const l = run({ client: { ...pvt, flags: { costRecords: true, costAudit: true } } });
    expect(byCode(l, 'CRA2')[0].dueDate).toBe('2025-09-27');
    expect(byCode(l, 'CRA4')[0].dueDate).toBe('2026-10-27');
    expect(byCode(run({ client: { ...pvt, flags: { costRecords: true } } }), 'CRA4')).toHaveLength(0);
    expect(byCode(run({ client: { ...pvt, flags: { consolidated: true } } }), 'AOC4_CFS')).toHaveLength(1);
    expect(byCode(run({ client: { ...pvt, flags: { consolidated: true, xbrl: true } } }), 'AOC4_CFS')).toHaveLength(0);
  });
  it('flags switch on DPT-3 and MSME-1', () => {
    const l = run({ client: { ...pvt, flags: { depositsOrLoans: true, msmeDues: true } } });
    expect(byCode(l, 'DPT3')[0].dueDate).toBe('2026-06-30');
    expect(byCode(l, 'MSME1').map((o) => o.dueDate)).toEqual(['2025-10-31', '2026-04-30']);
  });
  it('ADT-1 only when the auditor term ends this FY', () => {
    expect(byCode(run({}), 'ADT1')).toHaveLength(0);
    expect(byCode(run({ auditorTermToFy: 2025, year: { agmDate: '2026-09-20' } }), 'ADT1')[0].dueDate).toBe('2026-10-05');
  });
});

describe('small company and OPC', () => {
  it('small company: 2 board meetings and MGT-7A', () => {
    const l = run({ client: { ...pvt, smallCompany: true } });
    expect(byCode(l, 'BM_HALF_YEARLY')).toHaveLength(2);
    expect(byCode(l, 'BM_QUARTERLY')).toHaveLength(0);
    expect(byCode(l, 'MGT7A')).toHaveLength(1);
    expect(byCode(l, 'MGT7')).toHaveLength(0);
  });
  it('OPC: no AGM, AOC-4 in 180 days, MGT-7A by 29 Nov', () => {
    const l = run({ client: { ...pvt, companyType: 'OPC' } });
    expect(byCode(l, 'AGM')).toHaveLength(0);
    expect(byCode(l, 'AOC4_OPC')[0].dueDate).toBe('2026-09-27');
    expect(byCode(l, 'MGT7A_OPC')[0].dueDate).toBe('2026-11-29');
  });
});

describe('new company', () => {
  const fresh = { ...pvt, incorporationDate: '2025-08-20' };
  it('first board meeting, INC-20A, no meetings before incorporation, 9-month first AGM', () => {
    const l = run({ client: fresh });
    expect(byCode(l, 'BM_FIRST')[0].dueDate).toBe('2025-09-19');
    expect(byCode(l, 'INC20A')[0].dueDate).toBe('2026-02-16');
    expect(byCode(l, 'BM_QUARTERLY').map((o) => o.dueDate)).toEqual(['2025-09-30', '2025-12-31', '2026-03-31']);
    expect(byCode(l, 'AGM')[0].dueDate).toBe('2026-12-31');
  });
  it('nothing for years before incorporation', () => {
    expect(run({ client: fresh, fy: 2024 })).toEqual([]);
  });
});

describe('DIR-3 KYC every 3 years', () => {
  it('counts from the last filing or DIN allotment', () => {
    expect(nextKycFy({ kycLastFiledFy: 2025, dinAllottedOn: null }, 3, 2026)).toBe(2028);
    expect(nextKycFy({ kycLastFiledFy: null, dinAllottedOn: '2025-07-01' }, 3, 2026)).toBe(2029);
    expect(nextKycFy({ kycLastFiledFy: 2019, dinAllottedOn: null }, 3, 2026)).toBe(2028);
    expect(nextKycFy({ kycLastFiledFy: null, dinAllottedOn: null }, 3, 2026)).toBeNull();
  });
  it('creates one obligation per director in the FY it falls due', () => {
    const people = [
      { id: 'a', name: 'A', designation: 'DIRECTOR', dinAllottedOn: null, kycLastFiledFy: 2025, ceasedOn: null },
      { id: 'b', name: 'B', designation: 'DIRECTOR', dinAllottedOn: null, kycLastFiledFy: 2024, ceasedOn: null },
      { id: 'c', name: 'C', designation: 'CS', dinAllottedOn: null, kycLastFiledFy: 2025, ceasedOn: null },
    ];
    const l = byCode(run({ people, fy: 2028 }), 'DIR3KYC');
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ personId: 'a', dueDate: '2028-06-30' });
  });
});

describe('events and fees', () => {
  it('event obligations are 30 days after the event', () => {
    const dir12 = CATALOGUE.find((r) => r.code === 'DIR12')!;
    expect(eventObligation(dir12, '2026-11-10', 'Appointment of X').dueDate).toBe('2026-12-10');
  });
  it('late fee per day', () => {
    expect(lateFeeEstimate({ kind: 'PER_DAY', amount: 100 }, '2026-10-30', '2026-11-09')).toBe(1000);
    expect(lateFeeEstimate({ kind: 'PER_DAY', amount: 100 }, '2026-10-30', '2026-10-01')).toBe(0);
    expect(lateFeeEstimate({ kind: 'NOTE', note: 'x' }, '2026-10-30', '2026-11-09')).toBeNull();
  });
});

describe('GST, income tax and TDS (tracked, switched on per client)', () => {
  const tax = (flags: Record<string, boolean>) => run({ client: { ...pvt, flags } });
  const codes = (l: ReturnType<typeof run>) => [...new Set(l.map((o) => o.ruleCode))];
  it('adds nothing unless the client is switched on', () => {
    expect(codes(run({})).some((c) => /^(GSTR|PMT|CMP|TDS|TCS|ITR|ADVANCE|TAX_AUDIT|TP_)/.test(c))).toBe(false);
  });
  it('a QRMP GST filer gets quarterly GSTR-1 / 3B and PMT-06 for the first two months of each quarter', () => {
    const l = tax({ gstRegistered: true });
    expect(byCode(l, 'GSTR1_QRMP').map((o) => o.dueDate)).toEqual(['2025-07-13', '2025-10-13', '2026-01-13', '2026-04-13']);
    expect(byCode(l, 'GSTR3B_QRMP').map((o) => o.dueDate)).toEqual(['2025-07-22', '2025-10-22', '2026-01-22', '2026-04-22']);
    expect(byCode(l, 'PMT06').map((o) => o.dueDate)).toEqual(['2025-05-25', '2025-06-25', '2025-08-25', '2025-09-25', '2025-11-25', '2025-12-25', '2026-02-25', '2026-03-25']);
    expect(byCode(l, 'GSTR1_MONTHLY')).toHaveLength(0);
    expect(byCode(l, 'GSTR9')).toHaveLength(0);
  });
  it('a monthly filer gets 12 GSTR-1 (11th) and GSTR-3B (20th), and GSTR-9 / 9C when ticked', () => {
    const l = tax({ gstRegistered: true, gstMonthly: true, gstAnnual: true, gst9c: true });
    const g1 = byCode(l, 'GSTR1_MONTHLY').map((o) => o.dueDate);
    expect(g1).toHaveLength(12);
    expect(g1.at(0)).toBe('2025-05-11');
    expect(g1.at(8)).toBe('2026-01-11'); // December's
    expect(g1.at(-1)).toBe('2026-04-11'); // March's
    expect(byCode(l, 'GSTR3B_MONTHLY').at(-1)!.dueDate).toBe('2026-04-20');
    expect(byCode(l, 'GSTR9')[0].dueDate).toBe('2026-12-31');
    expect(byCode(l, 'GSTR9C')[0].dueDate).toBe('2026-12-31');
    expect(byCode(l, 'PMT06')).toHaveLength(0);
  });
  it('composition dealers get CMP-08 and GSTR-4 only', () => {
    const l = tax({ gstRegistered: true, gstComposition: true, gstAnnual: true });
    expect(codes(l).filter((c) => /GSTR|CMP|PMT/.test(c)).sort()).toEqual(['CMP08', 'GSTR4']);
    expect(byCode(l, 'CMP08').map((o) => o.dueDate)).toEqual(['2025-07-18', '2025-10-18', '2026-01-18', '2026-04-18']);
  });
  it('income tax: advance tax, return 31 Oct, tax audit 30 Sep; transfer pricing moves both', () => {
    const l = tax({ incomeTax: true, taxAudit: true });
    expect(byCode(l, 'ADVANCE_TAX').map((o) => o.dueDate)).toEqual(['2025-06-15', '2025-09-15', '2025-12-15', '2026-03-15']);
    expect(byCode(l, 'ITR_COMPANY')[0].dueDate).toBe('2026-10-31');
    expect(byCode(l, 'TAX_AUDIT')[0].dueDate).toBe('2026-09-30');
    const tp = tax({ incomeTax: true, taxAudit: true, transferPricing: true });
    expect(byCode(tp, 'ITR_COMPANY')).toHaveLength(0);
    expect(byCode(tp, 'ITR_COMPANY_TP')[0].dueDate).toBe('2026-11-30');
    expect(byCode(tp, 'TAX_AUDIT_TP')[0].dueDate).toBe('2026-10-31');
    expect(byCode(tp, 'TP_REPORT')[0].dueDate).toBe('2026-10-31');
  });
  it('TDS: deposits on the 7th (March by 30 April), returns and certificates', () => {
    const l = tax({ tdsDeductor: true, tdsSalary: true, tcsCollector: true });
    const dep = byCode(l, 'TDS_DEPOSIT').map((o) => o.dueDate);
    expect(dep).toHaveLength(12);
    expect(dep.at(0)).toBe('2025-05-07');
    expect(dep.at(-1)).toBe('2026-04-30');
    expect(byCode(l, 'TDS_RETURN_140').map((o) => o.dueDate)).toEqual(['2025-07-31', '2025-10-31', '2026-01-31', '2026-05-31']);
    expect(byCode(l, 'TDS_RETURN_138')).toHaveLength(4);
    expect(byCode(l, 'TCS_RETURN_143').at(0)!.dueDate).toBe('2025-07-31');
    expect(byCode(l, 'TDS_CERT_131').map((o) => o.dueDate)).toEqual(['2025-08-15', '2025-11-15', '2026-02-15', '2026-06-15']);
    expect(byCode(l, 'TDS_CERT_130')[0].dueDate).toBe('2026-06-15');
    expect(byCode(l, 'TDS_RETURN_144')).toHaveLength(0);
  });
});

describe('public companies and LLPs', () => {
  const codes = (l: ReturnType<typeof run>) => [...new Set(l.map((o) => o.ruleCode))].sort();
  it('an unlisted public company with demat shares: quarterly meetings, MGT-7, AOC-4 and half-yearly PAS-6', () => {
    const l = run({ client: { companyType: 'PUBLIC', smallCompany: false, incorporationDate: '2010-05-01', flags: { dematShares: true } } });
    expect(byCode(l, 'BM_QUARTERLY')).toHaveLength(4);
    expect(codes(l)).toEqual(expect.arrayContaining(['AGM', 'AOC4', 'MGT7', 'MBP1_DIR8', 'PAS6']));
    expect(byCode(l, 'PAS6').map((o) => o.dueDate)).toEqual(['2025-11-29', '2026-05-30']);
    expect(codes(l)).not.toContain('MGT7A');
    expect(codes(l)).not.toContain('MGT15');
  });
  it('a listed public company files MGT-15 after its AGM and no PAS-6', () => {
    const l = run({ client: { companyType: 'PUBLIC', smallCompany: false, incorporationDate: '2010-05-01', flags: { listed: true, dematShares: true } } });
    expect(byCode(l, 'MGT15')[0]).toMatchObject({ dueDate: '2026-10-30', provisional: true }); // 30 days after the AGM (last date until held)
    expect(byCode(l, 'PAS6')).toHaveLength(0);
  });
  it('PAS-6 for private companies only when not small', () => {
    expect(byCode(run({ client: { ...pvt, flags: { dematShares: true } } }), 'PAS6')).toHaveLength(2);
    expect(byCode(run({ client: { ...pvt, smallCompany: true, flags: { dematShares: true } } }), 'PAS6')).toHaveLength(0);
  });
  it('an LLP: Form 11 by 30 May, Form 8 by 30 October, KYC for designated partners — no company forms', () => {
    const l = run({
      fy: 2026,
      client: { companyType: 'LLP', smallCompany: false, incorporationDate: '2018-04-10', flags: {} },
      people: [{ id: 'p1', name: 'Asha', designation: 'DESIGNATED_PARTNER', dinAllottedOn: '2018-04-01', kycLastFiledFy: 2023, ceasedOn: null },
        { id: 'p2', name: 'Ravi', designation: 'PARTNER', dinAllottedOn: null, kycLastFiledFy: null, ceasedOn: null }],
    });
    expect(byCode(l, 'LLP11')[0].dueDate).toBe('2027-05-30');
    expect(byCode(l, 'LLP8')[0].dueDate).toBe('2027-10-30');
    expect(byCode(l, 'DIR3KYC').map((o) => o.periodLabel)).toEqual(['Asha']);
    for (const c of ['AGM', 'AOC4', 'MGT7', 'MGT7A', 'MBP1_DIR8', 'BM_QUARTERLY', 'BM_HALF_YEARLY', 'ADT1']) expect(byCode(l, c)).toHaveLength(0);
  });
  it('an LLP’s income-tax return: 31 July without a tax audit, 31 October with one', () => {
    const llp = { companyType: 'LLP', smallCompany: false, incorporationDate: '2018-04-10' };
    expect(byCode(run({ client: { ...llp, flags: { incomeTax: true } } }), 'ITR_LLP')[0].dueDate).toBe('2026-07-31');
    expect(byCode(run({ client: { ...llp, flags: { incomeTax: true, taxAudit: true } } }), 'ITR_LLP_AUDIT')[0].dueDate).toBe('2026-10-31');
    expect(byCode(run({ client: { ...llp, flags: { incomeTax: true } } }), 'ITR_COMPANY')).toHaveLength(0);
  });
  it('a director appointed in FY 2025-26 files the first DIR-3 KYC by 30 June 2029 (Rule 12A from 31 March 2026)', () => {
    expect(nextKycFy({ dinAllottedOn: '2025-04-15', kycLastFiledFy: null }, 3, 2026)).toBe(2029);
    const l = run({ fy: 2029, people: [{ id: 'd', name: 'New Director', designation: 'DIRECTOR', dinAllottedOn: '2025-04-15', kycLastFiledFy: null, ceasedOn: null }] });
    expect(byCode(l, 'DIR3KYC')[0].dueDate).toBe('2029-06-30');
  });
});
