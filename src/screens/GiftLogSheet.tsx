import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { supabase } from '../supabase';
import { must, useStore } from '../store';
import { Avatar, Boxy, Icon, Sheet, useConfirm } from '../components/ui';
import { friendly, isoDay, possessive } from '../lib';
import { nameFromPhoto, namingOn, removePhoto, shrink, uploadPhoto, usePhotoUrls } from '../giftPhotos';
import type { NameResult, Shrunk } from '../giftPhotos';
import type { Person, ReceivedGift } from '../types';

const CHIPS_SHOWN = 8;
const splitNames = (s: string) => s.split(/\s*&\s*/).map((x) => x.trim()).filter(Boolean);

/** Stands for "I got it" where a kid's id would go. */
export const ME = 'me';

/**
 * Log a present I or my kid was given: snap it, tap who got it, tap (or type)
 * who it's from. Boxy names it from the photo while they carry on; if the gift is
 * saved first, the name is added when it arrives. Also edits a logged gift.
 */
export function GiftLogSheet({ gift, kidId, onClose }: { gift?: ReceivedGift; kidId?: string; onClose: () => void }) {
  const { data, people, session, reload, toast } = useStore();
  const [confirmEl, confirm] = useConfirm();
  const uid = session!.user.id;
  const kids = people.filter((p) => p.kind === 'k' && p.managed);
  // Who got it: a kid's id, or ME. With no kids there's nobody else to pick.
  const startKid = gift ? gift.kid_id ?? ME : kidId === ME || kids.some((k) => k.id === kidId) ? kidId! : kids.length === 0 ? ME : null;

  const [step, setStep] = useState<'snap' | 'details'>(gift ? 'details' : 'snap');
  const [saved, setSaved] = useState<string | null>(null);
  const [photo, setPhoto] = useState<(Shrunk & { url: string }) | null>(null);
  const [kid, setKid] = useState<string | null>(startKid);
  const [title, setTitle] = useState(gift?.title ?? '');
  const [from, setFrom] = useState(gift?.from_name ?? '');
  const [note, setNote] = useState(gift?.note ?? '');
  const [day, setDay] = useState(gift?.received_on ?? '');
  const [moreNames, setMoreNames] = useState(false);
  const [naming, setNaming] = useState<'looking' | 'named' | 'unsure' | 'limit' | null>(null);
  const [aiOn, setAiOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // The naming call for the photo on screen, so saving early can still use its answer.
  const pending = useRef<Promise<NameResult> | null>(null);
  // A photo already uploaded by a save that then failed: don't upload it twice.
  const uploaded = useRef<string | null>(null);

  const urls = usePhotoUrls([gift?.photo_path ?? null]);
  useEffect(() => { if (!gift) namingOn().then(setAiOn); }, [gift]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  if (!data) return null;

  const kidPerson = kids.find((k) => k.id === kid);
  const mePerson = people.find((p) => p.isMe);

  // Who it could be from: family first (whoever gives most at the top), then
  // people typed before, like a neighbour. Me last: no thank-you note needed.
  const uses = new Map<string, number>();
  for (const g of data.received) for (const n of splitNames(g.from_name ?? '')) uses.set(n, (uses.get(n) ?? 0) + 1);
  const family = people.filter((p) => (kid === ME ? !p.isMe : p.id !== kid));
  const known = new Set(people.map((p) => p.name));
  const givers: Pick<Person, 'name' | 'color'>[] = [
    ...family.filter((p) => !p.isMe),
    ...[...uses.keys()].filter((n) => !known.has(n)).map((name) => ({ name, color: '#EDE8FF' })),
  ].sort((a, b) => (uses.get(b.name) ?? 0) - (uses.get(a.name) ?? 0));
  givers.push(...family.filter((p) => p.isMe));
  const picked = splitNames(from);
  const chips = moreNames ? givers : givers.filter((g, i) => i < CHIPS_SHOWN || picked.includes(g.name));
  const toggleFrom = (name: string) =>
    setFrom((picked.includes(name) ? picked.filter((n) => n !== name) : [...picked, name]).join(' & '));

  async function pickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // so the same picture can be picked again
    if (!file) return;
    setErr(null);
    setBusy(true);
    try {
      const small = await shrink(file);
      setPhoto({ ...small, url: URL.createObjectURL(small.blob) });
      setSaved(null);
      setStep('details');
      uploaded.current = null;
      if (aiOn) {
        setNaming('looking');
        const job = nameFromPhoto(small.base64);
        pending.current = job;
        job.then((r) => {
          if (pending.current !== job) return; // a newer photo, or already saved
          pending.current = null;
          if ('name' in r) {
            setTitle((t) => t || r.name);
            setNaming('named');
          } else {
            setNaming(r.reason === 'limit' ? 'limit' : 'unsure');
          }
        });
      }
    } catch (x) {
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  }

  function startOver(message: string) {
    pending.current = null;
    uploaded.current = null;
    setPhoto(null);
    setTitle('');
    setFrom('');
    setKid(startKid);
    setNaming(null);
    setMoreNames(false);
    setSaved(message);
    setStep('snap');
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!data || !kid) { setErr('Tap who got it.'); return; }
    const name = title.trim();
    if (!name && !photo && !gift?.photo_path) { setErr('Say what it is, or add a photo.'); return; }
    setBusy(true);
    setErr(null);
    const job = pending.current; // still being named? Its answer is used below.
    const fields = { kid_id: kid === ME ? null : kid, owner_id: kid === ME ? uid : null, title: name || null, from_name: splitNames(from).join(' & ') || null };
    try {
      if (gift) {
        must(await supabase.from('received_gifts')
          .update({ ...fields, note: note.trim() || null, received_on: day || gift.received_on }).eq('id', gift.id));
        await reload();
        toast('Saved');
        onClose();
        return;
      }
      if (photo && !uploaded.current) uploaded.current = await uploadPhoto(data.family.id, uid, photo.blob);
      const row = must(await supabase.from('received_gifts').insert({
        ...fields, family_id: data.family.id, photo_path: photo ? uploaded.current : null, received_on: isoDay(new Date()),
      }).select('id').single()) as { id: string };
      if (!name && job) {
        job.then(async (r) => {
          if (!('name' in r)) return;
          // Only if nobody has typed a name in the meantime.
          await supabase.from('received_gifts').update({ title: r.name }).eq('id', row.id).is('title', null);
          await reload();
        });
      }
      await reload();
      startOver(`${kidPerson ? kidPerson.name + ': ' : ''}${name || 'Photo saved'}${fields.from_name ? ' from ' + fields.from_name : ''}`);
    } catch (x) {
      setErr(friendly(x));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!gift) return;
    if (!(await confirm({ title: 'Remove this gift?', body: `It comes off the thank-you list${gift.photo_path ? ' and the photo is deleted' : ''}.`, yes: 'Remove', danger: true }))) return;
    setBusy(true);
    try {
      // Photo first: once the gift is gone, only the parent who took it could still delete it.
      if (gift.photo_path) await removePhoto(gift.photo_path);
      must(await supabase.from('received_gifts').delete().eq('id', gift.id));
      await reload();
      toast('Removed');
      onClose();
    } catch (x) {
      setErr(friendly(x));
      setBusy(false);
    }
  }

  async function close() {
    if (busy) return;
    if (!gift && step === 'details' && (photo || title.trim())
      && !(await confirm({ title: "This one isn't saved yet", body: 'Close without saving it?', yes: 'Close', no: 'Keep going', danger: true }))) return;
    onClose();
  }

  const photoButtons = (
    <>
      <label className={'btn btn-primary btn-block btn-big file-btn' + (busy ? ' is-busy' : '')}>
        <Icon name="camera" size={26} /> {busy ? 'One second…' : saved ? 'Snap the next one' : 'Take a photo'}
        <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={pickPhoto} />
      </label>
      <label className={'btn btn-white btn-block file-btn' + (busy ? ' is-busy' : '')}>
        Pick one from my photos
        <input type="file" accept="image/*" disabled={busy} onChange={pickPhoto} />
      </label>
    </>
  );

  const picture = photo?.url ?? (gift?.photo_path ? urls[gift.photo_path] : null);

  return (
    <>
      <Sheet onClose={close} label={gift ? 'Edit gift' : 'Log a gift'}>
        {step === 'snap' ? (
          <>
            <h2 style={{ fontSize: 24, paddingRight: 48 }}>{saved ? 'Got it!' : 'Log a gift'}</h2>
            {saved ? (
              <div className="covered" role="status">
                <span className="covered-title"><Icon name="check" size={18} stroke={3} /> {saved}</span>
              </div>
            ) : (
              <p className="hint">{kids.length ? "Snap the present, tap who got it and who it's from." : "Snap a present you got and tap who it's from."} It goes on your thank-you list.</p>
            )}
            {err && <div className="error" role="alert">{err}</div>}
            {photoButtons}
            <button type="button" className="link-btn" onClick={() => { setSaved(null); setErr(null); setStep('details'); }}>No photo, I'll type it</button>
            {saved && <button type="button" className="btn btn-soft btn-block" onClick={onClose}>All done</button>}
            <p className="hint center">
              <Icon name="eyeOff" size={16} style={{ verticalAlign: '-3px' }} /> {kids.length ? "Only you can see your own. A kid's are seen by whoever manages their list." : 'Only you can see these.'}
              {aiOn && ' Photos are sent to Claude, an AI service, to be named, so snap just the present, not people.'}
            </p>
          </>
        ) : (
          <form className="list" style={{ gap: 16 }} onSubmit={save}>
            <h2 style={{ fontSize: 24, paddingRight: 48 }}>{gift ? 'Change this gift' : 'New gift'}</h2>
            {gift?.photo_path && (
              <div className="big-img gift-photo">{picture && <img src={picture} alt="The present" />}</div>
            )}

            <div className="field">
              {/* A new photo sits beside the name, so the whole form fits on most phones. */}
              <div className="gift-what">
                {photo && <img className="gift-thumb" src={photo.url} alt="The present" />}
                <label className="field">
                  <span className="label">What is it?</span>
                  <input className="input" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)}
                    placeholder={naming === 'looking' ? 'Boxy is having a look…' : 'e.g. Toy truck'} enterKeyHint="done" />
                </label>
              </div>
              <span className="hint" aria-live="polite">
                {naming === 'looking' && !title ? <><Boxy size={22} mood="peek" /> No need to wait. Boxy adds the name if you save first.</>
                  : naming === 'named' ? 'Boxy named this from the photo. Change it if it\'s off.'
                    : naming === 'unsure' && !title ? "Boxy couldn't tell. Type it, or let the photo remind you."
                      : naming === 'limit' && !title ? 'Boxy has named a lot of photos today. Type this one, or let the photo remind you.'
                        : photo && !title ? 'You can leave this blank. The photo will remind you.' : null}
              </span>
            </div>

            {kids.length > 0 && <div className="field">
              <span className="label">Who got it?</span>
              <div className="who-pick" role="radiogroup" aria-label="Who got it">
                {kids.map((k) => (
                  <button key={k.id} type="button" role="radio" aria-checked={kid === k.id} onClick={() => { setKid(k.id); setErr(null); }}>
                    <Avatar name={k.name} color={k.color} size={36} /><span>{k.name}</span>
                  </button>
                ))}
                <button type="button" role="radio" aria-checked={kid === ME} onClick={() => { setKid(ME); setErr(null); }}>
                  <Avatar name={mePerson?.name ?? 'Me'} color={mePerson?.color ?? '#EDE8FF'} size={36} /><span>Me</span>
                </button>
              </div>
            </div>}

            <div className="field">
              <span className="label">Who's it from?</span>
              <div className="who-pick" role="group" aria-label="Who's it from">
                {chips.map((g) => (
                  <button key={g.name} type="button" aria-pressed={picked.includes(g.name)} onClick={() => toggleFrom(g.name)}>
                    <Avatar name={g.name} color={g.color} size={36} /><span>{g.name}</span>
                  </button>
                ))}
                {!moreNames && givers.length > chips.length && (
                  <button type="button" className="who-more" onClick={() => setMoreNames(true)}>{givers.length - chips.length} more</button>
                )}
              </div>
              <input className="input" maxLength={120} value={from} onChange={(e) => setFrom(e.target.value)}
                aria-label="Or type who it's from" placeholder="Or type a name" autoComplete="off" autoCapitalize="words" enterKeyHint="done" />
            </div>

            {gift && (
              <>
                <label className="field">
                  <span className="label">When</span>
                  <input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
                </label>
                <label className="field">
                  <span className="label">Note <small className="optional">(optional)</small></span>
                  <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={kidPerson ? `What ${kidPerson.name} said about it…` : 'What you love about it…'} />
                </label>
              </>
            )}

            {err && <div className="error" role="alert">{err}</div>}
            <button className="btn btn-primary btn-block" disabled={busy || !kid}>
              {busy ? 'Saving…' : gift ? 'Save' : kidPerson ? `Add to ${possessive(kidPerson.name)} thank-yous` : kid ? 'Add to my thank-yous' : 'Tap who got it'}
            </button>
            {gift && (
              <button type="button" className="btn btn-danger btn-block" disabled={busy} onClick={remove}><Icon name="trash" /> Remove this gift</button>
            )}
          </form>
        )}
      </Sheet>
      {confirmEl}
    </>
  );
}
