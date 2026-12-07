import { useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, BirthdayPicker, ColorPick, Header, Icon, Nav, useConfirm } from '../components/ui';
import { back, go, possessive } from '../lib';

export function AddKid() {
  const { data, session, reload, toast } = useStore();
  const uid = session!.user.id;
  const [name, setName] = useState('');
  const [birthday, setBirthday] = useState('');
  const [color, setColor] = useState('#D5F5EA');
  const [managers, setManagers] = useState<string[]>([uid]);
  const [busy, setBusy] = useState(false);
  if (!data) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data: id, error } = await supabase.rpc('create_kid', {
      p_family: data!.family.id, p_name: name.trim(), p_birthday: birthday || null, p_color: color, p_managers: managers,
    });
    setBusy(false);
    if (error) { toast(error.message); return; }
    await reload();
    toast(`${name.trim()} added!`);
    go('k/' + id);
  }

  const toggle = (id: string) => {
    if (id === uid) return;
    setManagers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  };
  const shown = name.trim() || 'this kid';

  return (
    <main className="screen no-nav">
      <div className="top">
        <button type="button" className="link-btn" onClick={() => back('family')}>Cancel</button>
        <div className="top-text center"><h1 style={{ fontSize: 22 }}>Add a kid</h1></div>
        <span style={{ width: 56 }} />
      </div>
      <div className="center"><Avatar name={name || '?'} color={color} size={88} /></div>
      <form onSubmit={save} className="list" style={{ gap: 14 }}>
        <label className="field"><span className="label">Name</span>
          <input className="input" required maxLength={40} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Leo" />
        </label>
        <div className="field"><span className="label">Birthday</span>
          <BirthdayPicker value={birthday} onChange={setBirthday} withYear />
          <span className="hint">Year is optional; it shows their age.</span>
        </div>
        <div className="field"><span className="label">Colour</span><ColorPick value={color} onChange={setColor} /></div>
        <div className="field">
          <span className="label">Who manages {possessive(shown)} list</span>
          <div className="list" style={{ gap: 8 }}>
            {data.members.map((m) => {
              const p = data.profiles[m.user_id];
              const on = managers.includes(m.user_id);
              return (
                <button key={m.user_id} type="button" className="option" role="checkbox" aria-checked={on} onClick={() => toggle(m.user_id)}>
                  <Avatar name={p?.display_name ?? '?'} color={p?.color ?? '#EEE'} size={36} />
                  <b className="grow">{p?.display_name ?? 'Someone'}{m.user_id === uid ? ' (you)' : ''}</b>
                  <span className="radio" style={on ? { boxShadow: 'inset 0 0 0 7px var(--grape)' } : undefined} />
                </button>
              );
            })}
          </div>
          <p className="hint">Managers can add wishes and see what's been claimed on {possessive(shown)} list, so you don't double up with Grandma. {shown === 'this kid' ? 'They have' : shown + ' has'} no login, so nothing gets spoiled.</p>
        </div>
        <button className="btn btn-primary btn-block" disabled={busy || !name.trim()}>Add {name.trim() || 'kid'} to the family</button>
      </form>
    </main>
  );
}

export function KidSettings({ kidId }: { kidId: string }) {
  const { data, session, reload, toast } = useStore();
  const [confirmEl, confirm] = useConfirm();
  const kid = data?.kids.find((k) => k.id === kidId);
  const [name, setName] = useState(kid?.name ?? '');
  const [birthday, setBirthday] = useState(kid?.birthday ?? '');
  const [color, setColor] = useState(kid?.color ?? '#D5F5EA');
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data || !kid) return null;
  const uid = session!.user.id;
  const managerIds = data.kidManagers.filter((m) => m.kid_id === kidId).map((m) => m.user_id);
  const iManage = managerIds.includes(uid);

  async function act(fn: () => Promise<void>, msg: string) {
    setBusy(true);
    try { await fn(); await reload(); toast(msg); } catch (e) { toast(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  async function makeLink() {
    setBusy(true);
    const { data: code, error } = await supabase.rpc('make_kid_link', { p_kid: kidId });
    setBusy(false);
    if (error) { toast(error.message); return; }
    setLink(`${window.location.origin}${import.meta.env.BASE_URL}#/kidjoin/${code}`);
  }

  return (
    <>
      <main className="screen">
        <Header title={possessive(kid.name) + ' profile'} onBack={() => back('k/' + kidId)} />
        {!iManage && <p className="hint">Only {possessive(kid.name)} managers can change this.</p>}
        <section className="card list">
          <label className="field"><span className="label">Name</span><input className="input" maxLength={40} disabled={!iManage} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <div className="field"><span className="label">Birthday</span><BirthdayPicker value={birthday ?? ''} onChange={setBirthday} withYear disabled={!iManage} /></div>
          {iManage && <div className="field"><span className="label">Colour</span><ColorPick value={color} onChange={setColor} /></div>}
          {iManage && (
            <button className="btn btn-primary" disabled={busy || !name.trim()}
              onClick={() => act(async () => { must(await supabase.from('kids').update({ name: name.trim(), birthday: birthday || null, color }).eq('id', kidId)); }, 'Saved')}>
              Save
            </button>
          )}
        </section>

        <section className="card">
          <h2 style={{ fontSize: 20, marginBottom: 6 }}>Managers</h2>
          {data.members.map((m) => {
            const p = data.profiles[m.user_id];
            const on = managerIds.includes(m.user_id);
            if (!on && !iManage) return null;
            if (m.user_id === kid.linked_user_id) return null;
            return (
              <div key={m.user_id} className="member-row">
                <Avatar name={p?.display_name ?? '?'} color={p?.color ?? '#EEE'} size={36} />
                <b className="grow">{p?.display_name ?? 'Someone'}{m.user_id === uid ? ' (you)' : ''}</b>
                {iManage && (on
                  ? (managerIds.length > 1 && <button className="link-btn" style={{ color: 'var(--danger)' }} disabled={busy}
                      onClick={async () => {
                        const self = m.user_id === uid;
                        const who = p?.display_name ?? 'them';
                        if (!(await confirm(self
                          ? { title: `Stop managing ${possessive(kid.name)} list?`, body: `You won't be able to add wishes for ${kid.name} or see claims on ${possessive(kid.name)} list any more. Another manager can add you back.`, yes: 'Stop managing', danger: true }
                          : { title: `Remove ${who} as a manager?`, body: `${who} will no longer add wishes for ${kid.name} or see claims on the list.`, yes: 'Remove', danger: true }))) return;
                        act(async () => { must(await supabase.from('kid_managers').delete().eq('kid_id', kidId).eq('user_id', m.user_id)); },
                          self ? `You no longer manage ${possessive(kid.name)} list` : `${who} no longer manages ${possessive(kid.name)} list`);
                      }}>Remove</button>)
                  : <button className="link-btn" disabled={busy}
                      onClick={() => act(async () => { must(await supabase.from('kid_managers').insert({ kid_id: kidId, user_id: m.user_id })); }, `${p?.display_name ?? 'They'} can now manage ${possessive(kid.name)} list`)}>Add</button>)}
              </div>
            );
          })}
        </section>

        {iManage && (
          <section className="card list">
            <h2 style={{ fontSize: 20 }}><Icon name="phone" /> {kid.name}'s own login</h2>
            {kid.linked_user_id ? (
              <p className="hint">{kid.name} has a login now. The surprise shield is on for {possessive(kid.name)} list: {kid.name} can't see claims, and you still can.</p>
            ) : link ? (
              <>
                <p className="hint">Open this link on <b>{possessive(kid.name)} phone</b>. {kid.name} picks a username and PIN, the list becomes theirs, and Boxy starts hiding claims from them.</p>
                <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} style={{ fontSize: 14 }} aria-label="Login link" />
                <button className="btn btn-primary" onClick={async () => {
                  if (navigator.share) { try { await navigator.share({ title: 'Wishbox', url: link }); return; } catch { /* cancelled */ } }
                  await navigator.clipboard.writeText(link); toast('Copied');
                }}><Icon name="share" /> Share link</button>
              </>
            ) : (
              <>
                <p className="hint">{kid.name} got a phone? Make a one-time link so {kid.name} can sign in and run the list. You'll still see claims; {kid.name} won't.</p>
                <button className="btn btn-soft" disabled={busy} onClick={makeLink}>Make a login link</button>
              </>
            )}
          </section>
        )}

        {iManage && (
          <button className="btn btn-danger btn-block" disabled={busy}
            onClick={async () => { if (await confirm({ title: `Delete ${possessive(kid.name)} profile?`, body: `${possessive(kid.name)} list and wishes go too. This can't be undone.`, yes: 'Delete', danger: true })) act(async () => { must(await supabase.from('kids').delete().eq('id', kidId)); go('family'); }, 'Deleted'); }}>
            <Icon name="trash" /> Delete {possessive(kid.name)} profile
          </button>
        )}
      </main>
      <Nav active="" />
      {confirmEl}
    </>
  );
}
