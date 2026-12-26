import { useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import type { FamilyData } from '../store';
import { Icon, Sheet, useConfirm } from '../components/ui';
import { removePhoto } from '../giftPhotos';
import { friendly, go, possessive } from '../lib';
import type { Kid, Person } from '../types';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What deleting a kid's list takes with it, so nobody loses a thank-you list by surprise. */
function deleteQuestion(data: FamilyData, kid: Kid) {
  const wishes = data.items.filter((i) => i.kid_id === kid.id && !i.deleted_at);
  const picked = wishes.filter((i) => data.claims.some((c) => c.item_id === i.id) || data.groups.some((g) => g.item_id === i.id)).length
    + data.offList.filter((g) => g.kid_id === kid.id).length;
  const thanks = data.received.filter((g) => g.kid_id === kid.id).length;
  const lost = [
    wishes.length ? count(wishes.length, 'wish', 'wishes') : '',
    picked ? count(picked, 'gift', 'gifts') + ' family picked or bought' : '',
    thanks ? count(thanks, 'present', 'presents') + ' on the thank-you list' : '',
  ].filter(Boolean);
  const what = lost.length > 1 ? lost.slice(0, -1).join(', ') + (lost.length > 2 ? ', and ' : ' and ') + lost[lost.length - 1] : lost[0];
  return {
    title: `Delete ${possessive(kid.name)} list?`,
    body: `${kid.name} comes off Wishbox for the whole family${what ? `, along with ${what}` : ''}. This can't be undone.`
      + (kid.linked_user_id ? ` ${kid.name} can still sign in, but starts again with an empty list.` : ''),
    yes: `Delete ${possessive(kid.name)} list`,
    no: 'Keep it',
    danger: true,
  };
}

/** Asks, then deletes a kid's whole list. Used here and on the kid's profile page. */
export function useDeleteKid() {
  const { data, session, reload, toast, dismissToast } = useStore();
  const [confirmEl, confirm] = useConfirm();
  async function deleteKid(kid: Kid) {
    if (!data) return;
    dismissToast(); // a message still showing would sit right on top of the Delete button
    if (!(await confirm(deleteQuestion(data, kid)))) return;
    const photos = data.received.filter((g) => g.kid_id === kid.id && g.photo_path && g.created_by === session!.user.id).map((g) => g.photo_path!);
    try {
      const gone = must(await supabase.from('kids').delete().eq('id', kid.id).select('id')) as { id: string }[];
      if (!gone.length) throw new Error(`Only the people who manage ${possessive(kid.name)} list can delete it.`);
    } catch (e) {
      toast(friendly(e));
      return;
    }
    // The list is gone either way; a photo left behind is private to the parent who took it.
    await Promise.allSettled(photos.map(removePhoto));
    go('');
    await reload();
    toast(`${possessive(kid.name)} list deleted`);
  }
  return [confirmEl, deleteKid] as const;
}

/** Everything about the list itself: its name, starting over, and deleting it. */
export function EditListSheet({ person, onClose }: { person: Person; onClose: () => void }) {
  const { data, session, reload, toast } = useStore();
  const [name, setName] = useState(person.name);
  const [busy, setBusy] = useState(false);
  const [confirmEl, confirm] = useConfirm();
  const [deleteEl, deleteKid] = useDeleteKid();
  if (!data) return null;
  const uid = session!.user.id;
  const kid = person.kind === 'k' ? data.kids.find((k) => k.id === person.id) : undefined;
  const wishes = data.items.filter((i) => !i.deleted_at && (kid ? i.kid_id === kid.id : i.owner_id === uid)).length;
  const newName = name.trim();

  async function rename(e: React.FormEvent) {
    e.preventDefault();
    if (!newName || newName === person.name) return;
    setBusy(true);
    try {
      const rows = must(await supabase.from('kids').update({ name: newName }).eq('id', kid!.id).select('id')) as { id: string }[];
      if (!rows.length) throw new Error('Only the people who manage this list can rename it.');
      await reload();
      toast(`Now called ${possessive(newName)} list`);
      onClose();
    } catch (x) {
      toast(friendly(x));
      setBusy(false);
    }
  }

  async function clear() {
    const ok = await confirm({
      title: wishes === 1 ? 'Remove the only wish?' : `Remove all ${wishes} wishes?`,
      body: `${person.shielded ? 'Your' : possessive(person.name)} list stays, but it will be empty. `
        // Never hint at whether anything was claimed: this can be the person's own list.
        + `If someone already got ${wishes === 1 ? 'it' : 'one of them'}, they'll know it's no longer wanted.`,
      yes: wishes === 1 ? 'Remove it' : 'Remove them all', no: 'Keep them', danger: true,
    });
    if (!ok) return;
    setBusy(true);
    // One shared time stamp marks this batch, so Undo brings back these wishes and no older ones.
    const stamp = new Date().toISOString();
    const [column, id] = kid ? ['kid_id', kid.id] : ['owner_id', uid];
    const family = data!.family.id;
    try {
      const rows = must(await supabase.from('items').update({ deleted_at: stamp }).eq('family_id', family).eq(column, id).is('deleted_at', null).select('id')) as { id: string }[];
      if (!rows.length) throw new Error('Nothing was removed. Close Wishbox, open it again and have another try.');
      await reload();
      toast('All wishes removed', {
        label: 'Undo',
        run: async () => {
          const { error } = await supabase.from('items').update({ deleted_at: null }).eq('family_id', family).eq(column, id).eq('deleted_at', stamp);
          await reload();
          toast(error ? error.message : 'Wishes are back');
        },
      });
      onClose();
    } catch (x) {
      toast(friendly(x));
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet onClose={onClose} label="Edit list">
        <h2 style={{ paddingRight: 48 }}>{person.shielded ? 'Edit my list' : `Edit ${possessive(person.name)} list`}</h2>
        {person.managed && kid && (
          <form className="field" onSubmit={rename}>
            <label className="label" htmlFor="list-name">Name</label>
            <div className="row">
              <input id="list-name" className="input grow" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn btn-primary" disabled={busy || !newName || newName === person.name}>Save</button>
            </div>
          </form>
        )}
        <button type="button" className="option" onClick={() => go(person.managed ? `kid/${person.id}/settings` : 'family')}>
          <span className="option-icon"><Icon name={person.managed ? 'users' : 'edit'} /></span>
          <span className="grow">
            <b>{person.managed ? 'Birthday, colour and who manages it' : 'My name, colour and birthday'}</b>
          </span>
          <Icon name="back" size={18} style={{ transform: 'rotate(180deg)', opacity: 0.5 }} />
        </button>
        {wishes > 0 && (
          <button type="button" className="option" disabled={busy} onClick={clear}>
            <span className="option-icon"><Icon name="refresh" /></span>
            <span className="grow"><b>Remove all wishes</b><small>Start over with an empty list</small></span>
          </button>
        )}
        {person.managed && kid && (
          <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={() => deleteKid(kid)}>
            <Icon name="trash" /> Delete {possessive(person.name)} list
          </button>
        )}
      </Sheet>
      {confirmEl}
      {deleteEl}
    </>
  );
}
