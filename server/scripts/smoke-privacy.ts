/**
 * Personal data (DPDP): export a user and a director, erase a user who has left. Needs the API running and a fresh seed.
 * Run: npx tsx scripts/smoke-privacy.ts
 */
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
const login = async (email: string) => { const a = new Agent(); await a.call('/auth/login', { body: { workspace: 'demo', email, password: 'Demo@12345' } }); return a; };
const admin = await login('admin@demo.in');
const exec = await login('karthik@demo.in');
const karthik = (await admin.call('/admin/users')).find((u: any) => u.email === 'karthik@demo.in');

const x = await admin.call(`/admin/users/${karthik.id}/personal-data`);
ok(x.profile.email === 'karthik@demo.in' && !('passwordHash' in x.profile) && Array.isArray(x.timeLogged) && x.timeLogged.length > 0, 'a user’s data as one file, without secrets');
await exec.call(`/admin/users/${karthik.id}/personal-data`, { expect: 403 });
ok(true, 'only user admins can download it');

const kav = (await admin.call('/clients?q=Kaveri'))[0];
const d = await admin.call(`/clients/${kav.id}`);
const dir = d.people[0];
const p = await admin.call(`/clients/people/${dir.id}/personal-data`);
ok(p.asDirectorOrKmp.some((r: any) => r.id === dir.id) && /Companies Act/.test(p.law), 'a director’s records as a file (registers kept)');

await admin.call(`/admin/users/${karthik.id}/erase`, { method: 'POST', expect: 409 });
ok(true, 'an active user can’t be erased');
await admin.call(`/admin/users/${karthik.id}`, { method: 'PATCH', body: { name: karthik.name, email: karthik.email, status: 'DISABLED', remindersOff: false, clientIds: [], roleIds: karthik.roleIds } });
await admin.call(`/admin/users/${karthik.id}/erase`, { method: 'POST' });
const after = (await admin.call('/admin/users')).find((u: any) => u.id === karthik.id);
ok(after.name === 'Former user' && !after.email.includes('karthik') && after.mobile === null, 'erased: name, email and mobile gone');
await exec.call('/auth/me', { expect: 401 });
ok(true, 'and signed out');
const me = (await admin.call('/auth/me')).user;
await admin.call(`/admin/users/${me.id}/erase`, { method: 'POST', expect: 400 });
ok(true, 'you can’t erase yourself');
console.log('\nPrivacy smoke passed');
