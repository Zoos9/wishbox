import { useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, BirthdayPicker, ColorPick, Header, Icon, Nav, Sheet, useConfirm } from '../components/ui';
import { back, go } from '../lib';
import { copySigninPass } from '../pass';
import { getAppearance, setAppearance } from '../appearance';
import type { Appearance } from '../appearance';
import { EditListSheet } from './EditListSheet';
import type { Person } from '../types';

const BIG_TEXT = 'wishbox-big-text';
export function bigText(): boolean {
  try { return localStorage.getItem(BIG_TEXT) === '1'; } catch { return false; }
}
/** Bigger text for everyone who finds the app small: scales the whole page a little. */
export function setBigText(on: boolean) {
  try { if (on) localStorage.setItem(BIG_TEXT, '1'); else localStorage.removeItem(BIG_TEXT); } catch { /* private mode */ }
  document.documentElement.classList.toggle('big-text', on);
}

export function inviteUrl(code: string) {
  return `${window.location.origin}${import.meta.env.BASE_URL}#/join/${code}`;
}

export function Family() {
  const { data, me, session, reload, toast, switchFamily, people } = useStore();
  const [confirmEl, confirm] = useConfirm();
  const [memberFor, setMemberFor] = useState<{ id: string; name: string } | null>(null);
  const [editKid, setEditKid] = useState<Person | null>(null);
  const [name, setName] = useState(me?.display_name ?? '');
  const [color, setColor] = useState(me?.color ?? '#FFC94A');
  const [birthday, setBirthday] = useState(me?.birthday ?? '');
  const [busy, setBusy] = useState(false);
  const [pinFor, setPinFor] = useState<{ id: string; name: string } | null>(null);
  const [famName, setFamName] = useState(data?.family.name ?? '');
  const [big, setBig] = useState(bigText());
  const [look, setLook] = useState<Appearance>(getAppearance());
  if (!data || !me) return null;
  const uid = session!.user.id;
  const isAdmin = data.members.some((m) => m.user_id === uid && m.role === 'admin');
  const dirty = name !== me.display_name || color !== me.color || (birthday || null) !== me.birthday;
  const link = data.inviteCode ? inviteUrl(data.inviteCode) : null;

  async function saveProfile() {
    setBusy(true);
    try {
      must(await supabase.from('profiles').update({ display_name: name.trim(), color, birthday: birthday || null }).eq('id', uid));
      await reload();
      toast('Saved');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function shareInvite() {
    if (!link) return;
    const text = `Join ${data!.family.name} on Wishbox, our family wish list app:`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Wishbox', text, url: link }); return; } catch { /* cancelled */ }
    }
    await navigator.clipboard.writeText(link);
    toast('Invite link copied');
  }

  async function newLink() {
    if (!(await confirm({ title: 'Make a new invite link?', body: 'The old link stops working. People already in the family stay in.', yes: 'Make a new link' }))) return;
    const { error } = await supabase.rpc('rotate_invite', { p_family: data!.family.id });
    if (error) toast(error.message);
    else { await reload(); toast('New link ready'); }
  }

  async function removeMember(userId: string, who: string) {
    if (!(await confirm({ title: `Remove ${who} from ${data!.family.name}?`, body: `${who} won't see the family's lists any more.`, yes: `Remove ${who}`, danger: true }))) return;
    const { error } = await supabase.from('family_members').delete().eq('family_id', data!.family.id).eq('user_id', userId);
    if (error) toast(error.message);
    else { await reload(); toast(`${who} removed`); }
  }

  const kids = people.filter((p) => p.kind === 'k');

  return (
    <>
      <main className="screen">
        <Header title="Me & family" sub={data.family.name} onBack={() => back()} />
        {isAdmin && link && (
          <section className="card list">
            <h2 style={{ fontSize: 20 }}>Invite the family</h2>
            <p className="hint">Send this link to family. They open it, pick a username and a 6-digit PIN, and they're in. No email needed.</p>
            <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invite link" style={{ fontSize: 14 }} />
            <div className="row">
              <button className="btn btn-primary grow" onClick={shareInvite}><Icon name="share" /> Share link</button>
              <button className="btn btn-white" onClick={async () => { await navigator.clipboard.writeText(link); toast('Copied'); }} aria-label="Copy link"><Icon name="copy" /></button>
            </div>
            <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={newLink}>Make a new link (stops the old one)</button>
          </section>
        )}


        <section className="card list">
          <h2 style={{ fontSize: 20 }}>You</h2>
          <label className="field">
            <span className="label">Name</span>
            <input className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="field"><span className="label">Colour</span><ColorPick value={color} onChange={setColor} /></div>
          <div className="field">
            <span className="label">Birthday</span>
            <BirthdayPicker value={birthday ?? ''} onChange={setBirthday} />
          </div>
          <span className="hint">Your username: <b>{me.username ?? session!.user.email}</b> · <button type="button" className="link-btn inline" onClick={() => setPinFor({ id: uid, name: 'you' })}>Change my PIN</button></span>
          {dirty && <button className="btn btn-primary" disabled={busy || !name.trim()} onClick={saveProfile}>Save</button>}
        </section>

        {isAdmin && (
          <section className="card list">
            <h2 style={{ fontSize: 20 }}>Family name</h2>
            <div className="row">
              <input className="input grow" maxLength={60} value={famName} onChange={(e) => setFamName(e.target.value)} aria-label="Family name" />
              {famName.trim() && famName.trim() !== data.family.name && (
                <button className="btn btn-primary" disabled={busy} onClick={async () => {
                  setBusy(true);
                  const { error } = await supabase.from('families').update({ name: famName.trim() }).eq('id', data.family.id);
                  setBusy(false);
                  if (error) toast(error.message); else { await reload(); toast('Renamed'); }
                }}>Save</button>
              )}
            </div>
          </section>
        )}

        <section className="card">
          <div className="section-head" style={{ marginBottom: 6 }}><h2 style={{ fontSize: 20 }}>Grown-ups</h2><span>{data.members.length}</span></div>
          {data.members.map((m) => {
            const p = data.profiles[m.user_id];
            const nm = p?.display_name || 'New member';
            return (
              <div key={m.user_id} className="member-row">
                <Avatar name={nm} color={p?.color ?? '#EEE'} size={38} />
                <div className="grow"><b>{nm}{m.user_id === uid ? ' (you)' : ''}</b>{m.role === 'admin' && <div className="hint" style={{ fontSize: 14 }}>Can invite people</div>}</div>
                {isAdmin && m.user_id !== uid && (
                  <button className="btn btn-small btn-white" onClick={() => setMemberFor({ id: m.user_id, name: nm })}>Manage</button>
                )}
              </div>
            );
          })}
        </section>

        <section className="card">
          <div className="section-head" style={{ marginBottom: 6 }}><h2 style={{ fontSize: 20 }}>Kids</h2><span>{kids.length}</span></div>
          {kids.map((k) => (
            <div key={k.key} className="member-row">
              <a href={`#/k/${k.id}`} className="row grow" style={{ textDecoration: 'none', color: 'inherit', gap: 12 }}>
                <Avatar name={k.name} color={k.color} size={38} />
                <div className="grow"><b>{k.name}</b>{k.managed && <div className="hint" style={{ fontSize: 14 }}>You manage this list</div>}</div>
                {!k.managed && <Icon name="back" style={{ transform: 'rotate(180deg)' }} />}
              </a>
              {k.managed && <button type="button" className="btn btn-small btn-white" aria-label={`Edit ${k.name}'s list`} onClick={() => setEditKid(k)}>Edit</button>}
            </div>
          ))}
          <p className="hint" style={{ margin: '6px 0 10px' }}>Kids without a phone get a list that their parents run. Parents can see what's claimed so nobody doubles up.</p>
          <button className="btn btn-soft btn-block" onClick={() => go('kid/new')}><Icon name="plus" /> Add a kid</button>
        </section>

        {data.families.length > 1 && (
          <section className="card list">
            <h2 style={{ fontSize: 20 }}>Your families</h2>
            <div className="seg">
              {data.families.map((f) => (
                <button key={f.id} type="button" aria-pressed={f.id === data.family.id} onClick={() => { switchFamily(f.id); go(''); }}>{f.name}</button>
              ))}
            </div>
          </section>
        )}

        <button type="button" className="option" onClick={() => go('thanks')}>
          <span className="option-icon"><Icon name="mail" /></span>
          <span className="grow"><b>Thank-you list</b><small>Presents you were given, and who to thank</small></span>
          <Icon name="back" size={18} style={{ transform: 'rotate(180deg)', opacity: 0.5 }} />
        </button>
        <button type="button" className="option" role="switch" aria-checked={big} onClick={() => { setBig(!big); setBigText(!big); }}>
          <span className="option-icon"><Icon name="text" /></span>
          <span className="grow"><b>Bigger text</b><small>Makes everything in Wishbox a bit larger</small></span>
          <span className={'switch' + (big ? ' on' : '')} aria-hidden="true"><i /></span>
        </button>
        <div className="option look">
          <span className="option-icon"><Icon name="moon" /></span>
          <span className="grow">
            <b id="look-label">Light or dark</b>
            <small>{look === 'auto' ? 'Follows your phone\'s dark mode' : look === 'dark' ? 'Always dark on this phone' : 'Always light on this phone'}</small>
            <span className="seg look-seg" role="radiogroup" aria-labelledby="look-label">
              {([['auto', 'Like my phone'], ['light', 'Light'], ['dark', 'Dark']] as [Appearance, string][]).map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={look === k} onClick={() => { setLook(k); setAppearance(k); }}>{l}</button>
              ))}
            </span>
          </span>
        </div>
        <a className="btn btn-white btn-block" href="#/install" onClick={() => copySigninPass()}><Icon name="phone" /> Put Wishbox on your home screen</a>
        <button className="btn btn-white btn-block" onClick={async () => { await supabase.auth.signOut(); go(''); }}><Icon name="out" /> Sign out</button>
        <p className="hint center">Wishbox · made for the {data.family.name.replace(/^the\s+/i, '')}</p>
      </main>
      <Nav active="" />
      {pinFor && <PinSheet who={pinFor} self={pinFor.id === uid} onClose={() => setPinFor(null)} />}
      {memberFor && (
        <Sheet onClose={() => setMemberFor(null)} label={memberFor.name}>
          <h2>{memberFor.name}</h2>
          <p className="hint">Signs in as <b className="username">{data.profiles[memberFor.id]?.username ?? '(no username)'}</b>. Tell them if they forget it.</p>
          <button className="btn btn-white btn-block" onClick={() => { setPinFor(memberFor); setMemberFor(null); }}>Set a new PIN for {memberFor.name}</button>
          <p className="hint">Forgot their PIN? Set a new one and tell them.</p>
          <button className="btn btn-danger btn-block" onClick={() => { const m = memberFor; setMemberFor(null); removeMember(m.id, m.name); }}>Remove from the family</button>
        </Sheet>
      )}
      {editKid && <EditListSheet person={editKid} onClose={() => setEditKid(null)} />}
      {confirmEl}
    </>
  );
}

function PinSheet({ who, self, onClose }: { who: { id: string; name: string }; self: boolean; onClose: () => void }) {
  const { toast } = useStore();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setErr(null);
    if (self) {
      const { error } = await supabase.auth.updateUser({ password: pin });
      setBusy(false);
      if (error) { setErr(error.message); return; }
      toast('PIN changed');
      onClose();
      return;
    }
    const { data, error } = await supabase.functions.invoke('account', { body: { action: 'reset_pin', userId: who.id, pin } });
    setBusy(false);
    if (error || data?.error) { setErr(data?.error ?? 'Could not reset the PIN'); return; }
    toast(`New PIN set for ${who.name}`);
    onClose();
  }

  return (
    <Sheet onClose={onClose} label="PIN">
      <h2>{self ? 'Change your PIN' : `New PIN for ${who.name}`}</h2>
      <p className="hint">{self ? 'Pick 6 numbers you will remember.' : `Pick 6 numbers and tell ${who.name}. They can change it later in their profile.`}</p>
      <input className="input code-input" inputMode="numeric" pattern="[0-9]*" maxLength={6} autoFocus
        value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-label="New PIN" />
      {err && <div className="error" role="alert">{err}</div>}
      <button className="btn btn-primary btn-block" disabled={busy || pin.length !== 6} onClick={save}>Save PIN</button>
    </Sheet>
  );
}
