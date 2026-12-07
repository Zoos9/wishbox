import { useState } from 'react';
import { Boxy, Icon } from './ui';
import type { Phone } from '../share';

/** Amazon's Your Lists page. Depending on the phone it opens in the Amazon app or the website (sign in if asked). */
export const AMAZON_LISTS = 'https://www.amazon.com/hz/wishlist/ls';

/** Move screen-reader and keyboard focus to a heading when it first appears (stable, so it runs once). */
export function focusOnMount(el: HTMLElement | null) { el?.focus({ preventScroll: true }); }

/** A little picture of the button to tap, so nobody has to guess what "Invite" looks like. */
export function Tap({ children, kind = 'amazon' }: { children: React.ReactNode; kind?: 'amazon' | 'plain' | 'wishbox' }) {
  return <span className={'tap tap-' + kind}>{children}</span>;
}

const invite = <Tap><Icon name="users" size={15} stroke={2.6} /> Invite</Tap>;

/** Step 4: what to tap on the share screen. */
function lastStep(phone: Phone, shareInto: boolean) {
  if (phone === 'android' && shareInto) {
    return { text: <>Tap <b>More</b> (or <b>Share</b>), then <Tap kind="wishbox">Wishbox</Tap></>, more: "Don't see Wishbox? Tap Copy link instead and come back here." };
  }
  return { text: <>Tap <Tap kind="plain"><Icon name="copy" size={15} stroke={2.4} /> Copy link</Tap>, then come back here</>, more: '' };
}

export function AmazonSteps({ phone, shareInto, onOpen, onShowMe }: {
  phone: Phone; shareInto: boolean; onOpen: () => void; onShowMe: (step: number) => void;
}) {
  const rows = [
    { text: <>Open your list and tap {invite}</>, more: "On a computer it's called Send list to others." },
    { text: <>Choose <Tap>View only</Tap></>, more: 'Only people with the link can see it.' },
    lastStep(phone, shareInto),
  ];
  return (
    <ol className="guide-steps">
      <li>
        <span className="step-n">1</span>
        <div className="grow list" style={{ gap: 8 }}>
          <b>Open your Amazon lists</b>
          <small className="guide-more" style={{ marginTop: -4 }}>Opens Amazon. Sign in if it asks.</small>
          <a className="btn btn-primary btn-block" href={AMAZON_LISTS} target="_blank" rel="noopener noreferrer" onClick={onOpen}>
            <Icon name="ext" size={20} stroke={2.4} /> Open Amazon Lists
          </a>
        </div>
      </li>
      {rows.map((r, i) => (
        <li key={i}>
          <span className="step-n">{i + 2}</span>
          <div className="grow">
            <span className="guide-text">{r.text}</span>
            {r.more && <small className="guide-more">{r.more}</small>}
            <button type="button" className="show-me" onClick={() => onShowMe(i + 1)} aria-label={`Show step ${i + 2} in a picture`}>
              <Icon name="eye" size={16} /> Show me
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
}

// ---------- the picture walkthrough ----------

function Ring({ children }: { children: React.ReactNode }) {
  return <span className="ring">{children}<svg className="ring-hand" width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V10l5 1.2a2 2 0 0 1 1.5 2.3L17.6 19a2 2 0 0 1-2 1.6H11a2 2 0 0 1-1.6-.8L6 15.5a1.4 1.4 0 0 1 2-2L9 14.5" fill="#FFC94A" stroke="#1E1838" strokeWidth="1.6" strokeLinejoin="round" /></svg></span>;
}

function Bars({ n = 3 }: { n?: number }) {
  return (
    <div className="mock-rows" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="mock-row"><span className="mock-img" /><span className="grow"><i style={{ width: `${88 - i * 10}%` }} /><i style={{ width: `${40 - i * 4}%` }} /></span></div>
      ))}
    </div>
  );
}

function Pic({ step, phone, shareInto }: { step: number; phone: Phone; shareInto: boolean }) {
  if (step === 0) {
    return (
      <div className="mock" role="img" aria-label="The Amazon app's bottom bar, with the person icon circled">
        <div className="mock-top"><span className="mock-search" /></div>
        <Bars n={2} />
        <div className="mock-tabs">
          <span><Icon name="home" size={22} /></span>
          <Ring><span className="mock-tab-on"><Icon name="users" size={22} /></span></Ring>
          <span><Icon name="bag" size={22} /></span>
          <span><Icon name="menu" size={22} /></span>
        </div>
      </div>
    );
  }
  if (step === 1) {
    return (
      <div className="mock" role="img" aria-label="Your Amazon list, with the Invite button circled at the top">
        <div className="mock-top mock-top-row"><Ring>{invite}</Ring><span className="mock-dots">···</span></div>
        <div className="mock-title"><b>Christmas list</b><small>Private · 14 items</small></div>
        <Bars />
      </div>
    );
  }
  if (step === 2) {
    return (
      <div className="mock" role="img" aria-label="Amazon asks how to share. View only is circled">
        <div className="mock-top mock-top-row"><span>{invite}</span><span className="mock-dots">···</span></div>
        <div className="mock-sheet">
          <b>Invite to your list</b>
          <Ring><span className="mock-choice mock-choice-on">View only</span></Ring>
          <span className="mock-choice">View and edit</span>
        </div>
      </div>
    );
  }
  const wishbox = phone === 'android' && shareInto;
  return (
    <div className="mock" role="img" aria-label={wishbox ? 'The share list, with Wishbox circled' : 'The share list, with Copy circled'}>
      <div className="mock-top mock-top-row"><span>{invite}</span><span className="mock-dots">···</span></div>
      <div className="mock-sheet">
        <b>Share</b>
        <div className="mock-apps">
          {wishbox
            ? <Ring><span className="mock-app mock-app-wb"><Boxy size={34} /></span></Ring>
            : <span className="mock-app" />}
          <span className="mock-app" />
          <span className="mock-app" />
          <span className="mock-app" />
        </div>
        {wishbox
          ? <span className="mock-choice">Copy link</span>
          : <Ring><span className="mock-choice mock-choice-on"><Icon name="copy" size={16} /> Copy link</span></Ring>}
      </div>
    </div>
  );
}

const TITLES = (phone: Phone, shareInto: boolean) => [
  { h: 'Find your lists', p: <>In the Amazon app, tap the <b>person icon</b> at the bottom, then <b>Your Lists</b>. Or tap <b>Open Amazon Lists</b> in Wishbox.</> },
  { h: 'Open your list and tap Invite', p: <>Invite is at the top of your list. On a computer it's called <b>Send list to others</b>.</> },
  { h: 'Choose View only', p: <>Only people with the link can see your list, and nobody else can change it.</> },
  phone === 'android' && shareInto
    ? { h: 'Tap More, then Wishbox', p: <>Wishbox opens and starts unpacking your list. No copying needed. If Wishbox isn't there, tap <b>Copy link</b> and come back here.</> }
    : { h: 'Tap Copy link, then come back', p: <>Some phones just say <b>Copy</b>. Then switch back to Wishbox and tap <b>Bring my list in</b>.</> },
];

export function PictureSteps({ start, phone, shareInto, onClose, onCopied }: {
  start: number; phone: Phone; shareInto: boolean; onClose: () => void; onCopied: () => void;
}) {
  const [i, setI] = useState(start);
  const steps = TITLES(phone, shareInto);
  const s = steps[i];
  return (
    <section className="pictures" aria-label="How to get your Amazon list link">
      <div className="pictures-top">
        <button type="button" className="link-btn" onClick={onClose}>Close</button>
        <div className="dots" role="img" aria-label={`Step ${i + 1} of ${steps.length}`}>
          {steps.map((_, k) => <span key={k} className={k === i ? 'on' : k < i ? 'past' : ''} />)}
        </div>
        <span style={{ width: 56 }} />
      </div>
      <p className="pictures-kicker">Step {i + 1} of {steps.length} · in the Amazon app</p>
      <h2 tabIndex={-1} ref={focusOnMount} key={i}>{s.h}</h2>
      <Pic step={i} phone={phone} shareInto={shareInto} />
      <p className="hint" style={{ fontSize: 15 }}>{s.p}</p>
      <div className="row" style={{ marginTop: 'auto', gap: 10 }}>
        {i > 0 && <button type="button" className="btn btn-soft" style={{ flex: 1 }} onClick={() => setI(i - 1)}>Back</button>}
        {i < steps.length - 1
          ? <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={() => setI(i + 1)}>Next</button>
          : phone === 'android' && shareInto
            ? <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={onClose}>Got it</button>
            : <button type="button" className="btn btn-primary" style={{ flex: 2 }} onClick={onCopied}>I copied it</button>}
      </div>
    </section>
  );
}
