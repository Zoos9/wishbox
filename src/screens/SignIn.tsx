import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { BirthdayPicker, Boxy, Icon } from '../components/ui';
import { isStandalone, signInWithPass } from '../pass';
import { StringLights } from '../components/Festive';
import { appTheme } from '../theme';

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

// Only say "don't match" when Wishbox actually checked the PIN. A phone that
// can't reach Wishbox (weak signal, a blocker, Wi-Fi that filters sites, a
// server hiccup) used to get the same message, which sent people hunting for
// a PIN that was right all along.
export function signInProblem(error: { message?: string; status?: number; code?: string; name?: string }): string {
  const status = error.status ?? 0;
  const msg = error.message ?? '';
  if (status === 429 || error.code === 'over_request_rate_limit' || /rate limit|too many/i.test(msg)) {
    return 'Too many tries. Wait a few minutes and try again.';
  }
  if (error.code === 'invalid_credentials' || status === 400) {
    return "That username and PIN don't match. Check the username is spelled the same as when you joined. Forgot your PIN? Ask whoever invited you to reset it.";
  }
  if (!navigator.onLine) return "Your phone looks offline. Connect to Wi-Fi or data, then tap Sign in again.";
  return "Wishbox couldn't connect just now, so your PIN wasn't checked. Wait a moment and tap Sign in again. If it keeps happening, try mobile data instead of Wi-Fi, or turn off any ad or content blocker.";
}

export function suggestUsername(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '').slice(0, 20);
}

function PinInput({ value, onChange, label, autoFocus, isNew, note, startShown = false }: {
  value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean; isNew?: boolean; note?: React.ReactNode; startShown?: boolean;
}) {
  const [show, setShow] = useState(startShown);
  return (
    <label className="field">
      <span className="label">{label}</span>
      <span className="pin-wrap">
        <input className="input code-input" type={show ? 'text' : 'password'} inputMode="numeric" pattern="[0-9]*" maxLength={6}
          autoComplete={isNew ? 'new-password' : 'current-password'} autoFocus={autoFocus} required
          value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button type="button" className="pin-eye" aria-label={show ? 'Hide PIN' : 'Show PIN'} aria-pressed={show}
          onClick={(e) => { e.preventDefault(); setShow(!show); }}>
          <Icon name={show ? 'eyeOff' : 'eye'} size={22} />
        </button>
      </span>
      {note}
    </label>
  );
}

export function SignIn({ inviteCode, kidCode }: { inviteCode: string | null; kidCode: string | null }) {
  const [invite, setInvite] = useState<{ family_name: string; inviter_name: string } | null>(null);
  const [kid, setKid] = useState<{ kid_name: string; family_name: string } | null>(null);
  const [mode, setMode] = useState<'join' | 'signin'>(inviteCode || kidCode ? 'join' : 'signin');
  // Freshly installed home-screen app: offer the one-tap hand-off from Safari.
  const [handoff, setHandoff] = useState(() => isStandalone() && !inviteCode && !kidCode && !localStorage.getItem(LAST_USER));
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffMsg, setHandoffMsg] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<string | null>(null);

  async function continueFromSafari() {
    setHandoffBusy(true);
    const r = await signInWithPass();
    setHandoffBusy(false);
    if (r.username) { localStorage.setItem(LAST_USER, r.username); setPrefill(r.username); }
    if (!r.ok) { setHandoffMsg(r.message ?? null); setHandoff(false); setMode('signin'); }
  }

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

  const xmas = appTheme() === 'christmas';
  return (
    <main className="screen no-nav">
      {/* Joining needs room for the form, so the welcome gets smaller. */}
      <div className={'welcome' + (xmas ? ' welcome-xmas' : '') + (!handoff && mode === 'join' ? ' welcome-compact' : '')}>
        {xmas && <StringLights />}
        <Boxy size={!handoff && mode === 'join' ? 72 : 120} mood="happy" bounce label="Boxy, the Wishbox mascot" outfit={xmas ? 'santa' : 'none'} />
        <span className="brand">wishbox</span>
        {(handoff || mode !== 'join') && <p>Wish big. Spoil nothing.</p>}
      </div>

      {handoff && (
        <div className="card list center" style={{ gap: 12 }}>
          <h2 style={{ fontSize: 24 }}>Welcome to the app!</h2>
          <p className="hint">Just put Wishbox on your home screen? Tap Continue, then tap <b>Paste</b> when your iPhone asks. That signs you in.</p>
          <button className="btn btn-primary btn-block btn-big" disabled={handoffBusy} onClick={continueFromSafari}>
            {handoffBusy ? 'Signing you in…' : 'Continue'}
          </button>
          <button type="button" className="link-btn" onClick={() => setHandoff(false)}>Sign in with my username and PIN instead</button>
        </div>
      )}
      {handoffMsg && <div className="error" role="alert">{handoffMsg}</div>}

      {!handoff && mode === 'join' && (invite || kid) && (
        <div className="card">
          <h2 style={{ fontSize: 22 }}>{kid ? `Hi ${kid.kid_name}!` : `You're invited to ${invite!.family_name}`}</h2>
          <p className="hint" style={{ marginTop: 6 }}>
            {kid
              ? `This makes your wish list in ${kid.family_name} all yours. Pick a username and a PIN.`
              : `${invite!.inviter_name} invited you. Pick a username and a 6-digit PIN, and you're in. No email needed.`}
          </p>
        </div>
      )}

      {!handoff && (mode === 'join'
        ? <JoinForm inviteCode={inviteCode} kidCode={kidCode} kidName={kid?.kid_name} />
        : <SignInForm key={prefill ?? ''} prefill={prefill} />)}

      {!handoff && (
        <button type="button" className="link-btn" onClick={() => setMode(mode === 'join' ? 'signin' : 'join')}>
          {mode === 'join' ? 'Already have a username? Sign in' : inviteCode || kidCode ? 'New here? Make your login' : 'Starting a new family? Make a login'}
        </button>
      )}
    </main>
  );
}

function SignInForm({ prefill }: { prefill?: string | null }) {
  const [username, setUsername] = useState(() => prefill || localStorage.getItem(LAST_USER) || '');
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
      setErr(signInProblem(error));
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
          value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. grandmajo" />
      </label>
      <PinInput label="6-digit PIN" value={pin} onChange={setPin} autoFocus={!!username} />
      {err && <div className="error" role="alert">{err}</div>}
      <button className="btn btn-primary btn-block" disabled={busy || !username.trim() || pin.length !== 6}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <p className="hint center">You stay signed in on this phone.</p>
      <p className="hint center">Forgot your username? Ask whoever invited you. They can look it up under Me &amp; family.</p>
    </form>
  );
}

function JoinForm({ inviteCode, kidCode, kidName }: { inviteCode: string | null; kidCode: string | null; kidName?: string }) {
  const [name, setName] = useState(kidName ?? '');
  const [username, setUsername] = useState('');
  const [touchedUser, setTouchedUser] = useState(false);
  const [pin, setPin] = useState('');
  const [birthday, setBirthday] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (kidName && !name) setName(kidName); }, [kidName]);
  useEffect(() => { if (!touchedUser) setUsername(suggestUsername(name)); }, [name, touchedUser]);

  const missing = [
    !name.trim() && 'your name',
    username.length < 3 && 'a username (3 or more letters)',
    pin.length !== 6 && 'a 6-digit PIN',
  ].filter(Boolean) as string[];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (missing.length) { setErr('Almost there! Still need ' + missing.join(', ') + '.'); return; }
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
    if (signErr) { setErr(signInProblem(signErr)); return; }
    localStorage.setItem(LAST_USER, username.trim().toLowerCase());
    if (inviteCode) setPendingInvite(null);
    // Birthday is optional; a kid's lives on the kid profile their parent made.
    if (birthday && !kidCode) {
      const { data: u } = await supabase.auth.getUser();
      if (u.user) await supabase.from('profiles').update({ birthday }).eq('id', u.user.id);
    }
  }

  return (
    <form onSubmit={submit} className="list">
      <label className="field">
        <span className="label">Your name</span>
        <input className="input" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Grandma Jo" autoComplete="name" />
      </label>
      <label className="field">
        <span className="label">Pick a username</span>
        <input className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required
          minLength={3} maxLength={20} value={username}
          onChange={(e) => { setTouchedUser(true); setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '')); }} placeholder="e.g. grandmajo" />
        <span className="hint">You'll type this to sign in on a new phone.</span>
      </label>
      <PinInput label="Make a 6-digit PIN" value={pin} onChange={setPin} isNew startShown
        note={<span className="hint">Shown so you can check it. Tap the eye to hide it.</span>} />
      {!kidCode && (
        <div className="field">
          <span className="label">Your birthday <small className="muted">(optional)</small></span>
          <BirthdayPicker value={birthday} onChange={setBirthday} />
          <span className="hint">So family knows when to start shopping.</span>
        </div>
      )}
      {err && <div className="error" role="alert">{err}</div>}
      <button className="btn btn-primary btn-block" disabled={busy}>
        {busy ? 'Setting up…' : inviteCode ? 'Join the family' : kidCode ? 'Make my list mine' : 'Create my login'}
      </button>
      <p className="hint center">Write your username and PIN down somewhere safe. Forgot it? Whoever invited you can reset your PIN.</p>
    </form>
  );
}
