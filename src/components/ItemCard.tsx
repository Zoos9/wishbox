import type { ReactNode } from 'react';
import type { Item } from '../types';
import { useStore } from '../store';
import { itemState, money } from '../lib';
import { Chip, Thumb } from './ui';

const TINTS = ['#FFE3DE', '#D5F5EA', '#EDE8FF', '#FFF1C9', '#E0F0FF'];
export function tintFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

/** The status line a giver sees. Never rendered on a shielded list. */
export function ClaimStatus({ item }: { item: Item }) {
  const { data, session, nameOf } = useStore();
  if (!data) return null;
  const uid = session!.user.id;
  const st = itemState(data, item, uid);
  if (item.deleted_at) return <Chip tone="gone">Removed from the list</Chip>;
  if (st.group) {
    const g = st.group;
    const who = g.organizer_id === uid ? 'you' : nameOf(g.organizer_id);
    return <Chip tone={g.status === 'bought' ? 'bought' : 'partial'}>Group gift · {g.status === 'bought' ? 'bought' : 'organized'} by {who}</Chip>;
  }
  // Open wishes need no label: the "Claim" button says it.
  if (st.claims.length === 0) return null;
  if (item.quantity > 1) {
    return <Chip tone={st.full ? 'bought' : 'partial'}>{st.claimedQty} of {item.quantity} claimed{st.mine ? ' · you have ' + st.mine.quantity : ''}</Chip>;
  }
  const c = st.claims[0];
  const who = c.user_id === uid ? 'you' : nameOf(c.user_id);
  return <Chip tone={c.status === 'bought' ? 'bought' : 'planned'}>{c.status === 'bought' ? 'Bought' : 'Planned'} by {who}</Chip>;
}

/** Little tree / party hat that says which occasion a wish is for. */
export function OccasionTag({ occasion }: { occasion: Item['occasion'] }) {
  if (occasion === 'anytime') return null;
  return <span className={'occ-tag occ-' + occasion}>{occasion === 'christmas' ? '🎄 Christmas' : '🎂 Birthday'}</span>;
}

export function ItemCard({ item, onClick, footer, showStatus, highlight, tag = true }: {
  item: Item; onClick?: () => void; footer?: ReactNode; showStatus: boolean; highlight?: boolean; tag?: boolean;
}) {
  const meta = [item.store, item.price != null ? money(item.price) + (item.quantity > 1 ? ' each' : '') : null].filter(Boolean).join(' · ');
  const body = (
    <>
      <Thumb src={item.image_url} tint={tintFor(item.id)} title={item.title} />
      <div className="item-body">
        <span className="item-title">{item.title}</span>
        <span className="item-meta">
          {meta && <span>{meta}</span>}
          {item.quantity > 1 && <span className="pill-count">×{item.quantity}</span>}
          {tag && <OccasionTag occasion={item.occasion} />}
        </span>
        {item.note && <span className="item-note">"{item.note}"</span>}
        {showStatus && <ClaimStatus item={item} />}
        {footer}
      </div>
    </>
  );
  const cls = 'item' + (item.deleted_at ? ' gone' : '') + (highlight ? ' item-new' : '');
  return onClick
    ? <button type="button" className={cls} onClick={onClick} id={'item-' + item.id}>{body}</button>
    : <div className={cls} id={'item-' + item.id}>{body}</div>;
}
