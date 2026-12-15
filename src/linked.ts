// Linked Amazon lists: Wishbox remembers which Amazon wish list a Wishbox list
// was imported from, so "Check for new items" can look at it again later.
import { supabase } from './supabase';
import { sameKey } from './share';
import type { FamilyData } from './store';
import type { LinkedList, Occasion } from './types';

/** The linked lists for one Wishbox list (an adult's own, or a kid's). */
export function linksFor(data: FamilyData | null, owner: { kid: string | null; uid: string }): LinkedList[] {
  return (data?.linkedLists ?? []).filter((l) => (owner.kid ? l.kid_id === owner.kid : l.owner_id === owner.uid && !l.kid_id));
}

/** Same Amazon list? Compare the list id, else the link itself. */
export function listKey(u: string): string {
  const id = /\/(?:hz\/wishlist\/ls|wishlist\/ls|gp\/registry\/wishlist|registry\/wishlist)\/([A-Z0-9]{6,20})(?=[/?#]|$)/i.exec(u)?.[1];
  return id ? 'list:' + id.toUpperCase() : u.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();
}

/**
 * Remember an Amazon list for this Wishbox list (or refresh it if it's already
 * remembered), and mark wishes already on the list that came from it.
 * Returns the link's id, or null if it couldn't be saved (the import still works).
 */
export async function rememberList(data: FamilyData, o: {
  uid: string; kid: string | null; url: string; name: string | null; occasion: Occasion; itemUrls: (string | null)[];
}): Promise<string | null> {
  if (!/^https:\/\//i.test(o.url) || o.url.length > 500) return null;
  try {
    const have = linksFor(data, o).find((l) => listKey(l.url) === listKey(o.url));
    let id = have?.id ?? null;
    const now = new Date().toISOString();
    if (id) {
      const { error } = await supabase.from('linked_lists').update({ last_checked_at: now, name: o.name?.slice(0, 100) ?? have!.name, occasion: o.occasion }).eq('id', id);
      if (error) return null;
    } else {
      const { data: row, error } = await supabase.from('linked_lists').insert({
        family_id: data.family.id,
        owner_id: o.kid ? null : o.uid,
        kid_id: o.kid,
        url: o.url,
        name: o.name ? o.name.slice(0, 100) : null,
        occasion: o.occasion,
        last_checked_at: now,
        created_by: o.uid,
      }).select('id').single();
      if (error || !row) return null;
      id = (row as { id: string }).id;
    }
    // Wishes already on the list from an earlier import of this Amazon list.
    const keys = new Set(o.itemUrls.map(sameKey).filter(Boolean));
    const tag = data.items.filter((i) => !i.deleted_at && !i.from_list && (o.kid ? i.kid_id === o.kid : i.owner_id === o.uid)
      && keys.has(sameKey(i.url))).map((i) => i.id);
    if (tag.length) await supabase.from('items').update({ from_list: id }).in('id', tag);
    return id;
  } catch {
    return null;
  }
}

/** "today", "yesterday", "3 days ago". */
export function checkedAgo(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return 'over a month ago';
}
