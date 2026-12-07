import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Boxy, Icon, Thumb, useConfirm } from '../components/ui';
import { tintFor } from '../components/ItemCard';
import { isMobile } from '../pass';
import { back, findUrl, go, queryParam, storeFromUrl, titleFromUrl } from '../lib';
import type { Item, Occasion } from '../types';
import { nextOccasion, OCCASION_LABEL } from '../needs';
import { focusOnMount } from '../components/AmazonGuide';
import { amazonish, asinOf, canShareInto, cleanAmazonUrl, sameKey } from '../share';

const LAST_FOR = 'wishbox-last-for';

interface Unfurled { title?: string; image?: string; price?: number; store?: string; finalUrl?: string }

async function unfurl(url: string): Promise<Unfurled> {
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 9000));
  const call = supabase.functions.invoke('unfurl', { body: { url } }).then(({ data, error }) => {
    if (error) throw error;
    return (data ?? {}) as Unfurled;
  });
  return Promise.race([call, timeout]);
}

export function ItemForm({ editId }: { editId?: string }) {
  const { data, session, people, reload, toast } = useStore();
  const [confirmEl, confirm] = useConfirm();
  const uid = session!.user.id;
  const editing: Item | undefined = editId ? data?.items.find((i) => i.id === editId) : undefined;
  const kidParam = queryParam('kid');
  const managedKids = people.filter((p) => p.kind === 'k' && (p.managed || p.shielded));
  // A kid with their own login adds to their kid list, not an adult list.
  const myKid = people.find((p) => p.kind === 'k' && p.shielded);

  const [target, setTargetRaw] = useState<string>(() => {
    if (editing) return editing.kid_id ? 'k:' + editing.kid_id : 'me';
    if (kidParam) return 'k:' + kidParam;
    if (myKid) return myKid.key;
    // Shared from a store: whoever they added for last time (a parent shopping for a kid).
    const last = queryParam('via') === 'share' ? localStorage.getItem(LAST_FOR) : null;
    return last && last !== 'me' && managedKids.some((k) => k.key === last) ? last : 'me';
  });
  const setTarget = (t: string) => { setTargetRaw(t); localStorage.setItem(LAST_FOR, t); };
  const [url, setUrl] = useState(editing?.url ?? queryParam('url') ?? '');
  const idea = editing ? null : queryParam('idea');
  const [title, setTitle] = useState(editing?.title ?? idea ?? queryParam('title') ?? '');
  // Arrived from a store's Share button (or the paste card): a short, ready-to-add screen.
  const via = editing ? null : queryParam('via');
  const [quick, setQuick] = useState(() => !!via && !!queryParam('url'));
  // The name the store app shared along with the link, for when its page can't be read.
  const sharedTitle = editing ? null : queryParam('t');
  const [done, setDone] = useState<{ title: string; listPath: string; id: string; whose: string } | null>(null);
  const [price, setPrice] = useState(editing?.price != null ? String(editing.price) : '');
  const [image, setImage] = useState<string | null>(editing?.image_url ?? null);
  const [store, setStore] = useState(editing?.store ?? '');
  const [qty, setQty] = useState(editing?.quantity ?? 1);
  const [note, setNote] = useState(editing?.note ?? '');
  // New wishes default to what's coming up next for whoever the list belongs to.
  const [occasionPick, setOccasion] = useState<Occasion | null>(editing?.occasion ?? null);
  const owner = target === 'me' ? people.find((p) => p.isMe && p.kind === 'u') : people.find((p) => p.key === target);
  const occasion: Occasion = occasionPick ?? nextOccasion(owner);
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<'yes' | 'named' | 'partial' | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [more, setMore] = useState(!!editing);
  const [added, setAdded] = useState(0);
  const lastLooked = useRef(editing?.url ?? '');
  // New wishes start with one box: a link, or an idea in words.
  const [entry, setEntry] = useState(() => (editing ? '' : queryParam('url') ?? idea ?? ''));

  async function lookUp(raw: string) {
    const link = findUrl(raw);
    if (!link || link === lastLooked.current) return;
    lastLooked.current = link;
    const tidy = cleanAmazonUrl(link);
    setUrl(tidy);
    setEntry(tidy);
    const guessStore = storeFromUrl(link);
    const guessTitle = titleFromUrl(link);
    if (!store) setStore(guessStore);
    setLooking(true);
    setFound(null);
    try {
      const info = await unfurl(link);
      // a.co short links: keep the real product page, so the same thing is spotted next time.
      if (lastLooked.current === link && info.finalUrl && amazonish(info.finalUrl) && asinOf(info.finalUrl)) setUrl(cleanAmazonUrl(info.finalUrl));
      if (info.title) setTitle((t) => t || info.title!.slice(0, 200));
      else if (sharedTitle || guessTitle) setTitle((t) => t || sharedTitle || guessTitle);
      if (info.image) setImage((i) => i || info.image!);
      if (info.price != null) setPrice((p) => p || String(info.price));
      if (info.store) setStore((s) => s || info.store!);
      setFound(info.title ? 'yes' : sharedTitle ? 'named' : 'partial');
    } catch {
      if (sharedTitle || guessTitle) setTitle((t) => t || sharedTitle || guessTitle);
      if (sharedTitle) { setFound('named'); return; }
      setFound('partial');
    } finally {
      setLooking(false);
    }
  }

  // Shared into the app (Android share sheet) or opened with ?url=
  useEffect(() => {
    if (!editing && url && findUrl(url)) lookUp(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pasteFromClipboard() {
    try {
      const t = await navigator.clipboard.readText();
      if (findUrl(t)) lookUp(t);
      else setErr("There's no link on your clipboard. Copy the page's link in the store app first.");
    } catch {
      setErr('Your phone blocked pasting. Long-press the link box and choose Paste.');
    }
  }

  function onEntry(v: string) {
    setEntry(v);
    const link = findUrl(v);
    if (link) return; // looked up on paste / blur
    // Typing an idea: that's the wish's name.
    if (url) { setUrl(''); setImage(null); setFound(null); setStore(''); lastLooked.current = ''; }
    setTitle(v.slice(0, 200));
  }

  function reset() {
    setEntry(''); setUrl(''); setTitle(''); setPrice(''); setImage(null); setStore('');
    setQty(1); setNote(''); setFound(null); lastLooked.current = '';
  }

  const targetName = target === 'me' || target === myKid?.key ? 'my list' : `${people.find((p) => p.key === target)?.name ?? ''}'s list`;
  const targetKid = target.startsWith('k:') ? target.slice(2) : null;
  const urlKey = !editing && url ? sameKey(url) : null;
  const dupe = urlKey ? data?.items.find((i) => !i.deleted_at && (targetKid ? i.kid_id === targetKid : i.owner_id === uid && !i.kid_id) && sameKey(i.url) === urlKey) : undefined;

  async function save(e: React.FormEvent, again = false) {
    e.preventDefault();
    if (!data) return;
    setBusy(true);
    setErr(null);
    const priceNum = price.trim() ? Number(price.replace(/[^0-9.]/g, '')) : null;
    const fields = {
      title: title.trim(),
      url: url.trim() || null,
      image_url: image,
      store: store.trim() || (url ? storeFromUrl(url) : null) || null,
      price: priceNum != null && !Number.isNaN(priceNum) ? priceNum : null,
      quantity: qty,
      note: note.trim() || null,
      occasion,
    };
    try {
      if (editing) {
        must(await supabase.from('items').update(fields).eq('id', editing.id));
        toast('Saved');
      } else {
        const kid = target.startsWith('k:') ? target.slice(2) : null;
        const row = must(await supabase.from('items').insert({
          ...fields,
          family_id: data.family.id,
          owner_id: kid ? null : uid,
          kid_id: kid,
          created_by: uid,
        }).select('id').single()) as { id: string };
        await reload();
        if (again) {
          toast(`Added "${fields.title.slice(0, 40)}". Next one!`);
          setAdded((n) => n + 1);
          reset();
          window.scrollTo(0, 0);
          setBusy(false);
          return;
        }
        // Land on the list it went to, with the new wish glowing.
        const listPath = kid && kid !== myKid?.id ? 'k/' + kid : 'me';
        if (quick) {
          // Shared from a store: say it's done, so they can head straight back to shopping.
          setDone({ title: fields.title, listPath, id: row.id, whose: targetName });
          window.scrollTo(0, 0);
          return;
        }
        toast('Added! Boxy is on it.');
        window.location.replace(window.location.pathname + '#/' + listPath + '?new=' + row.id);
        return;
      }
      await reload();
      back(target === 'me' ? 'me' : 'k/' + target.slice(2));
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!editing) return;
    if (!(await confirm({ title: 'Take this wish off your list?', body: "If someone already got it, they'll know it's no longer wanted. You won't see who.", yes: 'Remove it', danger: true }))) return;
    setBusy(true);
    try {
      must(await supabase.from('items').update({ deleted_at: new Date().toISOString() }).eq('id', editing.id));
      await reload();
      toast('Removed');
      back('me');
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
      setBusy(false);
    }
  }

  if (editId && !editing) {
    return <main className="screen no-nav"><p className="hint">That wish isn't here any more.</p><button className="btn btn-white" onClick={() => go('me')}>Back</button></main>;
  }

  if (done) {
    return (
      <main className="screen no-nav">
        <div className="empty added-done">
          <Boxy size={120} mood="wow" bounce />
          <h2 tabIndex={-1} ref={focusOnMount}>Added to {done.whose === 'my list' ? 'your list' : done.whose}!</h2>
          <p className="clamp2"><b>{done.title}</b></p>
          <p>{canShareInto()
            ? 'Next one? In the store tap Share, then Wishbox.'
            : isMobile()
              ? 'Next one? In the store tap Share, then Copy. Come back and tap Add it.'
              : 'Next one? Copy its link, tap + and Paste.'}</p>
        </div>
        <div className="list" style={{ gap: 10 }}>
          <button type="button" className="btn btn-primary btn-block"
            onClick={() => window.location.replace(window.location.pathname + '#/' + done.listPath + '?new=' + done.id)}>
            See {done.whose === 'my list' ? 'your list' : done.whose}
          </button>
          <button type="button" className="btn btn-white btn-block" onClick={() => go('')}>Done</button>
        </div>
      </main>
    );
  }

  return (
    <main className="screen no-nav">
      <div className="top top-festive">
        <button type="button" className="link-btn" onClick={() => back('me')}>Cancel</button>
        <div className="top-text center"><h1 style={{ fontSize: 22 }}>{editing ? 'Edit wish' : quick ? 'Add a wish' : 'New wish'}</h1></div>
        <span style={{ width: 56 }} />
      </div>

      <form onSubmit={(e) => save(e)} className="list" style={{ gap: 16 }}>
        {!editing && managedKids.length > (myKid ? 1 : 0) && (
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

        {editing ? (
          <>
            <label className="field">
              <span className="label">Link</span>
              <input className="input" type="url" inputMode="url" value={url} placeholder="https://…"
                onChange={(e) => setUrl(e.target.value)} onBlur={(e) => lookUp(e.target.value)} />
            </label>
            <label className="field">
              <span className="label">What is it?</span>
              <input className="input" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
          </>
        ) : quick ? null : (
          <div className="field">
            <span className="label">Paste a link, or type an idea</span>
            <div className="row">
              <input className="input grow" value={entry} placeholder="e.g. a link, or “cosy slippers, size 9”"
                autoCapitalize="sentences" maxLength={600}
                onChange={(e) => onEntry(e.target.value)} onBlur={(e) => lookUp(e.target.value)}
                onPaste={(e) => { const t = e.clipboardData.getData('text'); if (findUrl(t)) { e.preventDefault(); lookUp(t); } }}
                aria-label="Link or idea" />
              {'clipboard' in navigator && 'readText' in navigator.clipboard && (
                <button type="button" className="btn btn-soft" onClick={pasteFromClipboard}>Paste</button>
              )}
            </div>
            {!url && (
              <p className="hint add-tip">
                {canShareInto()
                  ? <>Shopping in a store app? Tap <b>Share</b>, then <b>Wishbox</b>.</>
                  : <>Shopping in a store app? Tap <b>Share</b>, then <b>Copy</b>. Come back here and tap <b>Paste</b>.</>}
              </p>
            )}
            {!url && (
              <button type="button" className="link-btn" style={{ alignSelf: 'flex-start', padding: 0 }}
                onClick={() => go(target.startsWith('k:') ? 'import?kid=' + target.slice(2) : 'import')}>
                Lots of links or an Amazon list? Import them
              </button>
            )}
          </div>
        )}

        {!editing && url && (
          <div className="card list" style={{ gap: 10 }}>
            <div className="row" style={{ alignItems: 'center' }}>
              {looking ? <Boxy size={quick ? 80 : 56} mood="peek" bounce /> : <Thumb src={image} tint={tintFor(url || 'x')} size={quick ? 80 : 64} title={title} />}
              <div className="grow">
                <b>{looking ? 'Boxy is reading the page…' : found === 'yes' ? 'Found it!' : found === 'named' ? 'Got it!' : 'Got the link'}</b>
                <p className="hint">{looking ? 'One sec.'
                  : found === 'yes' ? 'Check the name and price.'
                    : found === 'named' ? "Add the price if you know it. It's fine to leave it blank."
                      : "That store didn't share its details, so type what it is."}</p>
                {quick && !looking && url && <small className="from-store">from {store || storeFromUrl(url)}</small>}
              </div>
              {image && !looking && (
                <button type="button" className="icon-btn" aria-label="Remove photo" onClick={() => setImage(null)}><Icon name="close" /></button>
              )}
            </div>
            <label className="field">
              <span className="label">Name</span>
              <input className="input" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Polaroid Go camera" />
            </label>
            <label className="field">
              <span className="label">Price</span>
              <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$" />
            </label>
            {quick && (
              <button type="button" className="link-btn" style={{ alignSelf: 'flex-start', padding: 0 }}
                onClick={() => { setQuick(false); reset(); }}>
                Wrong thing? Use a different link
              </button>
            )}
          </div>
        )}

        {dupe && (
          <div className="note-card dupe-card" role="status">
            <Icon name="gift" size={24} />
            <span className="grow">{targetName === 'my list' ? 'You already wished for this.' : `This is already on ${targetName}.`}</span>
            <a className="btn btn-small btn-white" href={'#/' + (targetKid && targetKid !== myKid?.id ? 'k/' + targetKid : 'me') + '?new=' + dupe.id}>See it</a>
          </div>
        )}

        {quick && (
          <label className="field">
            <span className="label">Note for gifters <small className="optional">(optional)</small></span>
            <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Size, colour, anything that helps" />
          </label>
        )}

        <details className="more" open={more} onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}>
          <summary>More details: {[!url && 'price', 'store', 'how many', !quick && 'note'].filter(Boolean).join(', ')}</summary>
          <div className="list" style={{ gap: 14, marginTop: 12 }}>
            <div className="row">
              {(editing || !url) && (
                <label className="field grow">
                  <span className="label">Price</span>
                  <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$" />
                </label>
              )}
              <label className="field grow">
                <span className="label">Store</span>
                <input className="input" maxLength={60} value={store} onChange={(e) => setStore(e.target.value)} placeholder="Any store" />
              </label>
            </div>
            <div className="field">
              <span className="label">How many?</span>
              <span className="stepper" style={{ alignSelf: 'flex-start' }}>
                <button type="button" aria-label="Fewer" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                <span>{qty}</span>
                <button type="button" aria-label="More" onClick={() => setQty(Math.min(99, qty + 1))}>+</button>
              </span>
            </div>
            {!quick && (
            <label className="field">
              <span className="label">Note for gifters</span>
              <textarea className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. The white one, not pink. Size M." />
            </label>
            )}
          </div>
        </details>

        <div className="field">
          <span className="label">Wish for</span>
          <div className="seg" role="radiogroup" aria-label="Occasion">
            {(['christmas', 'birthday', 'anytime'] as Occasion[]).map((o) => (
              <button key={o} type="button" role="radio" aria-checked={occasion === o} onClick={() => setOccasion(o)}>
                {o === 'christmas' ? '🎄 ' : o === 'birthday' ? '🎂 ' : ''}{OCCASION_LABEL[o]}
              </button>
            ))}
          </div>
        </div>

        {err && <div className="error" role="alert">{err}</div>}
        <button className="btn btn-primary btn-block" disabled={busy || !title.trim()}>
          {editing ? 'Save changes' : `Add to ${targetName}`}
        </button>
        {!editing && !quick && (
          <button type="button" className="btn btn-white btn-block" disabled={busy || !title.trim()} onClick={(e) => save(e, true)}>
            Add, then another{added > 0 ? ` (${added} added)` : ''}
          </button>
        )}
        {editing && (
          <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={remove}>
            <Icon name="trash" /> Remove from list
          </button>
        )}
      </form>
      {confirmEl}
    </main>
  );
}
