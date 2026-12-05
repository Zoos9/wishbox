import { useState } from 'react';
import { useStore } from '../store';
import { Avatar, Boxy, Icon, Nav, Thumb } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { StringLights, ThemeBadge } from '../components/Festive';
import { appTheme, daysToBirthday, listTheme } from '../theme';
import { ageOn, daysUntilChristmas, itemState, nextBirthday, shortDate, daysBetween, go, possessive } from '../lib';
import { copySigninPass, isMobile, isStandalone } from '../pass';
import { inviteUrl } from './Family';
import type { Item, Occasion, Person } from '../types';

const INSTALL_SEEN = 'wishbox-install-seen';
/** Show Christmas as "coming up" from late October. */
const XMAS_WINDOW = 60;
/** Show a birthday as "coming up" this many days ahead. */
const BDAY_WINDOW = 45;

interface Need { person: Person; occasion: Exclude<Occasion, 'anytime'>; days: number; open: Item[] }

export function Home() {
  const { data, me, people, session, toast } = useStore();
  const [installCard, setInstallCard] = useState(() => isMobile() && !isStandalone() && !localStorage.getItem(INSTALL_SEEN));
  if (!data || !me) return null;
  const uid = session!.user.id;
  const live = data.items.filter((i) => !i.deleted_at);
  const itemsOf = (p: Person) => live.filter((i) => (p.kind === 'u' ? i.owner_id === p.id : i.kid_id === p.id));

  const others = people.filter((p) => !p.isMe);
  // Wishes I've claimed or am in a group gift for.
  const myIds = new Set(data.claims.filter((c) => c.user_id === uid).map((c) => c.item_id));
  for (const g of data.groups) {
    if (g.organizer_id === uid || data.groupMembers.some((m) => m.group_id === g.id && m.user_id === uid && m.status === 'in')) myIds.add(g.item_id);
  }

  const xDays = daysUntilChristmas();
  const xmasSoon = xDays <= XMAS_WINDOW;
  // A gift counts for an occasion if the wish was for that occasion, or "anytime".
  const coveredFor = (p: Person, occ: Occasion) =>
    itemsOf(p).some((i) => myIds.has(i.id) && (i.occasion === occ || i.occasion === 'anytime'));
  const openFor = (p: Person, occ: Occasion) => itemsOf(p)
    .filter((i) => !itemState(data, i, uid).full && (i.occasion === occ || i.occasion === 'anytime'))
    .sort((a, b) => b.hearts - a.hearts);

  // What's coming up for each person, and whether I've got it covered.
  const needs: Need[] = [];
  const covered: Person[] = [];
  const bdayCards: { person: Person; days: number; done: boolean }[] = [];
  for (const p of others) {
    const upcoming: { occasion: Need['occasion']; days: number }[] = [];
    const b = daysToBirthday(p);
    if (b != null && b <= BDAY_WINDOW) upcoming.push({ occasion: 'birthday', days: b });
    if (xmasSoon) upcoming.push({ occasion: 'christmas', days: xDays });
    upcoming.sort((a, z) => a.days - z.days);
    if (b != null && b <= BDAY_WINDOW) bdayCards.push({ person: p, days: b, done: coveredFor(p, 'birthday') });
    const missing = upcoming.find((u) => !coveredFor(p, u.occasion));
    if (missing) needs.push({ person: p, ...missing, open: openFor(p, missing.occasion) });
    else if (upcoming.length) covered.push(p);
  }
  needs.sort((a, z) => a.days - z.days);
  bdayCards.sort((a, z) => a.days - z.days);
  const xCovered = others.filter((p) => coveredFor(p, 'christmas')).length;

  const xmas = appTheme() === 'christmas';
  const myCount = live.filter((i) => i.owner_id === uid).length;
  const ordered = [...people].sort((a, b) => Number(a.isMe) - Number(b.isMe));

  const sub = (p: Person) => {
    if (p.isMe) return 'You';
    if (p.kind === 'k') {
      const age = ageOn(p.birthday);
      return (age != null ? `Age ${age}` : 'Kid') + (p.managed ? ' · you manage' : '');
    }
    const b = nextBirthday(p.birthday);
    if (b && daysBetween(new Date(), b) <= BDAY_WINDOW) return 'Birthday ' + shortDate(b);
    const fresh = itemsOf(p).some((i) => Date.now() - new Date(i.created_at).getTime() < 36 * 3600e3);
    return fresh ? 'New wish today' : '';
  };

  async function invite() {
    if (!data?.inviteCode) return;
    const link = inviteUrl(data.inviteCode);
    const text = `Join ${data.family.name} on Wishbox, our family wish list app:`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Wishbox', text, url: link }); return; } catch { return; }
    }
    try { await navigator.clipboard.writeText(link); toast('Invite link copied. Paste it in a text to family.'); } catch { go('family'); }
  }

  const meButton = (
    <button type="button" className="me-btn" onClick={() => go('family')}>
      <span className="avatar" style={{ width: 44, height: 44, background: me.color, fontSize: 20 }}>{me.display_name[0]?.toUpperCase()}</span>
      <span>Me &amp; family</span>
    </button>
  );

  return (
    <>
      <main className="screen">
        {xmas ? (
          <div className="xmas-hero">
            <div className="top">
              <div className="top-text">
                <span className="top-sub">{data.family.name}</span>
                <h1 style={{ fontSize: 28 }}>{xDays === 0 ? 'Merry Christmas' : 'Hi'}, {me.display_name}!</h1>
              </div>
              <Boxy size={72} outfit="santa" mood="happy" bounce />
              {meButton}
            </div>
            <StringLights />
          </div>
        ) : (
          <div className="top">
            <div className="top-text">
              <span className="top-sub">{data.family.name}</span>
              <h1 style={{ fontSize: 28 }}>Hi {me.display_name}!</h1>
            </div>
            {meButton}
          </div>
        )}

        {(xmasSoon || bdayCards.length > 0) && others.length > 0 && (
          <div className="occasions" aria-label="Coming up">
            {[
              ...bdayCards.map((b) => ({ key: b.person.key, days: b.days, unit: b.days === 1 ? 'day' : 'days', title: possessive(b.person.name) + ' birthday', sub: b.days === 0 ? 'Today!' : b.done ? "You're covered" : "You haven't picked yet", href: `#/${b.person.kind === 'u' ? 'p' : 'k'}/${b.person.id}?for=birthday`, tone: 'bday' })),
              ...(xmasSoon ? [{ key: 'xmas', days: xDays, unit: xmas ? (xDays === 1 ? 'sleep' : 'sleeps') : xDays === 1 ? 'day' : 'days', title: 'Christmas', sub: `${xCovered} of ${others.length} covered`, href: '', tone: 'xmas' }] : []),
            ].sort((a, z) => a.days - z.days).map((o) => (
              <a key={o.key} className={'occasion occasion-' + o.tone} href={o.href ? o.href : undefined}>
                <span className="occasion-num"><b>{o.days}</b><small>{o.unit}</small></span>
                <span className="occasion-text"><b>{o.title}</b><small>{o.sub}</small></span>
              </a>
            ))}
          </div>
        )}

        {installCard && (
          <div className="note-card install-card">
            <Boxy size={46} mood="wow" />
            <span className="grow">Put Wishbox on your home screen so it opens like an app.</span>
            <button className="btn btn-small btn-primary" onClick={() => {
              copySigninPass();
              localStorage.setItem(INSTALL_SEEN, '1');
              setInstallCard(false);
              go('install');
            }}>Show me how</button>
            <button className="icon-btn close-x" aria-label="Not now"
              onClick={() => { localStorage.setItem(INSTALL_SEEN, '1'); setInstallCard(false); }}>
              <Icon name="close" size={20} stroke={2.6} />
            </button>
          </div>
        )}

        {needs.length > 0 && (
          <section className="list" style={{ gap: 10 }}>
            <div className="section-head"><h2>Still need a gift from you</h2><span>{needs.length}</span></div>
            {needs.map((n) => {
              const p = n.person;
              const when = n.occasion === 'birthday'
                ? `Birthday ${shortDate(nextBirthday(p.birthday)!)}`
                : 'Christmas';
              const extra = itemsOf(p).length === 0 ? 'no wishes yet'
                : n.open.length === 0 ? 'everything is taken, ask around'
                  : `${n.open.length} open ${n.open.length === 1 ? 'wish' : 'wishes'}`;
              return (
                <a key={p.key} className="need" href={`#/${p.kind === 'u' ? 'p' : 'k'}/${p.id}?for=${n.occasion}`}>
                  <Avatar name={p.name} color={p.color} size={44} />
                  <span className="need-text"><b>{p.name}</b><small>{when} · {extra}</small></span>
                  <span className="need-thumbs" aria-hidden="true">
                    {n.open.slice(0, 3).map((i) => <Thumb key={i.id} src={i.image_url} tint={tintFor(i.id)} size={36} />)}
                  </span>
                  <Icon name="back" size={20} style={{ transform: 'rotate(180deg)', flexShrink: 0, color: 'var(--muted)' }} />
                </a>
              );
            })}
          </section>
        )}

        {covered.length > 0 && (
          <div className="covered">
            <span className="covered-title"><Icon name="check" size={18} stroke={3} /> You've got these covered</span>
            <div className="covered-names">
              {covered.map((p) => (
                <a key={p.key} href={`#/${p.kind === 'u' ? 'p' : 'k'}/${p.id}`} className="covered-chip">
                  <Avatar name={p.name} color={p.color} size={26} /> {p.name}
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="section-head">
          <h2>Everyone's lists</h2>
          <span>{people.length} {people.length === 1 ? 'person' : 'people'}</span>
        </div>

        {others.length === 0 && (
          <div className="card row" style={{ alignItems: 'center' }}>
            <Boxy size={60} mood="peek" />
            <p className="hint grow">It's just you so far. Send your family the invite link and their lists show up here.</p>
          </div>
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
          {data.inviteCode && (
            <button type="button" className="person invite-tile" onClick={invite}>
              <Icon name="users" size={28} />
              <b>Invite someone</b>
              <small>Send the family link</small>
            </button>
          )}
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
