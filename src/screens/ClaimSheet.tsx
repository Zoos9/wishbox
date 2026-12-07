import { useState } from 'react';
import type { CSSProperties } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Boxy, Chip, Icon, Sheet, useConfirm } from '../components/ui';
import { ClaimStatus, OccasionTag, tintFor } from '../components/ItemCard';
import { friendly, go, itemState, money } from '../lib';
import { giftForLabel } from '../needs';
import type { Item } from '../types';

export function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  // At Christmas the confetti turns into snow, holly and gold.
  const colors = document.body.dataset.theme === 'christmas'
    ? ['#FFFFFF', '#D93A3A', '#FFC94A', '#1F6B4F', '#BFE3FF']
    : ['#5B3FD6', '#FF6B57', '#FFC94A', '#0E6B52', '#FFB3A8'];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = Math.random() * 0.4 + 's';
    p.style.transform = `rotate(${Math.random() * 180}deg)`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2200);
}

export function ClaimSheet({ item, onClose, canEdit }: { item: Item; onClose: () => void; canEdit: boolean }) {
  const { data, people, session, personFor, reload, toast, nameOf } = useStore();
  const [confirmEl, confirm] = useConfirm();
  const uid = session!.user.id;
  const st = data ? itemState(data, item, uid) : null;
  const [status, setStatus] = useState<'planned' | 'bought'>(st?.mine?.status ?? 'planned');
  const remaining = st ? item.quantity - st.claimedQty + (st.mine?.quantity ?? 0) : 1;
  const [qty, setQty] = useState(st?.mine?.quantity ?? 1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!data || !st) return null;
  const person = personFor(item);
  const name = person?.name ?? 'them';
  const shielded = person?.shielded;

  async function run(fn: () => Promise<void | (() => Promise<void>)>, msg: string, party = false) {
    setBusy(true);
    setErr(null);
    try {
      const undo = await fn();
      await reload();
      toast(msg, undo ? { label: 'Undo', run: async () => { await undo(); await reload(); } } : undefined);
      if (party) confetti();
      onClose();
    } catch (e) {
      setErr(friendly(e));
      reload();
    } finally {
      setBusy(false);
    }
  }

  const forWhat = giftForLabel(data, people, uid, item);
  const claim = (as: 'planned' | 'bought' = status) => run(async () => {
    if (st.mine) { must(await supabase.from('claims').update({ status: as, quantity: qty }).eq('id', st.mine.id)); return; }
    const row = must(await supabase.from('claims').insert({ item_id: item.id, status: as, quantity: qty }).select('id').single()) as { id: string };
    return async () => { await supabase.from('claims').delete().eq('id', row.id); };
  }, st.mine ? 'Updated' : `Claimed${forWhat ? ' ' + forWhat : ''}! ${name} won't know.`, !st.mine);
  // Simple case: one of it and nobody's on it yet, so it's one tap.
  const quick = !st.mine && st.claims.length === 0 && item.quantity === 1;

  const unclaim = () => run(async () => {
    const old = st.mine!;
    must(await supabase.from('claims').delete().eq('id', old.id));
    return async () => { await supabase.from('claims').insert({ item_id: item.id, status: old.status, quantity: old.quantity }); };
  }, 'Unclaimed. It is up for grabs again.');

  const startGroup = async () => {
    if (!(await confirm({
      title: 'Start a group gift?',
      body: `You'll organize it and buy it, and family can chip in. ${name} won't see it.`,
      yes: 'Start it',
    }))) return;
    await startGroupNow();
  };
  const startGroupNow = () => run(async () => {
    const g = must(await supabase.from('gift_groups').insert({ item_id: item.id, target_amount: item.price }).select().single()) as { id: string };
    must(await supabase.from('gift_group_members').insert({ group_id: g.id, user_id: uid, status: 'in' }));
    setTimeout(() => go('group/' + item.id), 50);
  }, 'Group gift started');

  const meta = [person ? `For ${name}` : null, item.price != null ? money(item.price) : null].filter(Boolean).join(' · ');
  const takenByOthers = st.full && !st.mine && !(st.group);

  return (
    <>
    <Sheet onClose={onClose} label={item.title}>
      <div className={'big-img' + (item.image_url ? ' has-photo' : '')} style={{ background: item.image_url ? 'var(--white)' : 'var(--tint)', '--tint': tintFor(item.id) } as CSSProperties}>
        {item.image_url ? <img src={item.image_url} alt="" referrerPolicy="no-referrer" /> : <Boxy size={110} mood="wow" />}
      </div>
      <div className="list" style={{ gap: 6 }}>
        <h2 style={{ fontSize: 24 }}>{item.title}</h2>
        <span className="sheet-meta">
          {meta}
          {item.url && <>{meta && ' · '}<a href={item.url} target="_blank" rel="noopener noreferrer">Open on {item.store || 'the store'} <Icon name="ext" size={16} /></a></>}
        </span>
        <span className="row" style={{ gap: 8, alignItems: 'center' }}>
          <OccasionTag occasion={item.occasion} />
          {item.quantity > 1 && <span className="hint">Wants {item.quantity}</span>}
        </span>
        {item.note && <p className="hint" style={{ fontStyle: 'italic' }}>{possessiveName(name)} note: "{item.note}"</p>}
      </div>
      {canEdit && (
        <button className="btn btn-soft btn-block" onClick={() => { onClose(); go('edit/' + item.id); }}>
          <Icon name="edit" /> Edit this wish
        </button>
      )}

      {shielded ? null : item.deleted_at ? (
        <div className="card list">
          <Chip tone="gone">Removed from the list</Chip>
          <p className="hint">{name} took this off the list. {st.mine ? "They don't know you have it, so it's still a gift if you keep it." : ''}</p>
          {st.mine && <button className="btn btn-danger btn-block" disabled={busy} onClick={unclaim}>I'll return it (unclaim)</button>}
        </div>
      ) : st.group ? (
        <div className="card list">
          <ClaimStatus item={item} />
          <p className="hint">This is a group gift. {st.group.organizer_id === uid ? "You're organizing it." : `${nameOf(st.group.organizer_id)} is organizing it.`}</p>
          <button className="btn btn-primary btn-block" onClick={() => { onClose(); go('group/' + item.id); }}>
            <Icon name="users" /> Open the group gift
          </button>
        </div>
      ) : takenByOthers ? (
        <div className="card list">
          <ClaimStatus item={item} />
          <p className="hint">Someone's already on it, so nobody doubles up. Pick another wish!</p>
        </div>
      ) : (
        <>
          {quick ? (
            <>
              {err && <div className="error" role="alert">{err}</div>}
              <div className="row">
                <button className="btn btn-primary grow" disabled={busy} onClick={() => claim('planned')}>I'll get this</button>
                <button className="btn btn-white grow" disabled={busy} onClick={() => claim('bought')}>Already bought it</button>
              </div>
            </>
          ) : (
            <>
              <span className="label">{st.mine ? 'Your claim' : 'Claim it quietly'}</span>
              {st.claims.length > 0 && !st.mine && <ClaimStatus item={item} />}
              <div className="list" role="radiogroup" aria-label="Status">
                <button type="button" className="option" role="radio" aria-checked={status === 'planned'} onClick={() => setStatus('planned')}>
                  <span className="radio" />
                  <span><b>I'll get it</b><small>Planned. You still need to buy it.</small></span>
                </button>
                <button type="button" className="option" role="radio" aria-checked={status === 'bought'} onClick={() => setStatus('bought')}>
                  <span className="radio" />
                  <span><b>I've already bought it</b><small>Marks it done for every other giver.</small></span>
                </button>
              </div>
              {item.quantity > 1 && (
                <div className="kv">
                  <span style={{ fontWeight: 800 }}>How many are you getting?</span>
                  <span className="stepper">
                    <button type="button" aria-label="Fewer" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                    <span>{qty}</span>
                    <button type="button" aria-label="More" onClick={() => setQty(Math.min(remaining, qty + 1))}>+</button>
                  </span>
                </div>
              )}
              {err && <div className="error" role="alert">{err}</div>}
              <button className="btn btn-primary btn-block" disabled={busy} onClick={() => claim()}>
                {st.mine ? 'Save' : `Claim it · ${name} won't know`}
              </button>
            </>
          )}
          {st.mine && (
            <button className="btn btn-danger btn-block" disabled={busy} onClick={unclaim}>Unclaim</button>
          )}
          {!st.mine && st.claims.length === 0 && item.quantity === 1 && (
            <button type="button" className="option" disabled={busy} onClick={startGroup}>
              <span className="option-icon"><Icon name="users" /></span>
              <span><b>Start a group gift</b><small>You organize, family chips in</small></span>
            </button>
          )}
        </>
      )}
      {quick && !shielded && !item.deleted_at && !st.group && (
        <p className="hint center"><Icon name="eyeOff" size={16} /> {name === 'them' ? 'They' : name} won't know</p>
      )}
      {shielded && <p className="hint center">This wish is on your own list, so Boxy keeps the claims secret.</p>}
    </Sheet>
    {confirmEl}
    </>
  );
}

function possessiveName(n: string) {
  return n === 'them' ? 'Their' : n.endsWith('s') ? n + "'" : n + "'s";
}
