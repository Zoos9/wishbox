import { useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, Icon, Sheet, useConfirm } from '../components/ui';
import { confetti } from './ClaimSheet';
import { friendly, possessive } from '../lib';
import { giftPlan, nextOccasion } from '../needs';
import type { Occasion, OffListGift, Person } from '../types';

/**
 * "Got them something that isn't on their list?" Log it here so they're
 * marked off in Gift finder and on Home, and you can see what you got them in
 * My shopping. The person it's for can never see it (the surprise shield).
 */
export function OffListSheet({ person: preset, gift, onClose }: {
  /** Who it's for. Leave out to let the giver pick. */
  person?: Person;
  /** An off-list gift to change. */
  gift?: OffListGift;
  onClose: () => void;
}) {
  const { data, people, session, reload, toast } = useStore();
  const [confirmEl, confirm] = useConfirm();
  const uid = session!.user.id;
  // Anyone but me (and never a list whose claims are hidden from me).
  const choices = people.filter((p) => !p.isMe && !p.shielded);
  const fromGift = gift && people.find((p) => (gift.owner_id ? p.kind === 'u' && p.id === gift.owner_id : p.kind === 'k' && p.id === gift.kid_id));
  const [who, setWho] = useState<Person | undefined>(preset ?? fromGift ?? (choices.length === 1 ? choices[0] : undefined));
  const [title, setTitle] = useState(gift?.title ?? '');
  const [note, setNote] = useState(gift?.note ?? '');
  // The occasion they still need a gift from me for (what Gift finder shows), else their next one.
  const suggest = (p?: Person): Occasion => {
    if (!p || !data) return nextOccasion(p);
    return giftPlan(data, people, uid).needs.find((n) => n.person.key === p.key)?.occasion ?? nextOccasion(p);
  };
  const [occasion, setOccasion] = useState<Occasion>(() => gift?.occasion ?? suggest(who));
  const [occTouched, setOccTouched] = useState(!!gift);
  const [status, setStatus] = useState<'planned' | 'bought'>(gift?.status ?? 'bought');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!data) return null;

  const pick = (p: Person) => {
    setWho(p);
    // Follow the person's next occasion until the giver picks one themselves.
    if (!occTouched) setOccasion(suggest(p));
  };
  const name = who?.name ?? 'them';
  const occasions: [Occasion, string][] = [
    ['christmas', 'Christmas'],
    ...(who?.birthday || occasion === 'birthday' ? [['birthday', 'Birthday'] as [Occasion, string]] : []),
    ['anytime', 'Anytime'],
  ];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!who || !data) { setErr("Pick who it's for."); return; }
    if (!title.trim()) { setErr('Say what you got, so you remember.'); return; }
    setBusy(true);
    setErr(null);
    const fields = { title: title.trim(), note: note.trim() || null, occasion, status };
    try {
      if (gift) {
        must(await supabase.from('off_list_gifts').update(fields).eq('id', gift.id));
        await reload();
        toast('Saved');
      } else {
        const row = must(await supabase.from('off_list_gifts').insert({
          ...fields,
          family_id: data.family.id,
          owner_id: who.kind === 'u' ? who.id : null,
          kid_id: who.kind === 'k' ? who.id : null,
        }).select('id').single()) as { id: string };
        await reload();
        const forWhat = occasion === 'birthday' ? ` for ${possessive(who.name)} birthday` : occasion === 'christmas' ? ' for Christmas' : '';
        toast(`${who.name} is marked off${forWhat}. ${who.name} won't know.`, {
          label: 'Undo',
          run: async () => { await supabase.from('off_list_gifts').delete().eq('id', row.id); await reload(); },
        });
        confetti();
      }
      onClose();
    } catch (x) {
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!gift) return;
    if (!(await confirm({ title: 'Remove this gift?', body: `"${gift.title}" comes off your list for ${name}.`, yes: 'Remove', danger: true }))) return;
    setBusy(true);
    try {
      must(await supabase.from('off_list_gifts').delete().eq('id', gift.id));
      await reload();
      const { id: _id, created_at: _c, giver_id: _g, ...again } = gift;
      toast('Removed', { label: 'Undo', run: async () => { await supabase.from('off_list_gifts').insert(again); await reload(); } });
      onClose();
    } catch (x) {
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet onClose={onClose} label={gift ? 'Edit gift' : 'Log a gift not on the list'}>
        <div className="list" style={{ gap: 4 }}>
          <h2 style={{ fontSize: 24, paddingRight: 48 }}>{gift ? 'Your gift for ' + name : who ? `Got ${name} something else?` : 'Got someone something else?'}</h2>
          <p className="hint">{gift ? 'Not from their list.' : "Not on their list? Jot it down so they're marked off and you remember what you got."}</p>
        </div>
        <form className="list" style={{ gap: 16 }} onSubmit={save}>
          {!preset && !gift && (
            <div className="field">
              <span className="label">Who's it for?</span>
              <div className="who-pick" role="radiogroup" aria-label="Who's it for">
                {choices.map((p) => (
                  <button key={p.key} type="button" role="radio" aria-checked={who?.key === p.key} onClick={() => pick(p)}>
                    <Avatar name={p.name} color={p.color} size={36} />
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="field">
            <span className="label">What did you get{who ? ' ' + name : ''}?</span>
            <input className="input" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Cosy red scarf" autoFocus={!!preset && !gift} enterKeyHint="done" />
          </label>

          <div className="field">
            <span className="label">Is it bought?</span>
            <div className="seg" role="radiogroup" aria-label="Is it bought">
              <button type="button" role="radio" aria-checked={status === 'bought'} onClick={() => setStatus('bought')}>Bought it</button>
              <button type="button" role="radio" aria-checked={status === 'planned'} onClick={() => setStatus('planned')}>Still to buy</button>
            </div>
          </div>

          <div className="field">
            <span className="label">For</span>
            <div className="seg" role="radiogroup" aria-label="Which occasion">
              {occasions.map(([o, label]) => (
                <button key={o} type="button" role="radio" aria-checked={occasion === o}
                  onClick={() => { setOccasion(o); setOccTouched(true); }}>
                  {o === 'birthday' && who ? possessive(name) + ' birthday' : label}
                </button>
              ))}
            </div>
          </div>

          <label className="field">
            <span className="label">Note to self <small className="optional">(optional)</small></span>
            <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Where from, size, receipt in the drawer…" />
          </label>

          {err && <div className="error" role="alert">{err}</div>}
          <button className="btn btn-primary btn-block" disabled={busy || !who}>
            {busy ? 'Saving…' : gift ? 'Save' : who ? `Mark ${name} off` : "Pick who it's for"}
          </button>
          {gift && (
            <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={remove}>
              <Icon name="trash" /> Remove this gift
            </button>
          )}
        </form>
        <p className="hint center"><Icon name="eyeOff" size={16} /> {who ? name : 'They'} won't see this. Other givers can, so nobody doubles up.</p>
      </Sheet>
      {confirmEl}
    </>
  );
}
