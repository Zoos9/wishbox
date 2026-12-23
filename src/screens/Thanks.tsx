import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, Boxy, Empty, Header, Icon, Nav, Thumb } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { GiftLogSheet, ME } from './GiftLogSheet';
import { back, friendly, queryParam, shortDate } from '../lib';
import { nameSavedPhoto, namingOn, usePhotoUrls } from '../giftPhotos';
import type { ReceivedGift } from '../types';

/** The thank-you list: what I and my kids were given, who by, and which thank-yous are done. */
export function Thanks() {
  const { data, people, reload, toast } = useStore();
  const [sheet, setSheet] = useState<ReceivedGift | true | null>(() => (queryParam('log') ? true : null));
  const [view, setView] = useState<'todo' | 'done'>('todo');
  const [only, setOnly] = useState<string | null>(() => queryParam('kid'));
  const [aiOn, setAiOn] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);

  const kids = people.filter((p) => p.kind === 'k' && p.managed);
  const myself = people.find((p) => p.isMe);
  // Kids first, then me. Without kids it's just my own list.
  const getters = [
    ...kids.map((k) => ({ id: k.id, name: k.name, color: k.color })),
    { id: ME, name: kids.length ? 'Me' : 'My presents', color: myself?.color ?? '#EDE8FF' },
  ];
  const getterOf = (g: ReceivedGift) => g.kid_id ?? ME;
  const all = (data?.received ?? []).filter((g) => getters.some((p) => p.id === getterOf(g)));
  const unnamed = all.filter((g) => !g.title && g.photo_path);
  const urls = usePhotoUrls(all.map((g) => g.photo_path));
  const anyUnnamed = unnamed.length > 0;
  useEffect(() => { if (anyUnnamed) namingOn().then(setAiOn); }, [anyUnnamed]);
  if (!data) return null;

  const kid = getters.some((p) => p.id === only) ? only : null;
  const mine = kid ? all.filter((g) => getterOf(g) === kid) : all;
  const todo = mine.filter((g) => !g.thanked_at);
  const done = mine.filter((g) => g.thanked_at);
  const shown = view === 'todo' ? todo : done;

  async function setThanked(g: ReceivedGift, thanked: boolean) {
    try {
      must(await supabase.from('received_gifts').update({ thanked_at: thanked ? new Date().toISOString() : null }).eq('id', g.id));
      await reload();
      toast(thanked ? `Thank-you done${g.from_name ? ': ' + g.from_name : ''}` : 'Back on the list', {
        label: 'Undo',
        run: async () => { await supabase.from('received_gifts').update({ thanked_at: g.thanked_at }).eq('id', g.id); await reload(); },
      });
    } catch (e) {
      toast(friendly(e));
    }
  }

  async function nameAll() {
    let named = 0;
    let stopped = '';
    for (const [i, g] of unnamed.entries()) {
      setNaming(`Looking at photo ${i + 1} of ${unnamed.length}…`);
      const r = await nameSavedPhoto(g.photo_path!);
      if ('name' in r) {
        const { error } = await supabase.from('received_gifts').update({ title: r.name }).eq('id', g.id).is('title', null);
        if (!error) named++;
      } else if (r.reason !== 'unsure') {
        stopped = r.reason === 'limit' ? ' Boxy has named a lot today, so the rest can wait till tomorrow.' : ' Boxy got stuck, so try again in a bit.';
        break;
      }
    }
    await reload();
    setNaming(null);
    toast(`Named ${named} of ${unnamed.length}.${stopped}`);
  }

  return (
    <>
      <main className="screen">
        <Header title="Thank-you list" sub={kids.length ? 'Presents you and your kids were given' : 'Presents you were given'} onBack={() => back()} />

        <button type="button" className="btn btn-primary btn-block btn-big" onClick={() => setSheet(true)}>
          <Icon name="camera" size={26} /> Log a gift
        </button>

        {all.length > 0 && getters.length > 1 && (
          <div className="seg seg-scroll" role="group" aria-label="Who got it">
            <button type="button" aria-pressed={!kid} onClick={() => setOnly(null)}>Everyone</button>
            {getters.map((k) => <button key={k.id} type="button" aria-pressed={kid === k.id} onClick={() => setOnly(k.id)}>{k.name}</button>)}
          </div>
        )}

        {all.length > 0 && (
          <div className="seg" role="group" aria-label="Show">
            <button type="button" aria-pressed={view === 'todo'} onClick={() => setView('todo')}>To thank {todo.length}</button>
            <button type="button" aria-pressed={view === 'done'} onClick={() => setView('done')}>Done {done.length}</button>
          </div>
        )}

        {aiOn && anyUnnamed && (
          <button type="button" className="option" disabled={!!naming} onClick={nameAll}>
            <span className="option-icon"><Icon name="sparkle" /></span>
            <span><b>{naming ?? `Name ${unnamed.length} ${unnamed.length === 1 ? 'photo' : 'photos'} for me`}</b><small>Boxy looks at each photo and fills in what it is</small></span>
          </button>
        )}

        {all.length === 0 ? (
          <Empty title="No presents yet" mood="happy">
            <p>As each one is opened, snap it and tap who it's from. When the wrapping paper settles, every thank-you is right here.</p>
            {kids.length === 0 && <p className="hint">Got kids? <a href="#/kid/new">Add them</a> and you can keep track of theirs too.</p>}
          </Empty>
        ) : shown.length === 0 ? (
          view === 'todo' ? (
            <div className="all-done">
              <Boxy size={84} mood="happy" bounce />
              <div><h2>All thanked!</h2><p className="hint">{done.length ? 'Every thank-you is done. Boxy is impressed.' : 'Nothing here yet.'}</p></div>
            </div>
          ) : <p className="hint center">None done yet. Tap the circle next to a gift once you've said thanks.</p>
        ) : getters.filter((k) => shown.some((g) => getterOf(g) === k.id)).map((k) => {
          const gifts = shown.filter((g) => getterOf(g) === k.id);
          return (
            <section key={k.id} className="card list" style={{ gap: 12 }}>
              <div className="row"><Avatar name={k.id === ME ? myself?.name ?? 'Me' : k.name} color={k.color} size={36} /><h2 className="grow" style={{ fontSize: 20 }}>{k.name}</h2><span className="pill-count">{gifts.length}</span></div>
              {gifts.map((g) => {
                const what = g.title ?? 'Not named yet';
                return (
                  <div key={g.id} className="thanks-row">
                    <button type="button" className="thanks-main" onClick={() => setSheet(g)}>
                      <Thumb key={urls[g.photo_path ?? ''] ?? 'none'} src={(g.photo_path && urls[g.photo_path]) || null} tint={tintFor(g.id)} size={64} title={g.title ?? undefined} />
                      <span className="item-body">
                        <span className={'item-title' + (g.title ? '' : ' muted')}>{what}</span>
                        <span className="item-meta">
                          {g.from_name ? <span>From <b className="thanks-from">{g.from_name}</b></span> : <span className="thanks-who">Who's it from?</span>}
                          <span>{shortDate(new Date(g.received_on + 'T12:00'))}</span>
                        </span>
                        {g.note && <span className="item-note">{g.note}</span>}
                      </span>
                    </button>
                    <button type="button" role="checkbox" aria-checked={!!g.thanked_at} className="thanks-tick"
                      aria-label={`Thanked ${g.from_name ?? 'them'} for ${g.title ?? 'this gift'}`} onClick={() => setThanked(g, !g.thanked_at)}>
                      <span><Icon name="check" size={20} stroke={3.2} /></span>
                    </button>
                  </div>
                );
              })}
            </section>
          );
        })}
        {shown.length > 0 && view === 'todo' && <p className="hint center">Said thanks? Tap the circle. Tap a gift to change it.</p>}
      </main>
      <Nav active="" />
      {sheet && <GiftLogSheet key={sheet === true ? 'new' : sheet.id} gift={sheet === true ? undefined : sheet} kidId={kid ?? undefined} onClose={() => setSheet(null)} />}
    </>
  );
}
