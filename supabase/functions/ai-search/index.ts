// Supabase Edge Function: AI search for Wayspent.
// Asks a free Google Gemini model which of the trip's spending descriptions match a search.
// Secrets: GEMINI_API_KEY (required), GEMINI_MODEL (optional), AI_SEARCH_DAILY_LIMIT (optional, default 25).
// Deploy: npx supabase functions deploy ai-search --no-verify-jwt   (the function checks the user itself)
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const LIMIT = Number(Deno.env.get('AI_SEARCH_DAILY_LIMIT') ?? '25');
const API = 'https://generativelanguage.googleapis.com/v1beta';
// GEMINI_MODEL pins a model. Otherwise the function lists the Flash models the key can use and tries them in
// order (stable before preview, Lite first: it has the most free quota). A model that refuses with 429/503/404
// (no free quota, overloaded, retired) is skipped and the one that answered is remembered.
const PINNED = Deno.env.get('GEMINI_MODEL') ?? null;
let candidates: string[] | null = null;
let candidatesAt = 0;
let model: string | null = PINNED;

async function listModels(key: string): Promise<string[]> {
  const res = await fetch(`${API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
  if (!res.ok) return [];
  const { models = [] } = await res.json();
  const version = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  const names: string[] = models
    .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m: any) => String(m.name).replace(/^models\//, ''))
    .filter((n: string) => /^gemini-.*flash/.test(n) && !/image|tts|audio|live|thinking|exp|embed|robotics|computer/.test(n));
  const score = (n: string) =>
    (n.includes('preview') ? 0 : 1000) + (n.includes('lite') ? 100 : 0) + version(n) * 10 + (/-\d{3}$/.test(n) ? -1 : 0);
  return names.sort((x, y) => score(y) - score(x));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function generate(key: string, body: unknown): Promise<{ res: Response; detail: string }> {
  const call = (m: string) => fetch(`${API}/models/${m}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  if (PINNED) return { res: await call(PINNED), detail: PINNED };
  if (!candidates || Date.now() - candidatesAt > 6 * 3600_000) {
    candidates = await listModels(key);
    candidatesAt = Date.now();
  }
  const order = [...new Set([model, ...candidates].filter(Boolean) as string[])].slice(0, 6);
  let last: Response = new Response(null, { status: 404 });
  const tried: string[] = [];
  for (const m of order) {
    let res = await call(m);
    if (res.status === 503) {
      await sleep(800); // overloaded for a moment: one quick retry
      res = await call(m);
    }
    if (res.ok) {
      model = m;
      return { res, detail: m };
    }
    const text = await res.text();
    console.error(`ai-search: ${m} -> ${res.status} ${text.slice(0, 300)}`);
    tried.push(`${m} ${res.status}`);
    last = new Response(text, { status: res.status });
    if (![404, 429, 503, 500].includes(res.status)) break;
  }
  return { res: last, detail: tried.join(', ') || 'no model available' };
}

const INSTRUCTIONS = `You help search a travel expense list.
You get a search query, the countries and cities of the trip, and a numbered list of spending descriptions.
Return the indexes of every description that matches what the user means, not only the literal words:
- spelling variants, digits vs words, abbreviations ("Seven Eleven" = "7 Eleven" = "7-11")
- local nicknames for the countries of this trip (Japan: "Donki" = Don Quijote, "Famima" = FamilyMart,
  "konbini" = any convenience store such as 7-Eleven, Lawson, FamilyMart, Ministop)
- other languages and scripts (Japanese, Vietnamese, Chinese) for the same thing
- broader meanings ("drinks" includes coffee, water, beer, milk tea; "transport" includes taxi, Grab, metro)
Do not include descriptions that are only loosely related. Also return up to 10 short search terms you considered.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'method' });

  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return reply(503, { error: 'setup', message: "AI search isn't set up yet." });

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return reply(401, { error: 'auth', message: 'Sign in to use AI search.' });

  let body: { query?: string; countries?: string[]; cities?: string[]; texts?: string[] };
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'input', message: 'Bad request.' });
  }
  const query = String(body.query ?? '').trim().slice(0, 200);
  const texts = (body.texts ?? []).slice(0, 600).map((t) => String(t).slice(0, 120));
  if (!query || texts.length === 0) return reply(400, { error: 'input', message: 'Nothing to search.' });

  // Check the daily limit first; a search only counts once the AI has answered.
  const { data: usage, error: usageErr } = await supabase.from('ai_search_usage').select('count')
    .eq('user_id', auth.user.id).eq('day', new Date().toISOString().slice(0, 10)).maybeSingle();
  if (usageErr) return reply(500, { error: 'usage', message: `AI search isn't set up yet (${usageErr.message}).` });
  const left = LIMIT - (usage?.count ?? 0);
  if (left <= 0) return reply(429, { error: 'limit', remaining: 0 });

  const prompt = JSON.stringify({
    query,
    countries: (body.countries ?? []).slice(0, 20),
    cities: (body.cities ?? []).slice(0, 50),
    descriptions: texts.map((t, i) => `${i}: ${t}`),
  });
  const { res, detail } = await generate(key, {
    systemInstruction: { parts: [{ text: INSTRUCTIONS }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: { matches: { type: 'ARRAY', items: { type: 'INTEGER' } }, terms: { type: 'ARRAY', items: { type: 'STRING' } } },
        required: ['matches', 'terms'],
      },
    },
  });
  if (!res.ok) {
    if (res.status === 429 || res.status === 503) return reply(503, { error: 'busy', remaining: left, detail });
    return reply(502, { error: 'ai', message: `The AI didn't answer (${detail}).`, remaining: left });
  }

  try {
    const out = await res.json();
    const parsed = JSON.parse(out.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}');
    const matches = (parsed.matches ?? []).filter((i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < texts.length);
    const { data: after } = await supabase.rpc('ai_search_use', { p_limit: LIMIT });
    const remaining = typeof after === 'number' && after >= 0 ? after : Math.max(left - 1, 0);
    return reply(200, { matches, terms: (parsed.terms ?? []).map(String).slice(0, 10), remaining });
  } catch {
    return reply(502, { error: 'ai', message: "The AI's answer couldn't be read. Try again.", remaining: left });
  }
});
