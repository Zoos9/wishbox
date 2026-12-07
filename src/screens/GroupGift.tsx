import { useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, Boxy, Empty, Header, Icon, Nav, Sheet, Thumb, useConfirm } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { confetti } from './ClaimSheet';
import { back, money } from '../lib';

export function GroupGift({ itemId }: { itemId: string }) {
  const { data, session, personFor, reload, toast, nameOf } = useStore();
  const [confirmEl, confirm] = useConfirm();
  const [inviting, setInviting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState<string | null>(null);
  const [editNote, setEditNote] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const uid = session!.user.id;
  const item = data.items.find((i) => i.id === itemId);
  const group = data.groups.find((g) => g.item_id === itemId);
  const person = item ? personFor(item) : undefined;

  if (!item || !group || !person) {
    return (
      <>
        <main className="screen">
          <Header title="Group gift" onBack={() => back()} />
          <Empty title="This group gift isn't here" mood="sleep"><p>It may have been cancelled.</p></Empty>
        </main>
        <Nav active="shopping" />
      </>
    );
  }

  const members = data.groupMembers.filter((m) => m.group_id === group.id);
  const me = members.find((m) => m.user_id === uid);
  const isOrganizer = group.organizer_id === uid;
  const pledged = members.filter((m) => m.status === 'in').reduce((n, m) => n + (m.amount ?? 0), 0);
  const goal = group.target_amount ?? item.price ?? null;
  // What's left to cover, not counting my current share.
  const rest = goal ? Math.max(0, Math.round((goal - pledged + (me?.status === 'in' ? me.amount ?? 0 : 0)) * 100) / 100) : 0;
  const pct = goal ? Math.min(100, Math.round((pledged / goal) * 100)) : 0;
  const memberIds = new Set(members.map((m) => m.user_id));
  // Never offer the person the gift is for (the server refuses anyway).
  const invitable = data.members
    .map((m) => m.user_id)
    .filter((id) => !memberIds.has(id) && id !== item.owner_id)
    .filter((id) => !(item.kid_id && data.kids.find((k) => k.id === item.kid_id)?.linked_user_id === id));

  async function act(fn: () => Promise<void>, msg: string, party = false) {
    setBusy(true);
    try {
      await fn();
      await reload();
      toast(msg);
      if (party) confetti();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const setMine = (patch: { amount?: number | null; status?: 'in' | 'out' }) => act(async () => {
    if (me) must(await supabase.from('gift_group_members').update(patch).eq('group_id', group.id).eq('user_id', uid));
    else must(await supabase.from('gift_group_members').insert({ group_id: group.id, user_id: uid, status: 'in', ...patch }));
  }, patch.status === 'out' ? "You're out of this one" : "You're in!", patch.status === 'in' && !me);

  return (
    <>
      <main className="screen">
        <div className="hero" style={{ background: 'var(--spot)', color: 'var(--white)' }}>
          <div className="top">
            <button type="button" className="icon-btn" aria-label="Back" onClick={() => back('shopping')}><Icon name="back" stroke={2.4} /></button>
            <div className="top-text">
              <span className="label" style={{ color: '#D9D3F2' }}>Group gift for {person.name}</span>
              <h1 style={{ fontSize: 24, color: 'var(--white)' }}>{item.title}</h1>
            </div>
            <Thumb src={item.image_url} tint={tintFor(item.id)} size={56} title={item.title} />
          </div>
          {goal != null ? (
            <div className="list" style={{ gap: 8 }}>
              <div className="kv"><b style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{money(pledged)} of {money(goal)}</b>
                <span style={{ color: 'var(--bow)', fontWeight: 800 }}>{pledged >= goal ? 'Covered!' : money(goal - pledged) + ' to go'}</span></div>
              <div className="bar" style={{ background: '#3A3360' }}><div style={{ width: pct + '%', background: 'var(--bow)' }} /></div>
            </div>
          ) : (
            <p style={{ margin: 0, color: '#D9D3F2' }}>{members.filter((m) => m.status === 'in').length} people in so far.</p>
          )}
          <p style={{ margin: 0, fontSize: 14, color: '#D9D3F2' }}>
            {isOrganizer ? "You're" : nameOf(group.organizer_id) + ' is'} organizing and buying it. Money is sorted out between you.
          </p>
        </div>

        {group.status !== 'bought' && me?.status === 'invited' && !isOrganizer && (
          <div className="card list answer-card">
            <b>{nameOf(group.organizer_id)} asked you to chip in. Are you in?</b>
            <div className="row">
              <button className="btn btn-primary grow" disabled={busy} onClick={() => setAmount('')}>I'm in</button>
              <button className="btn btn-white grow" disabled={busy} onClick={() => setMine({ status: 'out' })}>Not this time</button>
            </div>
          </div>
        )}

        <div className="card">
          {members.map((m) => {
            const p = data.profiles[m.user_id];
            const nm = m.user_id === uid ? `${p?.display_name ?? 'You'} (you)` : p?.display_name ?? 'Someone';
            return (
              <div key={m.user_id} className="member-row">
                <Avatar name={p?.display_name ?? '?'} color={p?.color ?? '#EEE'} size={38} />
                <div className="grow">
                  <b>{nm}</b>
                  <div className="hint" style={{ fontSize: 14 }}>
                    {m.user_id === group.organizer_id ? 'Organizer · buying it' : m.status === 'in' ? 'In' : m.status === 'out' ? 'Sitting this one out' : "Invited · hasn't answered"}
                  </div>
                </div>
                <b>{m.status === 'in' ? (m.amount != null ? money(m.amount) : 'in') : m.status === 'invited' ? '?' : '–'}</b>
              </div>
            );
          })}
        </div>

        {group.note && (
          <div className="card">
            <span className="label">Note to the group</span>
            <p style={{ margin: '6px 0 0', fontWeight: 700 }}>"{group.note}" <span className="muted">· {nameOf(group.organizer_id)}</span></p>
          </div>
        )}

        {group.status === 'bought' ? (
          <div className="card row"><Boxy size={56} mood="wow" /><b>{isOrganizer ? 'You bought it!' : `${nameOf(group.organizer_id)} bought it.`} Settle up between you.</b></div>
        ) : (
          <>
            {(!me || me.status === 'out') && !isOrganizer && (
              <button className="btn btn-primary btn-block" disabled={busy} onClick={() => setAmount('')}>{me ? 'Actually, count me in' : "I'm in"}</button>
            )}
            {me?.status === 'in' && (
              <div className="row">
                <button className="btn btn-white grow" disabled={busy} onClick={() => setAmount(me.amount != null ? String(me.amount) : '')}>
                  {me.amount != null ? `Your share: ${money(me.amount)} · change` : 'Set your share'}
                </button>
                {!isOrganizer && <button className="btn btn-danger" disabled={busy} onClick={() => setMine({ status: 'out' })}>Leave</button>}
              </div>
            )}
            {isOrganizer && (
              <div className="list">
                <div className="row">
                  <button className="btn btn-soft grow" disabled={busy || invitable.length === 0} onClick={() => setInviting(true)}><Icon name="users" /> Invite someone</button>
                  <button className="btn btn-primary grow" disabled={busy}
                    onClick={() => act(async () => { must(await supabase.from('gift_groups').update({ status: 'bought' }).eq('id', group.id)); }, 'Marked bought!', true)}>
                    <Icon name="check" /> Mark bought
                  </button>
                </div>
                <div className="row">
                  <button className="btn btn-white grow" onClick={() => setEditNote(group.note ?? '')}><Icon name="edit" /> Note to the group</button>
                  <button className="btn btn-white grow" onClick={() => setTarget(goal != null ? String(goal) : '')}>Set the total</button>
                </div>
                <button className="link-btn" style={{ color: 'var(--danger)' }} disabled={busy}
                  onClick={async () => { if (await confirm({ title: 'Cancel this group gift?', body: 'The wish becomes up for grabs again.', yes: 'Cancel it', no: 'Keep it', danger: true })) act(async () => { must(await supabase.from('gift_groups').delete().eq('id', group.id)); back('shopping'); }, 'Group gift cancelled'); }}>
                  Cancel the group gift
                </button>
              </div>
            )}
          </>
        )}
        <div className="banner"><Icon name="eyeOff" size={18} />{person.name} can't see this group or anything in it.</div>
      </main>
      <Nav active="shopping" />

      {inviting && (
        <Sheet onClose={() => setInviting(false)} label="Invite someone">
          <h2>Who should chip in?</h2>
          <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }}
            onClick={() => setPicked(picked.length === invitable.length ? [] : invitable)}>
            {picked.length === invitable.length ? 'Clear' : 'Pick everyone'}
          </button>
          {invitable.map((id) => {
            const p = data.profiles[id];
            const on = picked.includes(id);
            return (
              <button key={id} type="button" className="option" role="checkbox" aria-checked={on}
                onClick={() => setPicked(on ? picked.filter((x) => x !== id) : [...picked, id])}>
                <span className={'tick' + (on ? ' on' : '')}>{on && <Icon name="check" size={16} stroke={3} />}</span>
                <Avatar name={p?.display_name ?? '?'} color={p?.color ?? '#EEE'} size={38} /><b>{p?.display_name ?? 'Someone'}</b>
              </button>
            );
          })}
          <button className="btn btn-primary btn-block" disabled={busy || picked.length === 0}
            onClick={() => act(async () => {
              must(await supabase.from('gift_group_members').insert(picked.map((id) => ({ group_id: group.id, user_id: id }))));
              setInviting(false);
              setPicked([]);
            }, picked.length === 1 ? `Invited ${data.profiles[picked[0]]?.display_name ?? ''}` : `Invited ${picked.length} people`)}>
            {picked.length > 1 ? `Invite ${picked.length} people` : 'Invite'}
          </button>
          <p className="hint">They'll see it on their Home screen.</p>
        </Sheet>
      )}

      {amount != null && (
        <Sheet onClose={() => setAmount(null)} label="Your share">
          <h2>How much are you putting in?</h2>
          <p className="hint">Just so everyone can see the total. Nobody pays through Wishbox.</p>
          <div className="seg">
            {[20, 50].map((n) => (
              <button key={n} type="button" aria-pressed={amount === String(n)} onClick={() => setAmount(String(n))}>${n}</button>
            ))}
            {rest > 0 && (
              <button type="button" aria-pressed={amount === String(rest)} onClick={() => setAmount(String(rest))}>The rest ({money(rest)})</button>
            )}
          </div>
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Or type an amount, e.g. $35" aria-label="Amount" />
          <button className="btn btn-primary btn-block" disabled={busy}
            onClick={() => { const n = amount.trim() ? Number(amount.replace(/[^0-9.]/g, '')) : null; setAmount(null); setMine({ amount: n != null && !Number.isNaN(n) ? n : null, status: 'in' }); }}>
            Save
          </button>
        </Sheet>
      )}

      {editNote != null && (
        <Sheet onClose={() => setEditNote(null)} label="Note to the group">
          <h2>Note to the group</h2>
          <textarea className="input" maxLength={500} autoFocus value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Ordering Friday. Venmo or cash is fine!" />
          <button className="btn btn-primary btn-block" disabled={busy}
            onClick={() => { const n = editNote.trim() || null; setEditNote(null); act(async () => { must(await supabase.from('gift_groups').update({ note: n }).eq('id', group.id)); }, 'Note saved'); }}>
            Save
          </button>
        </Sheet>
      )}

      {target != null && (
        <Sheet onClose={() => setTarget(null)} label="Total">
          <h2>What does it cost in total?</h2>
          <input className="input" inputMode="decimal" autoFocus value={target} onChange={(e) => setTarget(e.target.value)} placeholder="$120" />
          <button className="btn btn-primary btn-block" disabled={busy}
            onClick={() => { const n = target.trim() ? Number(target.replace(/[^0-9.]/g, '')) : null; setTarget(null); act(async () => { must(await supabase.from('gift_groups').update({ target_amount: n != null && !Number.isNaN(n) ? n : null }).eq('id', group.id)); }, 'Saved'); }}>
            Save
          </button>
        </Sheet>
      )}
      {confirmEl}
    </>
  );
}
