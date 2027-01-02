/**
 * One set of field rules for clients, people, shareholders and auditors — used by the screens' API routes
 * and by the Excel import, so both accept exactly the same data.
 */
import { z } from 'zod';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date (YYYY-MM-DD)');
const optDate = dateStr.nullish().or(z.literal('').transform(() => null));
const optText = z.string().trim().nullish().transform((v) => (v ? v : null));
const money = z.union([z.number(), z.string()]).nullish().transform((v) => (v === null || v === undefined || v === '' ? null : String(v)))
  .refine((v) => v === null || /^\d+(\.\d+)?$/.test(v), 'Enter an amount');

export const CIN_RE = /^[LU]\d{5}[A-Z]{2}\d{4}(PTC|OPC|PLC|NPL|GOI|SGC|FLC|GAP|ULL|ULT)\d{6}$/;
/** LLP identification number, e.g. AAB-1234. */
export const LLPIN_RE = /^[A-Z]{3}-\d{4}$/;
export const DIN_RE = /^\d{8}$/;
export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;

export const COMPANY_TYPES = ['PRIVATE', 'OPC', 'PUBLIC', 'LLP'] as const;
export const DESIGNATIONS = ['DIRECTOR', 'MANAGING_DIRECTOR', 'WHOLE_TIME_DIRECTOR', 'NOMINEE_DIRECTOR', 'INDEPENDENT_DIRECTOR', 'CEO', 'CFO', 'CS', 'DESIGNATED_PARTNER', 'PARTNER'] as const;
export const DESIGNATION_LABEL: Record<string, string> = { DIRECTOR: 'Director', MANAGING_DIRECTOR: 'Managing Director', WHOLE_TIME_DIRECTOR: 'Whole-time Director', NOMINEE_DIRECTOR: 'Nominee Director', INDEPENDENT_DIRECTOR: 'Independent Director', CEO: 'CEO', CFO: 'CFO', CS: 'Company Secretary', DESIGNATED_PARTNER: 'Designated Partner', PARTNER: 'Partner' };
export const FLAGS = {
  msmeDues: 'Owes MSME suppliers for more than 45 days (MSME-1)',
  depositsOrLoans: 'Has outstanding loans / money received (DPT-3)',
  xbrl: 'Files financial statements in XBRL (AOC-4 XBRL)',
  consolidated: 'Has subsidiaries, associates or joint ventures (consolidated financial statements, s.129(3))',
  indAs: 'XBRL: follows Ind AS (Schedule III Division II) — AOC-4 XBRL in the Ind AS taxonomy',
  costRecords: 'Maintains cost records (CRA-1, Cost Records and Audit Rules r.3)',
  costAudit: 'Cost audit applies (r.4) — cost auditor appointment (CRA-2) and cost audit report (CRA-4)',
  listed: 'Public company listed on a stock exchange (MGT-15 report on the AGM; no PAS-6)',
  dematShares: 'Shares in demat, has an ISIN — half-yearly PAS-6 (unlisted public companies, and private companies that are not small)',
  mgt8: 'Turnover ₹50 crore or more — annual return certified by a practising CS (MGT-8). Listed companies and paid-up ≥ ₹10 crore need no tick',
  secretarialAudit: 'Secretarial audit (MR-3): public company with turnover ₹250 crore or more, or any company with bank / PFI borrowings ₹100 crore or more. Listed companies and public companies with paid-up ≥ ₹50 crore need no tick',
  // Tax dates (tracked, not filed) — compliance/taxCatalogue.ts
  gstRegistered: 'GST: registered — track GST return dates',
  gstMonthly: 'GST: files GSTR-1 and GSTR-3B monthly (turnover above ₹5 crore or not in QRMP)',
  gstComposition: 'GST: composition scheme (CMP-08, GSTR-4)',
  gstAnnual: 'GST: files the GSTR-9 annual return (turnover above ₹2 crore)',
  gst9c: 'GST: files GSTR-9C (turnover above ₹5 crore)',
  incomeTax: 'Income tax: track advance tax and the return of income',
  taxAudit: 'Income tax: tax audit applies (Form 26)',
  transferPricing: 'Income tax: transfer pricing report needed (return due 30 November)',
  tdsDeductor: 'TDS: deducts tax at source — track deposits, returns and certificates',
  tdsSalary: 'TDS: deducts tax on salaries (Form 138, Form 130)',
  tdsNonResident: 'TDS: pays non-residents (Form 144)',
  tcsCollector: 'TCS: collects tax at source (Form 143)',
} as const;
/** Switches for optional tracking (tax dates): while off, their rules aren't listed as "not applicable" either. */
export const OPT_IN_FLAGS: (keyof typeof FLAGS)[] = ['gstRegistered', 'incomeTax', 'tdsDeductor', 'tcsCollector'];
/** A flag shown on the client form only when its parent is ticked (e.g. GST details only for GST-registered companies). */
export const FLAG_PARENT: Partial<Record<keyof typeof FLAGS, keyof typeof FLAGS>> = {
  gstMonthly: 'gstRegistered', gstComposition: 'gstRegistered', gstAnnual: 'gstRegistered', gst9c: 'gstRegistered',
  indAs: 'xbrl', costAudit: 'costRecords', taxAudit: 'incomeTax', transferPricing: 'incomeTax', tdsSalary: 'tdsDeductor', tdsNonResident: 'tdsDeductor',
};

/** Client fields without the cross-field check (for partial updates: zod 4 can't make a refined object partial). */
export const clientShape = z.object({
  /** CIN for a company, LLPIN for an LLP. */
  cin: z.string().trim().toUpperCase().refine((v) => CIN_RE.test(v) || LLPIN_RE.test(v), 'CIN should look like U72900TN2015PTC123456 (an LLPIN like AAB-1234)'),
  name: z.string().trim().min(2, 'Enter the company name'),
  companyType: z.enum(COMPANY_TYPES),
  smallCompany: z.boolean().default(false),
  incorporationDate: optDate,
  rocOffice: optText,
  registeredOffice: optText,
  email: z.string().trim().email('Enter a valid email').nullish().or(z.literal('').transform(() => null)),
  authorisedCapital: money,
  paidUpCapital: money,
  flags: z.record(z.string(), z.boolean()).default({}),
  ownerId: optText,
});
export const clientInput = clientShape.superRefine((c, ctx) => {
  // The CIN carries the company type: catch a mismatch early.
  if (c.companyType === 'OPC' && !c.cin.includes('OPC')) ctx.addIssue({ code: 'custom', path: ['cin'], message: 'An OPC’s CIN contains “OPC”' });
  if (c.companyType === 'PRIVATE' && !c.cin.includes('PTC')) ctx.addIssue({ code: 'custom', path: ['cin'], message: 'A private company’s CIN contains “PTC”' });
  if (c.companyType === 'PUBLIC' && !c.cin.includes('PLC')) ctx.addIssue({ code: 'custom', path: ['cin'], message: 'A public company’s CIN contains “PLC”' });
  if (c.companyType === 'LLP' && !LLPIN_RE.test(c.cin)) ctx.addIssue({ code: 'custom', path: ['cin'], message: 'An LLPIN looks like AAB-1234' });
  if (c.companyType !== 'LLP' && LLPIN_RE.test(c.cin)) ctx.addIssue({ code: 'custom', path: ['cin'], message: 'This is an LLPIN — choose LLP as the type' });
  if ((c.companyType === 'PUBLIC' || c.companyType === 'LLP') && c.smallCompany) ctx.addIssue({ code: 'custom', path: ['smallCompany'], message: c.companyType === 'LLP' ? 'Small company is for companies, not LLPs' : 'A public company can’t be a small company (Sec 2(85))' });
});

export const personShape = z.object({
  name: z.string().trim().min(2, 'Enter the name'),
  designation: z.enum(DESIGNATIONS),
  din: z.string().trim().nullish().transform((v) => v || null).refine((v) => !v || DIN_RE.test(v), 'DIN is 8 digits'),
  pan: z.string().trim().toUpperCase().nullish().transform((v) => v || null).refine((v) => !v || PAN_RE.test(v), 'PAN looks like ABCDE1234F'),
  email: z.string().trim().email('Enter a valid email').nullish().or(z.literal('').transform(() => null)),
  appointedOn: optDate,
  ceasedOn: optDate,
  dscExpiry: optDate,
  dinAllottedOn: optDate,
  kycLastFiledFy: z.coerce.number().int().min(2000).max(2100).nullish().or(z.literal('').transform(() => null)),
  fatherName: optText, address: optText, dob: optDate, nationality: optText, occupation: optText, membershipNo: optText,
  contributionAgreed: money.refine((v) => v === null || Number(v) >= 0, 'Enter an amount in rupees'),
  contributionReceived: money.refine((v) => v === null || Number(v) >= 0, 'Enter an amount in rupees'),
  bodyCorporate: z.preprocess((v) => v === true || /^(true|yes|y|1)$/i.test(String(v ?? '').trim()), z.boolean()),
});
/** LLP partners (designated or not). */
export const isPartner = (designation: string) => designation === 'DESIGNATED_PARTNER' || designation === 'PARTNER';
export const personInput = personShape.superRefine((p, ctx) => {
  if (p.designation.includes('DIRECTOR') && !p.din) ctx.addIssue({ code: 'custom', path: ['din'], message: 'A director needs a DIN' });
  if (p.designation === 'DESIGNATED_PARTNER' && !p.bodyCorporate && !p.din) ctx.addIssue({ code: 'custom', path: ['din'], message: 'A designated partner needs a DIN (DPIN)' });
  if (p.contributionAgreed !== null && p.contributionReceived !== null && Number(p.contributionReceived) > Number(p.contributionAgreed))
    ctx.addIssue({ code: 'custom', path: ['contributionReceived'], message: 'More than the obligation of contribution — check both amounts' });
  if (!isPartner(p.designation) && (p.contributionAgreed !== null || p.contributionReceived !== null || p.bodyCorporate))
    ctx.addIssue({ code: 'custom', path: ['contributionAgreed'], message: 'Contribution is for LLP partners' });
});

export const shareholderInput = z.object({
  name: z.string().trim().min(2, 'Enter the name'),
  pan: z.string().trim().toUpperCase().nullish().transform((v) => v || null).refine((v) => !v || PAN_RE.test(v), 'PAN looks like ABCDE1234F'),
  folio: optText,
  shareClass: z.enum(['EQUITY', 'PREFERENCE']).default('EQUITY'),
  shares: z.coerce.number().int().min(0, 'Number of shares'),
  faceValue: money.transform((v) => v ?? '10'),
  fatherName: optText, address: optText, email: z.string().trim().email('Enter a valid email').nullish().or(z.literal('').transform(() => null)),
  occupation: optText, nationality: optText, becameMemberOn: optDate, ceasedOn: optDate,
}).superRefine((s, ctx) => {
  if (!s.shares && !s.ceasedOn) ctx.addIssue({ code: 'custom', path: ['shares'], message: 'Number of shares (0 only for a former member — enter the date they ceased)' });
});

export const auditorInput = z.object({
  firmName: z.string().trim().min(2, 'Enter the audit firm'),
  frn: optText,
  appointedOn: optDate,
  termFromFy: z.coerce.number().int().min(2000).max(2100).nullish().or(z.literal('').transform(() => null)),
  termToFy: z.coerce.number().int().min(2000).max(2100).nullish().or(z.literal('').transform(() => null)),
  current: z.boolean().default(true),
});

export const yearInput = z.object({ agmDate: optDate, firstBoardMeetingDate: optDate });

export const obligationPatch = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'FILED', 'NOT_APPLICABLE']).optional(),
  srn: optText.optional(),
  filedOn: optDate.optional(),
  assigneeId: optText.optional(),
  notes: optText.optional(),
  dueDate: dateStr.optional(),
}).refine((o) => o.status !== 'FILED' || !!o.filedOn, { message: 'Enter the filed date', path: ['filedOn'] });

export const eventInput = z.object({ ruleCode: z.string(), eventDate: dateStr, label: z.string().trim().min(2, 'Describe the event'), personId: optText });

/** Turns a zod error into { field: message } for the screens. */
export const fieldErrors = (e: z.ZodError) => Object.fromEntries(e.issues.map((i) => [i.path.join('.') || '_', i.message]));
