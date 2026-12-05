import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Boxy, Icon, Thumb } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { back, money, queryParam, storeFromUrl, titleFromUrl } from '../lib';
import { nextOccasion } from '../needs';
import type { Occasion } from '../types';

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
}

interface ListReply {
  notList?: boolean;
  finalUrl?: string;
  blocked?: boolean;
  reason?: 'robot' | 'private' | 'empty' | 'error';
  name?: string | null;
  more?: boolean;
  items?: { title: string; url: string | null; image: string | null; price: number | null; quantity: number; note: string | null }[];
}

interface Unfurled { title?: string; image?: string; price?: number; store?: string; finalUrl?: string }

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

async function invoke<T>(fn: string, url: string, ms: number): Promise<T> {
  return withTimeout(supabase.functions.invoke(fn, { body: { url } }).then(({ data, error }) => {
    if (error) throw error;
    return (data ?? {}) as T;
  }), ms);
}

export function allUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  return [...new Set(found.map((u) => u.replace(/[).,;!]+$/, '')))];
}

function amazonish(u: string): boolean {
  try {
    const h = new URL(u).hostname.toLowerCase();
    return /(^|\.)amazon\./.test(h) || h === 'a.co' || h === 'amzn.to' || h === 'amzn.com';
  } catch { return false; }
}

/** Could be a whole list (or a short link that might lead to one). */
function maybeList(u: string): boolean {
  if (!amazonish(u)) return false;
  const p = new URL(u);
  return /wishlist|registry|\/hz\//i.test(p.pathname) || !/amazon\./i.test(p.hostname);
}

/** Same product? Compare Amazon ASINs, else the link without query/hash. */
function sameKey(u: string | null): string | null {
  if (!u) return null;
  const asin = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(u)?.[1];
  if (asin) return 'asin:' + asin.toUpperCase();
  try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname).replace(/\/$/, '').toLowerCase(); } catch { return u; }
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

const PROBLEM: Record<string, string> = {
  private: "Amazon kept that list private, so Boxy can't see it. In the Amazon app open the list, tap ⋯ (or Invite), choose \"View only\" and copy that link. That makes the list Shared without making it public.",
  robot: 'Amazon asked Boxy to prove it is not a robot this time. Try again in a minute, or paste the item links instead.',
  empty: "That list looks empty. If it isn't, make sure it's set to Shared, or paste the item links instead.",
  error: "Boxy couldn't open that list just now. Try again in a minute, or paste the item links instead.",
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
  const [problem, setProblem] = useState<string | null>(null);
  const [capped, setCapped] = useState(false);
  const [occasionPick, setOccasion] = useState<Occasion | null>(null);
  const owner = target === 'me' ? people.find((p) => p.isMe && p.kind === 'u') : people.find((p) => p.key === target);
  const occasion: Occasion = occasionPick ?? nextOccasion(owner);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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

  // Arrived with a shared link: start right away.
  useEffect(() => {
    if (text && allUrls(text).length) run(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(input: string) {
    const urls = allUrls(input).slice(0, 60);
    setErr(null);
    setProblem(null);
    if (urls.length === 0) { setErr("Boxy didn't find any links in that. Paste a list link, or several item links."); return; }
    setPhase('loading');
    setProgress({ done: 0, total: urls.length });
    let name: string | null = null;
    let firstProblem: string | null = null;
    let more = false;

    const jobs = urls.map((u) => async (): Promise<Row[]> => {
      if (maybeList(u)) {
        try {
          const r = await invoke<ListReply>('import-list', u, 60000);
          if (!r.notList) {
            if (r.items?.length) {
              name ??= r.name ?? null;
              more ||= !!r.more;
              return r.items.map((it, i) => ({
                key: u + '#' + i, title: it.title, url: it.url, image: it.image, price: it.price,
                store: 'Amazon', quantity: it.quantity, note: it.note, picked: true, dup: false,
              }));
            }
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
        key: u, title, url: u, image: info.image ?? null, price: info.price ?? null,
        store: (info.store || storeFromUrl(link) || '').slice(0, 60) || null, quantity: 1, note: null,
        picked: true, dup: false,
      }];
    });

    const results = await pool(jobs, 3, () => setProgress((p) => ({ ...p, done: p.done + 1 })));
    const flat = results.flat().map((r) => {
      const dup = !!r.url && existing.has(sameKey(r.url)!);
      return { ...r, dup, picked: !dup };
    });
    setListName(name);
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
    if (!data || picked.length === 0) return;
    setBusy(true);
    setErr(null);
    const kid = target.startsWith('k:') ? target.slice(2) : null;
    const now = Date.now() / 1000;
    try {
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
      <div className="top top-festive">
        <button type="button" className="link-btn" onClick={() => back('me')}>Cancel</button>
        <div className="top-text center"><h1 style={{ fontSize: 22 }}>Import a list</h1></div>
        <span style={{ width: 56 }} />
      </div>

      {phase === 'paste' && (
        <div className="list" style={{ gap: 14 }}>
          <div className="card row" style={{ alignItems: 'flex-start' }}>
            <Boxy size={56} mood="happy" />
            <div className="grow">
              <b>Bring your whole wish list over</b>
              <p className="hint">Paste the share link of an Amazon wish list, or a bunch of item links from any store (one per line is fine).</p>
            </div>
          </div>

          {readyCount > 0 && (
            <div className="tray" role="status">
              <Icon name="link" size={20} />
              <b className="grow">{readyCount} {readyCount === 1 ? 'link' : 'links'} ready</b>
              <button type="button" className="link-btn" onClick={() => setText('')}>Clear</button>
            </div>
          )}
          <label className="field">
            <span className="label">Links</span>
            <textarea className="input" rows={5} value={text} placeholder="https://www.amazon.com/hz/wishlist/ls/…"
              onChange={(e) => setText(e.target.value)} aria-label="Links to import" />
          </label>
          {'clipboard' in navigator && 'readText' in navigator.clipboard && (
            <button type="button" className="btn btn-soft btn-block" onClick={async () => {
              try {
                const t = await navigator.clipboard.readText();
                const found = allUrls(t);
                if (!found.length) { setErr("There's no link on your clipboard yet."); return; }
                setErr(null);
                // A whole wish list: go straight to it. Single item links pile up in the tray.
                if (found.some(maybeList) && readyCount === 0) { setText(t); run(t); return; }
                const have = new Set(allUrls(text));
                const fresh = found.filter((u) => !have.has(u));
                if (!fresh.length) { setErr('That link is already in the tray. Copy another one.'); return; }
                setText((old) => (old.trim() ? old.trim() + '\n' : '') + fresh.join('\n'));
                toast(fresh.length === 1 ? 'Added. Copy another link, or tap Find my wishes.' : `Added ${fresh.length} links`);
              } catch { setErr('Your phone blocked pasting. Long-press the box and choose Paste.'); }
            }}>
              <Icon name="copy" /> {readyCount > 0 ? 'Paste another link' : 'Paste from clipboard'}
            </button>
          )}

          {problem && <div className="error" role="alert">{problem}</div>}
          {err && <div className="error" role="alert">{err}</div>}
          <button className="btn btn-primary btn-block" disabled={!text.trim()} onClick={() => run(text)}>
            Find my {readyCount > 1 ? readyCount + ' ' : ''}wishes
          </button>

          <details className="card">
            <summary><b>How do I get my Amazon list link?</b></summary>
            <ol className="hint" style={{ paddingLeft: 20, marginTop: 8 }}>
              <li>In the Amazon app, tap the person icon, then <b>Your Lists</b>, and open your list.</li>
              <li>Tap <b>Invite</b> (or <b>⋯ → Share list</b>) and choose <b>View only</b>.</li>
              <li>Tap <b>Copy link</b>, come back here and tap <b>Paste from clipboard</b>.</li>
            </ol>
            <p className="hint">Private lists can't be read, but "View only" sharing is enough. Nobody else on Amazon will see it.</p>
          </details>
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
            <button type="button" className="link-btn" onClick={() =>
              setRows((rs) => rs.map((r) => (r.dup ? r : { ...r, picked: !allOn })))}>
              {allOn ? 'Untick all' : 'Tick all'}
            </button>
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
                    {[money(r.price), r.store, r.quantity > 1 ? `wants ${r.quantity}` : '', r.dup ? 'already on the list' : ''].filter(Boolean).join(' · ')}
                  </small>
                </span>
              </button>
            ))}
          </div>

          <div className="field">
            <span className="label">Wishes for</span>
            <div className="seg" role="radiogroup" aria-label="Occasion">
              {(['christmas', 'birthday', 'anytime'] as Occasion[]).map((o) => (
                <button key={o} type="button" role="radio" aria-checked={occasion === o} onClick={() => setOccasion(o)}>
                  {o === 'christmas' ? '🎄 ' : o === 'birthday' ? '🎂 ' : ''}{o[0].toUpperCase() + o.slice(1)}
                </button>
              ))}
            </div>
          </div>

          {managedKids.length > (myKid ? 1 : 0) && (
            <div className="field">
              <span className="label">Add to</span>
              <div className="seg" role="radiogroup" aria-label="Whose list">
                {!myKid && <button type="button" role="radio" aria-checked={target === 'me'} onClick={() => setTarget('me')}>My list</button>}
                {managedKids.map((k) => (
                  <button key={k.key} type="button" role="radio" aria-checked={target === k.key} onClick={() => setTarget(k.key)}>
                    {k.name}'s list
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="hint">Prices come from the store today. You can fix any wish afterwards by tapping it.</p>
          {err && <div className="error" role="alert">{err}</div>}
          <div className="sticky-bottom">
            <button className="btn btn-primary btn-block" disabled={busy || picked.length === 0} onClick={add}>
              {picked.length === 0 ? 'Pick at least one' : `Add ${picked.length} ${picked.length === 1 ? 'wish' : 'wishes'} to ${targetName}`}
            </button>
          </div>
          <button type="button" className="link-btn" onClick={() => { setPhase('paste'); setRows([]); setProblem(null); }}>Start over</button>
        </div>
      )}
    </main>
  );
}
