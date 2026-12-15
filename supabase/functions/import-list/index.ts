// Reads a shared Amazon wish list and returns every item on it (name, link,
// photo, price, how many, comment), so a whole list can come into Wishbox in
// one go. The list must be Public or Shared in Amazon. When Boxy gets nothing
// back it says why, honestly: 'private' (Amazon showed a sign-in page or no
// list), 'robot' (Amazon is busy or blocking us; we already retried once),
// 'empty' (the list really has nothing on it) or 'unreadable' (the list page
// opened but Boxy couldn't find the items on it).
// Only signed-in family members can call it (verify_jwt).

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const MAX_BYTES = 3_000_000;
const MAX_PAGES = 12;
const MAX_ITEMS = 300;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function blockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (h.includes(':')) return true;
  return false;
}

// Only Amazon's own sites and its short links.
function amazonHost(host: string): boolean {
  const h = host.toLowerCase();
  return /(^|\.)amazon\.(com|ca|co\.uk|de|fr|it|es|com\.au|com\.mx|co\.jp|in|nl|se|pl|com\.br|sg|ae|sa|com\.tr|com\.be|eg)$/.test(h) ||
    h === 'a.co' || h === 'amzn.to' || h === 'amzn.com' || h === 'www.amzn.com';
}

function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/\s+/g, ' ').trim();
}

function toPrice(v: unknown): number | undefined {
  if (v == null) return undefined;
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : undefined;
}

async function get(url: URL): Promise<{ url: URL; status: number; html: string }> {
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cookie': 'i18n-prefs=USD; lc-main=en_US',
      },
    });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      await res.body?.cancel();
      const next = new URL(loc, current);
      if (next.protocol !== 'https:' && next.protocol !== 'http:') throw new Error('bad redirect');
      if (blockedHost(next.hostname) || !amazonHost(next.hostname)) throw new Error('not amazon');
      current = next;
      continue;
    }
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    const html = new TextDecoder().decode(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    return { url: current, status: res.status, html };
  }
  throw new Error('too many redirects');
}

const TRANSIENT = new Set([403, 429, 500, 502, 503, 504]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** get(), plus one more try a moment later when Amazon is busy or says "slow down". */
async function getRetry(url: URL): Promise<{ url: URL; status: number; html: string }> {
  const first = await get(url);
  if (!TRANSIENT.has(first.status) && !blockedPage(first.html)) return first;
  await wait(1500);
  try { return await get(url); } catch { return first; }
}

export interface ListItem {
  title: string;
  url: string | null;
  image: string | null;
  price: number | null;
  quantity: number;
  note: string | null;
}

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? (m[1] ?? m[2]) : undefined;
}

/** Bigger product photo than the wish list thumbnail. */
function bigImage(src: string): string {
  return src.replace(/\._[A-Z0-9_,]+_\.(jpg|jpeg|png|webp)$/i, '._SL500_.$1');
}

export function parseItems(html: string, base: URL): ListItem[] {
  const out: ListItem[] = [];
  // Each wish is an <li ... class="... g-item-sortable ..."> block.
  const starts: number[] = [];
  const re = /<li\b[^>]*g-item-sortable[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) starts.push(m.index);
  for (let i = 0; i < starts.length; i++) {
    const block = html.slice(starts[i], starts[i + 1] ?? starts[i] + 60000);
    const li = /<li\b[^>]*>/i.exec(block)![0];

    const nameTag = /<a\b[^>]*id=["']itemName_[^"']*["'][^>]*>/i.exec(block)?.[0];
    let title = nameTag ? attr(nameTag, 'title') : undefined;
    if (!title) {
      const t = /id=["']itemName_[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|span)>/i.exec(block)?.[1];
      if (t) title = t;
    }
    title = title ? decode(title).slice(0, 200) : '';
    if (!title) continue; // deleted / unavailable entries

    let url: string | null = null;
    const href = nameTag ? attr(nameTag, 'href') : undefined;
    if (href) {
      try {
        const u = new URL(decode(href), base);
        // Keep just /dp/ASIN so links are short and clean.
        const asin = /\/dp\/([A-Z0-9]{10})/i.exec(u.pathname)?.[1];
        url = asin ? `${u.origin}/dp/${asin}` : u.toString();
      } catch { /* ignore */ }
    }
    if (!url) {
      const asin = /ASIN:([A-Z0-9]{10})\|/i.exec(decode(attr(li, 'data-reposition-action-params') ?? ''))?.[1];
      if (asin) url = `${base.origin}/dp/${asin}`;
    }

    let price = toPrice(/id=["']itemPrice_[^"']*["'][^>]*>[\s\S]{0,200}?class=["']a-offscreen["'][^>]*>([^<]+)</i.exec(block)?.[1]);
    if (price == null) {
      const dp = attr(li, 'data-price');
      if (dp && !/infinity/i.test(dp)) price = toPrice(dp);
    }
    if (price == null) price = toPrice(/itemUsedAndNewPrice[^>]*>([^<]+)</i.exec(block)?.[1]);

    let image: string | null = null;
    const imgTag = /id=["']itemImage_[^"']*["'][\s\S]{0,600}?(<img\b[^>]*>)/i.exec(block)?.[1];
    const src = imgTag ? attr(imgTag, 'src') : undefined;
    if (src && /^https:\/\//.test(src) && !/no_image|transparent-pixel|grey-pixel/i.test(src)) image = bigImage(decode(src));

    const wants = Number(/id=["']itemRequested_[^"']*["'][^>]*>\s*(\d+)/i.exec(block)?.[1] ?? '1');
    const has = Number(/id=["']itemPurchased_[^"']*["'][^>]*>\s*(\d+)/i.exec(block)?.[1] ?? '0');
    const quantity = Math.min(99, Math.max(1, (wants || 1) - (has || 0)));
    const comment = /id=["']itemComment_[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(block)?.[1];
    const note = comment ? decode(comment).slice(0, 500) || null : null;

    out.push({ title, url, image, price: price ?? null, quantity, note });
  }
  return out;
}

/**
 * Backup reader for list pages laid out differently (grid view, newer layouts):
 * every wish still has an itemName_ link, so read those one by one.
 */
export function parseLoose(html: string, base: URL): ListItem[] {
  const out: ListItem[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*id=["']itemName_([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const tag = /<a\b[^>]*>/i.exec(m[0])![0];
    const title = decode(attr(tag, 'title') ?? m[2]).slice(0, 200);
    if (!title) continue;
    let url: string | null = null;
    const href = attr(tag, 'href');
    if (href) {
      try {
        const u = new URL(decode(href), base);
        const asin = /\/dp\/([A-Z0-9]{10})/i.exec(u.pathname)?.[1];
        url = asin ? `${u.origin}/dp/${asin}` : u.toString();
      } catch { /* ignore */ }
    }
    // Photo and price usually sit just before / after the name.
    const near = html.slice(Math.max(0, m.index - 3000), m.index + 3000);
    const imgTag = new RegExp(`id=["']itemImage_${m[1].replace(/[^A-Za-z0-9_-]/g, '')}["'][\\s\\S]{0,600}?(<img\\b[^>]*>)`, 'i').exec(near)?.[1];
    const src = imgTag ? attr(imgTag, 'src') : undefined;
    const image = src && /^https:\/\//.test(src) && !/no_image|transparent-pixel|grey-pixel/i.test(src) ? bigImage(decode(src)) : null;
    const after = html.slice(m.index, m.index + 3000);
    const price = toPrice(/id=["']itemPrice_[^"']*["'][^>]*>[\s\S]{0,200}?class=["']a-offscreen["'][^>]*>([^<]+)</i.exec(after)?.[1]);
    out.push({ title, url, image, price: price ?? null, quantity: 1, note: null });
  }
  return out;
}

export function nextPage(html: string, base: URL): URL | null {
  const m = /data-a-state=(?:"|')\{(?:&quot;|")key(?:&quot;|"):(?:&quot;|")scrollState(?:&quot;|")\}(?:"|')[^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!m) return null;
  try {
    const state = JSON.parse(m[1]);
    if (!state.lastEvaluatedKey || !state.showMoreUrl) return null;
    return new URL(state.showMoreUrl, base);
  } catch {
    return null;
  }
}

function listName(html: string): string | null {
  const m = /id=["']profile-list-name["'][^>]*>([\s\S]*?)<\/span>/i.exec(html);
  return m ? decode(m[1]).slice(0, 100) || null : null;
}

/** The list's id from any of Amazon's list link shapes. */
export function listIdOf(u: URL): string | null {
  return /\/(?:hz\/wishlist\/ls|wishlist\/ls|gp\/registry\/wishlist|registry\/wishlist|hz\/wishlist\/genericItemsPage)\/([A-Z0-9]{6,20})(?=[/?#]|$)/i.exec(u.pathname)?.[1] ?? null;
}

/**
 * A clean link to the whole list in the plain list view. Copied links can carry
 * grid view, a filter (e.g. only purchased) or a sort that hide items or change
 * the layout, so keep just the list id.
 */
export function cleanListUrl(u: URL): URL {
  const id = listIdOf(u);
  const out = id ? new URL(`${u.origin}/hz/wishlist/ls/${id}`) : new URL(u);
  if (!id) for (const k of ['filter', 'sort', 'lek', 'type', 'reveal']) out.searchParams.delete(k);
  out.searchParams.set('viewType', 'list');
  out.searchParams.set('language', 'en_US');
  return out;
}

function signInPage(u: URL, html: string): boolean {
  return /\/ap\/signin/i.test(u.pathname) || /<form[^>]+name=["']signIn["']/i.test(html);
}

function isWishlistPath(u: URL): boolean {
  return /\/(hz\/wishlist\/ls|wishlist\/ls|registry\/wishlist|gp\/registry\/wishlist|hz\/wishlist\/genericItemsPage)\//i.test(u.pathname + '/') ||
    /\/hz\/wishlist\//i.test(u.pathname);
}

function blockedPage(html: string): boolean {
  return /validateCaptcha|Type the characters you see|api-services-support@amazon\.com|Sorry! Something went wrong|Request was throttled|automated access/i.test(html);
}

/**
 * A list page Boxy couldn't read: write its layout to the function logs so the
 * reader can be taught it. Scripts' code is left out (only what they hold is
 * summarised); the page markup is logged in pieces.
 */
function logLayout(html: string) {
  const scripts: string[] = [];
  html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (_, a: string, body: string) => {
    const key = /data-a-state=["']([^"']{0,120})/i.exec(a)?.[1] ?? '';
    const type = /type=["']([^"']+)/i.exec(a)?.[1] ?? '';
    const asins = (body.match(/\bB0[A-Z0-9]{8}\b/g) ?? []).length;
    if (asins || key || /json/i.test(type)) scripts.push(`${type}|${key}|len=${body.length}|asins=${asins}` + (asins ? '|' + body.slice(0, 1500) : ''));
    return '';
  });
  console.log('LAYOUT-SCRIPTS ' + JSON.stringify(scripts.slice(0, 40)));
  const at = Math.max(0, html.search(/profile-list-name/i) - 2000);
  const markup = html.slice(at)
    .replace(/<script\b[\s\S]*?<\/script>/gi, '<script/>')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '<svg/>')
    .replace(/\s+/g, ' ');
  const ids = new Map<string, number>();
  for (const m of html.matchAll(/\sid=["']([A-Za-z-]+)_?/g)) ids.set(m[1], (ids.get(m[1]) ?? 0) + 1);
  console.log('LAYOUT-IDS ' + JSON.stringify([...ids].sort((a, b) => b[1] - a[1]).slice(0, 80)));
  for (let i = 0, n = 0; i < markup.length && n < 30; i += 6000, n++) console.log(`LAYOUT-${n} ` + markup.slice(i, i + 6000));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let url: URL;
  try {
    const body = await req.json();
    url = new URL(String(body?.url ?? '').trim());
  } catch {
    return json({ error: 'Send {"url": "https://..."}' }, 400);
  }
  if (!/^https?:$/.test(url.protocol) || blockedHost(url.hostname) || !amazonHost(url.hostname)) {
    return json({ notList: true, finalUrl: url.toString() });
  }

  try {
    url.protocol = 'https:';
    let page = await getRetry(url);
    if (signInPage(page.url, page.html)) return json({ blocked: true, reason: 'private', name: null, items: [] });
    if (!isWishlistPath(page.url)) {
      if (TRANSIENT.has(page.status) || blockedPage(page.html)) return json({ blocked: true, reason: 'robot', items: [] });
      return json({ notList: true, finalUrl: page.url.toString() });
    }
    // Always ask for the plain list view of the whole list, which carries every field we read.
    const clean = cleanListUrl(page.url);
    if (clean.toString() !== page.url.toString()) page = await getRetry(clean);

    const name = listName(page.html);
    // A short, stable link to this list, so Wishbox can check it again later.
    const lid0 = listIdOf(page.url);
    const listUrl = lid0 ? `https://${page.url.hostname}/hz/wishlist/ls/${lid0}` : null;
    let items: ListItem[] = parseItems(page.html, page.url);
    const sortable = items.length;
    if (items.length === 0) items = parseLoose(page.html, page.url);
    // Nothing on the first page: ask Amazon's own "load the items" link, and all items, not just unbought ones.
    if (items.length === 0 && name) {
      const lid = listIdOf(page.url);
      const tries: URL[] = [];
      const smu = /name=["']showMoreUrl["'][^>]*value=["']([^"']+)["']/i.exec(page.html)?.[1];
      if (smu) { const u = new URL(decode(smu), page.url); u.searchParams.set('filter', 'all'); tries.push(u); }
      if (lid) {
        const all = cleanListUrl(page.url); all.searchParams.set('filter', 'all'); tries.push(all);
      }
      for (const t of tries) {
        const r = await getRetry(t).catch(() => null);
        if (!r || r.status >= 400) continue;
        const got = parseItems(r.html, r.url);
        items = got.length ? got : parseLoose(r.html, r.url);
        console.log(JSON.stringify({ extra: t.pathname.replace(/[A-Z0-9]{6,20}/g, 'ID'), status: r.status, bytes: r.html.length, items: items.length }));
        if (items.length) break;
      }
    }
    let next = nextPage(page.html, page.url);
    for (let n = 1; next && n < MAX_PAGES && items.length < MAX_ITEMS; n++) {
      const more = await getRetry(next);
      if (blockedPage(more.html) || TRANSIENT.has(more.status)) break;
      const got = parseItems(more.html, more.url);
      items.push(...(got.length ? got : parseLoose(more.html, more.url)));
      next = nextPage(more.html, more.url);
    }

    // Leave a note in the function logs, so a list that won't come in can be looked into.
    // Only shapes and counts, never the items themselves.
    console.log(JSON.stringify({
      host: page.url.hostname, path: page.url.pathname.replace(/[A-Z0-9]{6,20}/g, 'ID'), status: page.status,
      bytes: page.html.length, named: !!name, end: /endOfListMarker/i.test(page.html), sortable, items: items.length,
      itemNames: (page.html.match(/id=["']itemName_/gi) ?? []).length, blocked: blockedPage(page.html), signin: signInPage(page.url, page.html),
      more: !!next,
    }));

    if (items.length === 0) {
      let reason: 'robot' | 'private' | 'empty' | 'unreadable';
      if (blockedPage(page.html) || TRANSIENT.has(page.status)) reason = 'robot';
      else if (signInPage(page.url, page.html)) reason = 'private';
      // The real list page, finished, with nothing on it.
      else if (/endOfListMarker/i.test(page.html) && !/id=["']itemName_/i.test(page.html)) reason = 'empty';
      // Amazon itself tells visitors "0 items on list": what the owner sees isn't what others see.
      else if (/id=["']viewItemCount["']/i.test(page.html) && /value=["']0["'][^>]*id=["']viewItemCount|id=["']viewItemCount["'][^>]*value=["']0["']/i.test(page.html) && /id=["']no-items-section["']/i.test(page.html)) reason = 'empty';
      // The list opened (it has its name) but Boxy couldn't find the wishes: our problem, not a private list.
      else if (name) { reason = 'unreadable'; logLayout(page.html); }
      else reason = page.status >= 400 ? 'robot' : 'private';
      return json({ blocked: reason !== 'empty', reason, name, listUrl, items: [] });
    }
    // Same product twice (e.g. two sizes saved): keep both, they have different notes.
    return json({ name, listUrl, items: items.slice(0, MAX_ITEMS), more: !!next });
  } catch (e) {
    return json({ blocked: true, reason: 'error', error: e instanceof Error ? e.message : String(e), items: [] });
  }
});
