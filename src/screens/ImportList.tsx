import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Boxy, Icon, Thumb } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { back, go, money, queryParam, storeFromUrl, titleFromUrl } from '../lib';
import { nextOccasion } from '../needs';
import type { Occasion } from '../types';
import { allUrls, amazonish, canShareInto, cleanAmazonUrl, clipboardReadable, maybeList, myPhone, readClipboard, sameKey, useCameBack, type Phone } from '../share';
import { AmazonSteps, PictureSteps, Tap, AMAZON_LISTS, focusOnMount } from '../components/AmazonGuide';
import { rememberList } from '../linked';

export { allUrls };

type Oops = { kind: 'one'; url: string } | { kind: 'private' } | { kind: 'nothing' } | { kind: 'notamazon'; urls: string[] };

interface Row {
  key: string;
  title: string;
  url: string | null;
  image: string | null;
  price: number | null;
  store: string | null;
  quantity: number;
  note: string | null;
  picked: boolean;
  dup: boolean;
  /** The Amazon list this row came from (its link), for remembering the list. */
  src?: string;
}

/** An Amazon list that came in, so Wishbox can check it again later. */
interface Source { url: string; name: string | null; itemUrls: (string | null)[]; more: boolean }

export interface ListReply {
  notList?: boolean;
  finalUrl?: string;
  blocked?: boolean;
  reason?: 'robot' | 'private' | 'empty' | 'unreadable' | 'error';
  name?: string | null;
  /** A short, stable link to the list (newer versions of the reader). */
  listUrl?: string | null;
  more?: boolean;
  items?: { title: string; url: string | null; image: string | null; price: number | null; quantity: number; note: string | null }[];
}

interface Unfurled { title?: string; image?: string; price?: number; store?: string; finalUrl?: string }

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

export async function invoke<T>(fn: string, url: string, ms: number): Promise<T> {
  return withTimeout(supabase.functions.invoke(fn, { body: { url } }).then(({ data, error }) => {
    if (error) throw error;
    return (data ?? {}) as T;
  }), ms);
}

async function pool<T>(jobs: (() => Promise<T>)[], size: number, onDone: () => void): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await jobs[i]();
      onDone();
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, worker));
  return out;
}

export const PROBLEM: Record<string, string> = {
  private: "Amazon is keeping that list private, so Boxy can't open it. In Amazon, open the list, tap Invite, choose View only and copy that link.",
  robot: "Amazon is busy and asked Boxy to slow down for a moment. That can happen after a few lists in a row. Your list is fine. Wait a minute, then tap Try again.",
  unreadable: "Boxy opened that list but couldn't read the wishes on it. The list isn't private, this one is on Boxy. Tap Try again, or add the items one link at a time.",
  empty: "Amazon shows that list to everyone except its owner with 0 items on it, so there's nothing for Boxy to bring over. The owner still sees their items, but other people don't. Maybe everything on it has been bought already, or the items are saved on a different list. Open the link yourself to see what others see, or add the items one link at a time.",
  error: "Boxy couldn't open that list just now. Wait a minute and tap Try again.",
};

export function ImportList() {
  const { data, session, people, reload, toast } = useStore();
  const uid = session!.user.id;
  const kidParam = queryParam('kid');
  const managedKids = people.filter((p) => p.kind === 'k' && (p.managed || p.shielded));
  const myKid = people.find((p) => p.kind === 'k' && p.shielded);

  const [target, setTarget] = useState<string>(() => kidParam ? 'k:' + kidParam : myKid ? myKid.key : 'me');
  const [text, setText] = useState(queryParam('text') ?? '');
  const [phase, setPhase] = useState<'paste' | 'loading' | 'pick'>('paste');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [rows, setRows] = useState<Row[]>([]);
  const [listName, setListName] = useState<string | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [capped, setCapped] = useState(false);
  const [occasionPick, setOccasion] = useState<Occasion | null>(null);
  const owner = target === 'me' ? people.find((p) => p.isMe && p.kind === 'u') : people.find((p) => p.key === target);
  const occasion: Occasion = occasionPick ?? nextOccasion(owner);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // The Amazon guide (default), or plain "paste item links from any store".
  const [mode, setMode] = useState<'amazon' | 'links'>(() => {
    const t = queryParam('text');
    if (t) return allUrls(t).some(maybeList) ? 'amazon' : 'links';
    return queryParam('mode') === 'links' ? 'links' : 'amazon';
  });
  const [phone, setPhone] = useState<Phone>(myPhone);
  const shareInto = canShareInto();
  const [pictures, setPictures] = useState<number | null>(null);
  const [cameBack, setCameBack] = useState(false);
  const [oops, setOops] = useState<Oops | null>(null);
  const [typeIt, setTypeIt] = useState(!clipboardReadable());
  const [lastInput, setLastInput] = useState('');
  const [typing, setTyping] = useState(false);
  const kidQ = target.startsWith('k:') ? '&kid=' + target.slice(2) : '';

  // Back from Amazon with the link copied: put the Paste button front and centre.
  useCameBack(() => { if (phase === 'paste' && mode === 'amazon') { setCameBack(true); setPictures(null); } });

  // What's already on the chosen list, to skip repeats.
  const existing = useMemo(() => {
    const kid = target.startsWith('k:') ? target.slice(2) : null;
    const keys = new Set<string>();
    for (const i of data?.items ?? []) {
      if (i.deleted_at) continue;
      if (kid ? i.kid_id === kid : i.owner_id === uid) {
        const k = sameKey(i.url);
        if (k) keys.add(k);
      }
    }
    return keys;
  }, [data, target, uid]);

  useEffect(() => {
    setRows((rs) => rs.map((r) => {
      const dup = !!r.url && existing.has(sameKey(r.url)!);
      return dup === r.dup ? r : { ...r, dup, picked: dup ? false : r.picked };
    }));
  }, [existing]);

  // Arrived with a shared link: start right away (once, even in React's dev double-run).
  const started = useRef(false);
  // Sent here by a share or the paste card (only counts for that first run, not after Start over).
  const arrivedFrom = useRef(queryParam('from'));
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (text && allUrls(text).length) run(text, mode === 'amazon').finally(() => { arrivedFrom.current = null; });
    else arrivedFrom.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Paste from the Amazon guide: a whole list goes straight in; anything else gets a friendly fix. */
  async function takeListText(t: string) {
    setErr(null);
    setOops(null);
    const urls = allUrls(t);
    if (urls.length === 0) { setOops({ kind: 'nothing' }); return; }
    const lists = urls.filter(maybeList);
    if (lists.length) { run(lists.join('\n'), true); return; }
    if (!urls.some(amazonish)) { setOops({ kind: 'notamazon', urls }); return; }
    setOops({ kind: 'one', url: urls[0] });
  }

  async function pasteList() {
    const t = await readClipboard();
    if (t == null) { setTypeIt(true); setErr("Your phone didn't let Boxy paste. Press and hold the box below, then tap Paste."); return; }
    takeListText(t);
  }

  async function run(input: string, guide = false) {
    const urls = allUrls(input).slice(0, 60);
    setLastInput(input);
    setErr(null);
    setProblem(null);
    setOops(null);
    let listHits = 0;
    let privateList = false;
    if (urls.length === 0) { setErr("Boxy didn't find any links in that. Paste a list link, or several item links."); return; }
    setPhase('loading');
    setProgress({ done: 0, total: urls.length });
    let name: string | null = null;
    let firstProblem: string | null = null;
    let more = false;
    const found: Source[] = [];

    const jobs = urls.map((u) => async (): Promise<Row[]> => {
      if (maybeList(u)) {
        try {
          const r = await invoke<ListReply>('import-list', u, 60000);
          if (!r.notList) {
            if (r.items?.length) {
              listHits++;
              name ??= r.name ?? null;
              more ||= !!r.more;
              const src = r.listUrl || u;
              found.push({ url: src, name: r.name ?? null, itemUrls: r.items.map((it) => it.url), more: !!r.more });
              return r.items.map((it, i) => ({
                key: u + '#' + i, title: it.title, url: it.url, image: it.image, price: it.price,
                store: 'Amazon', quantity: it.quantity, note: it.note, picked: true, dup: false, src,
              }));
            }
            if (r.reason === 'private') privateList = true;
            firstProblem ??= PROBLEM[r.reason ?? 'error'];
            return [];
          }
          if (r.finalUrl) u = r.finalUrl;
        } catch {
          firstProblem ??= PROBLEM.error;
          return [];
        }
      }
      // A single product link.
      let info: Unfurled = {};
      try { info = await invoke<Unfurled>('unfurl', u, 12000); } catch { /* fall back to the link */ }
      const link = info.finalUrl && amazonish(info.finalUrl) ? info.finalUrl : u;
      const title = (info.title || titleFromUrl(link) || storeFromUrl(link) + ' item').slice(0, 200);
      return [{
        key: u, title, url: amazonish(link) ? cleanAmazonUrl(link) : u, image: info.image ?? null, price: info.price ?? null,
        store: (info.store || storeFromUrl(link) || '').slice(0, 60) || null, quantity: 1, note: null,
        picked: true, dup: false,
      }];
    });

    const results = await pool(jobs, 3, () => setProgress((p) => ({ ...p, done: p.done + 1 })));
    const flat = results.flat().map((r) => {
      const dup = !!r.url && existing.has(sameKey(r.url)!);
      return { ...r, dup, picked: !dup };
    });
    // From the Amazon guide, a short link that turned out to be one product: ask what they meant.
    if (guide && listHits === 0 && flat.length === 1 && urls.length === 1) {
      // Shared or pasted from a store (not from this guide): it's just one thing, so open it ready to add.
      const from = arrivedFrom.current;
      if (from === 'share' || from === 'paste') {
        const t = queryParam('t');
        window.location.replace(window.location.pathname + '#/add?url=' + encodeURIComponent(flat[0].url ?? urls[0]) + (t ? '&t=' + encodeURIComponent(t) : '') + '&via=' + from);
        return;
      }
      setOops({ kind: 'one', url: flat[0].url ?? urls[0] });
      setPhase('paste');
      return;
    }
    if (flat.length === 0 && privateList) {
      setOops({ kind: 'private' });
      setPhase('paste');
      return;
    }
    setListName(name);
    setSources(found);
    setCapped(more);
    setRows(flat);
    if (flat.length === 0) {
      setProblem(firstProblem ?? PROBLEM.error);
      setPhase('paste');
    } else {
      setProblem(firstProblem);
      setPhase('pick');
    }
  }

  function toggle(key: string) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, picked: !r.picked } : r)));
  }
  const picked = rows.filter((r) => r.picked);
  const allOn = rows.filter((r) => !r.dup).every((r) => r.picked);

  async function add() {
    if (!data || (picked.length === 0 && sources.length === 0)) return;
    setBusy(true);
    setErr(null);
    const kid = target.startsWith('k:') ? target.slice(2) : null;
    const now = Date.now() / 1000;
    try {
      // Remember each Amazon list, so "Check for new items" can look again later.
      const linkOf = new Map<string, string>();
      for (const src of sources) {
        const id = await rememberList(data, { uid, kid, url: src.url, name: src.name, occasion, itemUrls: src.itemUrls });
        if (id) linkOf.set(src.url, id);
      }
      if (picked.length === 0) {
        await reload();
        toast(linkOf.size ? 'Boxy will remember this list. Tap Check for new items any time.' : 'Nothing new to add');
        back(kid && kid !== myKid?.id ? 'k/' + kid : 'me');
        return;
      }
      must(await supabase.from('items').insert(picked.map((r, i) => ({
        title: r.title.slice(0, 200),
        url: r.url && /^https?:\/\//i.test(r.url) ? r.url : null,
        image_url: r.image && /^https?:\/\//i.test(r.image) ? r.image : null,
        store: r.store ? r.store.slice(0, 60) : null,
        price: r.price,
        quantity: Math.min(99, Math.max(1, r.quantity || 1)),
        note: r.note ? r.note.slice(0, 500) : null,
        occasion,
        // Keep the list's order: first item ends up on top.
        sort_order: now - i * 0.001,
        family_id: data.family.id,
        owner_id: kid ? null : uid,
        kid_id: kid,
        created_by: uid,
        ...(r.src && linkOf.has(r.src) ? { from_list: linkOf.get(r.src) } : {}),
      }))));
      await reload();
      toast(picked.length === 1 ? 'Added 1 wish!' : `Added ${picked.length} wishes!`);
      back(kid && kid !== myKid?.id ? 'k/' + kid : 'me');
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
      setBusy(false);
    }
  }

  const readyCount = allUrls(text).length;
  const targetName = target === 'me' || target === myKid?.key ? 'my list' : `${people.find((p) => p.key === target)?.name ?? ''}'s list`;

  return (
    <main className="screen no-nav">
      {pictures == null && (
        <div className="top top-festive">
          <button type="button" className="link-btn" onClick={() => back('me')}>Cancel</button>
          <div className="top-text center"><h1 style={{ fontSize: 22 }}>{phase === 'pick' ? 'Pick your wishes' : mode === 'amazon' ? 'Amazon list' : 'Many links'}</h1></div>
          <span style={{ width: 56 }} />
        </div>
      )}

      {phase === 'paste' && pictures != null && (
        <PictureSteps start={pictures} phone={phone} shareInto={shareInto} onClose={() => setPictures(null)}
          onCopied={() => { setPictures(null); setCameBack(true); }} />
      )}

      {phase === 'paste' && pictures == null && mode === 'amazon' && (
        <div className="list" style={{ gap: 14 }}>
          {oops ? (
            <OopsCard oops={oops} onOpenAmazon={() => { setCameBack(false); setOops(null); }} onShowMe={(n) => { setOops(null); setPictures(n); }}
              onAddOne={(u) => go('add?url=' + encodeURIComponent(u) + '&via=paste' + kidQ)}
              onLinks={(urls) => { setMode('links'); setText(urls.join('\n')); setOops(null); }}
              onRetry={typeIt ? undefined : pasteList} />
          ) : cameBack ? (
            <div className="welcome-back">
              <Boxy size={96} mood="wow" bounce />
              <h2 tabIndex={-1} ref={focusOnMount}>Welcome back!</h2>
              <p className="hint">Copied your list link? One tap and Boxy unpacks it.</p>
              {!typeIt && (
                <button type="button" className="btn btn-primary btn-block btn-big" onClick={pasteList}>
                  <Icon name="import" /> Bring my list in
                </button>
              )}
              {!typeIt && phone === 'ios' && <p className="hint">Then tap the little <b>Paste</b> bubble your iPhone shows.</p>}
            </div>
          ) : (
            <div className="card row" style={{ alignItems: 'center' }}>
              <Boxy size={56} mood="happy" />
              <div className="grow">
                <b>Bring your whole Amazon wish list over</b>
                <p className="hint">About 30 seconds. Boxy walks you through it.</p>
              </div>
            </div>
          )}

          {problem && (
            <div className="error" role="alert">
              {problem}
              {lastInput && <button type="button" className="link-btn inline" style={{ display: 'block', marginTop: 6 }} onClick={() => run(lastInput, true)}>Try again</button>}
              {(problem === PROBLEM.unreadable || problem === PROBLEM.empty) && <button type="button" className="link-btn inline" style={{ display: 'block', marginTop: 6 }} onClick={() => { setMode('links'); setOops(null); setErr(null); setProblem(null); }}>Add items one link at a time</button>}
            </div>
          )}
          {err && <div className="error" role="alert">{err}</div>}

          {typeIt && <TypeLink label="Paste your list link here" onLink={takeListText} />}

          {cameBack || oops ? (
            <details className="card steps-again">
              <summary><b>Need the steps again?</b></summary>
              <AmazonSteps phone={phone} shareInto={shareInto && phone === 'android'} onShowMe={setPictures}
                onOpen={() => { setOops(null); setErr(null); setCameBack(false); }} />
            </details>
          ) : (
            <AmazonSteps phone={phone} shareInto={shareInto && phone === 'android'} onShowMe={setPictures}
              onOpen={() => { setOops(null); setErr(null); }} />
          )}
          <button type="button" className="link-btn small-link" onClick={() => setPhone(phone === 'ios' ? 'android' : 'ios')}>
            {phone === 'ios' ? 'Not an iPhone? Show Android steps' : 'On an iPhone? Show iPhone steps'}
          </button>

          {!cameBack && !oops && !typeIt && (
            <div className="list" style={{ gap: 6 }}>
              <p className="hint center">Already copied your list link?</p>
              <button type="button" className="btn btn-soft btn-block" onClick={pasteList}>
                <Icon name="import" /> Bring my list in
              </button>
            </div>
          )}
          <button type="button" className="link-btn" onClick={() => { setMode('links'); setOops(null); setErr(null); setProblem(null); }}>
            Not on Amazon? Add item links from any store
          </button>
        </div>
      )}

      {phase === 'paste' && pictures == null && mode === 'links' && (
        <div className="list" style={{ gap: 14 }}>
          <div className="card row" style={{ alignItems: 'flex-start' }}>
            <Boxy size={56} mood="happy" />
            <div className="grow">
              <b>Any store works</b>
              <p className="hint">Copy a product's link in the store, come back and tap the button. Do it again for each thing. Boxy fills in names, photos and prices.</p>
            </div>
          </div>

          {readyCount > 0 && (
            <div className="tray" role="status">
              <Icon name="link" size={20} />
              <b className="grow">{readyCount} {readyCount === 1 ? 'link' : 'links'} ready</b>
              <button type="button" className="link-btn" onClick={() => setText('')}>Clear</button>
            </div>
          )}
          {clipboardReadable() && (
            <button type="button" className={'btn btn-block ' + (readyCount > 0 ? 'btn-soft' : 'btn-primary')} onClick={async () => {
              const t = await readClipboard();
              if (t == null) { setTyping(true); setErr('Your phone didn\'t let Boxy paste. Press and hold the box below, then tap Paste.'); return; }
              const found = allUrls(t);
              if (!found.length) { setErr("There's no link copied yet. In the store, tap Share, then Copy."); return; }
              setErr(null);
              // A whole wish list: go straight to it. Single item links pile up in the tray.
              if (found.some(maybeList) && readyCount === 0) { setText(t); run(t); return; }
              const have = new Set(allUrls(text).map((u) => sameKey(u)));
              const fresh = found.filter((u) => !have.has(sameKey(u)));
              if (!fresh.length) { setErr('That link is already in the list. Copy another one.'); return; }
              setText((old) => (old.trim() ? old.trim() + '\n' : '') + fresh.join('\n'));
              toast(fresh.length === 1 ? 'Got it! Copy another, or tap Find my wishes.' : `Got ${fresh.length} links`);
            }}>
              <Icon name="import" /> {readyCount > 0 ? 'Add another copied link' : 'Add what I copied'}
            </button>
          )}
          {!clipboardReadable() || typing || text ? (
            <label className="field">
              <span className="label">Links, one per line</span>
              <textarea className="input" rows={4} value={text} placeholder="Press and hold, then Paste"
                onChange={(e) => setText(e.target.value)} />
            </label>
          ) : (
            <button type="button" className="link-btn small-link" onClick={() => setTyping(true)}>Type or paste links instead</button>
          )}

          {oops && <OopsCard oops={oops} onOpenAmazon={() => setCameBack(false)} onShowMe={(n) => { setMode('amazon'); setOops(null); setPictures(n); }}
            onAddOne={(u) => go('add?url=' + encodeURIComponent(u) + '&via=paste' + kidQ)} onLinks={() => setOops(null)} />}
          {problem && <div className="error" role="alert">{problem}</div>}
          {err && <div className="error" role="alert">{err}</div>}
          {readyCount > 0 && (
            <button className="btn btn-primary btn-block" onClick={() => run(text)}>
              Find my {readyCount > 1 ? readyCount + ' ' : ''}wishes
            </button>
          )}
          <button type="button" className="link-btn" onClick={() => { setMode('amazon'); setErr(null); setProblem(null); }}>
            Have an Amazon wish list? Bring the whole list
          </button>
        </div>
      )}

      {phase === 'loading' && (
        <div className="empty">
          <Boxy size={110} mood="peek" bounce />
          <b>Boxy is unpacking your list…</b>
          <p className="hint">{progress.total > 1 ? `${progress.done} of ${progress.total} links` : 'Big lists can take up to a minute.'}</p>
        </div>
      )}

      {phase === 'pick' && (
        <div className="list" style={{ gap: 14 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <b>{listName ? `“${listName}”` : 'Found'}: {rows.length} {rows.length === 1 ? 'wish' : 'wishes'}</b>
              <p className="hint">Untick anything you don't want.</p>
            </div>
          </div>
          {problem && <div className="error" role="alert">{problem}</div>}
          {capped && <p className="hint">That list is huge, so Boxy brought the first {rows.length}. Import again later for the rest.</p>}

          <div className="list" style={{ gap: 8 }}>
            {rows.map((r) => (
              <button key={r.key} type="button" role="checkbox" aria-checked={r.picked} className="option import-row" onClick={() => toggle(r.key)}>
                <span className="tick" aria-hidden="true">{r.picked && <Icon name="check" size={16} stroke={3} />}</span>
                <Thumb src={r.image} tint={tintFor(r.url || r.title)} size={52} title={r.title} />
                <span className="grow" style={{ minWidth: 0 }}>
                  <b className="clamp2">{r.title}</b>
                  <small>
                    {[money(r.price), r.store, r.quantity > 1 ? `wants ${r.quantity}` : '', r.dup ? 'already on your list, skipped' : ''].filter(Boolean).join(' · ')}
                  </small>
                </span>
              </button>
            ))}
          </div>
          {rows.length > 3 && (
            <button type="button" className="link-btn" style={{ alignSelf: 'center' }} onClick={() =>
              setRows((rs) => rs.map((r) => (r.dup ? r : { ...r, picked: !allOn })))}>
              {allOn ? 'Untick all' : 'Tick all'}
            </button>
          )}

          {managedKids.length > (myKid ? 1 : 0) && (
            <div className="field">
              <span className="label">Who's it for?</span>
              <div className="seg" role="radiogroup" aria-label="Whose list">
                {!myKid && <button type="button" role="radio" aria-checked={target === 'me'} onClick={() => setTarget('me')}>Me</button>}
                {managedKids.map((k) => (
                  <button key={k.key} type="button" role="radio" aria-checked={target === k.key} onClick={() => setTarget(k.key)}>
                    {k.key === myKid?.key ? 'Me' : k.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="field">
            <span className="label">Wish for</span>
            <div className="seg" role="radiogroup" aria-label="Occasion">
              {(['christmas', 'birthday', 'anytime'] as Occasion[]).map((o) => (
                <button key={o} type="button" role="radio" aria-checked={occasion === o} onClick={() => setOccasion(o)}>
                  {o === 'christmas' ? '🎄 ' : o === 'birthday' ? '🎂 ' : ''}{o[0].toUpperCase() + o.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <p className="hint">You can change anything later by tapping the wish.{sources.length > 0 && <> Boxy will remember this Amazon list, so next time just tap <b>Check for new items</b> on your list.</>}</p>
          {err && <div className="error" role="alert">{err}</div>}
          <div className="sticky-bottom">
            <button className="btn btn-primary btn-block" disabled={busy || (picked.length === 0 && sources.length === 0)} onClick={add}>
              {picked.length > 0 ? `Add ${picked.length} ${picked.length === 1 ? 'wish' : 'wishes'} to ${targetName}`
                : sources.length ? 'Nothing new. Remember this list' : 'Pick at least one'}
            </button>
          </div>
          <button type="button" className="link-btn" onClick={() => { setPhase('paste'); setRows([]); setSources([]); setProblem(null); }}>Start over</button>
        </div>
      )}
    </main>
  );
}

/** Plain-words fixes when the pasted link isn't a list Boxy can open. */
function OopsCard({ oops, onOpenAmazon, onShowMe, onAddOne, onLinks, onRetry }: {
  oops: Oops; onOpenAmazon: () => void; onShowMe: (step: number) => void; onAddOne: (url: string) => void; onLinks: (urls: string[]) => void;
  onRetry?: () => void;
}) {
  const retry = onRetry && <button type="button" className="link-btn" onClick={onRetry}>I copied it, try again</button>;
  const openAmazon = (
    <a className="btn btn-primary btn-block" href={AMAZON_LISTS} target="_blank" rel="noopener noreferrer" onClick={onOpenAmazon}>
      <Icon name="ext" size={20} stroke={2.4} /> Open Amazon Lists
    </a>
  );
  if (oops.kind === 'one') {
    return (
      <div className="card oops" role="alert">
        <div className="row" style={{ alignItems: 'center' }}><span className="oops-icon oops-bow"><Icon name="gift" /></span><b>That's one item, not your whole list</b></div>
        <p className="hint">You copied a link to a single thing. Add just that, or get the link to the whole list?</p>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => onAddOne(oops.url)}>Add just this</button>
          <button type="button" className="btn btn-soft" style={{ flex: 1 }} onClick={() => onShowMe(1)}>Get the list</button>
        </div>
      </div>
    );
  }
  if (oops.kind === 'private') {
    return (
      <div className="card oops" role="alert">
        <div className="row" style={{ alignItems: 'center' }}><span className="oops-icon oops-ribbon"><Icon name="eye" /></span><b>Amazon is keeping that list private</b></div>
        <p className="hint">Boxy can only open a list shared with a link. In Amazon, open the list and tap:</p>
        <p className="tap-chain"><Tap>Invite</Tap> <Icon name="back" size={16} style={{ transform: 'rotate(180deg)' }} /> <Tap>View only</Tap> <Icon name="back" size={16} style={{ transform: 'rotate(180deg)' }} /> <Tap kind="plain">Copy link</Tap></p>
        {openAmazon}
        {retry}
      </div>
    );
  }
  if (oops.kind === 'notamazon') {
    return (
      <div className="card oops" role="alert">
        <div className="row" style={{ alignItems: 'center' }}><span className="oops-icon oops-bow"><Icon name="link" /></span><b>That link isn't from Amazon</b></div>
        <p className="hint">Boxy can bring over whole lists from Amazon. For other stores, add the items one link at a time.</p>
        <div className="row" style={{ gap: 8 }}>
          {oops.urls.length === 1
            ? <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => onAddOne(oops.urls[0])}>Add this item</button>
            : <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => onLinks(oops.urls)}>Add these {oops.urls.length} items</button>}
        </div>
      </div>
    );
  }
  return (
    <div className="card oops" role="alert">
      <div className="row" style={{ alignItems: 'center' }}><span className="oops-icon oops-grape"><Icon name="copy" /></span><b>Nothing copied yet</b></div>
      <p className="hint">Go back to Amazon and tap <b>Copy link</b> on the share screen. Boxy will be right here.</p>
      {openAmazon}
      {retry}
    </div>
  );
}

/** For phones that won't let Boxy read the clipboard: a box to paste into, with a Go button. */
function TypeLink({ label, onLink }: { label: string; onLink: (text: string) => void }) {
  const [v, setV] = useState('');
  return (
    <div className="field">
      <label className="label" htmlFor="type-link">{label}</label>
      <div className="row">
        <input id="type-link" className="input grow" inputMode="url" placeholder="Press and hold, then Paste" value={v}
          onChange={(e) => setV(e.target.value)}
          onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t) { e.preventDefault(); setV(t); onLink(t); } }}
          onKeyDown={(e) => { if (e.key === 'Enter' && v.trim()) onLink(v); }} />
        <button type="button" className="btn btn-primary" disabled={!v.trim()} onClick={() => onLink(v)}>Go</button>
      </div>
    </div>
  );
}
