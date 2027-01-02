/** Formatting and labels shared by every screen (one place, never re-typed). */
import type { ObStatus } from './types';

import { loc, localeInfo, money as kitMoney } from '@integrata/ui';

// Numbers, dates and money in the workspace's locale come from the Integrata UI kit (setLocale in main.tsx).
export { loc, fmtDate, fmtDateTime, num, humanize, monogram, fmtSize } from '@integrata/ui';
/** Whole amounts (fees, totals on tiles). */
export const money = (v?: string | number | null) => (v === null || v === undefined || v === '' ? '—' : new Intl.NumberFormat(loc(), { style: 'currency', currency: localeInfo().currency, maximumFractionDigits: 0 }).format(Number(v)));
/** With paise / pence, for invoices. */
export const money2 = (v?: string | number | null) => kitMoney(v);
export const fyLabel = (fy: number) => `FY ${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;
/** Today on the user's own calendar (not UTC). */
export const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
export const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const daysFrom = (d: string) => Math.round((new Date(`${d}T00:00:00Z`).getTime() - new Date(`${today()}T00:00:00Z`).getTime()) / 86_400_000);

export const STATUS_LABEL: Record<ObStatus, string> = { OPEN: 'Open', IN_PROGRESS: 'In progress', FILED: 'Done', NOT_APPLICABLE: 'Not applicable' };
export const isDone = (s: ObStatus) => s === 'FILED' || s === 'NOT_APPLICABLE';
/** Meetings are "held", forms are "filed". */
export const isMeeting = (form: string) => form === 'AGM' || form === 'Board meeting';
export const doneWord = (form: string) => (isMeeting(form) ? 'Held' : 'Filed');

export const COMPANY_TYPE: Record<string, string> = { PRIVATE: 'Private limited', OPC: 'One Person Company', PUBLIC: 'Public limited', LLP: 'LLP' };
export const DESIGNATION: Record<string, string> = {
  DIRECTOR: 'Director', MANAGING_DIRECTOR: 'Managing Director', WHOLE_TIME_DIRECTOR: 'Whole-time Director', NOMINEE_DIRECTOR: 'Nominee Director',
  INDEPENDENT_DIRECTOR: 'Independent Director', CEO: 'CEO', CFO: 'CFO', CS: 'Company Secretary', DESIGNATED_PARTNER: 'Designated Partner', PARTNER: 'Partner',
};


/** Filing workflow stages (server: services/stages.ts). */
export const STAGE: Record<string, [string, string]> = {
  TODO: ['To do', 'badge-invited'], DATA: ['Collecting data', 'badge-under_review'], DRAFTED: ['Drafted', 'badge-under_review'],
  REVIEW: ['With reviewer', 'badge-under_review'], CLIENT: ['With client', 'badge-under_review'], READY: ['Ready to file', 'badge-under_review'],
  FILED: ['Filed', 'badge-approved'], APPROVED: ['Approved by MCA', 'badge-approved'], RESUBMIT: ['Resubmission', 'badge-rejected'], NA: ['Not applicable', ''],
};
