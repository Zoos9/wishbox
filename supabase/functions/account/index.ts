// Accounts without email. Actions:
//   signup:    { action, username, pin, displayName, inviteCode?, kidCode? }
//              Creates the login and joins the family from the invite link.
//   reset_pin: { action, userId, pin }  (caller must be a family admin who
//              shares a family with that person)
//   make_pass: { action }  (signed in) -> { code, username }: a one-time
//              sign-in pass, valid 30 minutes, for the iPhone home-screen app
//   use_pass:  { action, code } -> { token_hash, username }: trade the pass
//              for a magic-link token the app verifies with verifyOtp
// Deployed with --no-verify-jwt because signup happens before sign-in;
// reset_pin checks the caller's token itself.

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

const loginEmail = (username: string) => `${username}@users.wishbox.invalid`;
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,19}$/;
const PIN = /^\d{6}$/;
async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const COLORS = ['#FFC94A', '#FFB3A8', '#D5F5EA', '#EDE8FF', '#FFF1C9', '#BDE3FF', '#FFD6EC', '#E3F5B8'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }

  if (body.action === 'signup') {
    const username = String(body.username ?? '').trim().toLowerCase();
    const pin = String(body.pin ?? '');
    const displayName = String(body.displayName ?? '').trim().slice(0, 40);
    const inviteCode = body.inviteCode ? String(body.inviteCode) : null;
    const kidCode = body.kidCode ? String(body.kidCode) : null;
    if (!USERNAME.test(username)) return json({ error: 'Usernames are 3 to 20 letters or numbers, like "grandmajo".' }, 400);
    if (!PIN.test(pin)) return json({ error: 'The PIN needs to be 6 numbers.' }, 400);
    if (!displayName && !kidCode) return json({ error: 'Tell us your name.' }, 400);

    // Check the invite first, so a bad link doesn't leave a stray account.
    let familyId: string | null = null;
    if (inviteCode) {
      const { data } = await admin.from('family_invites').select('family_id').eq('code', inviteCode).maybeSingle();
      if (!data) return json({ error: 'That invite link is not valid any more. Ask for a new one.' }, 400);
      familyId = data.family_id;
    }
    if (kidCode) {
      const { data } = await admin.from('kid_link_codes').select('kid_id').eq('code', kidCode).maybeSingle();
      if (!data) return json({ error: 'That link is not valid any more. Ask a parent for a new one.' }, 400);
    }

    const { data: taken } = await admin.from('profiles').select('id').eq('username', username).maybeSingle();
    if (taken) return json({ error: 'That username is taken. Try adding a number or your last name.' }, 409);

    const { data: created, error } = await admin.auth.admin.createUser({
      email: loginEmail(username),
      password: pin,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    });
    if (error || !created.user) {
      const msg = error?.message ?? 'Could not create the account';
      return json({ error: /already/i.test(msg) ? 'That username is taken.' : msg }, 400);
    }
    const uid = created.user.id;
    await admin.from('profiles').update({
      username,
      display_name: displayName,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    }).eq('id', uid);
    if (familyId) {
      await admin.from('family_members').upsert({ family_id: familyId, user_id: uid, role: 'member' }, { onConflict: 'family_id,user_id', ignoreDuplicates: true });
    }
    // Kid links are claimed by the app right after sign-in (claim_kid_link),
    // which runs as the kid and checks everything again.
    return json({ ok: true, email: loginEmail(username) });
  }

  if (body.action === 'reset_pin') {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: who } = await admin.auth.getUser(token);
    const caller = who?.user?.id;
    if (!caller) return json({ error: 'Sign in first' }, 401);
    const target = String(body.userId ?? '');
    const pin = String(body.pin ?? '');
    if (!PIN.test(pin)) return json({ error: 'The PIN needs to be 6 numbers.' }, 400);

    // Caller must be admin of a family the target is in.
    const { data: adminOf } = await admin.from('family_members').select('family_id').eq('user_id', caller).eq('role', 'admin');
    const fams = (adminOf ?? []).map((r) => r.family_id);
    if (!fams.length) return json({ error: 'Only family admins can reset PINs.' }, 403);
    const { data: shared } = await admin.from('family_members').select('family_id').eq('user_id', target).in('family_id', fams);
    if (!shared?.length) return json({ error: 'That person is not in your family.' }, 403);

    const { error } = await admin.auth.admin.updateUserById(target, { password: pin });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  }

  if (body.action === 'make_pass') {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: who } = await admin.auth.getUser(token);
    const caller = who?.user?.id;
    if (!caller) return json({ error: 'Sign in first' }, 401);
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const code = [...bytes].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
    // Old passes for this person stop working.
    await admin.from('signin_passes').delete().eq('user_id', caller);
    const { error } = await admin.from('signin_passes').insert({
      code_hash: await sha256(code), user_id: caller, expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    });
    if (error) return json({ error: error.message }, 400);
    const { data: prof } = await admin.from('profiles').select('username').eq('id', caller).maybeSingle();
    return json({ code, username: prof?.username ?? null });
  }

  if (body.action === 'use_pass') {
    const code = String(body.code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{16}$/.test(code)) return json({ error: 'That sign-in pass is not valid.' }, 400);
    // Delete-and-return makes it one-time even if two taps race.
    const { data: rows } = await admin.from('signin_passes').delete()
      .eq('code_hash', await sha256(code)).gt('expires_at', new Date().toISOString()).select('user_id');
    const uid = rows?.[0]?.user_id;
    if (!uid) return json({ error: 'That sign-in pass has expired. Sign in with your username and PIN.' }, 400);
    const { data: u } = await admin.auth.admin.getUserById(uid);
    const email = u?.user?.email;
    if (!email) return json({ error: 'Account not found' }, 400);
    const { data: link, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    if (error || !link?.properties?.hashed_token) return json({ error: error?.message ?? 'Could not sign in' }, 400);
    const { data: prof } = await admin.from('profiles').select('username').eq('id', uid).maybeSingle();
    return json({ token_hash: link.properties.hashed_token, username: prof?.username ?? null });
  }

  return json({ error: 'Unknown action' }, 400);
});
