import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Boxy } from '../components/ui';

const PENDING_INVITE = 'wishbox-pending-invite';
const LAST_USER = 'wishbox-username';

export function pendingInvite(): string | null {
  return localStorage.getItem(PENDING_INVITE);
}
export function setPendingInvite(code: string | null) {
  if (code) localStorage.setItem(PENDING_INVITE, code);
  else localStorage.removeItem(PENDING_INVITE);
}

export const loginEmail = (username: string) => `${username.trim().toLowerCase()}@users.wishbox.invalid`;

export function suggestUsername(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '').slice(0, 20);
}

function PinInput({ value, onChange, label, autoFocus }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input code-input" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={6}
        autoComplete="current-password" autoFocus={autoFocus} required
        value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} />
    </label>
  );
}

export function SignIn({ inviteCode, kidCode }: { inviteCode: string | null; kidCode: string | null }) {
  const [invite, setInvite] = useState<{ family_name: string; inviter_name: string } | null>(null);
  const [kid, setKid] = useState<{ kid_name: string; family_name: string } | null>(null);
  const [mode, setMode] = useState<'join' | 'signin'>(inviteCode || kidCode ? 'join' : 'signin');

  useEffect(() => {
    if (inviteCode) {
      supabase.rpc('invite_preview', { p_code: inviteCode }).then(({ data }) => {
        const row = Array.isArray(data) ? data[0] : null;
        if (row) setInvite(row);
      });
    }
    if (kidCode) {
      supabase.rpc('kid_link_preview', { p_code: kidCode }).then(({ data }) => {
        const row = Array.isArray(data) ? data[0] : null;
        if (row) setKid(row);
      });
    }
  }, [inviteCode, kidCode]);

  return (
    <main className="screen no-nav">
      <div className="welcome">
        <Boxy size={120} mood="happy" bounce label="Boxy, the Wishbox mascot" />
        <span className="brand">wishbox</span>
        <p>Wish big. Spoil nothing.</p>
      </div>

      {mode === 'join' && (invite || kid) && (
        <div className="card">
          <h2 style={{ fontSize: 22 }}>{kid ? `Hi ${kid.kid_name}!` : `You're invited to ${invite!.family_name}`}</h2>
          <p className="hint" style={{ marginTop: 6 }}>
            {kid
              ? `This makes your wish list in ${kid.family_name} all yours. Pick a username and a PIN.`
              : `${invite!.inviter_name} invited you. Pick a username and a 6-digit PIN, and you're in. No email needed.`}
          </p>
        </div>
      )}

      {mode === 'join'
        ? <JoinForm inviteCode={inviteCode} kidCode={kidCode} kidName={kid?.kid_name} />
        : <SignInForm />}

      <button type="button" className="link-btn" onClick={() => setMode(mode === 'join' ? 'signin' : 'join')}>
        {mode === 'join' ? 'Already have a username? Sign in' : inviteCode || kidCode ? 'New here? Make your login' : 'Starting a new family? Make a login'}
      </button>
    </main>
  );
}

function SignInForm() {
  const [username, setUsername] = useState(() => localStorage.getItem(LAST_USER) || '');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password: pin });
    setBusy(false);
    if (error) {
      setErr(/rate|many/i.test(error.message)
        ? 'Too many tries. Wait a few minutes and try again.'
        : "That username and PIN don't match. Forgot your PIN? Ask whoever invited you to reset it.");
      setPin('');
      return;
    }
    localStorage.setItem(LAST_USER, username.trim().toLowerCase());
  }

  return (
    <form onSubmit={submit} className="list">
      <label className="field">
        <span className="label">Username</span>
        <input className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required
          value={username} onChange={(e) => setUsername(e.target.value)} placeholder="grandmajo" />
      </label>
      <PinInput label="6-digit PIN" value={pin} onChange={setPin} />
      {err && <div className="error" role="alert">{err}</div>}
      <button className="btn btn-primary btn-block" disabled={busy || !username.trim() || pin.length !== 6}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <p className="hint center">You stay signed in on this phone.</p>
    </form>
  );
}

function JoinForm({ inviteCode, kidCode, kidName }: { inviteCode: string | null; kidCode: string | null; kidName?: string }) {
  const [name, setName] = useState(kidName ?? '');
  const [username, setUsername] = useState('');
  const [touchedUser, setTouchedUser] = useState(false);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (kidName && !name) setName(kidName); }, [kidName]);
  useEffect(() => { if (!touchedUser) setUsername(suggestUsername(name)); }, [name, touchedUser]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (pin !== pin2) { setErr("The two PINs don't match."); return; }
    if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321') { setErr('Pick a PIN that is a bit harder to guess.'); return; }
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('account', {
      body: { action: 'signup', username: username.trim().toLowerCase(), pin, displayName: name.trim(), inviteCode, kidCode },
    });
    if (error || data?.error) {
      let msg = data?.error as string | undefined;
      if (!msg && error && 'context' in error) {
        try { msg = (await (error as { context: Response }).context.json()).error; } catch { /* ignore */ }
      }
      setErr(msg || 'Something went wrong. Try again.');
      setBusy(false);
      return;
    }
    const { error: signErr } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password: pin });
    setBusy(false);
    if (signErr) { setErr(signErr.message); return; }
    localStorage.setItem(LAST_USER, username.trim().toLowerCase());
    if (inviteCode) setPendingInvite(null);
  }

  return (
    <form onSubmit={submit} className="list">
      <label className="field">
        <span className="label">Your name</span>
        <input className="input" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Grandma Jo" />
      </label>
      <label className="field">
        <span className="label">Pick a username</span>
        <input className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required
          minLength={3} maxLength={20} value={username}
          onChange={(e) => { setTouchedUser(true); setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '')); }} placeholder="grandmajo" />
        <span className="hint">You'll type this to sign in on a new phone.</span>
      </label>
      <PinInput label="Make a 6-digit PIN" value={pin} onChange={setPin} />
      <PinInput label="Type the PIN again" value={pin2} onChange={setPin2} />
      {err && <div className="error" role="alert">{err}</div>}
      <button className="btn btn-primary btn-block" disabled={busy || !name.trim() || username.length < 3 || pin.length !== 6 || pin2.length !== 6}>
        {busy ? 'Setting up…' : inviteCode ? 'Join the family' : kidCode ? 'Make my list mine' : 'Create my login'}
      </button>
      <p className="hint center">Write your username and PIN down somewhere safe. Forgot it? Whoever invited you can reset your PIN.</p>
    </form>
  );
}
