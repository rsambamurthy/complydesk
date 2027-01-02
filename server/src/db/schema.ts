/**
 * Database schema. One workspace (tenant) = one practice (CS, CA or CMA firm) or one in-house secretarial team.
 * Every business table carries tenant_id; every query filters by it (see lib/tenant.ts).
 */
import { randomUUID } from 'node:crypto';
import { boolean, customType, date, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, index } from 'drizzle-orm/pg-core';
import type { DueRule, Applies, LateFee } from '../compliance/types.js';
import type { Plan, Seller } from '../platform/plans.js';

const id = () => text('id').primaryKey().$defaultFn(() => randomUUID());
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const tenantId = () => text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' });

export interface TenantSettings {
  sessionHours?: number;
  /** Reminder emails: days before the due date (default 15, 7, 1), overdue items, and client users' own digest. */
  reminderDays?: number[]; reminderOverdue?: boolean; reminderClientUsers?: boolean;
  /** Filing workflow: partner review before filing (maker-checker) and the client's approval. */
  requireReview?: boolean; requireClientApproval?: boolean;
  /** No approval or filing while the pre-filing check has things to fix. */
  blockOnCheckErrors?: boolean;
  /** Email each client its compliance report on the 1st of every month. */
  monthlyClientReport?: boolean;
  /** WhatsApp messages to client users (approval requests, document requests, reminders) — needs Integrata's WhatsApp set-up. */
  whatsappEnabled?: boolean;
  /** Every staff user must use two-factor authentication. */
  requireMfa?: boolean;
  /** AI features (document reading, meeting drafting, help answers); off = the rules-based way only. */
  aiEnabled?: boolean;
  /** The firm's details for tax invoices (services/billing.ts). */
  billing?: BillingProfile;
}

export interface BillingProfile {
  legalName?: string; gstin?: string; pan?: string; address?: string;
  /** GST state code (2 digits) of the firm's registration — decides CGST+SGST vs IGST. */
  stateCode?: string;
  sac?: string; gstRate?: number;
  invoicePrefix?: string; dueDays?: number;
  bankDetails?: string; terms?: string;
}

/** A client's billing details (who the invoice is addressed to) and an optional retainer. */
export interface ClientBilling {
  billingName?: string; gstin?: string; address?: string; stateCode?: string; email?: string;
  retainer?: number; retainerPeriod?: 'MONTHLY' | 'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY';
}

export const tenants = pgTable('tenants', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  settings: jsonb('settings').$type<TenantSettings>().notNull().default({}),
  /** PENDING_APPROVAL | TRIAL | ACTIVE | SUSPENDED (see services/platform.ts accessState) */
  status: text('status').notNull().default('ACTIVE'),
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  /** Paid until (online payment or recorded by Integrata). Null while ACTIVE = no end. */
  paidUntil: timestamp('paid_until', { withTimezone: true }),
  /** Subscription plan code (platform/plans.ts); null = none yet (trial, or activated before plans). */
  plan: text('plan'),
  /** Billing address and state code for Integrata's tax invoice (GSTIN above). */
  billingAddress: text('billing_address'),
  billingState: text('billing_state'),
  /** The firm's professional body (ICSI, ICAI, ICMAI) and the sign-up member's membership / COP number. */
  professionalBody: text('professional_body'),
  icsiNumber: text('icsi_number'),
  city: text('city'),
  gstin: text('gstin'),
  contactEmail: text('contact_email'),
  contactMobile: text('contact_mobile'),
  source: text('source').notNull().default('ADMIN'),
  platformNotes: text('platform_notes'),
  createdAt: createdAt(),
});

/** Integrata-wide settings (one row, id 'default'), changed from the platform console. */
export const platformSettings = pgTable('platform_settings', {
  id: text('id').primaryKey().default('default'),
  /** New sign-ups wait for Integrata's approval before they can use the workspace. */
  requireApproval: boolean('require_approval').notNull().default(false),
  trialDays: integer('trial_days').notNull().default(30),
  /** Client companies allowed during the trial (null = no limit). */
  trialClientLimit: integer('trial_client_limit').default(10),
  /** Subscription plans offered (platform/plans.ts DEFAULT_PLANS when empty). */
  plans: jsonb('plans').$type<Plan[]>(),
  /** Integrata's details for its own tax invoices (legal name, GSTIN, address, state code, PAN, invoice prefix). */
  seller: jsonb('seller').$type<Seller>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** One-time links (email verification; later password reset and invites). Only the hash is stored. */
export const authTokens = pgTable('auth_tokens', {
  id: id(),
  tokenHash: text('token_hash').notNull().unique(),
  purpose: text('purpose').notNull(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** Every platform action on a workspace (approve, suspend, extend trial…). */
export const platformEvents = pgTable('platform_events', {
  id: id(),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
  type: text('type').notNull(),
  by: text('by'),
  data: jsonb('data'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable('users', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  /** ACTIVE | DISABLED */
  status: text('status').notNull().default('ACTIVE'),
  passwordHash: text('password_hash'),
  /** Client users only see these clients (empty = firm staff, sees what their role allows). */
  clientIds: jsonb('client_ids').$type<string[]>().notNull().default([]),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  /** Opted out of the daily reminder email. */
  remindersOff: boolean('reminders_off').notNull().default(false),
  mobile: text('mobile'),
  /** The person agreed to receive WhatsApp messages (recorded by the firm; WhatsApp requires opt-in). */
  whatsappOptInAt: timestamp('whatsapp_opt_in_at', { withTimezone: true }),
  /** Two-factor authentication (authenticator app): secret sealed with SECRETS_KEY, sha256 of unused recovery codes. */
  mfaSecretEnc: text('mfa_secret_enc'),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  mfaRecoveryHashes: jsonb('mfa_recovery_hashes').$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('users_tenant_email_uq').on(t.tenantId, t.email)]);

export const roles = pgTable('roles', {
  id: id(),
  tenantId: tenantId(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('roles_tenant_key_uq').on(t.tenantId, t.key)]);

export const userRoles = pgTable('user_roles', {
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  roleId: text('role_id').notNull().references(() => roles.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.userId, t.roleId] })]);

export const sessions = pgTable('sessions', {
  id: id(),
  tokenHash: text('token_hash').notNull().unique(),
  tenantId: tenantId(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** Password checked, the two-factor code not yet: the session can only finish signing in. */
  mfaPending: boolean('mfa_pending').notNull().default(false),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** A company the workspace looks after. */
export const clients = pgTable('clients', {
  id: id(),
  tenantId: tenantId(),
  cin: text('cin').notNull(),
  name: text('name').notNull(),
  /** PRIVATE | OPC (MVP); PUBLIC / LLP later */
  companyType: text('company_type').notNull().default('PRIVATE'),
  /** Small company under s.2(85) — fewer board meetings, MGT-7A. */
  smallCompany: boolean('small_company').notNull().default(false),
  incorporationDate: date('incorporation_date'),
  rocOffice: text('roc_office'),
  registeredOffice: text('registered_office'),
  email: text('email'),
  authorisedCapital: numeric('authorised_capital'),
  paidUpCapital: numeric('paid_up_capital'),
  /** Applicability flags the rules look at: msmeDues (owes MSME suppliers > 45 days), depositsOrLoans (DPT-3). */
  flags: jsonb('flags').$type<Record<string, boolean>>().notNull().default({}),
  /** Extra company details MCA forms ask for (PAN, phone, website, business activity codes…) — see eforms/forms.ts. */
  profile: jsonb('profile').$type<Record<string, string>>().notNull().default({}),
  billing: jsonb('billing').$type<ClientBilling>().notNull().default({}),
  /** Staff member responsible. */
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'set null' }),
  /** ACTIVE | ARCHIVED */
  status: text('status').notNull().default('ACTIVE'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('clients_tenant_cin_uq').on(t.tenantId, t.cin)]);

/** Directors and KMP of a client. */
export const people = pgTable('people', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  din: text('din'),
  pan: text('pan'),
  email: text('email'),
  /** DIRECTOR | MANAGING_DIRECTOR | WHOLE_TIME_DIRECTOR | NOMINEE_DIRECTOR | INDEPENDENT_DIRECTOR | CEO | CFO | CS */
  designation: text('designation').notNull(),
  appointedOn: date('appointed_on'),
  ceasedOn: date('ceased_on'),
  dscExpiry: date('dsc_expiry'),
  /** DIN allotment date and the FY (start year, 2025 = FY 2025-26) of the last DIR-3 KYC filed: they start the 3-year KYC cycle. */
  dinAllottedOn: date('din_allotted_on'),
  kycLastFiledFy: integer('kyc_last_filed_fy'),
  /** For the register of directors and KMP (Sec 170, Rule 17). */
  fatherName: text('father_name'),
  address: text('address'),
  dob: date('dob'),
  nationality: text('nationality'),
  occupation: text('occupation'),
  membershipNo: text('membership_no'),
  /** LLP partners (Form 11): obligation of contribution and contribution received and accounted for, in rupees;
   * a body corporate partner acts through a nominee. */
  contributionAgreed: numeric('contribution_agreed'),
  contributionReceived: numeric('contribution_received'),
  bodyCorporate: boolean('body_corporate').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index('people_client_ix').on(t.clientId)]);

export const shareholders = pgTable('shareholders', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  pan: text('pan'),
  folio: text('folio'),
  shareClass: text('share_class').notNull().default('EQUITY'),
  shares: integer('shares').notNull(),
  faceValue: numeric('face_value').notNull().default('10'),
  /** For the register of members (Sec 88, MGT-1). */
  fatherName: text('father_name'),
  address: text('address'),
  email: text('email'),
  occupation: text('occupation'),
  nationality: text('nationality'),
  becameMemberOn: date('became_member_on'),
  ceasedOn: date('ceased_on'),
  createdAt: createdAt(),
}, (t) => [index('shareholders_client_ix').on(t.clientId)]);

export const auditors = pgTable('auditors', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  firmName: text('firm_name').notNull(),
  frn: text('frn'),
  appointedOn: date('appointed_on'),
  /** First FY (start year) of the term and the FY whose AGM ends it (5-year term = start + 4). */
  termFromFy: integer('term_from_fy'),
  termToFy: integer('term_to_fy'),
  current: boolean('current').notNull().default(true),
  createdAt: createdAt(),
});

/** Per client and FY: the dates other due dates hang off (AGM held, first board meeting…). */
export const clientYears = pgTable('client_years', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  fy: integer('fy').notNull(),
  agmDate: date('agm_date'),
  firstBoardMeetingDate: date('first_board_meeting_date'),
}, (t) => [uniqueIndex('client_years_uq').on(t.clientId, t.fy)]);

/**
 * Compliance rules as data. tenant_id null = built-in catalogue (seeded from compliance/catalogue.ts);
 * a workspace row with the same code overrides the built-in one.
 */
export const rules = pgTable('rules', {
  id: id(),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  form: text('form').notNull(),
  title: text('title').notNull(),
  law: text('law'),
  /** ANNUAL | HALF_YEARLY | QUARTERLY | PER_DIRECTOR | EVENT */
  frequency: text('frequency').notNull(),
  applies: jsonb('applies').$type<Applies>().notNull().default({}),
  due: jsonb('due').$type<DueRule>().notNull(),
  lateFee: jsonb('late_fee').$type<LateFee>(),
  /** For EVENT rules: the event that starts the clock. */
  event: text('event'),
  notes: text('notes'),
  effectiveFrom: date('effective_from'),
  effectiveTo: date('effective_to'),
  active: boolean('active').notNull().default(true),
  /** Built-in rows: CATALOGUE (as shipped in catalogue.ts, refreshed on deploy) or PLATFORM (edited / added by Integrata — deploys leave it alone). Workspace rows: WORKSPACE. */
  source: text('source').notNull().default('CATALOGUE'),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('rules_tenant_code_uq').on(t.tenantId, t.code)]);

/** Every change to a rule — by Integrata (tenant_id null) or a workspace — with the rule before and after. */
export const ruleHistory = pgTable('rule_history', {
  id: id(),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  /** create | update | revert | delete */
  action: text('action').notNull(),
  by: text('by'),
  before: jsonb('before'),
  after: jsonb('after'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('rule_history_code_ix').on(t.code)]);

/** One thing a client must do by a date. Generated by the engine; status is kept when dates are recomputed. */
export const obligations = pgTable('obligations', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  ruleCode: text('rule_code').notNull(),
  form: text('form').notNull(),
  title: text('title').notNull(),
  fy: integer('fy').notNull(),
  /** Stable key within the client: rule + period (+ person / event). */
  key: text('key').notNull(),
  periodLabel: text('period_label').notNull(),
  personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
  eventDate: date('event_date'),
  dueDate: date('due_date').notNull(),
  /** Due date is an estimate until its anchor (e.g. the AGM date) is known. */
  provisional: boolean('provisional').notNull().default(false),
  /** OPEN | IN_PROGRESS | FILED | NOT_APPLICABLE — follows `stage` (services/workflow.ts STAGE_STATUS). */
  status: text('status').notNull().default('OPEN'),
  /** Filing workflow: TODO → DATA → DRAFTED → REVIEW → CLIENT → READY → FILED → APPROVED (or RESUBMIT); NA = not applicable. */
  stage: text('stage').notNull().default('TODO'),
  preparedById: text('prepared_by_id').references(() => users.id, { onDelete: 'set null' }),
  reviewedById: text('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  clientApprovedById: text('client_approved_by_id').references(() => users.id, { onDelete: 'set null' }),
  clientApprovedAt: timestamp('client_approved_at', { withTimezone: true }),
  /** Generated by the engine (AUTO) or added by hand for an event (MANUAL). */
  source: text('source').notNull().default('AUTO'),
  filedOn: date('filed_on'),
  srn: text('srn'),
  assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  notes: text('notes'),
  /** Values typed for this filing's MCA form that the records don't hold (turnover, reason for cessation…). */
  formData: jsonb('form_data').$type<Record<string, string>>().notNull().default({}),
  /** AOC-4 XBRL notes typed or read for this filing: one value per fact, keyed as xbrl/notes.ts (Element@CY|Axis=Member). */
  xbrlNotes: jsonb('xbrl_notes').$type<Record<string, string>>().notNull().default({}),
  /** The consolidated XBRL document's note values (same keys as xbrl_notes). */
  xbrlNotesCfs: jsonb('xbrl_notes_cfs').$type<Record<string, string>>().notNull().default({}),
  /** AOC-4: trial balances uploaded for this filing (per year: file name, ledgers with balances). financials/trialBalance.ts */
  tb: jsonb('tb').$type<Record<string, { fileName: string; uploadedAt: string; ledgers: { name: string; group: string | null; net: number }[]; dr: number; cr: number }>>().notNull().default({}),
  /** Engine no longer produces it (e.g. a flag changed) and it was never started. */
  stale: boolean('stale').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('obligations_client_key_uq').on(t.clientId, t.key), index('obligations_due_ix').on(t.tenantId, t.dueDate)]);

export const auditLog = pgTable('audit_log', {
  id: id(),
  tenantId: tenantId(),
  userId: text('user_id'),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id'),
  data: jsonb('data'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
});

export type Tenant = typeof tenants.$inferSelect;
export type User = typeof users.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Person = typeof people.$inferSelect;
export type Auditor = typeof auditors.$inferSelect;
export type Rule = typeof rules.$inferSelect;
export type Obligation = typeof obligations.$inferSelect;

// ---- Meetings (board, AGM, EGM) ------------------------------------------------------------------------------

/** A board or general meeting of a client. Status: SCHEDULED → NOTICE_SENT → HELD → MINUTES_SIGNED (or CANCELLED). */
export const meetings = pgTable('meetings', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  /** BOARD | AGM | EGM */
  type: text('type').notNull(),
  fy: integer('fy').notNull(),
  title: text('title').notNull(),
  date: date('date').notNull(),
  time: text('time'),
  /** PHYSICAL | VIDEO | HYBRID */
  mode: text('mode').notNull().default('PHYSICAL'),
  venue: text('venue'),
  videoLink: text('video_link'),
  status: text('status').notNull().default('SCHEDULED'),
  noticeSentOn: date('notice_sent_on'),
  /** Consent to hold the meeting at shorter notice (general meetings: members; board: urgent business with an independent director present). */
  shorterNotice: boolean('shorter_notice').notNull().default(false),
  heldOn: date('held_on'),
  chairpersonId: text('chairperson_id').references(() => people.id, { onDelete: 'set null' }),
  /** General meetings: members present in person (quorum, Sec 103). */
  membersPresent: integer('members_present'),
  minutes: text('minutes'),
  /** The CS's own notes of what happened (for drafting the minutes). */
  notes: text('notes'),
  minutesSignedOn: date('minutes_signed_on'),
  /** The calendar item this meeting satisfied (board meeting for the period / AGM). */
  obligationId: text('obligation_id').references(() => obligations.id, { onDelete: 'set null' }),
  createdBy: text('created_by'),
  createdAt: createdAt(),
}, (t) => [index('meetings_client_ix').on(t.clientId), index('meetings_tenant_date_ix').on(t.tenantId, t.date)]);

/** One agenda item; a resolution when resolutionType isn't NONE. Passing it creates the filings in `filings`. */
export const meetingItems = pgTable('meeting_items', {
  id: id(),
  meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  templateKey: text('template_key'),
  title: text('title').notNull(),
  /** NONE | BOARD | ORDINARY | SPECIAL */
  resolutionType: text('resolution_type').notNull().default('NONE'),
  text: text('text'),
  personId: text('person_id').references(() => people.id, { onDelete: 'set null' }),
  /** Event filings to create when passed (rule codes, e.g. DIR12) and annual items it completes (e.g. MBP1_DIR8). */
  filings: jsonb('filings').$type<string[]>().notNull().default([]),
  completes: jsonb('completes').$type<string[]>().notNull().default([]),
  /** PENDING | PASSED | NOT_PASSED | NOTED | DEFERRED */
  outcome: text('outcome').notNull().default('PENDING'),
  /** What was discussed (for the minutes) and, for general meetings, the explanatory statement (Sec 102). */
  notes: text('notes'),
  explanatory: text('explanatory'),
  createdObligationIds: jsonb('created_obligation_ids').$type<string[]>().notNull().default([]),
});

/** Directors' attendance (board and general meetings). */
export const meetingAttendance = pgTable('meeting_attendance', {
  meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => people.id, { onDelete: 'cascade' }),
  /** PRESENT | VIDEO | LEAVE | ABSENT */
  status: text('status').notNull(),
}, (t) => [primaryKey({ columns: [t.meetingId, t.personId] })]);

export type Meeting = typeof meetings.$inferSelect;
export type MeetingItem = typeof meetingItems.$inferSelect;

/** What happened to a filing: each workflow step, with who, when and an optional note. */
export const obligationEvents = pgTable('obligation_events', {
  id: id(),
  obligationId: text('obligation_id').notNull().references(() => obligations.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  fromStage: text('from_stage'),
  toStage: text('to_stage'),
  note: text('note'),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  userName: text('user_name'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('obligation_events_ob_ix').on(t.obligationId)]);

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

/** A file attached to a filing or a meeting. The bytes live in the storage driver (lib/storage.ts). */
export const attachments = pgTable('attachments', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  /** obligation | meeting */
  entity: text('entity').notNull(),
  entityId: text('entity_id').notNull(),
  fileName: text('file_name').notNull(),
  contentType: text('content_type').notNull(),
  size: integer('size').notNull(),
  storageKey: text('storage_key').notNull(),
  uploadedById: text('uploaded_by_id').references(() => users.id, { onDelete: 'set null' }),
  uploadedByName: text('uploaded_by_name'),
  createdAt: createdAt(),
}, (t) => [index('attachments_entity_ix').on(t.entity, t.entityId)]);

/** File bytes for the default "db" storage driver (no outside service needed). */
export const fileBlobs = pgTable('file_blobs', {
  key: text('key').primaryKey(),
  data: bytea('data').notNull(),
  createdAt: createdAt(),
});

/** One reminder email per person per day (so a restart or a second instance never sends twice). */
export const reminderLog = pgTable('reminder_log', {
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  day: date('day').notNull(),
  tenantId: tenantId(),
  items: integer('items').notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.day] })]);

/**
 * Documents read by AI to fill in forms (MCA master data, challans, MGT-7, financials…). The file is kept until it is
 * attached to the client / filing it filled in, or purged after a few days. `result` is what was read, before review.
 */
export const extractions = pgTable('extractions', {
  id: id(),
  tenantId: tenantId(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  docType: text('doc_type').notNull(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'cascade' }),
  obligationId: text('obligation_id'),
  fileName: text('file_name').notNull(),
  contentType: text('content_type').notNull(),
  size: integer('size').notNull(),
  storageKey: text('storage_key'),
  /** READ | FAILED | APPLIED | ATTACHED */
  status: text('status').notNull(),
  result: jsonb('result').$type<Record<string, unknown>>(),
  error: text('error'),
  model: text('model'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  createdAt: createdAt(),
}, (t) => [index('extractions_tenant_ix').on(t.tenantId, t.createdAt)]);

/** Reviewer checks of a draft form against the records (AI reads the draft; code compares). Latest one is shown on the filing. */
export const filingChecks = pgTable('filing_checks', {
  id: id(),
  tenantId: tenantId(),
  obligationId: text('obligation_id').notNull().references(() => obligations.id, { onDelete: 'cascade' }),
  attachmentId: text('attachment_id'),
  fileName: text('file_name'),
  findings: jsonb('findings').$type<{ level: string; text: string; source: string }[]>().notNull(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  userName: text('user_name'),
  createdAt: createdAt(),
}, (t) => [index('filing_checks_ob_ix').on(t.obligationId, t.createdAt)]);

/** Connections of the Statutra browser extension (one per browser), per user. Token shown once; stored as sha256. */
export const apiTokens = pgTable('api_tokens', {
  id: id(),
  tenantId: tenantId(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('api_tokens_hash_uq').on(t.tokenHash)]);

/** Questions asked of the help assistant — answers, the manual sections used, and the user's thumbs up/down (to improve the manual). */
export const helpQuestions = pgTable('help_questions', {
  id: id(),
  tenantId: tenantId(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  page: text('page'),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  sections: jsonb('sections').$type<string[]>().notNull().default([]),
  /** false when the manual didn't cover the question */
  covered: boolean('covered').notNull().default(true),
  helpful: boolean('helpful'),
  model: text('model'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  createdAt: createdAt(),
}, (t) => [index('help_questions_tenant_ix').on(t.tenantId, t.createdAt)]);

/** Entries of the statutory registers kept as entries (charges, contracts, loans & investments, share allotments/transfers). Fields per register in registers/specs.ts. */
export const registerEntries = pgTable('register_entries', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  register: text('register').notNull(),
  entryDate: date('entry_date').notNull(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  closedOn: date('closed_on'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('register_entries_client_ix').on(t.clientId, t.register, t.entryDate)]);

/** Professional fee per kind of filing (rule code): the firm's default (client_id null) or a client's own fee. */
export const fees = pgTable('fees', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').references(() => clients.id, { onDelete: 'cascade' }),
  ruleCode: text('rule_code').notNull(),
  amount: numeric('amount').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique('fees_uq').on(t.tenantId, t.clientId, t.ruleCode).nullsNotDistinct()]);

/** Tax invoices. Numbered when issued (consecutive per FY); firm and client details are kept as they were on the invoice. */
export const invoices = pgTable('invoices', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  /** DRAFT | ISSUED | CANCELLED */
  status: text('status').notNull().default('DRAFT'),
  number: text('number'),
  fy: integer('fy'),
  seq: integer('seq'),
  date: date('date').notNull(),
  dueDate: date('due_date').notNull(),
  firm: jsonb('firm').$type<BillingProfile & { name: string }>(),
  billTo: jsonb('bill_to').$type<ClientBilling & { name: string; cin: string }>(),
  placeOfSupply: text('place_of_supply'),
  gstRate: numeric('gst_rate').notNull().default('18'),
  notes: text('notes'),
  /** Totals, worked out by billing/calc.ts whenever lines change. */
  taxable: numeric('taxable').notNull().default('0'),
  cgst: numeric('cgst').notNull().default('0'),
  sgst: numeric('sgst').notNull().default('0'),
  igst: numeric('igst').notNull().default('0'),
  nonTaxable: numeric('non_taxable').notNull().default('0'),
  total: numeric('total').notNull().default('0'),
  issuedAt: timestamp('issued_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelReason: text('cancel_reason'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('invoices_tenant_ix').on(t.tenantId, t.date), uniqueIndex('invoices_number_uq').on(t.tenantId, t.number)]);

export const invoiceLines = pgTable('invoice_lines', {
  id: id(),
  invoiceId: text('invoice_id').notNull().references(() => invoices.id, { onDelete: 'cascade' }),
  /** The filing this line bills (so it drops off "to be billed"). */
  obligationId: text('obligation_id').references(() => obligations.id, { onDelete: 'set null' }),
  description: text('description').notNull(),
  sac: text('sac'),
  amount: numeric('amount').notNull(),
  /** false for government fees paid on the client's behalf (reimbursement, no GST). */
  taxable: boolean('taxable').notNull().default(true),
  position: integer('position').notNull().default(0),
}, (t) => [index('invoice_lines_invoice_ix').on(t.invoiceId), index('invoice_lines_obligation_ix').on(t.obligationId)]);

export const payments = pgTable('payments', {
  id: id(),
  tenantId: tenantId(),
  invoiceId: text('invoice_id').notNull().references(() => invoices.id, { onDelete: 'cascade' }),
  date: date('date').notNull(),
  amount: numeric('amount').notNull(),
  /** TDS the client deducted (counts towards settling the invoice). */
  tds: numeric('tds').notNull().default('0'),
  mode: text('mode'),
  reference: text('reference'),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('payments_invoice_ix').on(t.invoiceId)]);

/** Compliance reports emailed to a client — by hand (sent_by) or monthly (period = YYYY-MM, once per client and month). */
export const clientReports = pgTable('client_reports', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  period: text('period'),
  sentTo: jsonb('sent_to').$type<string[]>().notNull().default([]),
  sentBy: text('sent_by').references(() => users.id, { onDelete: 'set null' }),
  summary: jsonb('summary').$type<Record<string, number>>(),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('client_reports_client_ix').on(t.clientId, t.sentAt), uniqueIndex('client_reports_monthly_uq').on(t.clientId, t.period)]);

/** Every AI drafting request (meeting minutes, resolutions, explanatory statements): what was asked, what came back, cost. */
export const aiDrafts = pgTable('ai_drafts', {
  id: id(),
  tenantId: tenantId(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  /** MINUTES | RESOLUTION | EXPLANATORY */
  kind: text('kind').notNull(),
  meetingId: text('meeting_id').references(() => meetings.id, { onDelete: 'cascade' }),
  itemId: text('item_id'),
  input: jsonb('input'),
  output: jsonb('output'),
  model: text('model'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  createdAt: createdAt(),
}, (t) => [index('ai_drafts_tenant_ix').on(t.tenantId, t.createdAt)]);

/**
 * Regulatory updates (MCA notifications, circulars, amended rules) published by Integrata for every firm.
 * `applies` says which companies are affected (same shape as a rule's); `forms` the rule codes it touches.
 */
export const regUpdates = pgTable('reg_updates', {
  id: id(),
  title: text('title').notNull(),
  /** e.g. "MCA notification G.S.R. 880(E)" */
  source: text('source'),
  url: text('url'),
  issuedOn: date('issued_on'),
  effectiveFrom: date('effective_from'),
  summary: text('summary').notNull(),
  /** What a firm should do, one per line. */
  actions: text('actions'),
  applies: jsonb('applies').$type<{ types?: string[]; small?: boolean; flags?: string[]; all?: boolean }>().notNull().default({}),
  forms: jsonb('forms').$type<string[]>().notNull().default([]),
  /** HIGH | MEDIUM | LOW */
  impact: text('impact').notNull().default('MEDIUM'),
  /** DRAFT | PUBLISHED */
  status: text('status').notNull().default('DRAFT'),
  createdBy: text('created_by'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('reg_updates_status_ix').on(t.status, t.publishedAt)]);

/**
 * MCA Watch: notices, notifications, circulars and taxonomy releases found on MCA and related sites (by the browser
 * extension, the daily server check, or added by Integrata), the AI's reading of each, and what Integrata did with it.
 * Platform-wide (no tenant). Proposals never apply themselves: Integrata applies each one (services/watch.ts).
 */
export const watchItems = pgTable('watch_items', {
  id: id(),
  /** MCA_NOTIFICATION | MCA_CIRCULAR | MCA_NOTICE | MCA_XBRL | EGAZETTE | XBRL_INDIA | OTHER */
  source: text('source').notNull(),
  /** Dedupe key: the item's link without query noise (or a hash of the title for items without one). */
  key: text('key').notNull(),
  title: text('title').notNull(),
  url: text('url'),
  issuedOn: date('issued_on'),
  /** EXTENSION | SERVER | MANUAL */
  via: text('via').notNull(),
  foundBy: text('found_by'),
  /** The page the item was listed on. */
  pageUrl: text('page_url'),
  /** The document (PDF / page text) when we have it. */
  storageKey: text('storage_key'),
  contentType: text('content_type'),
  text: text('text'),
  /** NEW (no document yet) | READY (document in hand) | ANALYSED | DONE | IGNORED | FAILED */
  status: text('status').notNull().default('NEW'),
  analysis: jsonb('analysis').$type<Record<string, any>>(),
  model: text('model'),
  error: text('error'),
  /** What Integrata did with each proposal: { [index]: { status: 'APPLIED' | 'DISMISSED', ref?, by, at } }. */
  actions: jsonb('actions').$type<Record<string, { status: string; ref?: string | null; by: string; at: string; note?: string | null }>>().notNull().default({}),
  foundAt: createdAt(),
  analysedAt: timestamp('analysed_at', { withTimezone: true }),
}, (t) => [uniqueIndex('watch_items_key_ux').on(t.key), index('watch_items_status_ix').on(t.status, t.foundAt)]);
export type WatchItem = typeof watchItems.$inferSelect;

/** A firm marking an update as reviewed (once per firm). */
export const regReviews = pgTable('reg_reviews', {
  tenantId: tenantId(),
  updateId: text('update_id').notNull().references(() => regUpdates.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  note: text('note'),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.tenantId, t.updateId] })]);

/** Documents asked of a client (by WhatsApp and email); the client uploads them to its Documents tab. */
export const docRequests = pgTable('doc_requests', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  items: jsonb('items').$type<string[]>().notNull(),
  note: text('note'),
  dueDate: date('due_date'),
  /** OPEN | RECEIVED | CANCELLED */
  status: text('status').notNull().default('OPEN'),
  sentTo: jsonb('sent_to').$type<{ name: string; email: string; whatsapp: boolean }[]>().notNull().default([]),
  requestedBy: text('requested_by').references(() => users.id, { onDelete: 'set null' }),
  lastRemindedAt: timestamp('last_reminded_at', { withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('doc_requests_client_ix').on(t.clientId, t.status)]);

/** Every WhatsApp message sent (or logged when WhatsApp isn't set up): to whom, which template, result. */
export const messageLog = pgTable('message_log', {
  id: id(),
  tenantId: tenantId(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  channel: text('channel').notNull().default('WHATSAPP'),
  to: text('to').notNull(),
  template: text('template').notNull(),
  params: jsonb('params').$type<string[]>().notNull().default([]),
  /** SENT | FAILED | LOGGED (WhatsApp not set up) */
  status: text('status').notNull(),
  error: text('error'),
  /** What it was about: obligation:<id> | docreq:<id> */
  ref: text('ref'),
  providerId: text('provider_id'),
  createdAt: createdAt(),
}, (t) => [index('message_log_tenant_ix').on(t.tenantId, t.createdAt), index('message_log_ref_ix').on(t.ref)]);

/** Time spent on a client (optionally on one filing or meeting) — for the team workload and fee planning. */
export const timeEntries = pgTable('time_entries', {
  id: id(),
  tenantId: tenantId(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  obligationId: text('obligation_id').references(() => obligations.id, { onDelete: 'set null' }),
  date: date('date').notNull(),
  minutes: integer('minutes').notNull(),
  note: text('note'),
  createdAt: createdAt(),
}, (t) => [index('time_entries_tenant_ix').on(t.tenantId, t.date), index('time_entries_client_ix').on(t.clientId)]);

/**
 * A workspace's subscription payments to Integrata: online (Razorpay order → payment) or recorded by Integrata
 * (bank transfer / cheque). PAID rows carry Integrata's tax invoice number and extend tenants.paid_until.
 */
export const subscriptionPayments = pgTable('subscription_payments', {
  id: id(),
  tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  plan: text('plan').notNull(),
  /** NEW | RENEW | UPGRADE | XBRL (extra XBRL filings for the current subscription year) */
  kind: text('kind').notNull(),
  /** XBRL: how many extra filings were bought. */
  quantity: integer('quantity'),
  periodFrom: date('period_from').notNull(),
  periodTo: date('period_to').notNull(),
  amount: numeric('amount').notNull(),
  cgst: numeric('cgst').notNull().default('0'),
  sgst: numeric('sgst').notNull().default('0'),
  igst: numeric('igst').notNull().default('0'),
  total: numeric('total').notNull(),
  /** ONLINE | OFFLINE */
  method: text('method').notNull(),
  /** CREATED | PAID | FAILED */
  status: text('status').notNull().default('CREATED'),
  orderId: text('order_id'),
  paymentId: text('payment_id'),
  reference: text('reference'),
  invoiceNo: text('invoice_no'),
  invoiceDate: date('invoice_date'),
  /** Buyer as invoiced (firm name, GSTIN, address, state) — kept as it was on the day. */
  buyer: jsonb('buyer').$type<Record<string, string | null>>().notNull().default({}),
  createdBy: text('created_by'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('sub_payments_tenant_ix').on(t.tenantId), uniqueIndex('sub_payments_order_uq').on(t.orderId), uniqueIndex('sub_payments_invoice_uq').on(t.invoiceNo)]);
export type SubscriptionPayment = typeof subscriptionPayments.$inferSelect;

/** XBRL filings counted against a plan's allowance: one per filing per subscription year (re-downloads are free). */
export const xbrlUsage = pgTable('xbrl_usage', {
  id: id(),
  tenantId: tenantId(),
  obligationId: text('obligation_id').notNull(),
  /** First day of the subscription year it was counted in (platform/plans.ts periodOf). */
  periodFrom: date('period_from').notNull(),
  form: text('form').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('xbrl_usage_uq').on(t.tenantId, t.obligationId, t.periodFrom)]);

/** Public API keys (Administration → Integrations): `cd_…`, shown once, stored as SHA-256 (Integrata Standard §4.1). */
export const apiKeys = pgTable('api_keys', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  keyHash: text('key_hash').notNull(),
  /** The first characters, to recognise a key in the list. */
  shown: text('shown').notNull(),
  createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('api_keys_hash_uq').on(t.keyHash)]);

/** Where a workspace's events are sent (signed X-Integrata-* webhooks). The signing secret is sealed (SECRETS_KEY). */
export const webhookEndpoints = pgTable('webhook_endpoints', {
  id: id(),
  tenantId: tenantId(),
  url: text('url').notNull(),
  events: jsonb('events').$type<string[]>().notNull().default([]),
  secretEnc: text('secret_enc').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

/** Every delivery attempt of an event to an endpoint: the delivery log under Administration → Integrations. */
export const webhookDeliveries = pgTable('webhook_deliveries', {
  id: id(),
  tenantId: tenantId(),
  endpointId: text('endpoint_id').notNull().references(() => webhookEndpoints.id, { onDelete: 'cascade' }),
  eventId: text('event_id').notNull(),
  event: text('event').notNull(),
  body: text('body').notNull(),
  attempt: integer('attempt').notNull().default(1),
  /** PENDING | DELIVERED | FAILED (retrying) | GAVE_UP */
  status: text('status').notNull().default('PENDING'),
  httpStatus: integer('http_status'),
  response: text('response'),
  error: text('error'),
  ms: integer('ms'),
  nextAt: timestamp('next_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('webhook_deliveries_endpoint_idx').on(t.endpointId, t.createdAt)]);

/** Trial balance ledger → Schedule III line, chosen by the firm for a client (reused every year). financials/trialBalance.ts */
export const tbMappings = pgTable('tb_mappings', {
  id: id(),
  tenantId: tenantId(),
  clientId: text('client_id').notNull().references(() => clients.id, { onDelete: 'cascade' }),
  /** ledgerKey(name): lower case, punctuation folded. */
  ledger: text('ledger').notNull(),
  /** A Schedule III line key, openingStock or leaveOut. */
  line: text('line').notNull(),
  /** AOC-4 XBRL: the note item this ledger goes to (financials/tbNotes.ts key, or "-" for no break-up); null = suggested. */
  noteItem: text('note_item'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('tb_mappings_client_ledger_uq').on(t.clientId, t.ledger)]);
