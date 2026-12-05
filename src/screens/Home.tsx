import { useStore } from '../store';
import { Avatar, Boxy, Empty, Icon, Nav } from '../components/ui';
import { StringLights, ThemeBadge } from '../components/Festive';
import { appTheme, listTheme } from '../theme';
import { ageOn, daysUntilChristmas, itemState, nextBirthday, shortDate, daysBetween, go } from '../lib';
import type { Person } from '../types';

export function Home() {
  const { data, me, people, session } = useStore();
  if (!data || !me) return null;
  const uid = session!.user.id;
  const live = data.items.filter((i) => !i.deleted_at);

  const itemsOf = (p: Person) => live.filter((i) => (p.kind === 'u' ? i.owner_id === p.id : i.kid_id === p.id));

  const others = people.filter((p) => !p.isMe);
  const myIds = new Set(data.claims.filter((c) => c.user_id === uid).map((c) => c.item_id));
  for (const g of data.groups) {
    if (g.organizer_id === uid || data.groupMembers.some((m) => m.group_id === g.id && m.user_id === uid && m.status === 'in')) myIds.add(g.item_id);
  }
  const covered = others.filter((p) => data.items.some((i) => myIds.has(i.id) && (p.kind === 'u' ? i.owner_id === p.id : i.kid_id === p.id)));
  const notCovered = others.filter((p) => !covered.includes(p));
  const days = daysUntilChristmas();
  const myCount = live.filter((i) => i.owner_id === uid).length;

  const sub = (p: Person) => {
    if (p.isMe) return 'You';
    if (p.kind === 'k') {
      const age = ageOn(p.birthday);
      return (age != null ? `Age ${age}` : 'Kid') + (p.managed ? ' · yours' : '');
    }
    const b = nextBirthday(p.birthday);
    if (b && daysBetween(new Date(), b) <= 45) return 'Bday · ' + shortDate(b);
    const fresh = itemsOf(p).some((i) => Date.now() - new Date(i.created_at).getTime() < 36 * 3600e3);
    return fresh ? 'New wish today' : '';
  };

  const xmas = appTheme() === 'christmas';

  const ordered = [...people].sort((a, b) => Number(a.isMe) - Number(b.isMe));

  return (
    <>
      <main className="screen">
        {xmas ? (
          <div className="xmas-hero">
            <div className="top">
              <div className="top-text">
                <span className="top-sub">{data.family.name}</span>
                <h1 style={{ fontSize: 30 }}>{days === 0 ? 'Merry Christmas' : 'Hi'}, {me.display_name}!</h1>
              </div>
              <Boxy size={84} outfit="santa" mood="happy" bounce />
              <button type="button" className="icon-btn" aria-label="You and your family"
                style={{ borderRadius: '50%', width: 48, height: 48, background: me.color }}
                onClick={() => go('family')}>
                <span style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{me.display_name[0]?.toUpperCase()}</span>
              </button>
            </div>
            <StringLights />
          </div>
        ) : (
          <div className="top">
            <div className="top-text">
              <span className="top-sub">{data.family.name}</span>
              <h1 style={{ fontSize: 30 }}>Hi {me.display_name}!</h1>
            </div>
            <button type="button" className="icon-btn" aria-label="You and your family"
              style={{ borderRadius: '50%', width: 48, height: 48, background: me.color }}
              onClick={() => go('family')}>
              <span style={{ fontFamily: 'var(--head)', fontSize: 22 }}>{me.display_name[0]?.toUpperCase()}</span>
            </button>
          </div>
        )}

        <div className="countdown">
          <div className="countdown-num"><b>{days}</b><small>{xmas ? (days === 1 ? 'SLEEP' : 'SLEEPS') : days === 1 ? 'DAY' : 'DAYS'}</small></div>
          <div>
            <h2 style={{ fontSize: 20 }}>{days === 0 ? 'Merry Christmas!' : xmas ? 'Till Christmas' : 'Christmas'}</h2>
            <p>
              {others.length === 0
                ? 'Invite the family so you can see their lists.'
                : `You've covered ${covered.length} of ${others.length} ${others.length === 1 ? 'person' : 'people'}.` +
                  (notCovered.length ? ` ${listNames(notCovered.map((p) => p.name))} still ${notCovered.length === 1 ? 'needs' : 'need'} a gift from you.` : ' Nice work!')}
            </p>
          </div>
        </div>

        <div className="section-head">
          <h2>Everyone's lists</h2>
          <span>{people.length} {people.length === 1 ? 'person' : 'people'}</span>
        </div>

        {others.length === 0 && (
          <Empty title="It's just you so far" mood="peek">
            <p>Send your family the invite link and their lists will show up here.</p>
            <button className="btn btn-primary" onClick={() => go('family')}><Icon name="users" /> Invite family</button>
          </Empty>
        )}

        <div className="people">
          {ordered.map((p) => {
            const items = itemsOf(p);
            const showClaims = !p.shielded;
            const open = items.filter((i) => !itemState(data, i, uid).full).length;
            const pct = items.length ? Math.round(((items.length - open) / items.length) * 100) : 0;
            return (
              <a key={p.key} className="person" href={p.isMe && p.kind === 'u' ? '#/me' : `#/${p.kind === 'u' ? 'p' : 'k'}/${p.id}`}>
                {!p.isMe && <ThemeBadge theme={listTheme(p)} />}
                <div className="person-top">
                  <Avatar name={p.name} color={p.color} />
                  <span style={{ minWidth: 0 }}><b>{p.isMe ? 'You' : p.name}</b><small>{sub(p)}</small></span>
                </div>
                <span className="person-count">
                  {items.length} {items.length === 1 ? 'wish' : 'wishes'}
                  {showClaims && items.length > 0 && <> · <span style={{ color: 'var(--mint)' }}>{open} open</span></>}
                </span>
                {showClaims
                  ? <div className="bar"><div style={{ width: pct + '%' }} /></div>
                  : <div className="bar" style={{ background: 'repeating-linear-gradient(45deg,#EDE8FF 0 6px,#F6F3FF 6px 12px)' }} />}
              </a>
            );
          })}
        </div>

        {myCount < 5 && (
          <a className="note-card" href="#/me">
            <Icon name="heart" size={26} />
            <span>{xmas && 'Elf tip: '}{myCount === 0 ? 'Your list is empty. Add a few wishes so people know what you like.' : `Your list has ${myCount} ${myCount === 1 ? 'wish' : 'wishes'}. Add a few more so people have choices.`}</span>
          </a>
        )}
      </main>
      <Nav active="home" />
    </>
  );
}

function listNames(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return names.slice(0, 2).join(', ') + ` and ${names.length - 2} more`;
}
