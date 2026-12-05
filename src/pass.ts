import { supabase } from './supabase';

// iPhone home-screen apps keep their own storage, separate from Safari, so a
// new install starts signed out. To save people typing their login again,
// Safari copies a one-time sign-in pass (30 minutes) to the clipboard when
// they open the install steps, and the installed app reads it on one tap.

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isMobile = () => /android|iphone|ipad|ipod/i.test(navigator.userAgent) || isIOS();

const PASS_RE = /WBP-([A-Z0-9]{16})/;
const USER_RE = /pass for ([a-z0-9._-]{3,20})/;

async function makePassText(): Promise<string> {
  const { data, error } = await supabase.functions.invoke('account', { body: { action: 'make_pass' } });
  if (error || !data?.code) throw error ?? new Error('no pass');
  return `Wishbox sign-in pass for ${data.username ?? 'you'}: WBP-${data.code} (works once, for 30 minutes)`;
}

/** Call straight from a tap, so Safari allows the clipboard write. iPhone Safari only. */
export function copySigninPass(): void {
  if (!isIOS() || isStandalone()) return;
  try {
    // Safari keeps the tap's permission while this promise resolves.
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      const blob = makePassText().then((t) => new Blob([t], { type: 'text/plain' }));
      navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]).catch(() => {});
      return;
    }
    makePassText().then((t) => navigator.clipboard?.writeText(t)).catch(() => {});
  } catch { /* the app falls back to normal sign-in */ }
}

export interface PassResult { ok: boolean; username: string | null; message?: string }

/** Read the pass from the clipboard (iPhone shows its Paste bubble) and sign in with it. */
export async function signInWithPass(): Promise<PassResult> {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch {
    return { ok: false, username: null, message: "Your phone didn't let Wishbox paste. Sign in with your username and PIN below." };
  }
  const code = PASS_RE.exec(text)?.[1];
  const username = USER_RE.exec(text)?.[1] ?? null;
  if (!code) return { ok: false, username, message: "Boxy couldn't find a sign-in pass. Sign in with your username and PIN below." };
  const { data, error } = await supabase.functions.invoke('account', { body: { action: 'use_pass', code } });
  if (error || !data?.token_hash) {
    return { ok: false, username: data?.username ?? username, message: 'That sign-in pass has expired. Sign in with your username and PIN below.' };
  }
  const { error: vErr } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' });
  if (vErr) return { ok: false, username: data.username ?? username, message: 'Sign-in pass did not work. Use your username and PIN below.' };
  // Tidy up so the pass isn't left on the clipboard.
  navigator.clipboard.writeText('').catch(() => {});
  return { ok: true, username: data.username ?? username };
}
