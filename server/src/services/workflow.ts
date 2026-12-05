/**
 * Filing workflow (maker-checker). One table of moves decides what can happen at each stage and who may do it;
 * screens show only the moves this returns. Meetings (board meeting, AGM) don't use it — they are "held".
 *
 *   TODO → DATA (collecting) → DRAFTED → REVIEW (partner) → CLIENT (client approval) → READY → FILED (SRN) → APPROVED
 *                                 ↑______ returned ________|_____________|                     ↓
 *                                 └──────────────────────────────────── RESUBMIT ←─────────────┘
 * REVIEW and CLIENT are skipped when the firm switches them off (Administration → Settings).
 */
import { approvalRequested } from './messaging.js';
import { emit } from './integrations.js';
import { fyLabel } from '../compliance/dates.js';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, HttpError, logger } from '../lib/core.js';
import { issuesToFix } from './review.js';
import { settingsOf } from '../lib/settings.js';
import { isMeeting, STAGES, STAGE_STATUS, statusToStage, type Stage } from './stages.js';
import { moveBlocked, movesOf, nextStage as kitNextStage, type Move } from '@integrata/compliance-kit';
import { INDIA, INDIA_MOVE_LABELS } from '../compliance/jurisdiction.js';
import type { Obligation } from '../db/schema.js';
import type { StaffCtx } from '../auth/session.js';

const { obligations: o, obligationEvents: ev, tenants } = schema;

export { STAGES, STAGE_STATUS, statusToStage, type Stage };

/** Every move (the kit's workflow, in India's words). */
export const MOVES: Move[] = movesOf(INDIA).map((m) => ({ ...m, label: INDIA_MOVE_LABELS[m.action] ?? m.label }));

function nextStage(action: string, s: ReturnType<typeof settingsOf>): Stage {
  const to = kitNextStage(action, s);
  if (!to) throw new HttpError(400, 'Unknown step');
  return to;
}

/** May this person make this move? (maker-checker and client approval rules live in the kit.) */
const allowed = (m: Move, ob: Obligation, staff: StaffCtx) =>
  moveBlocked(m, ob, { permissions: staff.permissions, clientIds: staff.user.clientIds, userId: staff.user.id });

export async function settingsFor(tenantId: string) {
  const [t] = await db.select().from(tenants).where(eq(tenants.id, tenantId));
  return settingsOf(t);
}

/** The moves this person can make now (for the screen), with the reason when one is blocked. */
/** Approval and filing wait until the pre-filing check has nothing to fix (firm setting, on by default). */
const GATED = ['review_ok', 'filed'];
async function checkGate(ob: Obligation, staff: StaffCtx): Promise<{ why: string; n: number } | null> {
  if (!settingsOf(staff.tenant).blockOnCheckErrors) return null;
  // A partner's "approve anyway" holds until the filing is sent back.
  const evs = await db.select({ action: ev.action }).from(ev).where(eq(ev.obligationId, ob.id)).orderBy(asc(ev.at));
  const lastOverride = evs.map((e) => e.action).lastIndexOf('override');
  const lastBack = Math.max(...['return', 'client_return', 'resubmit', 'reopen'].map((a) => evs.map((e) => e.action).lastIndexOf(a)));
  if (lastOverride >= 0 && lastOverride > lastBack) return null;
  const n = await issuesToFix(staff.tenant.id, ob.id);
  return n ? { n, why: `Fix the ${n === 1 ? 'issue' : `${n} issues`} in the pre-filing check first` } : null;
}
/** Partners / firm admins may approve over the check, with a reason. */
const canOverride = (staff: StaffCtx) => staff.permissions.has('compliance.approve') && !staff.user.clientIds.length;

export async function movesFor(ob: Obligation, staff: StaffCtx) {
  if (isMeeting(ob.form)) return [];
  const s = settingsOf(staff.tenant);
  const gate = MOVES.some((m) => GATED.includes(m.action) && m.from.includes(ob.stage as Stage)) ? await checkGate(ob, staff) : null;
  return MOVES.filter((m) => m.from.includes(ob.stage as Stage))
    .filter((m) => !(m.action === 'return' && ob.stage === 'READY' && !s.requireReview))
    .map((m) => ({ action: m.action, label: m.action === 'client_ok' && !staff.user.clientIds.length ? 'Record client’s approval' : m.label, note: m.note ?? null, needsFiling: !!m.needsFiling, danger: !!m.danger, blocked: allowed(m, ob, staff) ?? (GATED.includes(m.action) && gate && !canOverride(staff) ? gate.why : null),
      override: !allowed(m, ob, staff) && GATED.includes(m.action) && gate && canOverride(staff) ? gate.n : null }))
    .filter((m) => !(staff.user.clientIds.length && m.blocked));
}

export const moveInput = z.object({
  action: z.string(), note: z.string().trim().max(2000).nullish().transform((v) => v || null),
  srn: z.string().trim().toUpperCase().nullish().transform((v) => v || null),
  filedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  /** A partner approving over the pre-filing check (needs a note). */
  override: z.boolean().optional(),
});

export async function move(ob: Obligation, staff: StaffCtx, input: z.output<typeof moveInput>) {
  if (isMeeting(ob.form)) throw new HttpError(400, 'Meetings are marked held from the meeting itself');
  const m = MOVES.find((x) => x.action === input.action);
  if (!m) throw new HttpError(400, 'Unknown step');
  if (!m.from.includes(ob.stage as Stage)) throw new HttpError(409, 'This filing has moved on — refresh to see where it is now');
  const why = allowed(m, ob, staff);
  if (why) throw new HttpError(403, why);
  const gate = GATED.includes(m.action) ? await checkGate(ob, staff) : null;
  if (gate) {
    if (!canOverride(staff)) throw new HttpError(403, gate.why);
    if (!input.override || !input.note) throw new HttpError(400, `There ${gate.n === 1 ? 'is 1 issue' : `are ${gate.n} issues`} to fix — say why you are approving anyway`, { note: 'Required' });
  }
  if (m.note === 'required' && !input.note) throw new HttpError(400, 'Add a note saying why', { note: 'Required' });
  if (m.action === 'client_ok' && !staff.user.clientIds.length && !input.note) throw new HttpError(400, 'Note how the client approved (e.g. “by email on 24 Nov”)', { note: 'Required' });
  if (m.needsFiling) {
    if (!input.srn || !INDIA.filingRef.pattern.test(input.srn)) throw new HttpError(400, 'Enter the SRN', { srn: INDIA.filingRef.hint });
    if (!input.filedOn) throw new HttpError(400, 'Enter the date filed', { filedOn: 'Required' });
  }
  const s = settingsOf(staff.tenant);
  const to = nextStage(m.action, s);
  const set: Partial<Obligation> = { stage: to, status: STAGE_STATUS[to], updatedAt: new Date() };
  if (m.action === 'drafted') set.preparedById = staff.user.id;
  if (m.action === 'submit' && !ob.preparedById) set.preparedById = staff.user.id;
  if (m.action === 'review_ok') Object.assign(set, { reviewedById: staff.user.id, reviewedAt: new Date() });
  if (m.action === 'client_ok') Object.assign(set, { clientApprovedById: staff.user.id, clientApprovedAt: new Date() });
  if (m.action === 'filed') Object.assign(set, { srn: input.srn, filedOn: input.filedOn });
  if (m.action === 'reopen' || m.action === 'resubmit') Object.assign(set, m.action === 'reopen' ? { filedOn: null } : {});
  if (m.action === 'return' || m.action === 'client_return') Object.assign(set, { reviewedById: null, reviewedAt: null, clientApprovedById: null, clientApprovedAt: null });
  // Guard against two people moving the same filing at once.
  const [next] = await db.update(o).set(set).where(and(eq(o.id, ob.id), eq(o.stage, ob.stage))).returning();
  if (!next) throw new HttpError(409, 'Someone else just moved this filing — refresh');
  if (gate) await db.insert(ev).values({ obligationId: ob.id, action: 'override', fromStage: ob.stage, toStage: ob.stage, note: `Approved despite ${gate.n} issue${gate.n === 1 ? '' : 's'} to fix: ${input.note}`, userId: staff.user.id, userName: staff.user.name });
  await db.insert(ev).values({ obligationId: ob.id, action: m.action, fromStage: ob.stage, toStage: to, note: input.note ?? (m.action === 'filed' ? `SRN ${input.srn}` : null), userId: staff.user.id, userName: staff.user.name });
  if (to === 'CLIENT') approvalRequested(staff.tenant, next).catch((e) => logger.error({ err: e }, 'approval WhatsApp failed'));
  const event = { filed: 'filing.filed', approved: 'filing.approved', resubmit: 'filing.resubmission_requested' }[m.action];
  if (event) await emit(staff.tenant, event, { filingId: next.id, clientId: next.clientId, form: next.form, financialYear: fyLabel(next.fy), period: next.periodLabel || null, srn: next.srn, filedOn: next.filedOn, stage: next.stage });
  return next;
}

export async function recordEvent(obligationId: string, action: string, staff: StaffCtx | undefined, note: string | null, fromStage?: string, toStage?: string) {
  await db.insert(ev).values({ obligationId, action, note, fromStage, toStage, userId: staff?.user.id ?? null, userName: staff?.user.name ?? 'ComplyDesk' });
}

export async function history(obligationId: string) {
  return db.select().from(ev).where(eq(ev.obligationId, obligationId)).orderBy(asc(ev.at));
}
