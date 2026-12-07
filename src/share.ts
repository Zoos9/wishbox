import { useEffect, useRef } from 'react';
import { isIOS, isStandalone } from './pass';

// ---------- links ----------

/** Every distinct web link in some text, tidied up (no trailing punctuation or quotes). */
export function allUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"'“”‘’]+/gi) ?? [];
  const tidy = found.map((u) => {
    let x = u.replace(/[.,;:!?\]}'"”’]+$/, '');
    // Drop a closing bracket only when it isn't part of the link, like "(see https://…)".
    while (x.endsWith(')') && (x.match(/\(/g)?.length ?? 0) < (x.match(/\)/g)?.length ?? 0)) x = x.slice(0, -1).replace(/[.,;:!?]+$/, '');
    return x;
  });
  // The same product twice (say with different tracking codes) counts once.
  const seen = new Set<string>();
  return tidy.filter((u) => { const k = sameKey(u) ?? u; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** The Amazon sites Wishbox's list reader knows (kept in step with the import-list function). */
export function amazonish(u: string): boolean {
  try {
    const h = new URL(u).hostname.toLowerCase();
    return /(^|\.)amazon\.(com|ca|co\.uk|de|fr|it|es|com\.au|com\.mx|co\.jp|in|nl|se|pl|com\.br|sg|ae|sa|com\.tr|com\.be|eg)$/.test(h)
      || h === 'a.co' || h === 'amzn.to' || h === 'amzn.com' || h === 'www.amzn.com';
  } catch { return false; }
}

/** Plainly a whole Amazon wish list. (Baby and wedding registries can't be imported.) */
export function isListLink(u: string): boolean {
  if (!amazonish(u)) return false;
  try { return /\/(hz\/wishlist|wishlist\/ls|registry\/wishlist|gp\/registry\/wishlist)(\/|$)/i.test(new URL(u).pathname); } catch { return false; }
}

/**
 * Could be a whole list: an obvious list link, or an a.co short link that doesn't say.
 * (a.co/d/… is how the Amazon app shares one product; amzn.to and amzn.com/ASIN are products too.)
 */
export function maybeList(u: string): boolean {
  if (isListLink(u)) return true;
  try {
    const p = new URL(u);
    return p.hostname.toLowerCase() === 'a.co' && !/^\/d\//i.test(p.pathname);
  } catch { return false; }
}

/** Amazon product links point at the same thing when they share an ASIN. */
export function asinOf(u: string): string | null {
  return /\/(?:dp|gp\/product|gp\/aw\/d|o\/ASIN)\/([A-Z0-9]{10})(?=[/?#]|$)/i.exec(u)?.[1]?.toUpperCase()
    ?? (/^https?:\/\/(www\.)?amzn\.com\/([A-Z0-9]{10})(?=[/?#]|$)/i.exec(u)?.[2]?.toUpperCase() ?? null);
}

/** A tidy Amazon product link without tracking: https://www.amazon.com/dp/ASIN. */
export function cleanAmazonUrl(u: string): string {
  const asin = asinOf(u);
  if (!asin) return u;
  try { const x = new URL(u); return `https://${/amzn\.com$/.test(x.hostname) ? 'www.amazon.com' : x.hostname}/dp/${asin}`; } catch { return u; }
}

const ID_PARAMS = ['preselect', 'id', 'pid', 'itemid', 'item', 'skuid', 'sku', 'product_id', 'productid', 'variant', 'prodid'];

/** Same product? Compare Amazon ASINs, else the link without tracking (but keeping product ids). */
export function sameKey(u: string | null): string | null {
  if (!u) return null;
  const asin = asinOf(u);
  if (asin) return 'asin:' + asin;
  try {
    const x = new URL(u);
    const keep = [...x.searchParams.entries()].filter(([k]) => ID_PARAMS.includes(k.toLowerCase())).map(([k, v]) => k.toLowerCase() + '=' + v).sort();
    return ((x.hostname.replace(/^www\.|^m\./, '') + x.pathname).replace(/\/$/, '') + (keep.length ? '?' + keep.join('&') : '')).toLowerCase();
  } catch { return u; }
}

const STORES = String.raw`(?:amazon(?:\.[a-z.]+)?|walmart(?:\.com)?|target(?:\.com)?|etsy(?:\.com)?|ebay(?:\.com)?|best ?buy(?:\.com)?|costco(?:\.com)?|kohl'?s|lego(?:\.com)?)`;

/**
 * Store apps share text like "Check out this deal on Amazon: Polaroid Go camera https://a.co/d/…".
 * Keep only the product name, to use when the store page can't be read.
 */
export function cleanSharedTitle(text: string | null | undefined): string {
  if (!text) return '';
  let t = text.replace(/https?:\/\/[^\s<>"'“”‘’]+/gi, ' ').replace(/\s+/g, ' ').trim();
  // "Check out this deal on Amazon: X", "I found this on Walmart - X", "Amazon.com: X"
  t = t.replace(new RegExp(String.raw`^(?:(?:check (?:this|it) out|check out(?: this(?: deal| item| product)?)?|look (?:at|what i found)(?: this)?|i found this|found this)(?:\s+(?:on|at|from)\s+${STORES})?\s*[:!,.\-–]*\s*|${STORES}\s*:\s*)`, 'i'), '');
  // "X on Walmart.com", "X - Amazon.com", "X : Toys & Games"
  t = t.replace(new RegExp(String.raw`\s*(?:[|\-–:]\s*|\s(?:on|at|from)\s+)${STORES}\s*[.!]?$`, 'i'), '');
  t = t.replace(/\s+:\s+[A-Z][\w&,' ]{2,40}$/, '');
  t = t.replace(/^["'“”‘’\s]+|["'“”‘’\s.!:]+$/g, '').trim();
  // A real product name, not "see" or a store's slogan.
  if (t.length < 8 && t.split(' ').length < 2) return '';
  if (new RegExp(String.raw`^${STORES}$`, 'i').test(t) || /^(online shopping|shop online)\b/i.test(t)) return '';
  if (/^expect more\.? pay less|^save money\.? live better/i.test(t)) return '';
  return t.slice(0, 200);
}

/**
 * Where something shared into Wishbox (share sheet, or copied and pasted) should go.
 * A whole list, or several links, goes to the importer; one product opens ready to add.
 */
export function routeFor(text: string, via: 'share' | 'paste', title?: string | null): string | null {
  const urls = allUrls(text);
  if (urls.length === 0) {
    const idea = cleanSharedTitle(title || text);
    return idea && via === 'share' ? 'add?idea=' + encodeURIComponent(idea) : null;
  }
  const t = cleanSharedTitle(title || text);
  if (urls.length > 1 || maybeList(urls[0])) return 'import?from=' + via + '&text=' + encodeURIComponent(urls.join('\n')) + (t && urls.length === 1 ? '&t=' + encodeURIComponent(t) : '');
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
