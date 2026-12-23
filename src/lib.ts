import { useEffect, useState } from 'react';
import type { FamilyData } from './store';
import type { Claim, Item } from './types';

// ---------- routing (hash based, works on GitHub Pages) ----------

export function useRoute(): string[] {
  const parse = () => window.location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export function go(path: string) {
  window.location.hash = '#/' + path.replace(/^\//, '');
}

export function back(fallback = '') {
  if (window.history.length > 1) window.history.back();
  else go(fallback);
}

export function queryParam(name: string): string | null {
  const q = window.location.hash.split('?')[1];
  return q ? new URLSearchParams(q).get(name) : null;
}

// ---------- formatting ----------

export function money(n: number | null | undefined): string {
  if (n == null) return '';
  return '$' + (Number.isInteger(n) ? n.toString() : n.toFixed(2));
}

export function initial(name: string): string {
  return (name.trim()[0] || '?').toUpperCase();
}

export function possessive(name: string): string {
  return name.endsWith('s') ? name + "'" : name + "'s";
}

/** Days until the next Dec 25 (0 on the day). */
export function daysUntilChristmas(now = new Date()): number {
  const y = now.getMonth() === 11 && now.getDate() > 25 ? now.getFullYear() + 1 : now.getFullYear();
  return daysBetween(now, new Date(y, 11, 25));
}

export function nextBirthday(iso: string | null, now = new Date()): Date | null {
  if (!iso) return null;
  const [, m, d] = iso.split('-').map(Number);
  let next = new Date(now.getFullYear(), m - 1, d);
  if (daysBetween(now, next) < 0) next = new Date(now.getFullYear() + 1, m - 1, d);
  return next;
}

export function daysBetween(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / 86400000);
}

/** Today (or any day) as 2026-12-25, in the phone's own time zone. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function shortDate(d: Date): string {
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function ageOn(iso: string | null, when = new Date()): number | null {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (y === 2000) return null; // year not given
  let age = when.getFullYear() - y;
  if (when.getMonth() + 1 < m || (when.getMonth() + 1 === m && when.getDate() < d)) age--;
  return age;
}

export function storeFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\.|^m\.|^smile\./, '');
    const known: Record<string, string> = {
      'amazon.com': 'Amazon', 'amzn.to': 'Amazon', 'a.co': 'Amazon', 'walmart.com': 'Walmart',
      'target.com': 'Target', 'bestbuy.com': 'Best Buy', 'etsy.com': 'Etsy', 'rei.com': 'REI',
      'costco.com': 'Costco', 'lego.com': 'LEGO', 'kohls.com': "Kohl's", 'ebay.com': 'eBay',
      'homedepot.com': 'Home Depot', 'lowes.com': "Lowe's", 'nordstrom.com': 'Nordstrom',
      'barnesandnoble.com': 'Barnes & Noble', 'apple.com': 'Apple', 'nike.com': 'Nike',
    };
    for (const [d, n] of Object.entries(known)) if (host === d || host.endsWith('.' + d)) return n;
    const base = host.split('.').slice(-2, -1)[0] || host;
    return base.charAt(0).toUpperCase() + base.slice(1);
  } catch {
    return '';
  }
}

/** Best guess at a product name from the link itself (used when the page can't be read). */
export function titleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    const dp = parts.findIndex((p) => p === 'dp' || p === 'gp');
    const candidates = dp > 0 ? [parts[dp - 1]] : parts;
    const slug = candidates
      .filter((p) => /[a-z].*-.*[a-z]/i.test(p) && !/^\d+$/.test(p))
      .sort((a, b) => b.length - a.length)[0];
    if (!slug) return '';
    return decodeURIComponent(slug).replace(/\.html?$/, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  } catch {
    return '';
  }
}

export function findUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0] : null;
}

// ---------- claim math ----------

export interface ItemState {
  /** Units claimed by individual claims. */
  claimedQty: number;
  claims: Claim[];
  mine: Claim | undefined;
  group: FamilyData['groups'][number] | undefined;
  /** Nothing left for anyone to take. */
  full: boolean;
}

export function itemState(data: FamilyData, item: Item, me: string): ItemState {
  const claims = data.claims.filter((c) => c.item_id === item.id);
  const group = data.groups.find((g) => g.item_id === item.id);
  const claimedQty = claims.reduce((n, c) => n + c.quantity, 0) + (group ? 1 : 0);
  return {
    claimedQty,
    claims,
    mine: claims.find((c) => c.user_id === me),
    group,
    full: claimedQty >= item.quantity,
  };
}


/** Turns a server error into words for people. */
export function friendly(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/already_taken/i.test(msg)) return 'Someone just grabbed this. Pick another!';
  return msg;
}
