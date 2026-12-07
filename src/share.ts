import { useEffect, useRef } from 'react';
import { isIOS, isStandalone } from './pass';

// ---------- links ----------

export function allUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  return [...new Set(found.map((u) => u.replace(/[).,;!]+$/, '')))];
}

export function amazonish(u: string): boolean {
  try {
    const h = new URL(u).hostname.toLowerCase();
    return /(^|\.)amazon\./.test(h) || h === 'a.co' || h === 'amzn.to' || h === 'amzn.com' || h === 'amzn.eu';
  } catch { return false; }
}

/** Plainly a whole Amazon list (wish list, baby/wedding registry, idea list). */
export function isListLink(u: string): boolean {
  if (!amazonish(u)) return false;
  try { return /wishlist|registry|\/hz\/|idea-?list/i.test(new URL(u).pathname); } catch { return false; }
}

/** Could be a whole list: an obvious list link, or a short Amazon link that might lead to one. */
export function maybeList(u: string): boolean {
  if (!amazonish(u)) return false;
  if (isListLink(u)) return true;
  try {
    const p = new URL(u);
    // Short links: a.co/d/… is how the Amazon app shares a single product.
    if (/amazon\./i.test(p.hostname)) return false;
    return !/^\/d\//i.test(p.pathname);
  } catch { return false; }
}

/** Same product? Compare Amazon ASINs, else the link without query/hash. */
export function sameKey(u: string | null): string | null {
  if (!u) return null;
  const asin = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i.exec(u)?.[1];
  if (asin) return 'asin:' + asin.toUpperCase();
  try { const x = new URL(u); return (x.hostname.replace(/^www\.|^m\./, '') + x.pathname).replace(/\/$/, '').toLowerCase(); } catch { return u; }
}

/**
 * Store apps share text like "Check out this deal on Amazon: Polaroid Go camera https://a.co/d/…".
 * Keep only the product name, to use when the store page can't be read.
 */
export function cleanSharedTitle(text: string | null | undefined): string {
  if (!text) return '';
  let t = text.replace(/https?:\/\/[^\s<>"']+/gi, ' ').replace(/\s+/g, ' ').trim();
  // "Check out this deal on Amazon: Name" → "Name"
  const colon = t.indexOf(':');
  if (colon > 0 && colon < 60 && /check|look|found|deal|amazon|walmart|target|etsy|ebay|best ?buy|share/i.test(t.slice(0, colon))) t = t.slice(colon + 1).trim();
  t = t.replace(/^(check (this|it) out|check out( this( deal| item| product)?( on [\w.]+)?)?|look at this|i found this|found this)[\s:!,.-]*/i, '');
  t = t.replace(/\s*(\||-|–|:)?\s*(on|at|from)?\s*(amazon(\.com)?|walmart(\.com)?|target(\.com)?|etsy|ebay|best ?buy(\.com)?)\s*[.!]?$/i, '');
  t = t.replace(/^["'“”‘’\s]+|["'“”‘’\s.!:]+$/g, '').trim();
  return t.length >= 3 ? t.slice(0, 200) : '';
}

/**
 * Where something shared into Wishbox (share sheet, or pasted from the clipboard) should go.
 * A whole list or a pile of links goes to the importer; one product opens ready to add.
 */
export function routeFor(text: string, via: 'share' | 'paste', title?: string | null): string | null {
  const urls = allUrls(text);
  if (urls.length === 0) {
    const idea = cleanSharedTitle(title || text);
    return idea && via === 'share' ? 'add?idea=' + encodeURIComponent(idea) : null;
  }
  if (urls.length > 1 || maybeList(urls[0])) return 'import?text=' + encodeURIComponent(urls.join('\n'));
  const t = cleanSharedTitle(title || text);
  return 'add?url=' + encodeURIComponent(urls[0]) + (t ? '&t=' + encodeURIComponent(t) : '') + '&via=' + via;
}

// ---------- which phone ----------

export type Phone = 'ios' | 'android';
export const myPhone = (): Phone => (isIOS() ? 'ios' : 'android');
/** Installed on Android: Wishbox shows up in every app's Share list. */
export const canShareInto = () => !isIOS() && isStandalone() && /android/i.test(navigator.userAgent);
export const clipboardReadable = () => typeof navigator !== 'undefined' && !!navigator.clipboard && 'readText' in navigator.clipboard;

// ---------- coming back from another app ----------

let hiddenAt = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
  });
}

/** Calls back when the person returns to Wishbox after at least `minAway` ms in another app. */
export function useCameBack(cb: () => void, minAway = 1500) {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === 'visible' && hiddenAt && Date.now() - hiddenAt >= minAway) ref.current();
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [minAway]);
}

/** Read the clipboard (iPhone shows its little Paste bubble first). Null if the phone said no. */
export async function readClipboard(): Promise<string | null> {
  try { return await navigator.clipboard.readText(); } catch { return null; }
}
