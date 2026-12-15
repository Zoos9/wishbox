import { useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, Boxy, Chip, Empty, Header, Icon, Nav, Thumb } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { ClaimSheet } from './ClaimSheet';
import { OffListSheet } from './OffListSheet';
import { go, money } from '../lib';
import { OCCASION_LABEL } from '../needs';
import type { Claim, Item, OffListGift } from '../types';

export function Shopping() {
  const { data, session, people, personFor, reload, toast } = useStore();
  const [open, setOpen] = useState<Item | null>(null);
  // Logging (true) or changing a gift that isn't on anyone's list.
  const [offList, setOffList] = useState<OffListGift | true | null>(null);
  const [view, setView] = useState<'todo' | 'done'>('todo');
  if (!data) return null;
  const uid = session!.user.id;
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const mine = data.claims.filter((c) => c.user_id === uid && byId.has(c.item_id));
  const myGroups = data.groups.filter((g) =>
    g.organizer_id === uid || data.groupMembers.some((m) => m.group_id === g.id && m.user_id === uid && m.status === 'in'));
  const invites = data.groupMembers.filter((m) => m.user_id === uid && m.status === 'invited');

  // Gifts I got people that aren't on their lists.
  const myOff = data.offList.filter((g) => g.giver_id === uid);
  const personOf = (g: OffListGift) => people.find((p) => (g.owner_id ? p.kind === 'u' && p.id === g.owner_id : p.kind === 'k' && p.id === g.kid_id));

  const removed = mine.filter((c) => byId.get(c.item_id)!.deleted_at);
  const toBuy = mine.filter((c) => c.status === 'planned' && !byId.get(c.item_id)!.deleted_at).length
    + myGroups.filter((g) => g.organizer_id === uid && g.status === 'open').length
    + myOff.filter((g) => g.status === 'planned').length;
  // A gift is "done" once it's bought (a group gift: once the organizer marks it bought).
  const claimDone = (c: Claim) => c.status === 'bought' || !!byId.get(c.item_id)!.deleted_at;
  const groupDone = (g: (typeof myGroups)[number]) => g.status === 'bought' || g.organizer_id !== uid;
  const doneCount = mine.filter(claimDone).length + myGroups.filter(groupDone).length + myOff.filter((g) => g.status === 'bought').length;

  // group by recipient
  const groups = new Map<string, { name: string; color: string; claims: Claim[]; giftGroups: typeof myGroups; off: OffListGift[] }>();
  const bucketFor = (p: ReturnType<typeof personFor>) => {
    const key = p?.key ?? 'gone';
    if (!groups.has(key)) groups.set(key, { name: p?.name ?? 'Someone', color: p?.color ?? '#EEE', claims: [], giftGroups: [], off: [] });
    return groups.get(key)!;
  };
  const bucket = (item: Item) => bucketFor(personFor(item));
  const wantDone = view === 'done';
  for (const c of mine) if (claimDone(c) === wantDone) bucket(byId.get(c.item_id)!).claims.push(c);
  for (const g of myGroups) { const it = byId.get(g.item_id); if (it && groupDone(g) === wantDone) bucket(it).giftGroups.push(g); }
  for (const g of myOff) if ((g.status === 'bought') === wantDone) bucketFor(personOf(g)).off.push(g);

  async function updateOff(g: OffListGift, status: OffListGift['status']) {
    const before = g.status;
    try {
      must(await supabase.from('off_list_gifts').update({ status }).eq('id', g.id));
      await reload();
      toast(status === 'bought' ? 'Bought! Nice.' : 'Back to planned', { label: 'Undo', run: async () => { await supabase.from('off_list_gifts').update({ status: before }).eq('id', g.id); await reload(); } });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }

  async function update(c: Claim, patch: Partial<Claim>, msg: string) {
    const before = { status: c.status };
    try {
      must(await supabase.from('claims').update(patch).eq('id', c.id));
      await reload();
      toast(msg, { label: 'Undo', run: async () => { await supabase.from('claims').update(before).eq('id', c.id); await reload(); } });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }

  const total = mine.length + myGroups.length + myOff.length;
  const others = people.filter((p) => !p.isMe && !p.shielded);

  return (
    <>
      <main className="screen">
        <Header title="My shopping" />

        {total > 0 && toBuy === 0 && (
          <div className="all-done">
            <Boxy size={84} mood="happy" bounce outfit={document.body.dataset.theme === 'christmas' ? 'santa' : 'none'} />
            <div><h2>All done!</h2><p className="hint">Every gift you've got going is bought. Boxy is impressed.</p></div>
          </div>
        )}

        {total > 0 && (
          <div className="seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={view === 'todo'} onClick={() => setView('todo')}>To buy {toBuy}</button>
            <button type="button" aria-pressed={view === 'done'} onClick={() => setView('done')}>Done {doneCount}</button>
          </div>
        )}

        {total > 0 && others.length > 0 && (
          <button type="button" className="option" onClick={() => setOffList(true)}>
            <span className="option-icon"><Icon name="plus" /></span>
            <span><b>Got someone a gift that's not on their list?</b><small>Log it so they're marked off. They won't see it.</small></span>
          </button>
        )}

        {invites.map((m) => {
          const g = data.groups.find((x) => x.id === m.group_id);
          const it = g && byId.get(g.item_id);
          if (!g || !it) return null;
          return (
            <a key={m.group_id} className="note-card" href={'#/group/' + it.id} style={{ background: 'var(--grape-soft)', color: 'var(--grape-dark)' }}>
              <Icon name="users" size={26} />
              <span className="grow">{data.profiles[g.organizer_id]?.display_name ?? 'Someone'} asked you to chip in on "{it.title}" for {personFor(it)?.name}.</span>
              <span className="btn btn-small btn-primary">Answer</span>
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
            <p>When you claim a wish it shows up here, so you can keep track of what to buy.</p>
            <button className="btn btn-primary" onClick={() => go('')}>Browse the family's lists</button>
            {others.length > 0 && (
              <button className="btn btn-white" onClick={() => setOffList(true)}><Icon name="plus" /> Log a gift not on a list</button>
            )}
          </Empty>
        ) : (
          groups.size === 0 ? (
            <p className="hint center">{view === 'todo' ? 'Nothing left to buy.' : 'Nothing bought yet. Tap Bought on a gift once you have it.'}</p>
          ) : [...groups.entries()].map(([key, g]) => (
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
                        <div className={'tracker' + (c.status === 'bought' ? ' at-bought' : '')} role="radiogroup" aria-label="Progress">
                          {(['planned', 'bought'] as const).map((step, i) => {
                            const at = c.status === 'bought' ? 1 : 0;
                            return (
                              <button key={step} type="button" role="radio" aria-checked={at === i} className={i <= at ? 'done' : ''}
                                onClick={() => at !== i && update(c, { status: step }, step === 'planned' ? 'Back to planned' : 'Bought! Nice.')}>
                                {i <= at && <Icon name="check" size={14} stroke={3} />}
                                {step === 'planned' ? 'Planned' : 'Bought'}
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
              {g.off.map((og) => (
                <div key={og.id} className="offlist-row">
                  <button type="button" className="offlist-icon" style={{ border: 0 }} onClick={() => setOffList(og)} aria-label={'Change ' + og.title}>
                    <Icon name="gift" size={28} />
                  </button>
                  <div className="item-body">
                    <button type="button" className="item-title" style={{ border: 0, background: 'none', padding: 0, textAlign: 'left', color: 'inherit', font: 'inherit', fontWeight: 800 }} onClick={() => setOffList(og)}>{og.title}</button>
                    <span className="item-meta">Not from the list{og.occasion !== 'anytime' ? ' · ' + OCCASION_LABEL[og.occasion] : ''}{og.note ? ' · ' + og.note : ''}</span>
                    <div className={'tracker' + (og.status === 'bought' ? ' at-bought' : '')} role="radiogroup" aria-label="Progress">
                      {(['planned', 'bought'] as const).map((step, i) => {
                        const at = og.status === 'bought' ? 1 : 0;
                        return (
                          <button key={step} type="button" role="radio" aria-checked={at === i} className={i <= at ? 'done' : ''}
                            onClick={() => at !== i && updateOff(og, step)}>
                            {i <= at && <Icon name="check" size={14} stroke={3} />}
                            {step === 'planned' ? 'Planned' : 'Bought'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))}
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
      {offList && <OffListSheet gift={offList === true ? undefined : offList} onClose={() => setOffList(null)} />}
    </>
  );
}
