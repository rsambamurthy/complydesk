import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, h, HttpError, logger } from '../lib/core.js';
import { createSession, destroySession, loadPending, loadStaff } from '../auth/session.js';
import { failureLimit } from '@integrata/server-kit';
import { lookupLimit, sensitiveLimit, signInLimit, signUpLimit } from '../lib/rateLimits.js';
import { checkCode, newRecoveryCodes, startSetup, twoFactorAvailable } from '../lib/twoFactor.js';
import { parse } from '../lib/parse.js';
import { PERMISSIONS } from '../lib/permissions.js';
import { accessState, isPlatformAdmin, signUp, signupInput, verifyEmail, workspaceAvailable, slugFrom, sendVerification } from '../services/platform.js';
import { mailConfigured } from '../lib/mailer.js';

const { tenants, users } = schema;
export const authRouter = Router();

// Rate limits (Integrata server kit): per network on sign-in, and wrong passwords / codes counted per account.
const failures = failureLimit({ windowMs: 15 * 60_000, max: 8 });
const TOO_MANY = 'Too many tries. Wait 15 minutes and try again.';

authRouter.post('/login', signInLimit, h(async (req, res) => {
  const b = parse(z.object({ workspace: z.string().trim().toLowerCase().min(1, 'Enter your workspace'), email: z.string().trim().toLowerCase().email('Enter your email'), password: z.string().min(1, 'Enter your password') }), req.body);
  const [t] = await db.select().from(tenants).where(eq(tenants.slug, b.workspace));
  const [u] = t ? await db.select().from(users).where(and(eq(users.tenantId, t.id), eq(users.email, b.email))) : [];
  const who = `${b.workspace}|${b.email}`;
  if (failures.blocked(who)) throw new HttpError(429, TOO_MANY, undefined, 'RATE_LIMITED');
  const ok = !!u?.passwordHash && u.status === 'ACTIVE' && (await bcrypt.compare(b.password, u.passwordHash));
  if (!t || !ok) { failures.fail(who); throw new HttpError(401, 'Workspace, email or password is not right'); }
  failures.clear(who);
  const access = accessState(t);
  if (!isPlatformAdmin(u.email) && (access.state === 'PENDING_APPROVAL' || access.state === 'SUSPENDED')) throw new HttpError(403, (access as any).message);
  if (u.mfaEnabled) {
    await createSession(res, t, u.id, { mfaPending: true });
    return res.json({ ok: true, mfaRequired: true });
  }
  await createSession(res, t, u.id);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
  res.json({ ok: true, mfaSetupRequired: !!t.settings.requireMfa && !u.clientIds.length });
}));

/** Second step of signing in: the authenticator app's code, or one of the recovery codes (used once). */
authRouter.post('/mfa/verify', signInLimit, h(async (req, res) => {
  const p = await loadPending(req);
  if (!p) throw new HttpError(400, 'Sign in again: the two-factor step has expired.');
  const who = `mfa|${p.u.id}`;
  if (failures.blocked(who)) throw new HttpError(429, TOO_MANY, undefined, 'RATE_LIMITED');
  const r = checkCode(p.u.mfaSecretEnc, String(req.body?.code ?? ''), p.u.mfaRecoveryHashes);
  if (!r.ok) { failures.fail(who); throw new HttpError(400, 'That code didn’t match. Check the time on your phone and try again.', { code: 'Not right' }); }
  failures.clear(who);
  const left = r.usedRecovery ? p.u.mfaRecoveryHashes.filter((x) => x !== r.usedRecovery) : p.u.mfaRecoveryHashes;
  await db.update(users).set({ lastLoginAt: new Date(), mfaRecoveryHashes: left }).where(eq(users.id, p.u.id));
  // A fresh session (new token) replaces the pending one.
  await db.delete(schema.sessions).where(eq(schema.sessions.id, p.s.id));
  await createSession(res, p.t, p.u.id);
  res.json({ ok: true, recoveryCodesLeft: r.usedRecovery ? left.length : undefined });
}));

// ---- My account: two-factor authentication ---------------------------------------------------------------------
authRouter.post('/mfa/setup', sensitiveLimit, h(async (req, res) => {
  const s = await loadStaff(req);
  if (!s) throw new HttpError(401, 'Please sign in');
  if (s.mfaEnabled) throw new HttpError(409, 'Two-factor authentication is already on');
  const x = await startSetup(s.user.email, s.tenant.slug);
  await db.update(users).set({ mfaSecretEnc: x.sealed }).where(eq(users.id, s.user.id));
  res.json({ qr: x.qr, secret: x.secret });
}));

authRouter.post('/mfa/enable', sensitiveLimit, h(async (req, res) => {
  const s = await loadStaff(req);
  if (!s) throw new HttpError(401, 'Please sign in');
  const [u] = await db.select().from(users).where(eq(users.id, s.user.id));
  if (!checkCode(u.mfaSecretEnc, String(req.body?.code ?? '')).ok) throw new HttpError(400, 'That code didn’t match. Check the time on your phone and try again.', { code: 'Not right' });
  const rc = newRecoveryCodes();
  await db.update(users).set({ mfaEnabled: true, mfaRecoveryHashes: rc.hashes }).where(eq(users.id, u.id));
  await db.insert(schema.auditLog).values({ tenantId: s.tenant.id, userId: u.id, action: 'mfa.enable', entity: 'user', entityId: u.id });
  res.json({ recoveryCodes: rc.codes });
}));

authRouter.post('/mfa/disable', sensitiveLimit, h(async (req, res) => {
  const s = await loadStaff(req);
  if (!s) throw new HttpError(401, 'Please sign in');
  if (s.tenant.settings.requireMfa && !s.user.clientIds.length) throw new HttpError(409, 'Your firm requires two-factor authentication, so it can’t be turned off');
  const b = parse(z.object({ password: z.string().min(1, 'Enter your password'), code: z.string().min(6, 'Enter the code') }), req.body);
  const [u] = await db.select().from(users).where(eq(users.id, s.user.id));
  if (!u.passwordHash || !(await bcrypt.compare(b.password, u.passwordHash)) || !checkCode(u.mfaSecretEnc, b.code).ok) throw new HttpError(400, 'Password or code is not right');
  await db.update(users).set({ mfaEnabled: false, mfaSecretEnc: null, mfaRecoveryHashes: [] }).where(eq(users.id, u.id));
  await db.insert(schema.auditLog).values({ tenantId: s.tenant.id, userId: u.id, action: 'mfa.disable', entity: 'user', entityId: u.id });
  res.json({ ok: true });
}));

authRouter.post('/logout', h(async (req, res) => {
  const s = await loadStaff(req);
  await destroySession(res, s?.sessionId);
  res.json({ ok: true });
}));

authRouter.get('/me', h(async (req, res) => {
  const s = await loadStaff(req);
  if (!s) throw new HttpError(401, 'Please sign in');
  res.json({
    mfa: { enabled: s.mfaEnabled, required: !!s.tenant.settings.requireMfa && !s.user.clientIds.length, setupRequired: s.mfaSetupRequired, available: twoFactorAvailable() },
    tenant: { id: s.tenant.id, name: s.tenant.name, slug: s.tenant.slug },
    user: s.user, roles: s.roles, permissions: [...s.permissions], permissionLabels: PERMISSIONS,
    access: s.access, plan: s.plan, platformAdmin: s.platformAdmin,
    emailVerified: !!(await db.select({ v: users.emailVerifiedAt }).from(users).where(eq(users.id, s.user.id)))[0]?.v,
  });
}));

// ---- Self sign-up (public) ------------------------------------------------------------------------------------

authRouter.get('/workspace-available', lookupLimit, h(async (req, res) => {
  const code = String(req.query.code ?? '');
  res.json({ ...(await workspaceAvailable(code)), suggestion: req.query.name ? slugFrom(String(req.query.name)) : undefined });
}));

authRouter.post('/signup', signUpLimit, h(async (req, res) => {
  const t = await signUp(parse(signupInput, req.body));
  if (t.status === 'TRIAL') {
    const [u] = await db.select().from(users).where(eq(users.tenantId, t.id));
    await createSession(res, t, u.id);
  }
  res.status(201).json({ status: t.status, workspace: t.slug, trialEndsAt: t.trialEndsAt, mailSent: mailConfigured() });
}));

authRouter.post('/verify-email', sensitiveLimit, h(async (req, res) => {
  await verifyEmail(String(req.body?.token ?? ''));
  res.json({ ok: true });
}));

authRouter.post('/resend-verification', sensitiveLimit, h(async (req, res) => {
  const s = await loadStaff(req);
  if (!s) throw new HttpError(401, 'Please sign in');
  try { await sendVerification(s.user.id, s.user.email, s.user.name, s.tenant); }
  catch (e: any) { logger.error({ err: e.message }, 'verification mail failed'); throw new HttpError(502, 'We couldn’t send the email right now.'); }
  res.json({ ok: true, mailSent: mailConfigured() });
}));
