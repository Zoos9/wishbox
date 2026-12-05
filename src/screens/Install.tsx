import { useState } from 'react';
import { Boxy, Icon } from '../components/ui';
import { back } from '../lib';

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function Install() {
  const [os, setOs] = useState<'ios' | 'android'>(isIOS() ? 'ios' : 'android');
  const steps = os === 'ios'
    ? [
        <>In <b>Safari</b>, tap the Share button <Icon name="share" size={18} /> at the bottom of the screen</>,
        <>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b></>,
        <>Open Wishbox from your home screen and sign in once more (iPhones keep the app's login separate from Safari)</>,
      ]
    : [
        <>In <b>Chrome</b>, tap the menu (three dots) at the top right</>,
        <>Tap <b>Add to Home screen</b> or <b>Install app</b>, then <b>Install</b></>,
        <>Open Wishbox from your home screen. You can now share links from store apps straight into Wishbox.</>,
      ];
  return (
    <main className="screen no-nav">
      <div className="center"><Boxy size={110} mood="wow" bounce /></div>
      <h1 className="center" style={{ fontSize: 28 }}>Put Wishbox on your home screen</h1>
      <p className="hint center">One time, about 20 seconds.</p>
      {isStandalone() && <div className="note-card" style={{ background: 'var(--mint-soft)', color: 'var(--mint)' }}><Icon name="check" /> You're already using the home screen app. Nice!</div>}
      <div className="seg" role="radiogroup" aria-label="Phone" style={{ justifyContent: 'center' }}>
        <button type="button" role="radio" aria-checked={os === 'ios'} onClick={() => setOs('ios')}>iPhone</button>
        <button type="button" role="radio" aria-checked={os === 'android'} onClick={() => setOs('android')}>Android</button>
      </div>
      <div className="steps">
        {steps.map((s, i) => <div className="step" key={i}><span className="step-n">{i + 1}</span><span>{s}</span></div>)}
      </div>
      <div className="note-card">It opens full screen like a real app, and it's the easiest way to come back to your lists.</div>
      <button className="btn btn-primary btn-block" onClick={() => { localStorage.setItem('wishbox-install-seen', '1'); back(''); }}>I did it</button>
      <button className="link-btn" onClick={() => { localStorage.setItem('wishbox-install-seen', '1'); back(''); }}>Maybe later</button>
    </main>
  );
}
