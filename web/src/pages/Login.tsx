import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, lastWorkspace } from '../lib/api';
import { useSession } from '../lib/session';
import { Alert } from '../components/ui';
import { OtpInput } from '@integrata/ui';
import { PoweredBy, PRODUCT } from '../components/Brand';

export function Login() {
  const [workspace, setWorkspace] = useState(lastWorkspace.get());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const { refresh } = useSession();
  const nav = useNavigate();
  const [qs] = useSearchParams();
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(undefined);
    try {
      if (step === 'password') {
        const r = await api<{ mfaRequired?: boolean; mfaSetupRequired?: boolean }>('/auth/login', { body: { workspace, email, password } });
        lastWorkspace.set(workspace);
        if (r.mfaRequired) { setStep('code'); return; }
        await refresh();
        nav(r.mfaSetupRequired ? '/account' : qs.get('next') || '/dashboard');
      } else {
        await api('/auth/mfa/verify', { body: { code } });
        await refresh();
        nav(qs.get('next') || '/dashboard');
      }
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <div className="center-page login-bg">
      <div className="card login-card split">
        <div className="login-side">
          <span className="vg-wordmark light" style={{ fontSize: 28 }}>{PRODUCT}</span>
          <h2>Never miss an MCA due date.</h2>
          <p>Every client’s compliance calendar worked out from its own facts — meetings, annual filings, director KYC and event-based forms — in one place.</p>
          <PoweredBy light />
        </div>
        <form className="login-main stack" onSubmit={submit}>
          <h2 style={{ margin: 0 }}>{step === 'code' ? 'Two-factor authentication' : 'Sign in'}</h2>
          {error && <Alert kind="error">{error}</Alert>}
          {step === 'code' ? <>
            <p className="muted small" style={{ margin: 0 }}>{useRecovery ? 'Enter one of your recovery codes. Each works once.' : 'Enter the 6-digit code from your authenticator app.'}</p>
            {useRecovery
              ? <div className="field"><label htmlFor="rc">Recovery code</label><input id="rc" className="mono" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" autoFocus required /></div>
              : <OtpInput value={code} onChange={setCode} autoFocus />}
            <button className="btn btn-primary btn-block" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Continue'}</button>
            <p className="small muted center" style={{ margin: 0 }}>
              <button type="button" className="link-btn" onClick={() => { setUseRecovery(!useRecovery); setCode(''); }}>{useRecovery ? 'Use the app code instead' : 'Lost your phone? Use a recovery code'}</button>
              {' · '}<button type="button" className="link-btn" onClick={() => { setStep('password'); setCode(''); setError(undefined); }}>Start again</button>
            </p>
          </> : <>
          <div className="field"><label htmlFor="ws">Workspace</label><input id="ws" value={workspace} onChange={(e) => setWorkspace(e.target.value)} autoComplete="organization" required /></div>
          <div className="field"><label htmlFor="em">Email</label><input id="em" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></div>
          <div className="field"><label htmlFor="pw">Password</label><input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></div>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p className="small muted center" style={{ margin: 0 }}>New to ComplyDesk? <Link to="/signup">Start a free trial for your firm</Link></p>
          </>}
        </form>
      </div>
    </div>
  );
}
