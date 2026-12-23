import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type {
  Claim, Family, GiftGroup, GroupMember, Item, Kid, KidManager, LinkedList, Member, OffListGift, Person, Profile, ReceivedGift,
} from './types';

export interface FamilyData {
  family: Family;
  families: Family[];
  members: Member[];
  profiles: Record<string, Profile>;
  kids: Kid[];
  kidManagers: KidManager[];
  items: Item[];
  claims: Claim[];
  groups: GiftGroup[];
  groupMembers: GroupMember[];
  inviteCode: string | null;
  /** Amazon lists that lists I can edit came from (only their editors can see these). */
  linkedLists: LinkedList[];
  /** Gifts for people that aren't on their lists (never includes gifts for me). */
  offList: OffListGift[];
  /** Presents that I or the kids I manage were given, for the thank-you list. */
  received: ReceivedGift[];
}

interface Store {
  session: Session | null;
  authReady: boolean;
  me: Profile | null;
  data: FamilyData | null;
  loading: boolean;
  error: string | null;
  noFamily: boolean;
  reload: () => Promise<void>;
  switchFamily: (id: string) => void;
  people: Person[];
  personFor: (item: Item) => Person | undefined;
  nameOf: (userId: string) => string;
  /** Show a short message. With an action (e.g. Undo) it stays up a little longer. */
  toast: (msg: string, action?: ToastAction) => void;
  toastMsg: { msg: string; action?: ToastAction } | null;
  dismissToast: () => void;
}

export interface ToastAction { label: string; run: () => void | Promise<void> }

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

/** Throws a friendly error from a Supabase result. */
export function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

const FAMILY_KEY = 'wishbox-family';

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [me, setMe] = useState<Profile | null>(null);
  const [data, setData] = useState<FamilyData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noFamily, setNoFamily] = useState(false);
  const [familyId, setFamilyId] = useState<string | null>(() => localStorage.getItem(FAMILY_KEY));
  const [toastMsg, setToastMsg] = useState<Store['toastMsg']>(null);
  const toastTimer = useRef<number>();

  const toast = useCallback((msg: string, action?: ToastAction) => {
    setToastMsg({ msg, action });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), action ? 5500 : 2600);
  }, []);
  const dismissToast = useCallback(() => { window.clearTimeout(toastTimer.current); setToastMsg(null); }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const uid = session?.user.id ?? null;

  const reload = useCallback(async () => {
    if (!uid) { setMe(null); setData(null); return; }
    setLoading(true);
    try {
      const profileRows = must(await supabase.from('profiles').select('*'));
      const mine = (profileRows as Profile[]).find((p) => p.id === uid) ?? null;
      setMe(mine);

      const fams = must(await supabase.from('families').select('*').order('created_at')) as Family[];
      if (fams.length === 0) { setNoFamily(true); setData(null); return; }
      setNoFamily(false);
      const family = fams.find((f) => f.id === familyId) ?? fams[0];

      const [members, kids, items, claims, groups, invite, linked, offList, received] = await Promise.all([
        supabase.from('family_members').select('*').eq('family_id', family.id),
        supabase.from('kids').select('*').eq('family_id', family.id).order('created_at'),
        supabase.from('items').select('*').eq('family_id', family.id),
        supabase.from('claims').select('*'),
        supabase.from('gift_groups').select('*'),
        supabase.from('family_invites').select('code').eq('family_id', family.id).maybeSingle(),
        supabase.from('linked_lists').select('*').eq('family_id', family.id).order('created_at'),
        supabase.from('off_list_gifts').select('*').eq('family_id', family.id).order('created_at'),
        supabase.from('received_gifts').select('*').eq('family_id', family.id).order('created_at', { ascending: false }),
      ]);
      const kidRows = must(kids) as Kid[];
      const kidIds = kidRows.map((k) => k.id);
      const [km, gm] = await Promise.all([
        kidIds.length
          ? supabase.from('kid_managers').select('*').in('kid_id', kidIds)
          : Promise.resolve({ data: [], error: null }),
        supabase.from('gift_group_members').select('*'),
      ]);
      const itemRows = must(items) as Item[];
      const itemIds = new Set(itemRows.map((i) => i.id));
      const groupRows = (must(groups) as GiftGroup[]).filter((g) => itemIds.has(g.item_id));
      const groupIds = new Set(groupRows.map((g) => g.id));
      const profiles: Record<string, Profile> = {};
      for (const p of profileRows as Profile[]) profiles[p.id] = p;

      setData({
        family,
        families: fams,
        members: must(members) as Member[],
        profiles,
        kids: kidRows,
        kidManagers: must(km) as KidManager[],
        items: itemRows,
        claims: (must(claims) as Claim[]).filter((c) => itemIds.has(c.item_id)),
        groups: groupRows,
        groupMembers: (must(gm) as GroupMember[]).filter((m) => groupIds.has(m.group_id)),
        inviteCode: invite.data?.code ?? null,
        // Not fatal if it fails: the rest of the app works without it.
        linkedLists: (linked.data ?? []) as LinkedList[],
        offList: (offList.data ?? []) as OffListGift[],
        received: (received.data ?? []) as ReceivedGift[],
      });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [uid, familyId]);

  useEffect(() => { reload(); }, [reload]);

  // Live updates: refetch (debounced) when anything we can see changes.
  useEffect(() => {
    if (!uid || !data?.family.id) return;
    let t: number | undefined;
    const bump = () => { window.clearTimeout(t); t = window.setTimeout(() => reload(), 400); };
    const ch = supabase.channel('family-' + data.family.id);
    for (const table of ['items', 'claims', 'gift_groups', 'gift_group_members', 'off_list_gifts', 'received_gifts']) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, bump);
    }
    ch.subscribe();
    const onVis = () => { if (document.visibilityState === 'visible') bump(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearTimeout(t);
      supabase.removeChannel(ch);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [uid, data?.family.id, reload]);

  const switchFamily = useCallback((id: string) => {
    localStorage.setItem(FAMILY_KEY, id);
    setFamilyId(id);
  }, []);

  const nameOf = useCallback((userId: string) => {
    if (userId === uid) return 'you';
    return data?.profiles[userId]?.display_name || 'Someone';
  }, [data, uid]);

  const people = useMemo<Person[]>(() => {
    if (!data || !uid) return [];
    const adults: Person[] = data.members.map((m) => {
      const p = data.profiles[m.user_id];
      return {
        key: 'u:' + m.user_id,
        kind: 'u',
        id: m.user_id,
        name: p?.display_name || 'New member',
        color: p?.color || '#EDE8FF',
        birthday: p?.birthday ?? null,
        isMe: m.user_id === uid,
        managed: false,
        shielded: m.user_id === uid,
      };
    });
    // A kid who has their own login shows up once, as the kid.
    const linked = new Set(data.kids.map((k) => k.linked_user_id).filter(Boolean));
    const kids: Person[] = data.kids.map((k) => ({
      key: 'k:' + k.id,
      kind: 'k',
      id: k.id,
      name: k.name,
      color: k.color,
      birthday: k.birthday,
      isMe: k.linked_user_id === uid,
      managed: data.kidManagers.some((m) => m.kid_id === k.id && m.user_id === uid),
      shielded: k.linked_user_id === uid,
    }));
    return [...adults.filter((a) => !linked.has(a.id)), ...kids];
  }, [data, uid]);

  const personFor = useCallback((item: Item) => {
    return item.owner_id
      ? people.find((p) => p.kind === 'u' && p.id === item.owner_id)
      : people.find((p) => p.kind === 'k' && p.id === item.kid_id);
  }, [people]);

  const value: Store = {
    session, authReady, me, data, loading, error, noFamily, reload, switchFamily,
    people, personFor, nameOf, toast, toastMsg, dismissToast,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
