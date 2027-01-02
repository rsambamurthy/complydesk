/**
 * MGT-8 (certificate on the annual return) and MR-3 (secretarial audit report) — pure. What the practising CS certifies,
 * item by item, as data; for each item what Statutra's records show (filings on time or late, meetings, registers,
 * changes in directors, charges…) and a suggested answer. The CS confirms every item; the certificate / report text is
 * built from the answers (certs/document.ts). Item wording follows Form MGT-8 and Form MR-3 of the rules.
 * Tested in tests/certs.test.ts.
 */
import type { FormCtx, FilingLite } from '../eforms/build.js';
import { TAX_RULES } from '../compliance/taxCatalogue.js';
import { boardNeeds, mgt8Reasons, secretarialAuditReasons } from '../compliance/thresholds.js';
import { DESIGNATION_LABEL } from '../lib/validators.js';

export type Status = 'COMPLIED' | 'OBSERVATIONS' | 'NA';
export const STATUS_LABEL: Record<Status, string> = { COMPLIED: 'Complied', OBSERVATIONS: 'Complied, with observations', NA: 'Not applicable' };
export const STATUS_OPTIONS = Object.values(STATUS_LABEL);
export const statusOf = (label: string | null | undefined): Status | null => (Object.entries(STATUS_LABEL).find(([, l]) => l === label)?.[0] as Status) ?? null;

export interface Table { title: string; columns: string[]; rows: (string | number | null)[][] }
export interface Evidence { text: string; suggest: Status | null; table?: Table }
export interface CertItem { key: string; text: string; evidence: (c: FormCtx) => Evidence }

// ------------------------------------------------------------------------------------------------ helpers
const fyFrom = (c: FormCtx) => `${c.ob.fy}-04-01`;
const fyTo = (c: FormCtx) => `${c.ob.fy + 1}-03-31`;
const inFy = (c: FormCtx, d: string | null | undefined) => !!d && d >= fyFrom(c) && d <= fyTo(c);
export const fmt = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const inr = (n: unknown) => `₹${Number(n ?? 0).toLocaleString('en-IN')}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const TAX = new Set(TAX_RULES.map((r) => r.code));
/** Not filings with the Registrar: meetings, tax dates, and the certificates themselves. */
const NOT_FILINGS = new Set(['AGM', 'BM_QUARTERLY', 'BM_HALF_YEARLY', 'BM_FIRST', 'MGT8', 'MR3', 'SEBI_SCR', 'MBP1_DIR8']);
const isFiling = (f: FilingLite) => !TAX.has(f.ruleCode) && !NOT_FILINGS.has(f.ruleCode) && f.status !== 'NOT_APPLICABLE';
const FILED = (f: FilingLite) => f.status === 'FILED' && !!f.filedOn;

/** The year's filings with the Registrar: on time, late, still open past the due date, not yet due. */
export function filingsOfYear(c: FormCtx) {
  const list = (c.filings ?? []).filter(isFiling).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const late = list.filter((f) => FILED(f) && f.filedOn! > f.dueDate);
  const open = list.filter((f) => !FILED(f) && f.dueDate < c.today);
  const onTime = list.filter((f) => FILED(f) && f.filedOn! <= f.dueDate);
  return { list, late, open, onTime };
}
const filingTable = (c: FormCtx, list: FilingLite[], title = 'Forms and returns'): Table => ({
  title, columns: ['Form', 'For', 'Due', 'Filed', 'SRN', 'Status'],
  rows: list.map((f) => [f.form, f.eventDate ? fmt(f.eventDate) : f.title, fmt(f.dueDate), f.filedOn ? fmt(f.filedOn) : '—', f.srn, FILED(f) ? (f.filedOn! > f.dueDate ? 'Filed late (additional fee)' : 'Filed on time') : f.dueDate < c.today ? 'Not filed — overdue' : 'Not yet due']),
});
const byRule = (c: FormCtx, codes: string[]) => filingsOfYear(c).list.filter((f) => codes.includes(f.ruleCode));
/** Filings for these forms: a sentence and a suggestion (none → not applicable). */
function formsEvidence(c: FormCtx, codes: string[], what: string, none: string): Evidence {
  const list = byRule(c, codes);
  if (!list.length) return { text: none, suggest: 'NA' };
  const late = list.filter((f) => FILED(f) && f.filedOn! > f.dueDate); const open = list.filter((f) => !FILED(f) && f.dueDate < c.today);
  return {
    text: `${plural(list.length, what)} in the year: ${list.length - late.length - open.length} filed on time${late.length ? `, ${late.length} late` : ''}${open.length ? `, ${open.length} not filed` : ''}.`,
    suggest: late.length || open.length ? 'OBSERVATIONS' : list.every(FILED) ? 'COMPLIED' : null,
    table: filingTable(c, list),
  };
}
const entries = (c: FormCtx, register: string) => (c.registerEntries ?? []).filter((e) => e.register === register);
const inOffice = (p: { appointedOn: string | null; ceasedOn: string | null }, on: string) => (!p.appointedOn || p.appointedOn <= on) && (!p.ceasedOn || p.ceasedOn > on);
const isDir = (d: string) => d.includes('DIRECTOR');
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** Board meetings in the year: count, gaps over 120 days (s.173(1)), and the AGM. */
export function meetingsOfYear(c: FormCtx) {
  const board = c.meetings.filter((m) => m.type === 'BOARD').map((m) => m.date).sort();
  const gaps: { from: string; to: string; days: number }[] = [];
  for (let i = 1; i < board.length; i++) { const d = days(board[i - 1], board[i]); if (d > 120) gaps.push({ from: board[i - 1], to: board[i], days: d }); }
  const small = c.client.smallCompany || c.client.companyType === 'OPC';
  const needed = small ? 2 : 4;
  const agm = c.years.find((y) => y.fy === c.ob.fy - 1)?.agmDate ?? c.meetings.find((m) => m.type === 'AGM')?.date ?? null;
  return { board, gaps, needed, short: board.length < needed, agm, general: c.meetings.filter((m) => m.type !== 'BOARD') };
}

/** Appointments and cessations of directors and KMP in the year, with their DIR-12 filing. */
export function directorChanges(c: FormCtx) {
  const dir12 = byRule(c, ['DIR12']);
  return c.people.flatMap((p) => [
    ...(inFy(c, p.appointedOn) ? [{ p, date: p.appointedOn!, change: 'Appointment' }] : []),
    ...(inFy(c, p.ceasedOn) ? [{ p, date: p.ceasedOn!, change: 'Cessation' }] : []),
  ]).map((x) => {
    const f = dir12.find((d) => d.eventDate === x.date) ?? null;
    return { ...x, filing: f, ok: !!f && FILED(f) && f.filedOn! <= f.dueDate };
  }).sort((a, b) => a.date.localeCompare(b.date));
}

// ------------------------------------------------------------------------------------------------ MGT-8 items
export const MGT8_ITEMS: CertItem[] = [
  { key: 'status', text: 'its status under the Act', evidence: (c) => ({
    text: `${c.client.companyType === 'PUBLIC' ? 'Public' : 'Private'} company${c.flags?.listed ? ', listed' : ''}${c.client.smallCompany ? ', small company' : ''}; paid-up capital ${inr(c.client.paidUpCapital)}. MGT-8 applies: ${mgt8Reasons({ ...c.client, flags: c.flags }).join('; ') || '— (check the client’s flags)'}.`,
    suggest: 'COMPLIED' }) },
  { key: 'registers', text: 'maintenance of registers / records and making entries therein within the time prescribed therefor', evidence: (c) => {
    const members = c.shareholders.length; const dirs = c.people.length;
    const e = (r: string) => entries(c, r).length;
    return { text: `Register of members: ${plural(members, 'member')}; directors & KMP: ${plural(dirs, 'person', 'people')}; allotments / transfers: ${e('SHARE_LEDGER')}; charges: ${e('CHARGES')}; contracts (directors interested): ${e('CONTRACTS')}; loans and investments: ${e('LOANS')}.`,
      suggest: members && dirs ? 'COMPLIED' : null };
  } },
  { key: 'filings', text: 'filing of forms and returns as stated in the annual return, with the Registrar of Companies, Regional Director, Central Government, the Tribunal, Court or other authorities within / beyond the prescribed time', evidence: (c) => {
    const y = filingsOfYear(c);
    if (!y.list.length) return { text: 'No filings with the Registrar recorded for the year.', suggest: null };
    return { text: `${plural(y.list.length, 'filing')}: ${y.onTime.length} on time, ${y.late.length} late with additional fees, ${y.open.length} not filed past the due date.`,
      suggest: y.late.length || y.open.length ? 'OBSERVATIONS' : 'COMPLIED', table: filingTable(c, y.list) };
  } },
  { key: 'meetings', text: 'calling / convening / holding meetings of the Board of Directors or its committees, if any, and the meetings of the members of the company on due dates as stated in the annual return, in respect of which meetings proper notices were given and the proceedings, including the circular resolutions and resolutions passed by postal ballot, if any, have been properly recorded in the Minute Book / registers maintained for the purpose and the same have been signed', evidence: (c) => {
    const m = meetingsOfYear(c);
    const issues = [...(m.short ? [`only ${m.board.length} board meetings (at least ${m.needed} needed)`] : []), ...m.gaps.map((g) => `${g.days} days between ${fmt(g.from)} and ${fmt(g.to)} (more than 120)`)];
    return { text: `${plural(m.board.length, 'board meeting')} held${m.board.length ? ` (${m.board.map(fmt).join(', ')})` : ''}; ${m.general.length ? m.general.map((g) => `${g.type} on ${fmt(g.date)}`).join(', ') : 'no general meeting recorded in the year'}.${issues.length ? ` Check: ${issues.join('; ')}.` : ''}`,
      suggest: !m.board.length ? null : issues.length ? 'OBSERVATIONS' : 'COMPLIED' };
  } },
  { key: 'closure', text: 'closure of the Register of Members / Security holders, as the case may be', evidence: () => ({ text: 'Not in the records — answer from the company’s notices (book closure / record date).', suggest: null }) },
  { key: 's185', text: 'advances / loans to its directors and / or persons or firms or companies referred to in section 185 of the Act', evidence: (c) => {
    const names = new Set(c.people.filter((p) => isDir(p.designation)).map((p) => p.name.trim().toLowerCase()));
    const hits = entries(c, 'LOANS').filter((e) => e.data.kind === 'LOAN' && inFy(c, e.data.date) && names.has(String(e.data.party ?? '').trim().toLowerCase()));
    return hits.length ? { text: `${plural(hits.length, 'loan')} to a director in the register of loans — check the s.185 exemption or approval.`, suggest: null }
      : { text: 'No loan to a director in the register of loans for the year.', suggest: 'NA' };
  } },
  { key: 's188', text: 'contracts / arrangements with related parties as specified in section 188 of the Act', evidence: (c) => {
    const list = entries(c, 'CONTRACTS').filter((e) => inFy(c, e.data.date));
    return list.length ? { text: `${plural(list.length, 'contract')} in which directors are interested (register MBP-4) in the year — check approvals and AOC-2.`, suggest: null,
      table: { title: 'Contracts in the year', columns: ['Date', 'Party', 'Nature'], rows: list.map((e) => [fmt(e.data.date), e.data.party, e.data.nature]) } }
      : { text: 'No contract in the register of contracts for the year.', suggest: 'NA' };
  } },
  { key: 'securities', text: 'issue or allotment or transfer or transmission or buy back of securities / redemption of preference shares or debentures / alteration or reduction of share capital / conversion of shares / securities and issue of security certificates in all instances', evidence: (c) => {
    const list = entries(c, 'SHARE_LEDGER').filter((e) => inFy(c, e.data.date));
    const pas3 = byRule(c, ['PAS3', 'SH7']);
    if (!list.length && !pas3.length) return { text: 'No allotment, transfer or change in capital recorded for the year.', suggest: 'NA' };
    const lateOrOpen = pas3.filter((f) => (FILED(f) && f.filedOn! > f.dueDate) || (!FILED(f) && f.dueDate < c.today));
    return { text: `${plural(list.length, 'entry', 'entries')} in the share register (${[...new Set(list.map((e) => String(e.data.kind).toLowerCase()))].join(', ') || '—'}); ${plural(pas3.length, 'PAS-3 / SH-7 filing')}.`,
      suggest: lateOrOpen.length ? 'OBSERVATIONS' : 'COMPLIED', table: pas3.length ? filingTable(c, pas3, 'PAS-3 / SH-7') : undefined };
  } },
  { key: 'abeyance', text: 'keeping in abeyance the rights to dividend, rights shares and bonus shares pending registration of transfer of shares in compliance with the provisions of the Act', evidence: () => ({ text: 'Usually not applicable — confirm no transfer was pending registration.', suggest: 'NA' }) },
  { key: 'dividend', text: 'declaration / payment of dividend; transfer of unpaid / unclaimed dividend / other amounts as applicable to the Investor Education and Protection Fund in accordance with section 125 of the Act', evidence: () => ({ text: 'Not in the records — answer from the board and general meeting resolutions.', suggest: null }) },
  { key: 'accounts', text: 'signing of audited financial statements as per the provisions of section 134 of the Act and report of directors is as per sub-sections (3), (4) and (5) thereof', evidence: (c) => formsEvidence(c, ['AOC4', 'AOC4_XBRL', 'AOC4_CFS'], 'AOC-4 filing', 'No AOC-4 due in the year — check the previous year’s financial statements.') },
  { key: 'directors', text: 'constitution / appointment / re-appointments / retirement / filling up casual vacancies / disclosures of the Directors, Key Managerial Personnel and the remuneration paid to them', evidence: (c) => {
    const ch = directorChanges(c);
    if (!ch.length) return { text: `No change in directors or KMP in the year; ${plural(c.people.filter((p) => inOffice(p, fyTo(c)) && isDir(p.designation)).length, 'director')} at the year end.`, suggest: 'COMPLIED' };
    return { text: `${plural(ch.length, 'change')} in directors / KMP; ${ch.filter((x) => !x.ok).length} without a DIR-12 filed on time.`, suggest: ch.every((x) => x.ok) ? 'COMPLIED' : 'OBSERVATIONS',
      table: { title: 'Changes in directors and KMP', columns: ['Name', 'Designation', 'Change', 'Date', 'DIR-12'], rows: ch.map((x) => [x.p.name, DESIGNATION_LABEL[x.p.designation] ?? x.p.designation, x.change, fmt(x.date), x.filing ? (FILED(x.filing) ? `Filed ${fmt(x.filing.filedOn)}` : 'Not filed') : 'Not on the calendar']) } };
  } },
  { key: 'auditors', text: 'appointment / re-appointment / filling up casual vacancies of auditors as per the provisions of section 139 of the Act', evidence: (c) => {
    const a = c.auditors.find((x) => x.current);
    const adt = byRule(c, ['ADT1']);
    if (!a) return { text: 'No auditor on record.', suggest: null };
    const bad = adt.filter((f) => (FILED(f) && f.filedOn! > f.dueDate) || (!FILED(f) && f.dueDate < c.today));
    return { text: `${a.firmName}${a.frn ? ` (FRN ${a.frn})` : ''}, term FY ${a.termFromFy ?? '—'} to FY ${a.termToFy ?? '—'}${adt.length ? `; ADT-1 ${adt.every(FILED) ? 'filed' : 'not filed'}` : ''}.`, suggest: bad.length ? 'OBSERVATIONS' : 'COMPLIED' };
  } },
  { key: 'approvals', text: 'approvals required to be taken from the Central Government, Tribunal, Regional Director, Registrar, Court or such other authorities under the various provisions of the Act', evidence: () => ({ text: 'Not in the records — answer from the company’s files.', suggest: null }) },
  { key: 'deposits', text: 'acceptance / renewal / repayment of deposits', evidence: (c) => formsEvidence(c, ['DPT3'], 'DPT-3 return', 'No DPT-3 due in the year.') },
  { key: 'charges', text: 'borrowings from its directors, members, public financial institutions, banks and others and creation / modification / satisfaction of charges in that respect, wherever applicable', evidence: (c) => {
    const ch = entries(c, 'CHARGES').filter((e) => inFy(c, e.data.createdOn) || inFy(c, e.data.modifiedOn) || inFy(c, e.data.satisfiedOn));
    const f = byRule(c, ['CHG1', 'CHG4']);
    if (!ch.length && !f.length) return { text: 'No charge created, modified or satisfied in the year.', suggest: 'NA' };
    const bad = f.filter((x) => (FILED(x) && x.filedOn! > x.dueDate) || (!FILED(x) && x.dueDate < c.today));
    return { text: `${plural(ch.length, 'charge')} created / modified / satisfied; ${plural(f.length, 'CHG filing')}${bad.length ? `, ${bad.length} late or not filed` : ''}.`, suggest: bad.length ? 'OBSERVATIONS' : 'COMPLIED', table: f.length ? filingTable(c, f, 'CHG-1 / CHG-4') : undefined };
  } },
  { key: 's186', text: 'loans and investments or guarantees given or providing of securities to other bodies corporate or persons falling under the provisions of section 186 of the Act', evidence: (c) => {
    const list = entries(c, 'LOANS').filter((e) => inFy(c, e.data.date));
    return list.length ? { text: `${plural(list.length, 'entry', 'entries')} in the register of loans and investments (MBP-2) — check the s.186 limits and approvals.`, suggest: null,
      table: { title: 'Loans, guarantees, security and investments', columns: ['Date', 'Transaction', 'Party', 'Amount'], rows: list.map((e) => [fmt(e.data.date), String(e.data.kind ?? '').toLowerCase(), e.data.party, inr(e.data.amount)]) } }
      : { text: 'No entry in the register of loans and investments for the year.', suggest: 'NA' };
  } },
  { key: 'moa', text: 'alteration of the provisions of the Memorandum and / or Articles of Association of the company', evidence: (c) => formsEvidence(c, ['MGT14', 'INC22'], 'MGT-14 / INC-22 filing', 'No MGT-14 or INC-22 in the year — no alteration recorded.') },
];

// ------------------------------------------------------------------------------------------------ MR-3
export interface Law { key: string; text: string; applies: (c: FormCtx) => boolean; evidence?: (c: FormCtx) => Evidence }
const listed = (c: FormCtx) => c.client.companyType === 'PUBLIC' && !!c.flags?.listed;
const demat = (c: FormCtx) => listed(c) || !!c.flags?.dematShares;
/** The laws the report lists (Form MR-3, para (i)–(vi)); SEBI regulations for listed companies. */
export const MR3_LAWS: Law[] = [
  { key: 'act', text: 'The Companies Act, 2013 (the Act) and the rules made thereunder', applies: () => true, evidence: (c) => {
    const y = filingsOfYear(c); const m = meetingsOfYear(c);
    const bad = y.late.length + y.open.length + (m.short ? 1 : 0) + m.gaps.length;
    return { text: `Filings: ${y.onTime.length} on time, ${y.late.length} late, ${y.open.length} not filed. Board meetings: ${m.board.length}${m.gaps.length ? `, ${m.gaps.length} gap(s) over 120 days` : ''}.`, suggest: !y.list.length ? null : bad ? 'OBSERVATIONS' : 'COMPLIED', table: y.list.length ? filingTable(c, y.list) : undefined };
  } },
  { key: 'scra', text: 'The Securities Contracts (Regulation) Act, 1956 (‘SCRA’) and the rules made thereunder', applies: demat },
  { key: 'depositories', text: 'The Depositories Act, 1996 and the Regulations and Bye-laws framed thereunder', applies: demat, evidence: (c) => formsEvidence(c, ['PAS6'], 'PAS-6 return', 'Listed company — reconciliation of share capital audit is reported to the stock exchanges.') },
  { key: 'fema', text: 'Foreign Exchange Management Act, 1999 and the rules and regulations made thereunder to the extent of Foreign Direct Investment, Overseas Direct Investment and External Commercial Borrowings', applies: () => true, evidence: () => ({ text: 'Not in the records — answer from the company’s FDI / ODI / ECB filings.', suggest: null }) },
  { key: 'sast', text: 'The Securities and Exchange Board of India (Substantial Acquisition of Shares and Takeovers) Regulations, 2011', applies: listed },
  { key: 'pit', text: 'The Securities and Exchange Board of India (Prohibition of Insider Trading) Regulations, 2015', applies: listed },
  { key: 'icdr', text: 'The Securities and Exchange Board of India (Issue of Capital and Disclosure Requirements) Regulations, 2018', applies: listed },
  { key: 'sbeb', text: 'The Securities and Exchange Board of India (Share Based Employee Benefits and Sweat Equity) Regulations, 2021', applies: listed },
  { key: 'ncs', text: 'The Securities and Exchange Board of India (Issue and Listing of Non-Convertible Securities) Regulations, 2021', applies: listed },
  { key: 'rta', text: 'The Securities and Exchange Board of India (Registrars to an Issue and Share Transfer Agents) Regulations, 1993, regarding the Companies Act and dealing with clients', applies: listed },
  { key: 'delisting', text: 'The Securities and Exchange Board of India (Delisting of Equity Shares) Regulations, 2021', applies: listed },
  { key: 'buyback', text: 'The Securities and Exchange Board of India (Buy-back of Securities) Regulations, 2018', applies: listed },
  { key: 'lodr', text: 'The Securities and Exchange Board of India (Listing Obligations and Disclosure Requirements) Regulations, 2015', applies: listed, evidence: (c) => formsEvidence(c, ['MGT15', 'SEBI_SCR'], 'listed-company filing', 'No MGT-15 or Reg 24A report recorded for the year.') },
  { key: 'ss', text: 'Secretarial Standards (SS-1 and SS-2) issued by the Institute of Company Secretaries of India', applies: () => true, evidence: (c) => {
    const m = meetingsOfYear(c);
    return { text: `${plural(m.board.length, 'board meeting')} and ${plural(m.general.length, 'general meeting')} recorded in the year — check notices, agenda and minutes against SS-1 / SS-2.`, suggest: null };
  } },
];

/** The board's composition the report speaks to (s.149, s.203), from the people on record at the year end. */
export function boardEvidence(c: FormCtx): Evidence {
  const end = fyTo(c);
  const now = c.people.filter((p) => inOffice(p, end));
  const dirs = now.filter((p) => isDir(p.designation));
  const ind = dirs.filter((p) => p.designation === 'INDEPENDENT_DIRECTOR').length;
  const exec = dirs.filter((p) => ['MANAGING_DIRECTOR', 'WHOLE_TIME_DIRECTOR'].includes(p.designation)).length;
  const need = boardNeeds({ ...c.client, flags: c.flags });
  const issues: string[] = [];
  if (need.independent === 'THIRD' && ind * 3 < dirs.length) issues.push(`${ind} independent of ${dirs.length} directors — at least one-third needed (s.149(4))`);
  if (typeof need.independent === 'number' && ind < need.independent) issues.push(`${ind} independent directors — at least ${need.independent} needed (rule 4)`);
  const has = (d: string[]) => now.some((p) => d.includes(p.designation));
  if (need.kmp.includes('MANAGING') && !has(['MANAGING_DIRECTOR', 'WHOLE_TIME_DIRECTOR', 'CEO'])) issues.push('no managing director, whole-time director or CEO on record (s.203)');
  if (need.kmp.includes('CS') && !has(['CS'])) issues.push('no company secretary on record (s.203)');
  if (need.kmp.includes('CFO') && !has(['CFO'])) issues.push('no CFO on record (s.203)');
  return {
    text: `${plural(dirs.length, 'director')} at the year end (${exec} executive, ${ind} independent, ${dirs.length - exec - ind} other non-executive).${need.woman ? ' A woman director is required — confirm.' : ''}${issues.length ? ` Check: ${issues.join('; ')}.` : ''}`,
    suggest: issues.length ? 'OBSERVATIONS' : 'COMPLIED',
    table: { title: 'Directors and KMP at the year end', columns: ['Name', 'Designation', 'DIN / PAN', 'Appointed'], rows: now.map((p) => [p.name, DESIGNATION_LABEL[p.designation] ?? p.designation, p.din ?? p.pan, fmt(p.appointedOn)]) },
  };
}

/** Events with a major bearing in the year, from the records (the report's last paragraph); the CS edits the list. */
export function specificEvents(c: FormCtx): string[] {
  const out: string[] = [];
  const alloc = entries(c, 'SHARE_LEDGER').filter((e) => inFy(c, e.data.date) && e.data.kind === 'ALLOTMENT');
  if (alloc.length) out.push(`allotted ${alloc.reduce((s, e) => s + Number(e.data.shares ?? 0), 0).toLocaleString('en-IN')} shares in ${plural(alloc.length, 'allotment')}`);
  const sh7 = byRule(c, ['SH7']).filter(FILED); if (sh7.length) out.push('altered its authorised share capital');
  const created = entries(c, 'CHARGES').filter((e) => inFy(c, e.data.createdOn));
  if (created.length) out.push(`created ${plural(created.length, 'charge')} securing ${inr(created.reduce((s, e) => s + Number(e.data.amount ?? 0), 0))}`);
  const mgt14 = byRule(c, ['MGT14']).filter(FILED); if (mgt14.length) out.push(`passed ${plural(mgt14.length, 'resolution')} filed with the Registrar in MGT-14`);
  const inc22 = byRule(c, ['INC22']).filter(FILED); if (inc22.length) out.push('shifted its registered office');
  return out;
}

export const applicability = (c: FormCtx, kind: 'MGT8' | 'MR3') => (kind === 'MGT8' ? mgt8Reasons : secretarialAuditReasons)({ ...c.client, flags: c.flags });
