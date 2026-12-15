import { useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, Boxy, Header, Icon, Nav, Thumb } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { confetti, ClaimSheet } from './ClaimSheet';
import { OffListSheet } from './OffListSheet';
import { friendly, money, nextBirthday, possessive, shortDate } from '../lib';
import { giftForLabel, giftPlan } from '../needs';
import type { Item, Person } from '../types';

/** How many open wishes to show per person before "See all". */
const PER_PERSON = 4;

/**
 * Gift finder: everyone who still needs a gift from me, soonest occasion
 * first, with their open wishes and a one-tap "I'll get this".
 */
export function Finder() {
  const { data, people, session, reload, toast } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  // People who just got covered: they fold away gently instead of vanishing.
  const [done, setDone] = useState<{ key: string; text: string }[]>([]);
  const [open, setOpen] = useState<Item | null>(null);
  // Marking someone off with a gift that isn't on their list.
  const [offFor, setOffFor] = useState<Person | null>(null);
  if (!data) return null;
  const uid = session!.user.id;
  const { needs, covered, others } = giftPlan(data, people, uid);

  async function claim(item: Item, key: string, name: string) {
    if (!data) return;
    setBusy(item.id);
    const label = giftForLabel(data, people, uid, item);
    try {
      const row = must(await supabase.from('claims').insert({ item_id: item.id, status: 'planned', quantity: 1 }).select('id').single()) as { id: string };
      const text = `${name} is covered${label ? ' ' + label : ''}`;
      setDone((d) => [...d.filter((x) => x.key !== key), { key, text }]);
      window.setTimeout(() => setDone((d) => d.filter((x) => x.key !== key)), 4500);
      await reload();
      toast(`Claimed${label ? ' ' + label : ''}! ${name} won't know.`, {
        label: 'Undo',
        run: async () => {
          setDone((d) => d.filter((x) => x.key !== key));
          await supabase.from('claims').delete().eq('id', row.id);
          await reload();
        },
      });
      confetti();
    } catch (e) {
      toast(friendly(e));
      await reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <main className="screen">
        <Header title="Gift finder" sub="Who still needs a gift from you"
          right={<a className="btn btn-small btn-white" href="#/events"><Icon name="calendar" size={18} /> Birthdays</a>} />

        {done.filter((d) => !needs.some((n) => n.person.key === d.key)).map((d) => (
          <div key={d.key} className="finder-done" role="status"><Icon name="check" size={18} stroke={3} /> {d.text}</div>
        ))}

        {others.length === 0 ? (
          <div className="card row" style={{ alignItems: 'center' }}>
            <Boxy size={60} mood="peek" />
            <p className="hint grow">Once family joins, everyone you still need a gift for shows up here.</p>
          </div>
        ) : needs.length === 0 ? (
          <div className="empty">
            <Boxy size={110} mood="happy" bounce />
            <h2>You've got everyone covered!</h2>
            <p>Nice work. Check <a href="#/shopping">My shopping</a> for what's left to buy.</p>
          </div>
        ) : null}

        {needs.map((n) => {
          const p = n.person;
          const when = n.occasion === 'birthday' ? `Birthday ${shortDate(nextBirthday(p.birthday)!)}` : 'Christmas';
          const days = n.days === 0 ? 'today' : `in ${n.days} ${n.days === 1 ? 'day' : 'days'}`;
          const listHref = `#/${p.kind === 'u' ? 'p' : 'k'}/${p.id}?for=${n.occasion}`;
          return (
            <section key={p.key} className="finder-person">
              <div className="finder-head">
                <Avatar name={p.name} color={p.color} size={44} />
                <span className="grow"><b>{p.name}</b><small>{when} · {days}</small></span>
              </div>
              {data.groupMembers.filter((m) => m.user_id === uid && m.status === 'invited').map((m) => {
                const g = data.groups.find((x) => x.id === m.group_id);
                const it = g && data.items.find((i) => i.id === g.item_id);
                if (!g || !it || (p.kind === 'u' ? it.owner_id !== p.id : it.kid_id !== p.id)) return null;
                return (
                  <a key={m.group_id} className="note-card" href={'#/group/' + it.id} style={{ background: 'var(--grape-soft)', color: 'var(--grape-dark)' }}>
                    <Icon name="users" size={24} />
                    <span>{data.profiles[g.organizer_id]?.display_name ?? 'Someone'} asked you to chip in on "{it.title}". Tap to answer.</span>
                  </a>
                );
              })}
              {n.open.length === 0 ? (
                <p className="hint">Nothing open on {possessive(p.name)} list for this. <a href={listHref}>See the list</a> or ask around.</p>
              ) : (
                <div className="list" style={{ gap: 8 }}>
                  {n.open.slice(0, PER_PERSON).map((it) => (
                    <div key={it.id} className="finder-wish">
                      <button type="button" className="finder-wish-main" onClick={() => setOpen(it)} aria-label={'More about ' + it.title}>
                        <Thumb src={it.image_url} tint={tintFor(it.id)} size={56} title={it.title} />
                        <span className="item-body">
                          <span className="item-title">{it.title}</span>
                          <span className="item-meta">{[it.store, money(it.price)].filter(Boolean).join(' · ')}</span>
                        </span>
                      </button>
                      <div className="finder-actions">
                        {it.url && (
                          <a className="btn btn-small btn-white" href={it.url} target="_blank" rel="noopener noreferrer">
                            <Icon name="link" size={18} /> {it.store || 'Store'}
                          </a>
                        )}
                        <button className="btn btn-small btn-primary grow" disabled={busy === it.id} onClick={() => claim(it, p.key, p.name)}>
                          {busy === it.id ? 'Claiming…' : "I'll get this"}
                        </button>
                      </div>
                    </div>
                  ))}
                  {n.open.length > PER_PERSON && (
                    <a className="link-btn" href={listHref} style={{ alignSelf: 'flex-start' }}>See all {n.open.length} on {possessive(p.name)} list</a>
                  )}
                </div>
              )}
              <button type="button" className="offlist-add" onClick={() => setOffFor(p)}>
                <Icon name="plus" size={18} stroke={2.6} /> Got {p.name} something not on the list?
              </button>
            </section>
          );
        })}

        {needs.length > 0 && covered.length > 0 && (
          <p className="hint center"><Icon name="check" size={16} stroke={3} /> Already covered: {covered.map((p) => p.name).join(', ')}</p>
        )}
      </main>
      <Nav active="gifts" />
      {open && <ClaimSheet item={open} onClose={() => setOpen(null)} canEdit={false} />}
      {offFor && <OffListSheet person={offFor} onClose={() => setOffFor(null)} />}
    </>
  );
}
