import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Boxy, ColorPick, SWATCHES } from '../components/ui';
import { pendingInvite, setPendingInvite } from './SignIn';

/** First run: what should the family call you? */
export function NameStep() {
  const { session, reload } = useStore();
  const [name, setName] = useState('');
  const [color, setColor] = useState(SWATCHES[Math.floor(Math.random() * SWATCHES.length)]);
  const [birthday, setBirthday] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      must(await supabase.from('profiles').update({
        display_name: name.trim(), color, birthday: birthday || null,
      }).eq('id', session!.user.id));
      await reload();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen no-nav">
      <div className="center" style={{ paddingTop: 20 }}><Boxy size={110} mood="wow" bounce /></div>
      <h1 className="center" style={{ fontSize: 28 }}>Hi! What should the family call you?</h1>
      <form onSubmit={save} className="list">
        <label className="field">
          <span className="label">Your name</span>
          <input className="input" required maxLength={40} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Grandma Jo" />
        </label>
        <div className="field">
          <span className="label">Your colour</span>
          <ColorPick value={color} onChange={setColor} />
        </div>
        <label className="field">
          <span className="label">Birthday (optional)</span>
          <input className="input" type="date" value={birthday} onChange={(e) => setBirthday(e.target.value)} />
          <span className="hint">So the family gets a heads-up before it.</span>
        </label>
        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn btn-primary btn-block" disabled={busy || !name.trim()}>Next</button>
      </form>
    </main>
  );
}

/** Signed in, named, but not in a family yet. */
export function FamilyStep() {
  const { reload, switchFamily, me } = useStore();
  const [famName, setFamName] = useState(me?.display_name ? `The ${me.display_name} family` : '');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const tried = useRef(false);

  async function join(code: string) {
    setBusy(true);
    setErr(null);
    const { data, error } = await supabase.rpc('join_family', { p_code: code });
    setBusy(false);
    setPendingInvite(null);
    if (error) { setErr(error.message); return; }
    switchFamily(data as string);
    await reload();
  }

  useEffect(() => {
    const code = pendingInvite();
    if (code && !tried.current) { tried.current = true; join(code); }
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { data, error } = await supabase.rpc('create_family', { p_name: famName.trim() });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    switchFamily(data as string);
    await reload();
  }

  function joinFromLink(e: React.FormEvent) {
    e.preventDefault();
    const m = link.match(/join\/([A-Za-z0-9_-]+)/);
    join(m ? m[1] : link.trim());
  }

  return (
    <main className="screen no-nav">
      <div className="center" style={{ paddingTop: 20 }}><Boxy size={110} bounce /></div>
      <h1 className="center" style={{ fontSize: 28 }}>Join your family</h1>
      <p className="hint center">Got an invite link from someone? Open it on this phone, or paste it here.</p>
      <form onSubmit={joinFromLink} className="list">
        <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste invite link" aria-label="Invite link" />
        <button className="btn btn-white btn-block" disabled={busy || !link.trim()}>Join with this link</button>
      </form>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="card list">
        <h2 style={{ fontSize: 20 }}>Or start a new family</h2>
        <p className="hint">You'll get a link to invite everyone else.</p>
        <form onSubmit={create} className="list">
          <input className="input" required maxLength={60} value={famName} onChange={(e) => setFamName(e.target.value)} aria-label="Family name" />
          <button className="btn btn-primary btn-block" disabled={busy || !famName.trim()}>Start the family</button>
        </form>
      </div>
    </main>
  );
}
