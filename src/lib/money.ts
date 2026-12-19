import { getDb } from './db';
import { localDayOfSpending } from './stops';
import type { Spending, TripData } from './types';

// Daily rates come from the open-source currency-api (fawazahmed0), with
// EUR as base. They are cached on the phone, so they keep working offline.

export type RateMap = Map<string, number>; // `${date}|${CODE}` -> units per EUR

export async function loadRates(): Promise<RateMap> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ rate_date: string; code: string; units_per_eur: number }>('SELECT * FROM daily_rates');
  const map: RateMap = new Map(rows.map((r) => [`${r.rate_date}|${r.code}`, r.units_per_eur]));
  // Today's published rates, only while they were fetched online this session.
  if (latest) for (const [code, v] of Object.entries(latest.rates)) map.set(`latest|${code.toUpperCase()}`, v);
  return map;
}

// Dates whose rates could not be fetched; retried after RETRY_MS.
const failed = new Map<string, number>();
const RETRY_MS = 10 * 60 * 1000;

let latest: { rates: Record<string, number>; at: number } | null = null;

/** Fetches today's rates (at most once an hour). Used for days that have no published rate yet. */
export async function ensureLatest(): Promise<boolean> {
  if (latest && Date.now() - latest.at < 60 * 60 * 1000) return false;
  const rates = await fetchEurRates('latest');
  if (!rates) return false;
  latest = { rates, at: Date.now() };
  return true;
}

async function fetchEurRates(date: string): Promise<Record<string, number> | null> {
  const urls = [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/eur.min.json`,
    `https://${date}.currency-api.pages.dev/v1/currencies/eur.min.json`,
  ];
  for (const u of urls) {
    try {
      const res = await fetch(u);
      if (!res.ok) continue;
      const json = (await res.json()) as { eur?: Record<string, number> };
      if (json.eur) return json.eur;
    } catch {
      // try the next mirror
    }
  }
  return null;
}

/** Fetches and caches rates for the given dates and currency codes. Returns true if anything new was stored. */
export async function ensureRates(dates: string[], codes: string[]): Promise<boolean> {
  const db = await getDb();
  const wanted = [...new Set(codes.map((c) => c.toUpperCase()))].filter((c) => c !== 'EUR');
  if (wanted.length === 0) return false;
  const today = new Date().toISOString().slice(0, 10);
  let stored = false;
  for (const date of [...new Set(dates)].sort()) {
    if (date > today || Date.now() - (failed.get(date) ?? 0) < RETRY_MS) continue;
    const have = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM daily_rates WHERE rate_date = ? AND code IN (${wanted.map(() => '?').join(',')})`,
      [date, ...wanted],
    );
    if ((have?.n ?? 0) >= wanted.length) continue;
    let rates = await fetchEurRates(date);
    if (!rates && date >= addDaysIso(today, -1)) rates = await fetchEurRates('latest');
    if (!rates) {
      failed.set(date, Date.now());
      continue;
    }
    for (const code of wanted) {
      const v = rates[code.toLowerCase()];
      if (typeof v === 'number' && v > 0) {
        await db.runAsync(
          'INSERT INTO daily_rates(rate_date, code, units_per_eur) VALUES (?, ?, ?) ON CONFLICT(rate_date, code) DO UPDATE SET units_per_eur = excluded.units_per_eur',
          date, code, v,
        );
        stored = true;
      }
    }
  }
  return stored;
}

function addDaysIso(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export type HomeValue = { value: number | null; source: 'home' | 'daily' | 'latest' | 'average' | 'none'; rate: number | null };

/** Value of a spending in the trip's home currency. */
export function homeValue(s: Spending, data: TripData, rates: RateMap, useDaily: boolean): HomeValue {
  const cur = data.currencies.find((c) => c.id === s.currency_id);
  const home = data.trip.home_currency.toUpperCase();
  if (!cur || cur.code.toUpperCase() === home) return { value: s.quantity, source: 'home', rate: 1 };
  if (useDaily) {
    const day = localDayOfSpending(data, s);
    const rCode = rates.get(`${day}|${cur.code.toUpperCase()}`);
    const rHome = home === 'EUR' ? 1 : rates.get(`${day}|${home}`);
    if (rCode && rHome) {
      const rate = rCode / rHome;
      return { value: round2(s.quantity / rate), source: 'daily', rate };
    }
    // No rate for that day (yet): use today's rate while online, before the average.
    const lCode = rates.get(`latest|${cur.code.toUpperCase()}`);
    const lHome = home === 'EUR' ? 1 : rates.get(`latest|${home}`);
    if (lCode && lHome) {
      const rate = lCode / lHome;
      return { value: round2(s.quantity / rate), source: 'latest', rate };
    }
  }
  if (cur.avg_rate && cur.avg_rate > 0) return { value: round2(s.quantity / cur.avg_rate), source: 'average', rate: cur.avg_rate };
  return { value: null, source: 'none', rate: null };
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatNumber(n: number, decimals = 2): string {
  const fixed = Math.abs(n).toFixed(decimals);
  const [int, frac] = fixed.split('.');
  const withSep = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n < 0 ? '-' : ''}${withSep}${frac ? `.${frac}` : ''}`;
}

export function formatMoney(n: number | null, symbolOrCode: string, decimals = 2): string {
  if (n === null || Number.isNaN(n)) return '–';
  const s = formatNumber(n, decimals);
  return symbolOrCode.length <= 2 ? `${symbolOrCode} ${s}` : `${s} ${symbolOrCode}`;
}
