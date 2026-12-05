import { useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, Chip, Empty, Icon, Nav, Thumb } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { ClaimSheet } from './ClaimSheet';
import { go, money } from '../lib';
import type { Claim, Item } from '../types';

export function Shopping() {
  const { data, session, personFor, reload, toast } = useStore();
  const [open, setOpen] = useState<Item | null>(null);
  if (!data) return null;
  const uid = session!.user.id;
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const mine = data.claims.filter((c) => c.user_id === uid && byId.has(c.item_id));
  const myGroups = data.groups.filter((g) =>
    g.organizer_id === uid || data.groupMembers.some((m) => m.group_id === g.id && m.user_id === uid && m.status !== 'out'));
  const invites = data.groupMembers.filter((m) => m.user_id === uid && m.status === 'invited');

  const removed = mine.filter((c) => byId.get(c.item_id)!.deleted_at);
  const toBuy = mine.filter((c) => c.status === 'planned' && !byId.get(c.item_id)!.deleted_at).length
    + myGroups.filter((g) => g.organizer_id === uid && g.status === 'open').length;
  const toWrap = mine.filter((c) => c.status === 'bought' && !c.wrapped).length;

  // group by recipient
  const groups = new Map<string, { name: string; color: string; claims: Claim[]; giftGroups: typeof myGroups }>();
  const bucket = (item: Item) => {
    const p = personFor(item);
    const key = p?.key ?? 'gone';
    if (!groups.has(key)) groups.set(key, { name: p?.name ?? 'Someone', color: p?.color ?? '#EEE', claims: [], giftGroups: [] });
    return groups.get(key)!;
  };
  for (const c of mine) bucket(byId.get(c.item_id)!).claims.push(c);
  for (const g of myGroups) { const it = byId.get(g.item_id); if (it) bucket(it).giftGroups.push(g); }

  async function update(c: Claim, patch: Partial<Claim>, msg: string) {
    try {
      must(await supabase.from('claims').update(patch).eq('id', c.id));
      await reload();
      toast(msg);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }

  const total = mine.length + myGroups.length;

  return (
    <>
      <main className="screen">
        <div className="top"><div className="top-text"><h1>My shopping</h1></div></div>

        {total > 0 && (
          <p className="shop-summary">
            {total} {total === 1 ? 'gift' : 'gifts'} claimed
            {toBuy > 0 && <> · <b>{toBuy} still to buy</b></>}
            {toWrap > 0 && <> · <b>{toWrap} to wrap</b></>}
            {toBuy === 0 && toWrap === 0 && <> · all done!</>}
          </p>
        )}

        {invites.map((m) => {
          const g = data.groups.find((x) => x.id === m.group_id);
          const it = g && byId.get(g.item_id);
          if (!g || !it) return null;
          return (
            <a key={m.group_id} className="note-card" href={'#/group/' + it.id} style={{ background: 'var(--grape-soft)', color: 'var(--grape-dark)' }}>
              <Icon name="users" size={26} />
              <span>{data.profiles[g.organizer_id]?.display_name ?? 'Someone'} invited you to chip in on "{it.title}" for {personFor(it)?.name}. Tap to answer.</span>
            </a>
          );
        })}

        {removed.map((c) => {
          const it = byId.get(c.item_id)!;
          const who = personFor(it)?.name ?? 'They';
          return (
            <div key={c.id} className="note-card">
              <Icon name="sparkle" size={26} />
              <div className="list" style={{ gap: 8 }}>
                <span>{who} removed "{it.title}" from their list. You'd marked it {c.status}. {who} doesn't know, so it's still a gift if you keep it.</span>
                <div className="row">
                  <button className="btn btn-small btn-white" onClick={() => setOpen(it)}>Keep or return</button>
                </div>
              </div>
            </div>
          );
        })}

        {total === 0 ? (
          <Empty title="Nothing claimed yet" mood="peek">
            <p>When you claim a wish it shows up here, so you can track what to buy and wrap.</p>
            <button className="btn btn-primary" onClick={() => go('')}>Browse the family's lists</button>
          </Empty>
        ) : (
          [...groups.entries()].map(([key, g]) => (
            <section key={key} className="card list" style={{ gap: 12 }}>
              <div className="row"><Avatar name={g.name} color={g.color} size={36} /><h2 style={{ fontSize: 20 }}>{g.name}</h2></div>
              {g.claims.map((c) => {
                const it = byId.get(c.item_id)!;
                return (
                  <div key={c.id} className="row" style={{ alignItems: 'flex-start' }}>
                    <button type="button" style={{ border: 0, background: 'none', padding: 0 }} onClick={() => setOpen(it)} aria-label={'Open ' + it.title}>
                      <Thumb src={it.image_url} tint={tintFor(it.id)} size={56} title={it.title} />
                    </button>
                    <div className="item-body">
                      <span className="item-title">{it.title}{c.quantity > 1 ? ` ×${c.quantity}` : ''}</span>
                      <span className="item-meta">{money(it.price)}</span>
                      {it.deleted_at ? <Chip tone="gone">Removed from the list</Chip> : (
                        <div className="tracker" role="radiogroup" aria-label="Progress">
                          {(['planned', 'bought', 'wrapped'] as const).map((step, i) => {
                            const at = c.wrapped ? 2 : c.status === 'bought' ? 1 : 0;
                            return (
                              <button key={step} type="button" role="radio" aria-checked={at === i} className={i <= at ? 'done' : ''}
                                onClick={() => at !== i && update(c,
                                  step === 'planned' ? { status: 'planned', wrapped: false } : step === 'bought' ? { status: 'bought', wrapped: false } : { status: 'bought', wrapped: true },
                                  step === 'planned' ? 'Back to planned' : step === 'bought' ? 'Bought! Nice.' : 'Wrapped!')}>
                                {i <= at && <Icon name="check" size={14} stroke={3} />}
                                {step === 'planned' ? 'Planned' : step === 'bought' ? 'Bought' : 'Wrapped'}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {it.url && !it.deleted_at && (
                        <a className="store-link" href={it.url} target="_blank" rel="noopener noreferrer">
                          Open on {it.store || 'the store'} <Icon name="ext" size={16} />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
              {g.giftGroups.map((gg) => {
                const it = byId.get(gg.item_id)!;
                const me = data.groupMembers.find((m) => m.group_id === gg.id && m.user_id === uid);
                const people = data.groupMembers.filter((m) => m.group_id === gg.id && m.status === 'in').length;
                return (
                  <a key={gg.id} className="row" href={'#/group/' + it.id} style={{ textDecoration: 'none', color: 'inherit', alignItems: 'flex-start' }}>
                    <Thumb src={it.image_url} tint={tintFor(it.id)} size={56} title={it.title} />
                    <div className="item-body">
                      <span className="item-title">{it.title}</span>
                      <span className="item-meta">{me?.amount != null ? `Your share ${money(me.amount)}` : 'Group gift'} · {people} {people === 1 ? 'person' : 'people'}</span>
                      <Chip tone={gg.status === 'bought' ? 'bought' : 'partial'}>{gg.status === 'bought' ? 'Bought' : gg.organizer_id === uid ? "You're organizing" : 'Group gift'} · View</Chip>
                    </div>
                  </a>
                );
              })}
            </section>
          ))
        )}
      </main>
      <Nav active="shopping" />
      {open && <ClaimSheet item={open} onClose={() => setOpen(null)} canEdit={false} />}
    </>
  );
}
