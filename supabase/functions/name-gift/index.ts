// Looks at a photo of a present and suggests a short name for it ("Fisher-Price
// toy truck", "Blue knit sweater"), for the thank-you list.
//   { action: 'status' }        -> { on }           is naming switched on?
//   { image: <base64 JPEG> }    -> { name } or { reason }
// reason: 'off' (no API key yet), 'limit' (today's budget is used up), 'unsure'
// (couldn't tell what it is) or 'busy' (try again later). None of them stop the
// gift being saved: the app just leaves the name for the parent to type.
//
// Needs the ANTHROPIC_API_KEY secret in Supabase (Edge Functions > Secrets).
// The photo goes to Claude to be named and isn't stored by this function.

import Anthropic from 'npm:@anthropic-ai/sdk@1.22.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MODEL = 'claude-haiku-5-5';
// Dollars per token (platform.claude.com pricing, December 2026).
const IN_PRICE = 0.10 / 1e6;
const OUT_PRICE = 0.50 / 1e6;
const MAX_TOKENS = 1500;
/** The whole app can spend this much on naming per day (UTC). */
const DAILY_LIMIT = 1;
/** Set aside before each call: more than a photo this size and a full-length answer can cost. */
const RESERVE = 10_000 * IN_PRICE + MAX_TOKENS * OUT_PRICE;
/** The app sends photos shrunk to 1024px, well under this. */
const MAX_BASE64 = 2_000_000;

const PROMPT = `This photo was taken by a parent logging a present their child was given, so they can write thank-you notes later.

Name the present in 2 to 6 words, the way a person would jot it down: "Fisher-Price toy truck", "Blue knit sweater", "LEGO fire station set". Include the brand or product name when you can read it on the item or its box. Use sentence case and no full stop.

Name only the present, never the people or the room. If several things are clearly one present, name them together. If you can't tell what the present is, for example because it is still wrapped, return an empty name.`;

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

function tidy(s: unknown): string {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').replace(/^["'\s]+|["'.\s]+$/g, '').slice(0, 80) : '';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  // verify_jwt also lets the public key through, so check there's a real person,
  // and that they look after a kid's list.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = await admin.auth.getUser(token);
  if (!who?.user) return json({ error: 'Sign in first' }, 401);
  const { data: manages } = await admin.from('kid_managers').select('kid_id').eq('user_id', who.user.id).limit(1);
  if (!manages?.length) return json({ error: 'Only for people who manage a kid' }, 403);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')?.trim();
  if (body.action === 'status') return json({ on: !!apiKey });
  if (!apiKey) return json({ reason: 'off' });

  const image = body.image;
  if (typeof image !== 'string' || image.length > MAX_BASE64 || !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(image)) {
    return json({ error: 'Send one JPEG photo' }, 400);
  }

  const { data: ok, error: limitError } = await admin.rpc('ai_reserve', { p_dollars: RESERVE, p_cap: DAILY_LIMIT });
  // Can't check the budget? Then don't spend.
  if (limitError) { console.error('ai_reserve', limitError.message); return json({ reason: 'busy' }); }
  if (!ok) { console.warn('Daily naming limit reached'); return json({ reason: 'limit' }); }

  // No retries: each try would need its own share of the budget.
  const claude = new Anthropic({ apiKey, maxRetries: 0, timeout: 20_000 });
  try {
    const res = await claude.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: { name: { type: 'string', description: 'The present in 2 to 6 words, or empty if unclear' } },
            required: ['name'],
            additionalProperties: false,
          },
        },
      },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
          { type: 'text', text: PROMPT },
        ],
      }],
    });
    const cost = res.usage.input_tokens * IN_PRICE + res.usage.output_tokens * OUT_PRICE;
    await admin.rpc('ai_refund', { p_dollars: Math.max(0, RESERVE - cost) });
    if (res.stop_reason !== 'end_turn') { console.warn('No name, stopped at', res.stop_reason); return json({ reason: 'unsure' }); }
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    let name = '';
    try { name = tidy(JSON.parse(text).name); } catch { console.warn('Unreadable answer'); }
    return json(name ? { name } : { reason: 'unsure' });
  } catch (e) {
    if (e instanceof Anthropic.APIConnectionError) {
      // Timed out or dropped: it may still be billed, so the money stays set aside.
      console.error('Claude API connection', e.message);
    } else if (e instanceof Anthropic.APIError) {
      // Turned away (bad key, no credit, too busy): nothing was spent.
      await admin.rpc('ai_refund', { p_dollars: RESERVE });
      console.error('Claude API', e.status, e.message);
    } else {
      console.error('name-gift', e);
    }
    return json({ reason: 'busy' });
  }
});
