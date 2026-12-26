import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { Avatar, Boxy, Empty, Header, Icon, Nav } from '../components/ui';
import { ItemCard } from '../components/ItemCard';
import { ClaimSheet } from './ClaimSheet';
import { EditListSheet } from './EditListSheet';
import { OffListSheet } from './OffListSheet';
import { ageOn, back, daysUntilChristmas, go, itemState, nextBirthday, possessive, queryParam, shortDate } from '../lib';
import { BDAY_WINDOW, OCCASION_LABEL, offListOf } from '../needs';
import type { Item, Occasion, OffListGift } from '../types';
import { Balloons, Bunting } from '../components/Festive';
import { appTheme, daysToBirthday, listTheme } from '../theme';
import { checkedAgo, linksFor } from '../linked';

type Filter = 'all' | 'open' | 'cheap' | Occasion;

/** Show the birthday countdown in the party header only when it's this close. */
const BIRTHDAY_SHOW_DAYS = 60;

export function ListScreen({ kind, id }: { kind: 'u' | 'k'; id: string }) {
  const { data, people, session } = useStore();
  const [filter, setFilter] = useState<Filter>(() => {
    const f = queryParam('for');
    return f === 'christmas' || f === 'birthday' ? f : 'all';
  });
  const [claiming, setClaiming] = useState<Item | null>(null);
  // Sitting with your kid going through their list: hide every claim from view.
  const [kidMode, setKidMode] = useState(false);
  // Logging (true) or changing a gift for this person that isn't on their list.
  const [offList, setOffList] = useState<OffListGift | true | null>(null);
  // Renaming, emptying or deleting the list itself.
  const [editing, setEditing] = useState(false);
  // Just added a wish: scroll to it and make it glow.
  const [fresh] = useState(() => queryParam('new'));
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => document.getElementById('item-' + fresh)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
    return () => clearTimeout(t);
  }, [fresh]);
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

  const mine = person.shielded || kidMode;    // my own list (or I'm this kid), or a parent hiding claims
  const canEdit = mine || person.managed;     // I can add / change wishes
  const showStatus = !mine;                   // see who claimed what
  const all = data.items
    .filter((i) => (kind === 'u' ? i.owner_id === id : i.kid_id === id))
    .filter((i) => !i.deleted_at)
    .sort((a, b) => b.sort_order - a.sort_order);

  const shown = all.filter((i) => {
    switch (filter) {
      case 'open': return !itemState(data, i, uid).full;
      case 'cheap': return i.price != null && i.price < 30;
      case 'all': return true;
      // "Anytime" wishes are fair game for a birthday or Christmas too.
      default: return i.occasion === filter || (filter !== 'anytime' && i.occasion === 'anytime');
    }
  });

  // On someone else's list: what's still up for grabs first, taken ones folded away.
  const open = shown.filter((i) => !itemState(data, i, uid).full || itemState(data, i, uid).mine);
  const taken = shown.filter((i) => !open.includes(i));

  // With a birthday coming up, split the open wishes by occasion so nobody buys
  // a birthday present off the Christmas wishes (or the other way round).
  const toBdayDays = daysToBirthday(person);
  const bdaySoon = toBdayDays != null && toBdayDays <= BDAY_WINDOW;
  const splitUp = !mine && filter === 'all' && bdaySoon && open.some((i) => i.occasion === 'birthday') && open.some((i) => i.occasion === 'christmas');
  const sections: { key: string; title: string; items: Item[] }[] = splitUp
    ? [
        { key: 'birthday', days: toBdayDays!, title: `For ${possessive(person.name)} birthday`, items: open.filter((i) => i.occasion === 'birthday') },
        { key: 'christmas', days: daysUntilChristmas(), title: 'For Christmas', items: open.filter((i) => i.occasion === 'christmas') },
      ].sort((a, z) => a.days - z.days).concat([{ key: 'anytime', days: 999, title: 'Anytime', items: open.filter((i) => i.occasion === 'anytime') }])
        .filter((x) => x.items.length)
    : [{ key: 'all', title: '', items: open }];

  const filters: [Filter, string][] = mine
    ? [['all', `All ${all.length}`], ['christmas', 'Christmas'], ['birthday', 'Birthday'], ['anytime', 'Anytime']]
    : [['all', `All ${all.length}`], ['cheap', 'Under $30'],
      ...(['christmas', 'birthday'] as const).filter((o) => all.some((i) => i.occasion === o))
        .map((o): [Filter, string] => [o, o === 'christmas' ? 'Christmas' : 'Birthday'])];

  const bday = nextBirthday(person.birthday);
  const age = person.kind === 'k' ? ageOn(person.birthday) : null;
  const sub = [
    age != null ? `Age ${age}` : null,
    bday ? `Birthday ${shortDate(bday)}` : null,
  ].filter(Boolean).join(' · ');

  const managers = data.kidManagers.filter((m) => m.kid_id === id).map((m) => m.user_id === uid ? 'you' : data.profiles[m.user_id]?.display_name || 'someone');

  // Someone else's list wears the outfit of what's coming up for them (or the occasion filter picked).
  // My own list dresses up for Christmas too.
  const theme = person.shielded ? (appTheme() === 'christmas' ? 'christmas' : null) : listTheme(person, filter);
  const toBday = toBdayDays;
  const xDays = daysUntilChristmas();
  const zone = theme === 'christmas' ? 'Elf zone.' : theme === 'birthday' ? 'Party zone.' : 'Secret zone.';

  const title = person.shielded && kind === 'u' ? 'My wishes' : possessive(person.name) + ' wishes';

  return (
    <>
      <main className={'screen' + (theme ? ' list-' + theme : '')}>
        <div className={'hero' + (theme ? ' hero-' + theme : '')} style={{ background: theme ? undefined : mine ? 'var(--grape-soft)' : person.color }}>
          {theme === 'birthday' && <Bunting />}
          <div className="top">
            {!(mine && kind === 'u') && (
              <button type="button" className="icon-btn" aria-label="Back" onClick={() => back()}>
                <Icon name="back" stroke={2.4} />
              </button>
            )}
            {/* In a dressed-up header Boxy stands in for the avatar, so the title gets room. */}
            {!theme && <span className="avatar-ring"><Avatar name={person.name} color={mine ? person.color : '#FFFFFF'} size={48} /></span>}
            <div className="top-text">
              <h1 style={{ fontSize: 26 }}>{title}</h1>
              {sub && <span className="top-sub">{sub}</span>}
              {canEdit && !kidMode && (
                <button type="button" className="edit-list" onClick={() => setEditing(true)}><Icon name="edit" size={16} stroke={2.4} /> Edit list</button>
              )}
            </div>
            {theme === 'christmas' && <Boxy size={60} outfit="santa" mood={mine ? 'shy' : 'happy'} />}
            {theme === 'anytime' && <Boxy size={56} />}
          </div>
          {theme === 'christmas' && xDays <= 30 && (
            <div className="xmas-count">
              <b>{xDays === 0 ? 'Today!' : xDays}</b>
              <span>{xDays === 0 ? 'Merry Christmas!' : `${xDays === 1 ? 'sleep' : 'sleeps'} till Christmas`}</span>
            </div>
          )}
          {theme === 'birthday' && (
            <div className="party-row">
              <div className="party-count">
                {toBday != null && toBday <= BIRTHDAY_SHOW_DAYS ? (
                  <>
                    <b>{toBday === 0 ? 'Today!' : `${toBday} ${toBday === 1 ? 'day' : 'days'}`}</b>
                    <span>{toBday === 0 ? `Happy birthday, ${person.name}!` : age != null ? `till ${person.name} turns ${age + 1}.` : 'till cake time.'}</span>
                  </>
                ) : (
                  <><b>Party wishes</b><span>Birthday ideas for {person.name}.</span></>
                )}
              </div>
              <Balloons size={58} />
              <Boxy size={76} outfit="party" />
            </div>
          )}
          {kidMode ? (
            <div className="banner">
              <Icon name="eyeOff" size={18} />
              <span className="grow"><b>Claims hidden.</b> Safe to go through the list with {person.name}.</span>
              <button type="button" className="btn btn-small btn-white" onClick={() => setKidMode(false)}>Show claims</button>
            </div>
          ) : mine ? (
            <div className="banner">
              {theme ? <Icon name="eyeOff" size={18} /> : <Boxy size={40} mood="shy" />}
              <span><b>Surprise shield is on.</b> Boxy won't peek and neither can you. Nobody can tell you what's been claimed.</span>
            </div>
          ) : person.managed ? (
            <div className="banner">
              <Icon name="eye" size={18} />
              <span className="grow"><b>Parent view.</b> You can see claims, {person.name} can't.{managers.length ? ` Managed by ${managers.join(' and ')}.` : ''}</span>
              <button type="button" className="btn btn-small btn-white" onClick={() => setKidMode(true)}>Hide claims</button>
            </div>
          ) : (
            <div className="banner">
              <Icon name="eyeOff" size={18} />
              <span><b>{zone}</b> {person.name} can't see who's getting what.</span>
            </div>
          )}
        </div>
        {theme === 'christmas' && <div className="cane-strip" aria-hidden="true" />}

        {(all.length >= 5 || filter !== 'all') && (
          <div className="seg seg-scroll" role="group" aria-label="Filter">
            {filters.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </div>
        )}

        {canEdit && (
          <div className="row">
            <button className="btn btn-soft grow" onClick={() => go(kind === 'k' ? `add?kid=${id}` : 'add')}>
              <Icon name="plus" /> {kind === 'k' && !person.shielded ? `Add for ${person.name}` : 'Add a wish'}
            </button>
            <button className="btn btn-white" onClick={() => go(kind === 'k' ? `import?kid=${id}` : 'import')}>
              <Icon name="import" /> Import a list
            </button>
          </div>
        )}

        {canEdit && (() => {
          const links = linksFor(data, { kid: kind === 'k' ? id : null, uid });
          // Imported from Amazon before Boxy remembered lists: show the button, it explains the one-time step.
          if (!links.length && !all.some((i) => i.store === 'Amazon')) return null;
          const latest = links.reduce((a, l) => (l.last_checked_at > a ? l.last_checked_at : a), links[0]?.last_checked_at ?? '');
          return (
            <button type="button" className="option check-card" onClick={() => go('check' + (kind === 'k' ? '?kid=' + id : ''))}>
              <span className="option-icon"><Icon name="refresh" /></span>
              <span className="grow" style={{ minWidth: 0 }}>
                <b>Add new items from Amazon</b>
                <small className="clamp1">
                  {!links.length ? 'Quick one-time setup' : `${links.length > 1 ? links.length + ' lists · l' : 'L'}ast checked ${checkedAgo(latest)}`}
                </small>
              </span>
              <Icon name="back" size={18} style={{ transform: 'rotate(180deg)', opacity: 0.5 }} />
            </button>
          );
        })()}

        {kind === 'k' && person.managed && !kidMode && (
          <button type="button" className="option check-card" onClick={() => go('thanks?kid=' + id)}>
            <span className="option-icon"><Icon name="mail" /></span>
            <span className="grow" style={{ minWidth: 0 }}>
              <b>{possessive(person.name)} thank-you list</b>
              <small className="clamp1">Presents {person.name} was given, and who to thank</small>
            </span>
            <Icon name="back" size={18} style={{ transform: 'rotate(180deg)', opacity: 0.5 }} />
          </button>
        )}

        {all.length === 0 ? (
          <Empty title={person.shielded ? 'Your list is empty' : `${person.name} hasn't added wishes yet`} mood={mine ? 'happy' : 'sleep'}>
            <p>{mine ? 'Paste a link from any store, type an idea, or import a whole Amazon wish list.' : 'Check back soon. Boxy will keep an eye out.'}</p>
          </Empty>
        ) : shown.length === 0 ? (
          <p className="hint center">Nothing here with that filter.</p>
        ) : mine ? (
          <div className="list">
            {shown.map((item) => (
              <ItemCard key={item.id} item={item} showStatus={false} highlight={item.id === fresh}
                onClick={() => go('edit/' + item.id)} />
            ))}
          </div>
        ) : (
          <>
            {open.length > 0 ? sections.map((sec) => (
              <section key={sec.key} className="list">
                {sec.title && <h2 className={'occ-head occ-head-' + sec.key}>{sec.title}</h2>}
                {sec.items.map((item) => (
                  <ItemCard key={item.id} item={item} showStatus={showStatus} highlight={item.id === fresh} tag={!splitUp}
                    onClick={() => setClaiming(item)}
                    footer={<span className="claim-pill">{itemState(data, item, uid).mine ? 'Yours · change' : 'Claim'}</span>} />
                ))}
              </section>
            )) : (
              <div className="card row" style={{ alignItems: 'center' }}>
                <Boxy size={54} mood="happy" />
                <p className="hint grow">Everything here is taken. Nice work, family! Check back if {person.name} adds more.</p>
              </div>
            )}
            {taken.length > 0 && (
              <details className="taken">
                <summary>Already taken ({taken.length})</summary>
                <div className="list">
                  {taken.map((item) => (
                    <ItemCard key={item.id} item={item} showStatus={showStatus} onClick={() => setClaiming(item)} />
                  ))}
                </div>
              </details>
            )}
          </>
        )}
        {!mine && (() => {
          // Gifts family got this person that aren't on the list (never shown to the person).
          const off = offListOf(data, person);
          return (
            <section className={off.length ? 'card list' : 'list'} style={{ gap: 10 }}>
              {off.length > 0 && <h2 style={{ fontSize: 18 }}>Gifts not on the list</h2>}
              {off.map((g) => {
                const yours = g.giver_id === uid;
                return (
                  <button key={g.id} type="button" className="offlist-row" disabled={!yours}
                    style={{ border: 0, background: 'none', padding: 0, textAlign: 'left', color: 'inherit', font: 'inherit' }}
                    onClick={() => yours && setOffList(g)}>
                    <span className="offlist-icon" style={{ width: 44, height: 44, borderRadius: 12 }}><Icon name="gift" size={22} /></span>
                    <span className="item-body">
                      <span className="item-title">{g.title}</span>
                      <span className="item-meta">
                        {yours ? 'You' : data.profiles[g.giver_id]?.display_name || 'Someone'} · {g.status === 'bought' ? 'bought' : 'planned'}
                        {g.occasion !== 'anytime' ? ' · ' + OCCASION_LABEL[g.occasion] : ''}{yours ? ' · change' : ''}
                      </span>
                    </span>
                  </button>
                );
              })}
              <button type="button" className="offlist-add" onClick={() => setOffList(true)}>
                <Icon name="plus" size={18} stroke={2.6} /> Got {person.name} something not on the list?
              </button>
            </section>
          );
        })()}
        {mine && all.length > 0 && <p className="hint center">Tap a wish to edit it</p>}
        {kind === 'k' && person.managed && (
          <a className="note-card" href={`#/kid/${id}/settings`}>
            <Icon name="phone" size={24} />
            <span>{data.kids.find((k) => k.id === id)?.linked_user_id ? `${person.name} has a login. Manage ${possessive(person.name)} profile.` : `${person.name} got a phone? Manage the profile or give ${person.name} a login.`}</span>
          </a>
        )}
      </main>
      <Nav active={mine && kind === 'u' ? 'me' : 'home'}
        add={person.shielded ? 'add' : kind === 'k' && person.managed ? `add?kid=${id}` : null} />
      {claiming && <ClaimSheet item={claiming} onClose={() => setClaiming(null)} canEdit={canEdit} />}
      {editing && <EditListSheet person={person} onClose={() => setEditing(false)} />}
      {offList && <OffListSheet person={person} gift={offList === true ? undefined : offList} onClose={() => setOffList(null)} />}
    </>
  );
}
