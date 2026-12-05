// Reads a product page and returns its name, photo, price and store, so adding
// a wish is just "paste a link". Big stores sometimes block this (bot checks);
// the app then falls back to what it can guess from the link and lets people
// type the rest. Only signed-in family members can call it (verify_jwt).

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_BYTES = 1_500_000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function blockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (h.includes(':')) return true; // IPv6 literals: no need for them here
  return false;
}

function decode(s: string): string {
  return s
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/\s+/g, ' ').trim();
}

function meta(html: string, keys: string[]): string | undefined {
  for (const key of keys) {
    const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const a = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${k}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html);
    if (a?.[1]) return decode(a[1]);
    const b = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name|itemprop)=["']${k}["']`, 'i').exec(html);
    if (b?.[1]) return decode(b[1]);
  }
  return undefined;
}

function toPrice(v: unknown): number | undefined {
  if (v == null) return undefined;
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : undefined;
}

// deno-lint-ignore no-explicit-any
function fromJsonLd(html: string): { title?: string; image?: string; price?: number; brand?: string } {
  const out: { title?: string; image?: string; price?: number; brand?: string } = {};
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const parsed = JSON.parse(m[1].trim());
      // deno-lint-ignore no-explicit-any
      const stack: any[] = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length) {
        const node = stack.shift();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node['@graph'])) stack.push(...node['@graph']);
        const type = ([] as string[]).concat(node['@type'] ?? []).join(',');
        if (/Product/i.test(type)) {
          out.title ??= typeof node.name === 'string' ? decode(node.name) : undefined;
          const img = Array.isArray(node.image) ? node.image[0] : node.image;
          out.image ??= typeof img === 'string' ? img : img?.url;
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          out.price ??= toPrice(offers?.price ?? offers?.lowPrice ?? offers?.priceSpecification?.price);
        }
      }
    } catch { /* ignore bad JSON-LD */ }
  }
  return out;
}

// Amazon: the price you'd actually pay (deal price), not the struck-out list price.
function amazonPrice(html: string): number | undefined {
  const patterns = [
    /(?:priceToPay|apex-pricetopay-value|apexPriceToPay)[\s\S]{0,800}?class=["']a-offscreen["'][^>]*>\s*\$?\s*([0-9][0-9,]*\.?[0-9]*)/i,
    /id=["']corePriceDisplay_desktop_feature_div["'][\s\S]{0,1500}?class=["']a-offscreen["'][^>]*>\s*\$?\s*([0-9][0-9,]*\.?[0-9]*)/i,
    /id=["']corePrice_feature_div["'][\s\S]{0,1500}?class=["']a-offscreen["'][^>]*>\s*\$?\s*([0-9][0-9,]*\.?[0-9]*)/i,
    /"priceAmount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/,
    /id=["'](?:priceblock_dealprice|priceblock_ourprice|priceblock_saleprice)["'][^>]*>\s*\$?\s*([0-9][0-9,]*\.?[0-9]*)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    const n = toPrice(m?.[1]);
    if (n != null) return n;
  }
  return undefined;
}

function storeName(host: string, siteName?: string): string {
  if (siteName && siteName.length <= 40) return siteName;
  const base = host.replace(/^www\.|^m\./, '').split('.').slice(-2, -1)[0] ?? host;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let url: URL;
  try {
    const body = await req.json();
    url = new URL(String(body?.url ?? ''));
  } catch {
    return json({ error: 'Send {"url": "https://..."}' }, 400);
  }
  if (!/^https?:$/.test(url.protocol) || blockedHost(url.hostname)) return json({ error: 'That link is not allowed' }, 400);

  try {
    let current = url;
    let res: Response | undefined;
    // Follow redirects by hand so each hop is checked (short links like amzn.to).
    for (let hop = 0; hop < 5; hop++) {
      res = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(7000),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        const next = new URL(loc, current);
        if (!/^https?:$/.test(next.protocol) || blockedHost(next.hostname)) return json({ error: 'That link is not allowed' }, 400);
        current = next;
        continue;
      }
      break;
    }
    if (!res || !res.ok || !(res.headers.get('content-type') ?? '').includes('html')) {
      return json({ store: storeName(current.hostname), blocked: true, finalUrl: current.toString() });
    }

    // Read at most MAX_BYTES.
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
    const html = new TextDecoder().decode(chunks.length === 1 ? chunks[0] : new Uint8Array(await new Blob(chunks).arrayBuffer()));

    const ld = fromJsonLd(html);
    const amazon = /amazon\./i.test(current.hostname);
    let title = ld.title ?? meta(html, ['og:title', 'twitter:title']) ?? (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ? decode(/<title[^>]*>([^<]*)<\/title>/i.exec(html)![1]) : undefined);
    let image = ld.image ?? meta(html, ['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src']);
    // On Amazon the standard tags often hold the list price, not the sale
    // price, so read the "price to pay" box first.
    let price = (amazon ? amazonPrice(html) : undefined)
      ?? ld.price ?? toPrice(meta(html, ['product:price:amount', 'og:price:amount', 'price', 'twitter:data1']));
    const siteName = meta(html, ['og:site_name', 'application-name']);

    // Amazon pages often skip the standard tags.
    if (amazon) {
      title ??= /id=["']productTitle["'][^>]*>([^<]+)</i.exec(html)?.[1];
      image ??= /data-old-hires=["']([^"']+)["']/i.exec(html)?.[1] ?? /"hiRes":"([^"]+)"/.exec(html)?.[1];
      price ??= toPrice(/class=["']a-offscreen["'][^>]*>\$?([0-9,.]+)</i.exec(html)?.[1]);
    }
    const robotCheck = /captcha|robot check|are you a human|access denied/i.test(title ?? '');
    if (robotCheck) title = undefined;
    if (title) title = decode(title).replace(/\s*[|:–-]\s*(Amazon\.com|Walmart\.com|Target|Etsy|Best Buy).*$/i, '').slice(0, 200);
    if (image) {
      try { image = new URL(image, current).toString(); } catch { image = undefined; }
      if (image && !/^https:/.test(image)) image = undefined;
    }

    return json({
      title,
      image,
      price,
      store: storeName(current.hostname, siteName),
      blocked: robotCheck || (!title && !image),
      finalUrl: current.toString(),
    });
  } catch (e) {
    return json({ store: storeName(url.hostname), blocked: true, error: e instanceof Error ? e.message : String(e) });
  }
});
