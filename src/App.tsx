import { useEffect, useState } from 'react';
import { useStore } from './store';
import { supabase, configured } from './supabase';
import { go, useRoute } from './lib';
import { Boxy, Spinner } from './components/ui';
import { SignIn, pendingInvite, setPendingInvite } from './screens/SignIn';
import { FamilyStep, NameStep } from './screens/Onboarding';
import { Home } from './screens/Home';
import { Finder } from './screens/Finder';
import { ListScreen } from './screens/ListScreen';
import { ItemForm } from './screens/ItemForm';
import { ImportList } from './screens/ImportList';
import { CheckList } from './screens/CheckList';
import { Shopping } from './screens/Shopping';
import { Events } from './screens/Events';
import { Family } from './screens/Family';
import { AddKid, KidSettings } from './screens/Kids';
import { GroupGift } from './screens/GroupGift';
import { Thanks } from './screens/Thanks';
import { Install } from './screens/Install';
import { appTheme } from './theme';
import { cleanSharedTitle, routeFor } from './share';

const KID_LINK = 'wishbox-pending-kid-link';

export function App() {
  const route = useRoute();
  const { session, authReady, me, data, noFamily, error, toastMsg, dismissToast, reload, switchFamily, toast } = useStore();
  const [kidMsg, setKidMsg] = useState<string | null>(null);

  // The whole app dresses up for the season (Christmas in December).
  useEffect(() => { document.body.dataset.theme = appTheme(); }, [route]);

  // Remember invite links across the sign-in step.
  useEffect(() => {
    if (route[0] === 'join' && route[1]) setPendingInvite(route[1]);
    if (route[0] === 'kidjoin' && route[1]) localStorage.setItem(KID_LINK, route[1]);
  }, [route]);

  // Links shared into the app from another app (Android share sheet): a whole list goes to
  // the importer, a single product opens ready to add.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const url = q.get('url'), text = q.get('text'), title = q.get('title');
    if (!url && !text && !title) return;
    const all = [url, text].filter(Boolean).join(' ') || title || '';
    // The product's name: from the shared text ("Check out X on Amazon https://…"), else the title.
    const name = cleanSharedTitle(text) ? text : title;
    const dest = routeFor(all, 'share', name);
    window.history.replaceState(null, '', window.location.pathname + '#/' + (dest ?? ''));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, []);

  // Signed in with a pending invite while already in a family: join it too.
  useEffect(() => {
    const code = pendingInvite();
    if (!session || !me?.display_name || !data || !code) return;
    setPendingInvite(null);
    supabase.rpc('join_family', { p_code: code }).then(({ data: fid, error: err }) => {
      if (err) { toast(err.message); return; }
      const fam = data.families.find((f) => f.id === fid);
      // Opening the invite link again when you're already in: say so, don't jump around.
      if (fam) { toast(`You're already in ${fam.name}`); if (fid !== data.family.id) switchFamily(fid as string); return; }
      switchFamily(fid as string);
      toast('Joined!');
      go('');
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
    case 'check':
      screen = <CheckList key={window.location.hash} />; break;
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
    case 'finder':
      screen = <Finder />; break;
    case 'thanks':
      screen = <Thanks key={window.location.hash} />; break;
    case 'install':
      screen = <Install />; break;
    default:
      screen = <Home />;
  }

  return (
    <>
      {screen}
      {kidMsg && <div className="toast" role="status" onClick={() => setKidMsg(null)}>{kidMsg}</div>}
      {toastMsg && (
        <div className={'toast' + (toastMsg.action ? ' toast-action' : '')} role="status">
          <span>{toastMsg.msg}</span>
          {toastMsg.action && (
            <button type="button" onClick={() => { const a = toastMsg.action!; dismissToast(); a.run(); }}>{toastMsg.action.label}</button>
          )}
        </div>
      )}
    </>
  );
}
