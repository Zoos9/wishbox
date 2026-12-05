import { useState } from 'react';
import { useStore } from '../store';
import { Avatar, Boxy, Empty, Header, Icon, Nav } from '../components/ui';
import { ItemCard } from '../components/ItemCard';
import { ClaimSheet } from './ClaimSheet';
import { ageOn, back, go, itemState, nextBirthday, possessive, shortDate } from '../lib';
import type { Item, Occasion } from '../types';

type Filter = 'all' | 'open' | 'cheap' | Occasion;

export function ListScreen({ kind, id }: { kind: 'u' | 'k'; id: string }) {
  const { data, people, session } = useStore();
  const [filter, setFilter] = useState<Filter>('all');
  const [claiming, setClaiming] = useState<Item | null>(null);
  if (!data) return null;
  const uid = session!.user.id;
  const person = people.find((p) => p.kind === kind && p.id === id);
  if (!person) {
    return (
      <main className="screen">
        <Header title="Not found" onBack={() => back()} />
        <Empty title="We couldn't find that list" mood="sleep" />
        <Nav active="" />
      </main>
    );
  }

  const mine = person.shielded;               // my own list (or I'm this kid)
  const canEdit = mine || person.managed;     // I can add / change wishes
  const showStatus = !mine;                   // see who claimed what
  const all = data.items
    .filter((i) => (kind === 'u' ? i.owner_id === id : i.kid_id === id))
    .filter((i) => !i.deleted_at)
    .sort((a, b) => b.hearts - a.hearts || b.sort_order - a.sort_order);

  const shown = all.filter((i) => {
    switch (filter) {
      case 'open': return !itemState(data, i, uid).full;
      case 'cheap': return i.price != null && i.price < 30;
      case 'all': return true;
      default: return i.occasion === filter;
    }
  });

  const filters: [Filter, string][] = mine
    ? [['all', `All ${all.length}`], ['christmas', 'Christmas'], ['birthday', 'Birthday'], ['anytime', 'Anytime']]
    : [['all', `All ${all.length}`], ['open', `Up for grabs ${all.filter((i) => !itemState(data, i, uid).full).length}`], ['cheap', 'Under $30']];

  const bday = nextBirthday(person.birthday);
  const age = person.kind === 'k' ? ageOn(person.birthday) : null;
  const sub = [
    age != null ? `Age ${age}` : null,
    bday ? `Birthday ${shortDate(bday)}` : null,
    `${all.length} ${all.length === 1 ? 'wish' : 'wishes'}`,
  ].filter(Boolean).join(' · ');

  const managers = data.kidManagers.filter((m) => m.kid_id === id).map((m) => m.user_id === uid ? 'you' : data.profiles[m.user_id]?.display_name || 'someone');

  const title = mine && kind === 'u' ? 'My wishes' : possessive(person.name) + ' wishes';

  return (
    <>
      <main className="screen">
        <div className="hero" style={{ background: mine ? 'var(--grape-soft)' : person.color }}>
          <div className="top">
            {!(mine && kind === 'u') && (
              <button type="button" className="icon-btn" aria-label="Back" onClick={() => back()}>
                <Icon name="back" stroke={2.4} />
              </button>
            )}
            <Avatar name={person.name} color={mine ? person.color : '#FFFFFF'} size={52} />
            <div className="top-text">
              <h1 style={{ fontSize: 26 }}>{title}</h1>
              <span className="top-sub">{kind === 'k' && managers.length ? `${sub} · managed by ${managers.join(' and ')}` : sub}</span>
            </div>
          </div>
          {mine ? (
            <div className="banner">
              <Boxy size={40} mood="shy" />
              <span><b>Surprise shield is on.</b> Boxy won't peek and neither can you. Nobody can tell you what's been claimed.</span>
            </div>
          ) : person.managed ? (
            <div className="banner">
              <Icon name="eye" size={18} />
              Parent view: you can see claims. {person.name} can't.
            </div>
          ) : (
            <div className="banner">
              <Icon name="eyeOff" size={18} />
              Secret zone. {person.name} can't see any of this.
            </div>
          )}
        </div>

        <div className="seg" role="group" aria-label="Filter">
          {filters.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>

        {canEdit && (
          <button className="btn btn-soft btn-block" onClick={() => go(kind === 'k' ? `add?kid=${id}` : 'add')}>
            <Icon name="plus" /> {kind === 'k' && !mine ? `Add a wish for ${person.name}` : 'Add a wish'}
          </button>
        )}

        {all.length === 0 ? (
          <Empty title={mine ? 'Your list is empty' : `${person.name} hasn't added wishes yet`} mood={mine ? 'happy' : 'sleep'}>
            <p>{mine ? 'Paste a link from any store, or just type an idea.' : 'Check back soon. Boxy will keep an eye out.'}</p>
          </Empty>
        ) : shown.length === 0 ? (
          <p className="hint center">Nothing here with that filter.</p>
        ) : (
          <div className="list">
            {shown.map((item) => (
              <ItemCard key={item.id} item={item} showStatus={showStatus}
                onClick={() => (canEdit && mine ? go('edit/' + item.id) : setClaiming(item))} />
            ))}
          </div>
        )}
        {mine && all.length > 0 && <p className="hint center">Tap a wish to edit it · hearts = how much you want it</p>}
        {kind === 'k' && person.managed && (
          <a className="note-card" href={`#/kid/${id}/settings`}>
            <Icon name="phone" size={24} />
            <span>{data.kids.find((k) => k.id === id)?.linked_user_id ? `${person.name} has a login. Manage ${possessive(person.name)} profile.` : `${person.name} got a phone? Manage the profile or give ${person.name} a login.`}</span>
          </a>
        )}
      </main>
      <Nav active={mine && kind === 'u' ? 'me' : 'home'} />
      {claiming && <ClaimSheet item={claiming} onClose={() => setClaiming(null)} canEdit={canEdit} />}
    </>
  );
}
