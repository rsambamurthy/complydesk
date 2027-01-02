/**
 * Who needs a practising company secretary's certificate or audit — pure, shared by the engine (rule conditions
 * MGT8 / SECRETARIAL_AUDIT), the form packs and the certificates. Paid-up capital comes from the client record; turnover
 * and borrowings aren't kept on the client, so a flag covers them. Tested in tests/certs.test.ts.
 *
 *  - MGT-8 (s.92(2), rule 11(2) Management and Administration Rules): listed company, paid-up capital ≥ ₹10 crore or
 *    turnover ≥ ₹50 crore — flag `mgt8` for the turnover case.
 *  - MR-3 secretarial audit (s.204(1), rule 9 Appointment and Remuneration of Managerial Personnel Rules): listed company;
 *    public company with paid-up capital ≥ ₹50 crore or turnover ≥ ₹250 crore; any company with loans / borrowings from
 *    banks or public financial institutions ≥ ₹100 crore — flag `secretarialAudit` for turnover and borrowings. Figures
 *    as on the last date of the latest audited financial statements.
 */
export interface ThresholdClient { companyType: string; paidUpCapital?: string | number | null; flags?: Record<string, boolean> | null }

export const CRORE = 1_00_00_000;
const paidUp = (c: ThresholdClient) => Number(c.paidUpCapital ?? 0) || 0;
const flag = (c: ThresholdClient, f: string) => !!c.flags?.[f];
const company = (c: ThresholdClient) => c.companyType === 'PRIVATE' || c.companyType === 'PUBLIC';

export function mgt8Reasons(c: ThresholdClient): string[] {
  if (!company(c)) return [];
  const r: string[] = [];
  if (c.companyType === 'PUBLIC' && flag(c, 'listed')) r.push('listed company');
  if (paidUp(c) >= 10 * CRORE) r.push('paid-up capital ₹10 crore or more');
  if (flag(c, 'mgt8')) r.push('turnover ₹50 crore or more');
  return r;
}
export const mgt8Applies = (c: ThresholdClient) => mgt8Reasons(c).length > 0;

export function secretarialAuditReasons(c: ThresholdClient): string[] {
  if (!company(c)) return [];
  const r: string[] = [];
  if (c.companyType === 'PUBLIC' && flag(c, 'listed')) r.push('listed company');
  if (c.companyType === 'PUBLIC' && paidUp(c) >= 50 * CRORE) r.push('public company with paid-up capital ₹50 crore or more');
  if (flag(c, 'secretarialAudit')) r.push(c.companyType === 'PUBLIC' ? 'turnover ₹250 crore or more, or borrowings from banks / PFIs ₹100 crore or more' : 'borrowings from banks / PFIs ₹100 crore or more');
  return r;
}
export const secretarialAuditApplies = (c: ThresholdClient) => secretarialAuditReasons(c).length > 0;

/** Board composition the secretarial auditor reports on (s.149, s.203 and their rules), from what the record holds. */
export function boardNeeds(c: ThresholdClient) {
  const listed = c.companyType === 'PUBLIC' && flag(c, 'listed');
  const pub = c.companyType === 'PUBLIC';
  return {
    /** Listed: one-third independent (s.149(4)); other public companies with paid-up ≥ ₹10 crore (or the turnover /
     * borrowing limits, not on record): at least two (rule 4, Appointment and Qualification of Directors Rules). */
    independent: listed ? 'THIRD' as const : pub && paidUp(c) >= 10 * CRORE ? 2 : 0,
    /** A woman director: listed, or public with paid-up ≥ ₹100 crore (rule 3; the turnover limit isn't on record). */
    woman: listed || (pub && paidUp(c) >= 100 * CRORE),
    /** Whole-time KMP (s.203, rule 8 / 8A): listed and public with paid-up ≥ ₹10 crore — MD / CEO / WTD, CS and CFO;
     * other companies with paid-up ≥ ₹10 crore — a whole-time CS. */
    kmp: listed || (pub && paidUp(c) >= 10 * CRORE) ? ['MANAGING', 'CS', 'CFO'] : paidUp(c) >= 10 * CRORE ? ['CS'] : [],
  };
}
