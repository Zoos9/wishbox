import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Boxy, Icon, Thumb, useConfirm } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { back, go, money, queryParam } from '../lib';
import { cleanAmazonUrl, sameKey } from '../share';
import { checkedAgo, linksFor, rememberList } from '../linked';
import { invoke, PROBLEM, type ListReply } from './ImportList';
import type { LinkedList, Occasion } from '../types';

interface NewRow {
  key: string;
  title: string;
  url: string | null;
  image: string | null;
  price: number | null;
  quantity: number;
  note: string | null;
  picked: boolean;
}

interface Result {
  link: LinkedList;
  /** What it said when it was last checked (before this check). */
  before: string;
  problem: string | null;
  fresh: NewRow[];
  name: string | null;
}

/**
 * "Check for new items": look at the Amazon lists this Wishbox list came from
 * again, and offer what's new in one tap.
 *
 * It only ever ADDS. It never removes, flags or counts wishes that aren't on
 * the Amazon list anymore: Amazon hides bought items from visitors (and Boxy
 * reads lists as a visitor), so anything about "gone" items would tell the
 * list's owner what was bought for them.
 */
export function CheckList() {
  const { data, session, people, reload, toast } = useStore();
  const uid = session!.user.id;
  const kid = queryParam('kid');
  const person = kid ? people.find((p) => p.kind === 'k' && p.id === kid) : people.find((p) => p.isMe && p.kind === 'u');
  const links = linksFor(data, { kid, uid });

  const [phase, setPhase] = useState<'loading' | 'done'>('loading');
  const [results, setResults] = useState<Result[]>([]);
  const [occasion, setOccasion] = useState<Occasion | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmEl, confirm] = useConfirm();
  const home = kid ? 'k/' + kid : 'me';

  async function check() {
    if (!data) return;
    setPhase('loading');
    setErr(null);
    const mine = data.items.filter((i) => !i.deleted_at && (kid ? i.kid_id === kid : i.owner_id === uid && !i.kid_id));
    const have = new Set(mine.map((i) => sameKey(i.url)).filter(Boolean));
    const out: Result[] = [];
    // One at a time: Amazon gets grumpy with several lists at once.
    for (const link of links) {
      const res: Result = { link, before: link.last_checked_at, problem: null, fresh: [], name: link.name };
      try {
        const r = await invoke<ListReply>('import-list', link.url, 60000);
        if (r.items?.length) {
          res.name = r.name ?? link.name;
          for (const [n, it] of r.items.entries()) {
            const url = it.url ? cleanAmazonUrl(it.url) : null;
            const k = sameKey(url);
            if (k && have.has(k)) continue;
            if (k && res.fresh.some((f) => sameKey(f.url) === k)) continue;
            res.fresh.push({ key: link.id + '#' + n, title: it.title, url, image: it.image, price: it.price, quantity: it.quantity, note: it.note, picked: true });
          }
          await rememberList(data, { uid, kid, url: link.url, name: res.name, occasion: link.occasion });
        } else {
          res.problem = PROBLEM[r.reason ?? 'error'];
        }
      } catch {
        res.problem = PROBLEM.error;
      }
      out.push(res);
    }
    setResults(out);
    setPhase('done');
  }

  const started = useRef(false);
  useEffect(() => {
    if (started.current || !data) return;
    started.current = true;
    if (links.length) check(); else setPhase('done');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const fresh = results.flatMap((r) => r.fresh);
  const picked = fresh.filter((r) => r.picked);
  const listOccasion: Occasion = occasion ?? results.find((r) => r.fresh.length)?.link.occasion ?? 'anytime';

  function toggle(key: string) {
    setResults((rs) => rs.map((r) => ({ ...r, fresh: r.fresh.map((f) => (f.key === key ? { ...f, picked: !f.picked } : f)) })));
  }

  async function apply() {
    if (!data) return;
    if (picked.length === 0) { back(home); return; }
    setBusy(true);
    setErr(null);
    const now = Date.now() / 1000;
    try {
      const rows = results.flatMap((r) => r.fresh.filter((f) => f.picked));
      if (rows.length) {
        must(await supabase.from('items').insert(rows.map((f, i) => ({
          title: f.title.slice(0, 200),
          url: f.url && /^https?:\/\//i.test(f.url) ? f.url : null,
          image_url: f.image && /^https?:\/\//i.test(f.image) ? f.image : null,
          store: 'Amazon',
          price: f.price,
          quantity: Math.min(99, Math.max(1, f.quantity || 1)),
          note: f.note ? f.note.slice(0, 500) : null,
          occasion: listOccasion,
          sort_order: now - i * 0.001,
          family_id: data.family.id,
          owner_id: kid ? null : uid,
          kid_id: kid,
          created_by: uid,
        }))));
      }
      await reload();
      toast(`Added ${rows.length} new ${rows.length === 1 ? 'wish' : 'wishes'}!`);
      back(home);
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
      setBusy(false);
    }
  }

  async function forget(link: LinkedList) {
    const ok = await confirm({
      title: 'Stop checking this list?',
      body: `Boxy will forget “${link.name ?? 'your Amazon list'}”. Your wishes stay on Wishbox. You can bring the list in again any time.`,
      yes: 'Stop checking', no: 'Keep it',
    });
    if (!ok) return;
    const { error } = await supabase.from('linked_lists').delete().eq('id', link.id);
    if (error) { setErr(error.message); return; }
    await reload();
    toast('Boxy forgot that list');
    setResults((rs) => rs.filter((r) => r.link.id !== link.id));
  }

  const whose = person && !person.shielded ? `${person.name}'s list` : 'your list';
  const nothingNew = phase === 'done' && results.length > 0 && fresh.length === 0 && results.every((r) => !r.problem);
  const label = picked.length ? `Add ${picked.length} new ${picked.length === 1 ? 'wish' : 'wishes'} to ${whose}` : 'Done';

  return (
    <main className="screen no-nav">
      <div className="top top-festive">
        <button type="button" className="link-btn" onClick={() => back(home)}>{phase === 'done' && fresh.length === 0 ? 'Back' : 'Cancel'}</button>
        <div className="top-text center"><h1 style={{ fontSize: 22 }}>{kid && !person?.shielded ? `Update ${person?.name ?? 'list'}` : 'Update my list'}</h1></div>
        <span style={{ width: 56 }} />
      </div>

      {phase === 'loading' && (
        <div className="empty">
          <Boxy size={110} mood="peek" bounce />
          <b>Boxy is peeking at your Amazon list…</b>
          <p className="hint">{links.length > 1 ? `Checking ${links.length} lists. ` : ''}This can take up to a minute.</p>
        </div>
      )}

      {phase === 'done' && links.length === 0 && results.length === 0 && (
        <div className="list" style={{ gap: 14 }}>
          <div className="card row" style={{ alignItems: 'center' }}>
            <Boxy size={64} mood="shy" />
            <div className="grow">
              <b>Boxy doesn't know your Amazon list yet</b>
              <p className="hint">Bring your Amazon list in once and Boxy will remember it. Wishes already on Wishbox are skipped, so nothing doubles up. After that, one tap here picks up anything new.</p>
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={() => go('import' + (kid ? '?kid=' + kid : ''))}>
            <Icon name="import" /> Bring my Amazon list in
          </button>
        </div>
      )}

      {phase === 'done' && results.length > 0 && (
        <div className="list" style={{ gap: 14 }}>
          {nothingNew && (
            <div className="empty" style={{ paddingTop: 8 }}>
              <Boxy size={100} mood="happy" bounce />
              <b>All caught up!</b>
              <p className="hint">Nothing new on {results.length === 1 ? `“${results[0].name ?? 'your Amazon list'}”` : 'your Amazon lists'}. Add something on Amazon and tap Check again any time.</p>
            </div>
          )}

          {results.map((r) => (
            <section key={r.link.id} className="list" style={{ gap: 8 }}>
              {!nothingNew && <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <div style={{ minWidth: 0 }}>
                  <b>“{r.name ?? 'Amazon list'}”</b>
                  <p className="hint">
                    {r.problem ? `Last checked ${checkedAgo(r.before)}` : `${r.fresh.length ? r.fresh.length + ' new' : 'Nothing new'} · last checked ${checkedAgo(r.before)}`}
                  </p>
                </div>
              </div>}
              {r.problem && (
                <div className="error" role="alert">
                  {r.problem}
                  <button type="button" className="link-btn inline" style={{ display: 'block', marginTop: 6 }} onClick={check}>Try again</button>
                </div>
              )}
              {r.fresh.map((f) => (
                <button key={f.key} type="button" role="checkbox" aria-checked={f.picked} className="option import-row" onClick={() => toggle(f.key)}>
                  <span className="tick" aria-hidden="true">{f.picked && <Icon name="check" size={16} stroke={3} />}</span>
                  <Thumb src={f.image} tint={tintFor(f.url || f.title)} size={52} title={f.title} />
                  <span className="grow" style={{ minWidth: 0 }}>
                    <b className="clamp2">{f.title}</b>
                    <small>{[money(f.price), f.quantity > 1 ? `wants ${f.quantity}` : '', 'new'].filter(Boolean).join(' · ')}</small>
                  </span>
                </button>
              ))}
              <button type="button" className="link-btn small-link" style={{ alignSelf: 'flex-start' }} onClick={() => forget(r.link)}>Stop checking this list</button>
            </section>
          ))}

          {fresh.length > 0 && (
            <div className="field">
              <span className="label">Wish for</span>
              <div className="seg" role="radiogroup" aria-label="Occasion">
                {(['christmas', 'birthday', 'anytime'] as Occasion[]).map((o) => (
                  <button key={o} type="button" role="radio" aria-checked={listOccasion === o} onClick={() => setOccasion(o)}>
                    {o === 'christmas' ? '🎄 ' : o === 'birthday' ? '🎂 ' : ''}{o[0].toUpperCase() + o.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {err && <div className="error" role="alert">{err}</div>}
          <div className="sticky-bottom">
            <button className="btn btn-primary btn-block" disabled={busy} onClick={apply}>{label}</button>
          </div>
          {!nothingNew && results.every((r) => !r.problem) && (
            <button type="button" className="link-btn" onClick={check}>Check again</button>
          )}
        </div>
      )}
      {confirmEl}
    </main>
  );
}
