/** ComplyDesk India as a country pack of @integrata/compliance-kit (ComplyDesk UK is the other). */
import { defineJurisdiction } from '@integrata/compliance-kit';
import { fyLabel, fyOf } from './dates.js';

export const INDIA = defineJurisdiction({
  code: 'IN', name: 'India', currency: 'INR', locale: 'en-IN', timeZone: 'Asia/Kolkata', registry: 'MCA',
  filingRef: { label: 'SRN', pattern: /^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{9}$/, hint: 'An SRN has 9 letters and digits, e.g. AB1234567' },
  yearOf: fyOf, yearLabel: fyLabel,
});

/** India's own words for the registry moves (the manual and user guide use them). */
export const INDIA_MOVE_LABELS: Record<string, string> = {
  filed: 'Uploaded on MCA (enter SRN)', approved: 'Approved by MCA', resubmit: 'MCA asked for resubmission',
};
