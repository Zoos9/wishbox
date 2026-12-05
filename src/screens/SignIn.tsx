import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Boxy } from '../components/ui';

const PENDING_INVITE = 'wishbox-pending-invite';

export function pendingInvite(): string | null {
  return localStorage.getItem(PENDING_INVITE);
}
export function setPendingInvite(code: string | null) {
  if (code) localStorage.setItem(PENDING_INVITE, code);
  else localStorage.removeItem(PENDING_INVITE);
}

export function SignIn({ inviteCode }: { inviteCode: string | null }) {
  const [email, setEmail] = useState(() => localStorage.getItem('wishbox-email') || '');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ family_name: string; inviter_name: string } | null>(null);

  useEffect(() => {
    if (!inviteCode) return;
    supabase.rpc('invite_preview', { p_code: inviteCode }).then(({ data }) => {
      const row = Array.isArray(data) ? data[0] : null;
      if (row) setInvite(row);
    });
  }, [inviteCode]);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    const clean = email.trim().toLowerCase();
    const { error } = await supabase.auth.signInWithOtp({ email: clean, options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) {
      setErr(error.message.includes('rate') ? 'Too many tries. Wait a minute and try again.' : error.message);
      return;
    }
    localStorage.setItem('wishbox-email', clean);
    setSent(true);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setErr("That code didn't work. Check the newest email, or send a new code.");
  }

  return (
    <main className="screen no-nav">
      <div className="welcome">
        <Boxy size={130} mood={sent ? 'wow' : 'happy'} bounce label="Boxy, the Wishbox mascot" />
        <span className="brand">wishbox</span>
        <p>Wish big. Spoil nothing.</p>
      </div>

      {invite && (
        <div className="card">
          <h2 style={{ fontSize: 22 }}>You're invited to {invite.family_name}</h2>
          <p className="hint" style={{ marginTop: 6 }}>
            {invite.inviter_name} sent you an invite link. Enter your email, type the code we send, and you're in.
          </p>
        </div>
      )}

      {!sent ? (
        <form onSubmit={sendCode} className="list">
          <label className="field">
            <span className="label">Your email</span>
            <input className="input" type="email" inputMode="email" autoComplete="email" required
              value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
          {err && <div className="error" role="alert">{err}</div>}
          <button className="btn btn-primary btn-block" disabled={busy || !email.includes('@')}>
            {busy ? 'Sending…' : 'Email me a code'}
          </button>
          <p className="hint center">No password. You stay signed in on this phone. New phone? Just enter your email again.</p>
        </form>
      ) : (
        <form onSubmit={verify} className="list">
          <p className="hint" style={{ fontWeight: 700 }}>We emailed a 6-digit code to <b>{email}</b>. Type it here:</p>
          <label className="field">
            <span className="sr-only">6-digit code</span>
            <input className="input code-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*"
              maxLength={10} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          {err && <div className="error" role="alert">{err}</div>}
          <button className="btn btn-primary btn-block" disabled={busy || code.length < 6}>
            {busy ? 'Checking…' : invite ? 'Join the family' : 'Sign in'}
          </button>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <button type="button" className="link-btn" onClick={() => { setSent(false); setCode(''); setErr(null); }}>Use another email</button>
            <button type="button" className="link-btn" onClick={(e) => sendCode(e as unknown as React.FormEvent)}>Send a new code</button>
          </div>
          <p className="hint center">Can't find it? Check spam or promotions for an email from Wishbox.</p>
        </form>
      )}
    </main>
  );
}
