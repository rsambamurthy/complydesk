/**
 * Personal data under the DPDP Act 2023 (Integrata Standard §5): a person's data as one file (export) and erasing a
 * user who has left (anonymised in place, so the audit trail stays readable as "Former user").
 * Directors' and shareholders' records are statutory registers (Companies Act ss.88, 170): exported on request but
 * never erased from here — the company must keep them.
 */
import { and, desc, eq, or } from 'drizzle-orm';
import { db, schema, HttpError } from '../lib/core.js';

const { users, userRoles, roles, auditLog, timeEntries, helpQuestions, sessions, people, shareholders } = schema;
const strip = <T extends Record<string, unknown>>(row: T, keys: string[]) => Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)));
const SECRET = ['passwordHash', 'mfaSecretEnc', 'mfaRecoveryHashes'];

export async function exportUser(tenantId: string, userId: string) {
  const [u] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.tenantId, tenantId)));
  if (!u) throw new HttpError(404, 'User not found');
  const rs = await db.select({ name: roles.name }).from(userRoles).innerJoin(roles, eq(roles.id, userRoles.roleId)).where(eq(userRoles.userId, userId));
  return {
    exportedAt: new Date().toISOString(), kind: 'ComplyDesk user', law: 'Digital Personal Data Protection Act, 2023',
    profile: { ...strip(u, SECRET), twoFactorOn: u.mfaEnabled, roles: rs.map((r) => r.name) },
    timeLogged: await db.select().from(timeEntries).where(eq(timeEntries.userId, userId)),
    helpQuestions: await db.select({ at: helpQuestions.createdAt, question: helpQuestions.question, page: helpQuestions.page }).from(helpQuestions).where(eq(helpQuestions.userId, userId)),
    activity: await db.select({ at: auditLog.at, action: auditLog.action, entity: auditLog.entity, entityId: auditLog.entityId }).from(auditLog)
      .where(and(eq(auditLog.tenantId, tenantId), or(eq(auditLog.userId, userId), eq(auditLog.entityId, userId)))).orderBy(desc(auditLog.at)).limit(5000),
  };
}

/** Erase a user who has left: only a disabled account; name, email, mobile and sign-in details are removed. */
export async function eraseUser(tenantId: string, userId: string, byUserId: string) {
  if (userId === byUserId) throw new HttpError(400, 'You can’t erase your own account');
  const [u] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.tenantId, tenantId)));
  if (!u) throw new HttpError(404, 'User not found');
  if (u.status !== 'DISABLED') throw new HttpError(409, 'Disable the account first, then erase it');
  await db.update(users).set({
    name: 'Former user', email: `erased-${u.id}@erased.invalid`, mobile: null, passwordHash: null, whatsappOptInAt: null,
    mfaEnabled: false, mfaSecretEnc: null, mfaRecoveryHashes: [], clientIds: [], emailVerifiedAt: null, remindersOff: true,
  }).where(eq(users.id, userId));
  await db.delete(sessions).where(eq(sessions.userId, userId));
  await db.delete(userRoles).where(eq(userRoles.userId, userId));
  await db.update(helpQuestions).set({ userId: null }).where(eq(helpQuestions.userId, userId));
}

/** A director / KMP or shareholder's records on a client (and every other client of the firm with the same PAN or DIN). */
export async function exportPerson(tenantId: string, kind: 'people' | 'shareholders', id: string) {
  const t = kind === 'people' ? people : shareholders;
  const [p] = await db.select().from(t).where(and(eq(t.id, id), eq(t.tenantId, tenantId)));
  if (!p) throw new HttpError(404, 'Record not found');
  const pan = (p as any).pan as string | null, din = (p as any).din as string | null;
  const same = async (tb: typeof people | typeof shareholders) => db.select().from(tb).where(and(eq(tb.tenantId, tenantId),
    or(eq(tb.id, id), pan ? eq(tb.pan, pan) : undefined, din && tb === people ? eq(people.din, din) : undefined)));
  return {
    exportedAt: new Date().toISOString(), kind: 'Director / shareholder records kept by your company secretary',
    law: 'Digital Personal Data Protection Act, 2023; kept as statutory registers under the Companies Act, 2013',
    asDirectorOrKmp: await same(people), asShareholder: await same(shareholders),
  };
}
