import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { Avatar, BirthdayPicker, Boxy, Icon, Nav, Thumb } from '../components/ui';
import { supabase } from '../supabase';
import { tintFor } from '../components/ItemCard';
import { StringLights, ThemeBadge } from '../components/Festive';
import { appTheme, listTheme } from '../theme';
import { BDAY_WINDOW, giftPlan, thanksSeason } from '../needs';
import { ageOn, itemState, nextBirthday, shortDate, daysBetween, go, possessive } from '../lib';
import { copySigninPass, isMobile, isStandalone } from '../pass';
import { inviteUrl } from './Family';
import type { Person } from '../types';
import { canShareInto, clipboardReadable, readClipboard, routeFor, useCameBack } from '../share';

const INSTALL_SEEN = 'wishbox-install-seen';
const BDAY_ASKED = 'wishbox-birthday-asked';

const PASTE_NO = 'wishbox-paste-card-no';
const SHARE_TIP = 'wishbox-share-tip-seen';

/** Installed on Android, Wishbox is in every store's Share list. Say so once. */
function ShareTip({ onHide }: { onHide: () => void }) {
  const hide = () => { localStorage.setItem(SHARE_TIP, '1'); onHide(); };
  return (
    <div className="tip-banner" role="region" aria-label="Tip">
      <Icon name="share" size={20} stroke={2.4} />
      <span className="grow">Shopping? In any store app tap <b>Share</b>, then <b>Wishbox</b>. It opens ready to add.</span>
      <button type="button" className="tip-ok" onClick={hide}>Got it</button>
    </div>
  );
}
// Shown once per app launch, and again each time they come back from another app.
let pasteShownThisLaunch = false;

/** iPhone can't put Wishbox in the Share list, so: copy the link in the store, come back, one tap. */
function usePasteCard(blocked: boolean) {
  const eligible = isMobile() && !canShareInto() && clipboardReadable() && Number(localStorage.getItem(PASTE_NO) ?? 0) < 3;
  const [show, setShow] = useState(() => eligible && !blocked && !pasteShownThisLaunch);
  useEffect(() => { if (show) pasteShownThisLaunch = true; }, [show]);
  useCameBack(() => { if (eligible && !blocked) setShow(true); });
  return [show, setShow] as const;
}

function PasteCard({ onHide }: { onHide: () => void }) {
  const { toast } = useStore();
  async function paste() {
    const t = await readClipboard();
    if (t == null) { toast("Your phone didn't let Boxy paste. Tap + and paste the link there."); return; }
    const dest = routeFor(t, 'paste');
    if (!dest) { toast('Nothing copied yet. In the store, tap Share, then Copy.'); return; }
    localStorage.setItem(PASTE_NO, '0');
    onHide();
    go(dest);
  }
  return (
    <div className="paste-card" role="region" aria-label="Add what you copied">
      <Boxy size={36} mood="peek" />
      <div className="grow">
        <b>Copied a link in a store?</b>
        <small>In the store tap Share, then Copy.</small>
      </div>
      <button type="button" className="btn btn-small btn-primary" onClick={paste}>Add it</button>
      <button type="button" className="icon-btn close-x" aria-label="Not now" onClick={() => {
        localStorage.setItem(PASTE_NO, String(Number(localStorage.getItem(PASTE_NO) ?? 0) + 1));
        onHide();
      }}><Icon name="close" size={20} stroke={2.6} /></button>
    </div>
  );
}

/** One-time question for people who joined before Wishbox asked for birthdays. */
function BirthdayCard({ onDone }: { onDone: () => void }) {
  const { me, reload, toast } = useStore();
  const [bday, setBday] = useState('');
  const [busy, setBusy] = useState(false);
  const done = () => { localStorage.setItem(BDAY_ASKED, '1'); onDone(); };
  return (
    <div className="card list bday-ask">
      <div className="row" style={{ alignItems: 'center' }}>
        <Boxy size={48} outfit="party" />
        <b className="grow">When's your birthday? Family will know when to start shopping.</b>
        <button className="icon-btn close-x" aria-label="Not now" onClick={done}><Icon name="close" size={20} stroke={2.6} /></button>
      </div>
      <BirthdayPicker value={bday} onChange={setBday} />
      {bday && (
        <button className="btn btn-primary btn-block" disabled={busy} onClick={async () => {
          setBusy(true);
          const { error } = await supabase.from('profiles').update({ birthday: bday }).eq('id', me!.id);
          setBusy(false);
          if (error) { toast(error.message); return; }
          await reload();
          toast('Saved. Happy early birthday!');
          done();
        }}>Save my birthday</button>
      )}
    </div>
  );
}

export function Home() {
  const { data, me, people, session, toast, personFor } = useStore();
  const [installCard, setInstallCard] = useState(() => isMobile() && !isStandalone() && !localStorage.getItem(INSTALL_SEEN));
  const [askBday, setAskBday] = useState(() => !localStorage.getItem(BDAY_ASKED));
  const [pasteCard, setPasteCard] = usePasteCard(installCard);
  const [shareTip, setShareTip] = useState(() => canShareInto() && !localStorage.getItem(SHARE_TIP));
  if (!data || !me) return null;
  const uid = session!.user.id;
  const live = data.items.filter((i) => !i.deleted_at);
  const itemsOf = (p: Person) => live.filter((i) => (p.kind === 'u' ? i.owner_id === p.id : i.kid_id === p.id));

  const { others, needs, covered, bdayCards, xDays, xmasSoon, xCovered, xNeed } = giftPlan(data, people, uid);
  const xWho = xNeed.length > 3 ? xNeed.slice(0, 2).map((p) => p.name).join(', ') + ` +${xNeed.length - 2} more` : xNeed.map((p) => p.name).join(', ');

  const toThank = data.received.filter((g) => !g.thanked_at).length;

  const xmas = appTheme() === 'christmas';
  // Boxy shows how you're doing: peeking while people still need a gift from you,
  // cheering once everyone's covered, napping once every gift is bought too.
  const stillToBuy = data.claims.some((c) => c.user_id === uid && c.status === 'planned' && !data.items.find((i) => i.id === c.item_id)?.deleted_at)
    || data.groups.some((g) => g.organizer_id === uid && g.status === 'open')
    || data.offList.some((g) => g.giver_id === uid && g.status === 'planned');
  const boxyMood = others.length === 0 ? 'happy' : needs.length > 0 ? 'peek' : stillToBuy ? 'happy' : 'sleep';
  const boxySays = others.length === 0 ? '' : needs.length > 0
    ? `${needs.length} ${needs.length === 1 ? 'person still needs' : 'people still need'} a gift from you`
    : stillToBuy ? "Everyone's covered! Now just buy the rest." : 'All covered and bought. Boxy can nap.';
  // One light per person: lit once you've got them covered.
  const bulbs = others.map((p) => ({ name: p.name, lit: !needs.some((n) => n.person.key === p.key) }));
  // Group gifts someone asked me to chip in on, still unanswered.
  const invites = data.groupMembers.filter((m) => m.user_id === uid && m.status === 'invited').flatMap((m) => {
    const g = data.groups.find((x) => x.id === m.group_id);
    const it = g && data.items.find((i) => i.id === g.item_id);
    return g && it ? [{ m, g, it }] : [];
  });
  // Needs grouped by occasion: each birthday on its own, then Christmas.
  const needGroups: { key: string; occasion: string; title: string; needs: typeof needs }[] = [];
  for (const n of needs) {
    const key = n.occasion === 'birthday' ? 'b:' + n.person.key : 'xmas';
    let grp = needGroups.find((x) => x.key === key);
    if (!grp) {
      grp = { key, occasion: n.occasion, title: n.occasion === 'birthday' ? `${possessive(n.person.name)} birthday · ${n.days === 0 ? 'today' : `in ${n.days} ${n.days === 1 ? 'day' : 'days'}`}` : `Christmas · in ${n.days} ${n.days === 1 ? 'day' : 'days'}`, needs: [] };
      needGroups.push(grp);
    }
    grp.needs.push(n);
  }
  const myCount = live.filter((i) => i.owner_id === uid).length;
  const ordered = [...people].sort((a, b) => Number(a.isMe) - Number(b.isMe));

  const sub = (p: Person) => {
    if (p.isMe) return 'Your list';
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
              <span title={boxySays}><Boxy size={72} outfit="santa" mood={boxyMood} bounce={boxyMood !== 'sleep'} label={boxySays || undefined} /></span>
              {meButton}
            </div>
            <StringLights people={bulbs.length ? bulbs : undefined} />
            {bulbs.length > 0 && (
              <span className="lights-caption">
                {needs.length === 0 ? `All ${bulbs.length} lights on! ` : `${bulbs.length - needs.length} of ${bulbs.length} lights on. `}
                {boxySays}
              </span>
            )}
          </div>
        ) : (
          <div className="top">
            <div className="top-text">
              <span className="top-sub">{data.family.name}</span>
              <h1 style={{ fontSize: 28 }}>Hi {me.display_name}!</h1>
              {boxySays && <span className="top-sub">{boxySays}</span>}
            </div>
            <Boxy size={56} mood={boxyMood} bounce={boxyMood !== 'sleep'} />
            {meButton}
          </div>
        )}

        {(xmasSoon || bdayCards.length > 0) && others.length > 0 && (
          <div className="occasions" aria-label="Coming up">
            {[
              ...bdayCards.map((b) => ({ key: b.person.key, days: b.days, unit: b.days === 1 ? 'day' : 'days', title: possessive(b.person.name) + ' birthday', sub: b.days === 0 ? 'Today!' : b.done ? "You're covered" : 'Not picked yet', href: `#/${b.person.kind === 'u' ? 'p' : 'k'}/${b.person.id}?for=birthday`, tone: 'bday', who: '' })),
              ...(xmasSoon ? [{ key: 'xmas', days: xDays, unit: xmas ? (xDays === 1 ? 'sleep' : 'sleeps') : xDays === 1 ? 'day' : 'days', title: 'Christmas', sub: `${xCovered} of ${others.length} covered`, href: '#/finder', tone: 'xmas', who: xWho }] : []),
            ].sort((a, z) => a.days - z.days).map((o) => (
              <a key={o.key} className={'occasion occasion-' + o.tone} href={o.href ? o.href : undefined}>
                <span className="occasion-num"><b>{o.days}</b><small>{o.unit}</small></span>
                <span className="occasion-text"><b>{o.title}</b><small>{o.sub}</small></span>
                {o.who && <span className="occasion-who"><small>Still to get</small><b>{o.who}</b></span>}
                <Icon name="back" size={18} style={{ transform: 'rotate(180deg)', flexShrink: 0, opacity: 0.7 }} />
              </a>
            ))}
          </div>
        )}

        {invites.map(({ m, g, it }) => (
          <a key={m.group_id} className="note-card invite-ask" href={'#/group/' + it.id}>
            <Icon name="users" size={26} />
            <span className="grow"><b>{data.profiles[g.organizer_id]?.display_name ?? 'Someone'}</b> asked you to chip in on "{it.title}" for {personFor(it)?.name ?? 'someone'}.</span>
            <span className="btn btn-small btn-primary">Answer</span>
          </a>
        ))}

        {(toThank > 0 || thanksSeason(people)) && (
          <div className="option thanks-card">
            <a href="#/thanks">
              <span className="option-icon"><Icon name="mail" /></span>
              <span className="grow">
                <b>{toThank > 0 ? `${toThank} ${toThank === 1 ? 'thank-you' : 'thank-yous'} to go` : 'Thank-you list'}</b>
                <small>{toThank > 0 ? 'See who gave what' : 'Remember who gave your kids what'}</small>
              </span>
            </a>
            <button type="button" className="btn btn-small btn-primary" onClick={() => go('thanks?log=1')}><Icon name="camera" size={20} /> Log a gift</button>
          </div>
        )}

        {askBday && !me.birthday && !installCard && !people.some((p) => p.kind === 'k' && p.isMe) && <BirthdayCard onDone={() => setAskBday(false)} />}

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

        {pasteCard && !installCard && <PasteCard onHide={() => setPasteCard(false)} />}
        {shareTip && <ShareTip onHide={() => setShareTip(false)} />}

        {needs.length > 0 && (
          <section className="list" style={{ gap: 10 }}>
            <div className="section-head"><h2>Still need a gift from you</h2><span>{needs.length}</span></div>
            {needGroups.map((grp) => (
              <div key={grp.key} className="list" style={{ gap: 8 }}>
                {needGroups.length > 1 && <h3 className={'occ-head occ-head-' + grp.occasion}>{grp.title}</h3>}
                {grp.needs.map((n) => {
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
                      <span className="need-text"><b>{p.name}</b><small>{needGroups.length > 1 ? extra : `${when} · ${extra}`}</small></span>
                      <span className="need-thumbs" aria-hidden="true">
                        {n.open.slice(0, 3).map((i) => <Thumb key={i.id} src={i.image_url} tint={tintFor(i.id)} size={36} title={i.title} />)}
                      </span>
                      <Icon name="back" size={20} style={{ transform: 'rotate(180deg)', flexShrink: 0, color: 'var(--muted)' }} />
                    </a>
                  );
                })}
              </div>
            ))}
            {needs.some((n) => n.open.length > 0) && (
              <a className="btn btn-primary btn-block" href="#/finder">
                <Icon name="gift" /> Pick gifts for {needs.length === 1 ? needs[0].person.name : 'everyone'}
              </a>
            )}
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
                <div className="person-top">
                  <span className="avatar-wrap">
                    <Avatar name={p.name} color={p.color} />
                    {!p.isMe && <ThemeBadge theme={listTheme(p)} />}
                  </span>
                  <span style={{ minWidth: 0 }}><b>{p.isMe ? 'You' : p.name}</b><small>{sub(p)}</small></span>
                </div>
                <span className="person-count">
                  {items.length} {items.length === 1 ? 'wish' : 'wishes'}
                  {showClaims && items.length > 0 && <> · <span style={{ color: 'var(--mint)' }}>{open} open</span></>}
                </span>
                {showClaims
                  ? <div className="bar"><div style={{ width: pct + '%' }} /></div>
                  : <span className="shield-bar"><Icon name="eyeOff" size={14} /> Shield on</span>}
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
