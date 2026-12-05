import { TwoStepCard, type TwoStepApi } from '@integrata/ui';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { Alert } from '../components/ui';

/** My account: who you are and two-factor authentication (the kit's card, VendorGate's flow). */
const twoStep: TwoStepApi = {
  setup: () => api<{ qr: string; secret: string }>('/auth/mfa/setup', { method: 'POST' }),
  enable: async (code) => (await api<{ recoveryCodes: string[] }>('/auth/mfa/enable', { body: { code } })).recoveryCodes,
  disable: async (input) => { await api('/auth/mfa/disable', { body: input }); },
};

export function Account() {
  const { me, refresh } = useSession();
  if (!me) return null;
  return (
    <div className="page narrow-page">
      <div className="page-head"><div><h1>My account</h1><p className="muted">{me.user.name} · {me.user.email} · {me.tenant.name}</p></div></div>
      {me.mfa.setupRequired && <Alert kind="warning">Your firm requires two-factor authentication. Turn it on below to carry on using ComplyDesk.</Alert>}
      {!me.mfa.available && <Alert kind="info">Two-factor authentication isn’t switched on for this server yet.</Alert>}
      {me.mfa.available && (
        <TwoStepCard enabled={me.mfa.enabled} required={me.mfa.required} autoStart={me.mfa.setupRequired} api={twoStep} onChange={refresh} />
      )}
    </div>
  );
}
