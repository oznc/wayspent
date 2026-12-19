import { supabase } from './supabase';
import { countryNames, spendingText } from './smartSearch';
import type { Spending, TripData } from './types';

// "Ask AI": sends the search words, the trip's countries and cities, and the trip's distinct spending
// descriptions (notes · category · type · city; no amounts, dates or names) to the ai-search
// Supabase Edge Function, which asks a free AI model which descriptions match. Limited per user per day.

export type AiResult =
  | { ok: true; results: Spending[]; terms: string[]; remaining: number | null }
  | { ok: false; message: string; remaining?: number | null };

const MAX_TEXTS = 600;

export async function aiSearch(query: string, spendings: Spending[], data: TripData): Promise<AiResult> {
  if (!supabase) return { ok: false, message: 'AI search needs the online account. Sign in first.' };
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return { ok: false, message: 'Sign in to use AI search.' };

  const texts: string[] = [];
  const index = new Map<string, number>();
  for (const s of spendings) {
    const t = spendingText(s, data).slice(0, 120);
    if (!t || index.has(t)) continue;
    if (texts.length >= MAX_TEXTS) break;
    index.set(t, texts.length);
    texts.push(t);
  }
  if (texts.length === 0) return { ok: false, message: 'This trip has no spendings to search yet.' };

  const { data: res, error } = await supabase.functions.invoke('ai-search', {
    body: { query: query.trim(), countries: countryNames(data), cities: data.locations.map((l) => l.name), texts },
  });
  if (error) {
    let body: any = null;
    try {
      body = await (error as any).context?.json?.();
    } catch {
      // not JSON
    }
    if (body?.error === 'limit') return { ok: false, message: "You've used all AI searches for today. The smart search above still works.", remaining: 0 };
    if (body?.error === 'busy') return { ok: false, message: 'The free AI is busy right now. Try again in a minute.' };
    if ((error as any).name === 'FunctionsFetchError' || (error as any).context?.status === 404) {
      return { ok: false, message: "AI search isn't set up yet." };
    }
    return { ok: false, message: body?.message ?? `AI search failed (${error.message}).` };
  }
  const matches = new Set<number>((res?.matches ?? []).filter((i: unknown) => typeof i === 'number'));
  const results = spendings.filter((s) => matches.has(index.get(spendingText(s, data).slice(0, 120)) ?? -1));
  return { ok: true, results, terms: (res?.terms ?? []).slice(0, 12), remaining: res?.remaining ?? null };
}
