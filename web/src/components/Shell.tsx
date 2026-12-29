/** The signed-in frame: VendorGate's AppFrame (same sidebar, top bar and groups) with this product's menu. */
import { useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { HelpAssistant, useHelpIndex } from './HelpAssistant';
import { api } from '../lib/api';
import { AppFrame, type FrameEntry, type FrameGroup, type FrameLink } from '@integrata/ui';
import { NavIcon } from '@integrata/ui';
import { PoweredBy, PRODUCT } from './Brand';
import { useSession } from '../lib/session';

type L = FrameLink & { show: boolean };

export function Shell() {
  const { me, can, signOut } = useSession();
  const nav = useNavigate();
  const loc = useLocation();
  const [help, setHelp] = useState(false);
  if (!me) return null;
  const keep = (items: L[]) => items.filter((i) => i.show).map(({ show: _s, ...l }) => l);
  const group = (key: string, label: string, icon: string, items: L[]): FrameGroup | null => { const k = keep(items); return k.length ? { key, label, icon, items: k } : null; };
  const entries = [
    ...keep([
      { to: '/dashboard', label: 'Dashboard', icon: 'dashboard', show: can('clients.view') },
      { to: '/calendar', label: 'Compliance calendar', icon: 'calendar', show: can('clients.view') },
      { to: '/meetings', label: 'Meetings', icon: 'meeting', show: can('clients.view') },
      { to: '/extension', label: 'MCA form filler', icon: 'upload', show: can('compliance.work') && !me?.user.clientIds.length },
      { to: '/team', label: 'Team', icon: 'users', show: can('team.view') && !me?.user.clientIds.length },
      { to: '/regulatory', label: 'Regulatory updates', icon: 'rules', show: can('clients.view') && !me?.user.clientIds.length },
      { to: '/billing', label: 'Billing', icon: 'billing', show: can('billing.view') && !me?.user.clientIds.length },
    ]),
    group('clients', 'Clients', 'clients', [
      { to: '/clients', label: 'All clients', icon: 'clients', end: true, show: can('clients.view') },
      { to: '/clients/import', label: 'Import from Excel', icon: 'upload', show: can('clients.manage') },
    ]),
    me.platformAdmin ? group('platform', 'Integrata platform', 'shield', [
      { to: '/platform', label: 'Firms & sign-up', icon: 'shield', end: true, show: true },
      { to: '/platform/subscriptions', label: 'Plans & payments', icon: 'billing', show: true },
      { to: '/platform/rules', label: 'Built-in rules', icon: 'rules', show: true },
      { to: '/platform/watch', label: 'MCA Watch', icon: 'search', show: true },
      { to: '/platform/updates', label: 'Regulatory updates', icon: 'mail', show: true },
    ]) : null,
    group('admin', 'Administration', 'config', [
      { to: '/admin/settings', label: 'Settings', icon: 'config', show: can('tenant.settings') },
      { to: '/admin/subscription', label: 'Plan & payment', icon: 'billing', show: can('tenant.settings') && !me?.user.clientIds.length },
      { to: '/admin/rules', label: 'Compliance rules', icon: 'rules', show: can('clients.view') },
      { to: '/admin/users', label: 'Users', icon: 'users', show: can('users.manage') },
      { to: '/admin/integrations', label: 'Integrations', icon: 'integrations', show: can('integrations.manage') },
      { to: '/admin/audit', label: 'Audit log', icon: 'audit', show: can('audit.view') },
    ]),
    ...keep([{ to: '/help', label: 'Help', icon: 'help', show: true }]),
  ].filter(Boolean) as FrameEntry[];
  const initials = me.user.name.split(' ').map((s) => s[0]).join('').slice(0, 2).toUpperCase();
  return (
    <AppFrame
      prefsKey="cd.nav"
      product={PRODUCT}
      workspace={me.tenant.name}
      entries={entries}
      navLabel="Navigation"
      menuLabels={{ open: 'Open menu', close: 'Close menu', collapse: 'Collapse sidebar', expand: 'Expand sidebar' }}
      actions={<><button className="af-hbtn" onClick={() => setHelp((v) => !v)} title="Help — ask a question" aria-label="Help" aria-expanded={help}><NavIcon name="help" size={18} /></button><button className="af-hbtn" onClick={async () => { await signOut(); nav('/login'); }} title="Sign out" aria-label="Sign out"><NavIcon name="logout" size={18} /></button></>}
      user={{ initials, name: me.user.name, role: me.roles.map((r) => r.name).join(', ') || 'No role', to: '/account', title: 'My account' }}
      sideFoot={<PoweredBy />}
    >
      <AccessBar />
      {me.mfa.setupRequired && loc.pathname !== '/account' ? <Navigate to="/account" replace /> : <Outlet />}
      {help && <HelpDrawer onClose={() => setHelp(false)} />}
    </AppFrame>
  );
}

/** The "?" drawer: the assistant, knowing which page the user is on, and a link to that page's manual section. */
function HelpDrawer({ onClose }: { onClose: () => void }) {
  const { pathname } = useLocation();
  const idx = useHelpIndex(pathname);
  const here = idx?.pageSection && idx.sections.find((s) => s.id === idx.pageSection);
  return (
    <aside className="help-drawer" role="dialog" aria-label="Help">
      <div className="help-drawer-head">
        <b>Ask Statutra</b>
        <button className="af-hbtn" onClick={onClose} aria-label="Close help">✕</button>
      </div>
      <div className="help-drawer-links small">
        {here && <Link to={`/help/${here.id}?from=${encodeURIComponent(pathname)}`} onClick={onClose}>Help for this page: {here.title.replace(/^\d+\.\s*/, '')}</Link>}
        <Link to={`/help?from=${encodeURIComponent(pathname)}`} onClick={onClose}>Open the user manual</Link>
      </div>
      <HelpAssistant key={pathname} page={pathname} index={idx} onOpenSection={onClose} />
    </aside>
  );
}

/** Trial days left / read-only notice and the "confirm your email" reminder (VendorGate's trial-bar styles). */
function AccessBar() {
  const { me } = useSession();
  const [resent, setResent] = useState<string | boolean>(false);
  if (!me) return null;
  const a = me.access;
  return (
    <>
      {a.state === 'TRIAL' && <div className={`trial-bar ${a.daysLeft > 7 ? 'quiet' : ''}`} role="status">Free trial · {a.daysLeft} day{a.daysLeft === 1 ? '' : 's'} left{a.clientLimit ? ` · up to ${a.clientLimit} client companies` : ''} · <Link to="/admin/subscription">Subscribe</Link></div>}
      {!a.ok && <div className="trial-bar ended" role="status">{a.message}{(a.state === 'TRIAL_ENDED' || a.state === 'PAYMENT_DUE') && <> <Link to="/admin/subscription">Renew now</Link></>}</div>}
      {!me.emailVerified && <div className="trial-bar quiet" role="status">Please confirm your email ({me.user.email}) using the link we sent. {resent === true ? 'Sent again ✓' : <><a href="#" onClick={async (e) => { e.preventDefault(); try { await api('/auth/resend-verification', { method: 'POST' }); setResent(true); } catch { setResent('We couldn’t send the email right now. Please try again later.'); } }}>Resend link</a>{typeof resent === 'string' && <span className="overdue"> {resent}</span>}</>}</div>}
    </>
  );
}
