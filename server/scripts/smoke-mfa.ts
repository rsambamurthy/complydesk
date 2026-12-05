/**
 * Two-factor authentication and sign-in rate limits end to end. Needs the API running and a fresh seed.
 * Run: npx tsx scripts/smoke-mfa.ts
 */
import { generateSync } from 'otplib';
const BASE = process.env.BASE ?? 'http://localhost:4000/api';
class Agent {
  cookie = '';
  async call(path: string, opts: { method?: string; body?: any; expect?: number } = {}) {
    const r = await fetch(BASE + path, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'fetch', cookie: this.cookie, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const set = r.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0];
    const data: any = await r.json().catch(() => ({}));
    if (opts.expect ? r.status !== opts.expect : !r.ok) throw new Error(`${opts.method ?? 'GET'} ${path} → ${r.status} ${JSON.stringify(data)}`);
    return data;
  }
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error('FAILED: ' + m); console.log('✓', m); };
const creds = (email: string) => ({ workspace: 'demo', email, password: 'Demo@12345' });
const code = (secret: string) => generateSync({ secret });

const exec = new Agent();
let r = await exec.call('/auth/login', { body: creds('karthik@demo.in') });
ok(!r.mfaRequired, 'signs in with a password while two-factor is off');
const setup = await exec.call('/auth/mfa/setup', { method: 'POST' });
ok(setup.qr.startsWith('data:image/png') && setup.secret.length >= 16, 'set-up gives a QR code and a key');
await exec.call('/auth/mfa/enable', { body: { code: '000000' }, expect: 400 });
const { recoveryCodes } = await exec.call('/auth/mfa/enable', { body: { code: code(setup.secret) } });
ok(recoveryCodes.length === 10 && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(recoveryCodes[0]), 'turned on with the first code; 10 recovery codes shown once');
ok((await exec.call('/auth/me')).mfa.enabled, 'My account shows it on');
await exec.call('/auth/logout', { method: 'POST' });

// Sign in again: password, then code
const b = new Agent();
r = await b.call('/auth/login', { body: creds('karthik@demo.in') });
ok(r.mfaRequired, 'password alone now asks for the code');
await b.call('/auth/me', { expect: 401 });
await b.call('/clients', { expect: 401 });
ok(true, 'nothing opens until the code is given');
await b.call('/auth/mfa/verify', { body: { code: '123456' }, expect: 400 });
await b.call('/auth/mfa/verify', { body: { code: code(setup.secret) } });
ok((await b.call('/auth/me')).user.email === 'karthik@demo.in', 'the app code finishes signing in');

// A recovery code works once
const c = new Agent();
await c.call('/auth/login', { body: creds('karthik@demo.in') });
r = await c.call('/auth/mfa/verify', { body: { code: recoveryCodes[0].toLowerCase() } });
ok(r.recoveryCodesLeft === 9, 'a recovery code signs in (9 left)');
const d = new Agent();
await d.call('/auth/login', { body: creds('karthik@demo.in') });
await d.call('/auth/mfa/verify', { body: { code: recoveryCodes[0] }, expect: 400 });
ok(true, 'the same recovery code doesn’t work twice');

// Turning off needs the password and a code; the admin can reset it
await b.call('/auth/mfa/disable', { body: { password: 'wrong', code: code(setup.secret) }, expect: 400 });
const admin = new Agent();
await admin.call('/auth/login', { body: creds('admin@demo.in') });
const karthik = (await admin.call('/admin/users')).find((u: any) => u.email === 'karthik@demo.in');
ok(karthik.mfaEnabled, 'Users shows two-factor on');
await admin.call(`/admin/users/${karthik.id}/reset-mfa`, { method: 'POST' });
await b.call('/auth/me', { expect: 401 });
ok(!(await admin.call('/admin/users')).find((u: any) => u.id === karthik.id).mfaEnabled, 'admin reset: turned off and signed out everywhere');

// The firm requires it: the admin turns it on for themselves first, then staff without it must set it up
await admin.call('/admin/settings', { method: 'PUT', body: { requireMfa: true }, expect: 409 });
const as = await admin.call('/auth/mfa/setup', { method: 'POST' });
await admin.call('/auth/mfa/enable', { body: { code: code(as.secret) } });
await admin.call('/admin/settings', { method: 'PUT', body: { requireMfa: true } });
ok(true, 'requiring it for everyone needs it on for yourself first');
const e = new Agent();
r = await e.call('/auth/login', { body: creds('karthik@demo.in') });
ok(r.mfaSetupRequired, 'sign-in says set-up is required');
const blocked = await e.call('/clients', { expect: 403 });
ok(blocked.code === 'MFA_SETUP_REQUIRED', 'work is blocked until it is on');
ok((await e.call('/auth/me')).mfa.setupRequired, 'My account still opens to set it up');
await admin.call('/admin/settings', { method: 'PUT', body: { requireMfa: false } });

// Wrong passwords are limited per account
const f = new Agent();
for (let i = 0; i < 8; i++) await f.call('/auth/login', { body: { ...creds('karthik@demo.in'), password: 'nope' }, expect: 401 });
const lim = await f.call('/auth/login', { body: creds('karthik@demo.in'), expect: 429 });
ok(lim.code === 'RATE_LIMITED', 'after 8 wrong passwords the account waits 15 minutes');
console.log('\nTwo-factor smoke passed');
