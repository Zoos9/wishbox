import { useEffect, useState } from 'react';
import { useStore } from './store';
import { supabase, configured } from './supabase';
import { go, useRoute } from './lib';
import { Boxy, Spinner } from './components/ui';
import { SignIn, pendingInvite, setPendingInvite } from './screens/SignIn';
import { FamilyStep, NameStep } from './screens/Onboarding';
import { Home } from './screens/Home';
import { ListScreen } from './screens/ListScreen';
import { ItemForm } from './screens/ItemForm';
import { ImportList } from './screens/ImportList';
import { Shopping } from './screens/Shopping';
import { Events } from './screens/Events';
import { Family } from './screens/Family';
import { AddKid, KidSettings } from './screens/Kids';
import { GroupGift } from './screens/GroupGift';
import { Install, isStandalone } from './screens/Install';
import { appTheme } from './theme';

const KID_LINK = 'wishbox-pending-kid-link';

export function App() {
  const route = useRoute();
  const { session, authReady, me, data, noFamily, error, toastMsg, reload, switchFamily, toast } = useStore();
  const [kidMsg, setKidMsg] = useState<string | null>(null);

  // The whole app dresses up for the season (Christmas in December).
  useEffect(() => { document.body.dataset.theme = appTheme(); }, [route]);

  // Remember invite links across the sign-in step.
  useEffect(() => {
    if (route[0] === 'join' && route[1]) setPendingInvite(route[1]);
    if (route[0] === 'kidjoin' && route[1]) localStorage.setItem(KID_LINK, route[1]);
  }, [route]);

  // Links shared into the app from another app (Android share sheet).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const shared = q.get('url') || q.get('text') || q.get('title');
    if (shared) {
      // A whole Amazon list goes to the importer, anything else to "New wish".
      const all = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
      const isList = /amazon\.[a-z.]+\/(hz\/wishlist|wishlist|registry)/i.test(all) || (all.match(/https?:\/\//g) ?? []).length > 1;
      const dest = isList ? '#/import?text=' + encodeURIComponent(all) : '#/add?url=' + encodeURIComponent(shared);
      window.history.replaceState(null, '', window.location.pathname + dest);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  }, []);

  // Signed in with a pending invite while already in a family: join it too.
  useEffect(() => {
    const code = pendingInvite();
    if (!session || !me?.display_name || !data || !code) return;
    setPendingInvite(null);
    supabase.rpc('join_family', { p_code: code }).then(({ data: fid, error: err }) => {
      if (err) toast(err.message);
      else { switchFamily(fid as string); toast('Joined!'); go(''); }
    });
  }, [session, me, data, switchFamily, toast]);

  // Kid login link
  useEffect(() => {
    const code = localStorage.getItem(KID_LINK);
    if (!session || !me || !code) return;
    localStorage.removeItem(KID_LINK);
    supabase.rpc('claim_kid_link', { p_code: code }).then(async ({ data: fid, error: err }) => {
      if (err) { setKidMsg(err.message); return; }
      switchFamily(fid as string);
      await reload();
      go('me');
    });
  }, [session, me, reload, switchFamily]);

  if (!configured) {
    return <main className="screen no-nav"><Boxy size={100} mood="sleep" /><p className="hint">Wishbox isn't connected to its database yet.</p></main>;
  }
  if (!authReady) return <Spinner />;
  if (!session) {
    return <SignIn inviteCode={route[0] === 'join' ? route[1] ?? null : pendingInvite()}
      kidCode={route[0] === 'kidjoin' ? route[1] ?? null : localStorage.getItem(KID_LINK)} />;
  }
  if (error && !data) {
    return (
      <main className="screen no-nav">
        <div className="center"><Boxy size={100} mood="sleep" /></div>
        <p className="error">Couldn't load your family: {error}</p>
        <button className="btn btn-primary" onClick={() => reload()}>Try again</button>
      </main>
    );
  }
  if (!me) return <Spinner />;
  if (!me.display_name) return <NameStep />;
  if (noFamily) return <FamilyStep />;
  if (!data) return <Spinner />;

  const uid = session.user.id;
  const myKid = data.kids.find((k) => k.linked_user_id === uid);

  let screen;
  switch (route[0]) {
    case undefined:
    case 'join':
    case 'kidjoin':
      screen = <Home />; break;
    case 'me':
      screen = myKid ? <ListScreen key={'k' + myKid.id} kind="k" id={myKid.id} /> : <ListScreen key="me" kind="u" id={uid} />; break;
    case 'p':
      screen = <ListScreen key={'p' + route[1]} kind="u" id={route[1]} />; break;
    case 'k':
      screen = <ListScreen key={'k' + route[1]} kind="k" id={route[1]} />; break;
    case 'kid':
      screen = route[1] === 'new' ? <AddKid /> : <KidSettings key={route[1]} kidId={route[1]} />; break;
    case 'add':
      screen = <ItemForm key={window.location.hash} />; break;
    case 'import':
      screen = <ImportList key={window.location.hash} />; break;
    case 'edit':
      screen = <ItemForm key={'e' + route[1]} editId={route[1]} />; break;
    case 'shopping':
      screen = <Shopping />; break;
    case 'events':
      screen = <Events />; break;
    case 'family':
      screen = <Family />; break;
    case 'group':
      screen = <GroupGift key={route[1]} itemId={route[1]} />; break;
    case 'install':
      screen = <Install />; break;
    default:
      screen = <Home />;
  }

  return (
    <>
      {screen}
      {kidMsg && <div className="toast" role="status" onClick={() => setKidMsg(null)}>{kidMsg}</div>}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      <InstallNudge />
    </>
  );
}

/** First visit in a phone browser: offer the home-screen guide once. */
function InstallNudge() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const mobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
    if (mobile && !isStandalone() && !localStorage.getItem('wishbox-install-seen')) {
      const t = setTimeout(() => setShow(true), 2500);
      return () => clearTimeout(t);
    }
  }, []);
  if (!show || window.location.hash.includes('install')) return null;
  return (
    <div className="toast" style={{ display: 'flex', gap: 10, alignItems: 'center', bottom: 'calc(96px + var(--safe-b))' }}>
      <span>Add Wishbox to your home screen?</span>
      <button className="btn btn-small btn-ribbon" onClick={() => { setShow(false); go('install'); }}>Show me</button>
      <button className="link-btn" style={{ color: '#D9D3F2' }} aria-label="Not now"
        onClick={() => { localStorage.setItem('wishbox-install-seen', '1'); setShow(false); }}>✕</button>
    </div>
  );
}
