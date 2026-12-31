/**
 * AOC-4 XBRL instance document for a filing: gathers the statements (form data fs.*), the XBRL details typed on the
 * form pack (xbrl.*), the notes (typed on the filing, over what the records give — xbrl/noteDefaults.ts) and the records
 * (company, directors and KMP, register of members, auditor, ADT-1 SRN, meetings), then xbrl/aoc4.ts builds, checks
 * and writes it. Read only; the notes are saved by services/xbrlNotes.ts.
 */
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { db, schema, HttpError } from '../lib/core.js';
import { fyLabel } from '../compliance/dates.js';
import { figuresFromFormData } from '../financials/statements.js';
import { aoc4Instance, type Pair, type XbrlData } from '../xbrl/aoc4.js';
import { noteDefaults } from '../xbrl/noteDefaults.js';
import { packContext } from './eforms.js';
import { PACKS, isConsolidated, nature, pack, withPack, type PackId } from '../xbrl/pack.js';

const { obligations: o, clients: cl } = schema;

/** The taxonomy a filing is written in: Ind AS 2017 when the client's "Ind AS" flag is on, otherwise C&I 2016. */
export async function packFor(tenantId: string, obligationId: string): Promise<PackId> {
  return (await filingFlags(tenantId, obligationId)).indAs ? 'indas2017' : 'ci2016';
}
async function filingFlags(tenantId: string, obligationId: string) {
  const [r] = await db.select({ flags: cl.flags }).from(o).innerJoin(cl, eq(cl.id, o.clientId)).where(and(eq(o.id, obligationId), eq(o.tenantId, tenantId))).limit(1);
  return (r?.flags ?? {}) as Record<string, boolean>;
}
/** Runs a filing's XBRL work in its taxonomy (xbrl/pack.ts), for the document asked for (`withNature`, standalone by
 * default). A consolidated document only for a client marked as having subsidiaries, associates or joint ventures. */
export async function inPack<T>(tenantId: string, obligationId: string, fn: () => Promise<T>): Promise<T> {
  const flags = await filingFlags(tenantId, obligationId);
  const n = nature();
  if (n === 'consolidated' && !flags.consolidated) throw new HttpError(400, 'Mark the client as having subsidiaries, associates or joint ventures to prepare the consolidated XBRL document');
  return withPack(flags.indAs ? 'indas2017' : 'ci2016', fn, n);
}
export const packTitle = (id: PackId) => PACKS[id].title;
const num = (s: string | undefined | null) => (s === undefined || s === null || String(s).trim() === '' ? null : Number(String(s).replace(/,/g, '')));
// The consolidated document's splits are kept under `xbrl.cfs.*` (eforms/forms.ts XBRL_CFS_DETAILS).
const pair = (fd: Record<string, string>, key: string): Pair => { const k = isConsolidated() ? `cfs.${key}` : key; return { cy: num(fd[`xbrl.${k}.cy`]), py: num(fd[`xbrl.${k}.py`]) }; };
const CR = 10_000_000;
const DESIG: Record<string, string> = { MANAGING_DIRECTOR: 'Managing Director', WHOLE_TIME_DIRECTOR: 'Whole-time Director', NOMINEE_DIRECTOR: 'Nominee Director', INDEPENDENT_DIRECTOR: 'Independent Director' };

/** The filing, its records, and the note values: defaults from the records under what was saved (blank = cleared). */
export async function notesSources(tenantId: string, obligationId: string) {
  const { ob, ctx, clientId } = await packContext(tenantId, obligationId);
  if (ob.ruleCode !== 'AOC4_XBRL') throw new HttpError(400, 'XBRL notes are for AOC-4 XBRL filings');
  const fd = (ob.formData ?? {}) as Record<string, string>;
  const c = ctx.client as any;
  const yearEnd = `${ob.fy + 1}-03-31`;
  const figures = figuresFromFormData(fd, nature());
  const inOffice = (p: { appointedOn: string | null; ceasedOn: string | null }) => (!p.appointedOn || p.appointedOn <= yearEnd) && (!p.ceasedOn || p.ceasedOn > yearEnd);
  const directors = ctx.people.filter(inOffice).filter((p) => p.designation.includes('DIRECTOR') && p.din);
  const boardDate = fd['xbrl.boardMeetingDate'] || null;
  const signDate = fd['xbrl.signingDate'] || boardDate;
  const dins = (fd['xbrl.signingDins'] ?? '').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
  const signers = (dins.length ? dins.map((din) => directors.find((p) => p.din === din) ?? { name: `DIN ${din}`, din, designation: 'DIRECTOR' }) : directors.slice(0, 2))
    .map((p: any) => ({ name: p.name as string, din: p.din as string, designation: DESIG[p.designation] ?? 'Director', date: signDate }));
  const members = ctx.shareholders.filter((s: any) => !s.ceasedOn || s.ceasedOn > yearEnd)
    .map((s: any) => ({ name: s.name, pan: s.pan, shareClass: s.shareClass ?? 'EQUITY', shares: Number(s.shares), faceValue: Number(s.faceValue), nationality: s.nationality }));
  const equity = members.filter((m) => m.shareClass !== 'PREFERENCE');
  const par = equity.length ? equity[0].faceValue : null;
  const firstYear = !!c.incorporationDate && c.incorporationDate >= `${ob.fy}-04-01`;
  const secondYear = !firstYear && !!c.incorporationDate && c.incorporationDate >= `${ob.fy - 1}-04-01`;
  const opc = /OPC/.test(c.cin ?? '') || c.companyType === 'OPC';
  const paidUp = figures.shareCapital?.cy ?? (c.paidUpCapital ? Number(c.paidUpCapital) : null);
  const turnover = figures.revenue?.cy ?? null;
  // Small company (Sec 2(85), as amended 2022): paid-up ≤ ₹4 crore and turnover ≤ ₹40 crore; never a public company.
  const small = !opc && c.companyType !== 'PUBLIC' && (c.smallCompany === true || ((paidUp ?? 0) <= 4 * CR && (turnover ?? 0) <= 40 * CR));
  const boardMeetings = ctx.meetings.length ? ctx.meetings.filter((m) => m.type === 'BOARD').length : null;
  const defaults = noteDefaults({
    fy: ob.fy, firstYear, opc, small, privateCo: c.companyType !== 'PUBLIC',
    cost: { records: !!c.flags?.costRecords || !!c.flags?.costAudit, audit: !!c.flags?.costAudit, products: ((ctx.profile ?? {}) as Record<string, string>)['cost.products'] || null },
    members, authorisedCapital: c.authorisedCapital ? Number(c.authorisedCapital) : null,
    sharesPy: num(fd['xbrl.sharesPy']), sharesPyOpening: num(fd['xbrl.sharesPyOpening']),
    officers: ctx.people.map((p) => ({ name: p.name, din: p.din, pan: p.pan, dob: (p as any).dob ?? null, designation: p.designation, appointedOn: p.appointedOn, ceasedOn: p.ceasedOn })),
    signers, boardMeetings, boardReportDate: boardDate,
    pat: { cy: figures.pat?.cy ?? null, py: figures.pat?.py ?? null }, csr: isConsolidated() ? null : num(fd['xbrl.csr.cy']),
    paidUp, reserves: figures.reserves?.cy ?? null, borrowings: (figures.ltBorrowings?.cy ?? 0) + (figures.stBorrowings?.cy ?? 0), revenue: turnover, pbt: figures.pbt?.cy ?? null,
    figures,
  });
  const saved = ((isConsolidated() ? (ob as any).xbrlNotesCfs : (ob as any).xbrlNotes) ?? {}) as Record<string, string>;
  const values: Record<string, string> = { ...defaults };
  for (const [k, v] of Object.entries(saved)) { if (v === '') delete values[k]; else values[k] = v; }
  return { ob, ctx, clientId, fd, figures, defaults, saved, values, firstYear, secondYear, size: { opc, small }, par, signers };
}

export async function xbrlData(tenantId: string, obligationId: string): Promise<{ data: XbrlData; fileName: string; clientId: string }> {
  const s = await notesSources(tenantId, obligationId);
  const { ob, ctx, clientId, fd } = s;
  const pf = (ctx.profile ?? {}) as Record<string, string>;
  const c = ctx.client as any;
  const yearEnd = `${ob.fy + 1}-03-31`;
  const signDate = fd['xbrl.signingDate'] || fd['xbrl.boardMeetingDate'] || null;
  const people = ctx.people.filter((p) => (!p.appointedOn || p.appointedOn <= yearEnd) && (!p.ceasedOn || p.ceasedOn > yearEnd));
  const kmp = (d: string) => { const p = people.find((x) => x.designation === d); return p ? { name: p.name, pan: p.pan ?? null, date: signDate } : null; };
  const auditor = ctx.auditors.find((a: any) => a.current) ?? null;
  const [adt1] = await db.select({ srn: o.srn }).from(o).where(and(eq(o.clientId, clientId), eq(o.ruleCode, 'ADT1'), isNotNull(o.srn))).orderBy(desc(o.filedOn)).limit(1);
  const data: XbrlData = {
    fy: ob.fy, firstYear: s.firstYear, secondYear: s.secondYear,
    company: {
      cin: c.cin, name: c.name, pan: pf.pan || null, address: c.registeredOffice ?? '', incorporationDate: c.incorporationDate ?? null,
      category: pf['xbrl.category'] || 'Company limited by shares, Indian Non-Government company', listed: false, industry: pf['xbrl.industry'] || 'Commercial and Industrial',
    },
    details: {
      rounding: fd['xbrl.rounding'] || 'Actual', employees: num(fd['xbrl.employees']), boardMeetingDate: fd['xbrl.boardMeetingDate'] || null,
      cashFlowMethod: fd['xbrl.cashFlow'] || 'Indirect Method', booksElectronic: (pf['xbrl.booksElectronic'] || 'Yes') === 'Yes', sustainabilityReport: false,
    },
    figures: s.figures,
    extra: Object.fromEntries(['revProducts', 'revServices', 'revOther', 'revDuties', 'depreciationOnly', 'amortisation', 'csr', 'epsBasic', 'epsDiluted'].map((k) => [k, pair(fd, k)])),
    par: s.par, notes: s.values, size: s.size,
    signatories: { directors: s.signers, cs: kmp('CS'), cfo: kmp('CFO') },
    auditor: auditor ? {
      category: 'Auditors firm', firmName: auditor.firmName, signingName: fd['xbrl.auditorSigner'] || null, frn: auditor.frn ?? null,
      membershipNo: fd['xbrl.auditorMembership'] || null, address: fd['xbrl.auditorAddress'] || null, pan: (fd['xbrl.auditorPan'] || '').toUpperCase() || null,
      adt1Srn: (fd['xbrl.adt1Srn'] || adt1?.srn || '').toUpperCase() || null, reportDate: fd['xbrl.auditReportDate'] || null, bsSignDate: fd['xbrl.auditReportDate'] || null,
    } : null,
  };
  return { data, clientId, fileName: `${c.cin}_AOC-4_XBRL_${isConsolidated() ? 'Consolidated_' : ''}${fyLabel(ob.fy).replace(/\s/g, '')}.xml` };
}

/** The checks and coverage (for the form pack page); the XML itself only on download. */
export const xbrlReport = (tenantId: string, obligationId: string) => inPack(tenantId, obligationId, async () => {
  const { data, fileName, clientId } = await xbrlData(tenantId, obligationId);
  const out = aoc4Instance(data);
  return { clientId, fileName, taxonomy: pack().title, nature: nature(), facts: out.facts, fixes: out.fixes, issues: out.issues, coverage: out.coverage, bytes: Buffer.byteLength(out.xml) };
});
export const xbrlXml = (tenantId: string, obligationId: string) => inPack(tenantId, obligationId, async () => {
  const { data, fileName, clientId } = await xbrlData(tenantId, obligationId);
  return { clientId, fileName, xml: aoc4Instance(data).xml };
});
