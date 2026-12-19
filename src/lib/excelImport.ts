import * as XLSX from 'xlsx';
import { addDays, utcToWall, wallToUtc } from './time';
import { CATEGORIES } from './types';

// Reads a spendings sheet (the export of the original OutSystems app, or Wayspent's own export)
// and turns it into a plan for a new trip. Pure: no database or phone APIs,
// so it can be tested on its own.

export type ImportPlan = {
  name: string;
  start: string;
  end: string;
  home: string;
  currencies: { code: string; avgRate: number | null }[];
  locations: { name: string; timeZone: string | null; code: string | null }[];
  stops: { city: string; arrival: string }[];
  types: string[];
  spendings: {
    spentAt: string; quantity: number; code: string; city: string | null; type: string | null;
    category: string | null; notes: string | null; by: string | null;
  }[];
  dailyRates: { date: string; code: string; perEur: number }[];
  skipped: number;
};

type Row = Record<string, unknown>;

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Column aliases, in order of preference, as normalised headers (or prefixes ending in '*'). */
const COLUMNS = {
  amount: ['amount', 'quantity'],
  currency: ['currencycode', 'currency'],
  utc: ['storedspendingdatetime', 'utcdatetime', 'spentatutc'],
  basis: ['timebasis'],
  localDate: ['localdate', 'date'],
  localTime: ['localtime', 'time'],
  rate: ['rateused*'],
  rateSource: ['ratesource'],
  type: ['paymenttype', 'type', 'spendingtype'],
  category: ['category'],
  city: ['citylocation', 'city', 'location'],
  timeZone: ['locationtimezone', 'timezone'],
  stop: ['tripstop', 'stop'],
  notes: ['notes', 'note', 'description'],
  by: ['createdby', 'enteredby'],
} as const;
type Key = keyof typeof COLUMNS;

function findColumns(headers: string[]): Partial<Record<Key, string>> {
  const out: Partial<Record<Key, string>> = {};
  for (const key of Object.keys(COLUMNS) as Key[]) {
    for (const alias of COLUMNS[key]) {
      const h = alias.endsWith('*')
        ? headers.find((x) => norm(x).startsWith(alias.slice(0, -1)))
        : headers.find((x) => norm(x) === alias);
      if (h) {
        out[key] = h;
        break;
      }
    }
  }
  return out;
}

/** Home currency from headers like "Amount in EUR", "Value (EUR)" or "Rate used (units per EUR)". */
function homeFromHeaders(headers: string[]): string {
  for (const h of headers) {
    const m = /amount in ([a-z]{3})\b/i.exec(h) ?? /value \(([a-z]{3})\)/i.exec(h) ?? /units per ([a-z]{3})\b/i.exec(h);
    if (m) return m[1].toUpperCase();
  }
  return 'EUR';
}

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

/** Excel date serial (days since 1899-12-30) to an ISO string, read as UTC wall time. */
function serialToIso(n: number): string {
  return new Date(Math.round((n - 25569) * 86400000)).toISOString();
}

function toDay(v: unknown): string | null {
  if (typeof v === 'number') return serialToIso(v).slice(0, 10);
  const s = str(v);
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

function toTime(v: unknown): string {
  if (typeof v === 'number') return serialToIso(v % 1).slice(11, 16);
  const m = /^(\d{1,2}):(\d{2})/.exec(str(v));
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '12:00';
}

function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = str(v).replace(/\s/g, '');
  if (!s) return null;
  // "1.234,56" and "1,234.56" both work
  const n = Number(/,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Instant of a spending: the stored UTC time if there is one, else local date and time in the city's zone. */
function toInstant(r: Row, c: Partial<Record<Key, string>>, tz: string | null): string | null {
  if (c.utc) {
    const v = r[c.utc];
    if (typeof v === 'number') return serialToIso(v);
    const s = str(v);
    if (s) {
      const basisUtc = !c.basis || /utc/i.test(str(r[c.basis]));
      const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) || !basisUtc ? s : `${s.replace(' ', 'T')}Z`;
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
  }
  const day = c.localDate ? toDay(r[c.localDate]) : null;
  if (!day) return null;
  return wallToUtc(`${day}T${c.localTime ? toTime(r[c.localTime]) : '12:00'}`, tz ?? 'UTC').toISOString();
}

function mostCommon<T>(items: T[]): T | null {
  const counts = new Map<T, number>();
  let best: T | null = null;
  let bestN = 0;
  for (const it of items) {
    const n = (counts.get(it) ?? 0) + 1;
    counts.set(it, n);
    if (n > bestN) {
      best = it;
      bestN = n;
    }
  }
  return best;
}

function median(ns: number[]): number | null {
  if (ns.length === 0) return null;
  const s = [...ns].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

const ZONE_COUNTRY: Record<string, string> = {
  'Asia/Tokyo': 'Japan', 'Asia/Ho_Chi_Minh': 'Vietnam', 'Asia/Saigon': 'Vietnam', 'Asia/Hong_Kong': 'Hong Kong',
  'Asia/Bangkok': 'Thailand', 'Asia/Singapore': 'Singapore', 'Asia/Seoul': 'South Korea', 'Asia/Shanghai': 'China',
  'Asia/Taipei': 'Taiwan', 'Asia/Manila': 'Philippines', 'Asia/Jakarta': 'Indonesia', 'Asia/Makassar': 'Bali',
  'Asia/Kuala_Lumpur': 'Malaysia', 'Asia/Kolkata': 'India', 'Asia/Dubai': 'Dubai', 'Asia/Phnom_Penh': 'Cambodia',
  'Asia/Vientiane': 'Laos', 'Asia/Kathmandu': 'Nepal', 'Asia/Colombo': 'Sri Lanka', 'Europe/Istanbul': 'Turkey',
  'Europe/Lisbon': 'Portugal', 'Europe/Madrid': 'Spain', 'Europe/Paris': 'France', 'Europe/Rome': 'Italy',
  'Europe/Berlin': 'Germany', 'Europe/London': 'UK', 'Europe/Amsterdam': 'Netherlands', 'Europe/Athens': 'Greece',
  'Europe/Vienna': 'Austria', 'Europe/Zurich': 'Switzerland', 'Europe/Prague': 'Czechia', 'Europe/Budapest': 'Hungary',
  'Europe/Copenhagen': 'Denmark', 'Europe/Stockholm': 'Sweden', 'Europe/Oslo': 'Norway', 'Atlantic/Reykjavik': 'Iceland',
  'America/New_York': 'USA', 'America/Chicago': 'USA', 'America/Denver': 'USA', 'America/Los_Angeles': 'USA',
  'America/Mexico_City': 'Mexico', 'America/Cancun': 'Mexico', 'America/Toronto': 'Canada', 'America/Vancouver': 'Canada',
  'America/Lima': 'Peru', 'America/Bogota': 'Colombia', 'America/Sao_Paulo': 'Brazil', 'America/Argentina/Buenos_Aires': 'Argentina',
  'Africa/Cairo': 'Egypt', 'Africa/Casablanca': 'Morocco', 'Africa/Johannesburg': 'South Africa', 'Africa/Nairobi': 'Kenya',
  'Australia/Sydney': 'Australia', 'Australia/Melbourne': 'Australia', 'Pacific/Auckland': 'New Zealand',
};

function tripName(places: string[], start: string, end: string): string {
  const uniq = [...new Set(places)].slice(0, 3);
  const y1 = start.slice(0, 4);
  const y2 = end.slice(0, 4);
  const year = y1 === y2 ? y1 : `${y1}–${y2.slice(2)}`;
  if (uniq.length === 0) return `Imported trip ${year}`;
  const list = uniq.length === 1 ? uniq[0] : `${uniq.slice(0, -1).join(', ')} & ${uniq[uniq.length - 1]}`;
  return `${list} ${year}`;
}

function category(v: string): string | null {
  if (!v) return null;
  return CATEGORIES.find((c) => c.toLowerCase() === v.toLowerCase()) ?? 'Other';
}

/** Builds an import plan from the first sheet that has amounts and currencies. Throws with a readable message if it can't. */
export function planFromWorkbook(wb: XLSX.WorkBook): ImportPlan {
  for (const sheetName of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<Row>(wb.Sheets[sheetName], { raw: true, defval: '' });
    if (rows.length === 0) continue;
    const headers = Object.keys(rows[0]);
    const c = findColumns(headers);
    if (!c.amount || !c.currency || (!c.utc && !c.localDate)) continue;
    return planFromRows(rows, c, homeFromHeaders(headers));
  }
  throw new Error('No sheet with spendings found. The file needs at least the columns Amount, Currency code and a date.');
}

function planFromRows(rows: Row[], c: Partial<Record<Key, string>>, home: string): ImportPlan {
  type Parsed = ImportPlan['spendings'][number] & { tz: string | null; stop: string; rate: number | null; rateSource: string; localDay: string };
  const parsed: Parsed[] = [];
  let skipped = 0;
  for (const r of rows) {
    const quantity = toNumber(r[c.amount!]);
    const code = str(r[c.currency!]).toUpperCase();
    const city = c.city ? str(r[c.city]) : '';
    const tz = c.timeZone ? str(r[c.timeZone]) || null : null;
    const spentAt = toInstant(r, c, tz);
    if (quantity === null || !/^[A-Z]{3}$/.test(code) || !spentAt) {
      if (Object.values(r).some((v) => str(v))) skipped++;
      continue;
    }
    parsed.push({
      spentAt, quantity, code, city: city || null, tz,
      type: c.type ? str(r[c.type]) || null : null,
      category: c.category ? category(str(r[c.category])) : null,
      notes: c.notes ? str(r[c.notes]) || null : null,
      by: c.by ? str(r[c.by]) || null : null,
      stop: c.stop ? str(r[c.stop]) : '',
      rate: c.rate ? toNumber(r[c.rate]) : null,
      rateSource: c.rateSource ? str(r[c.rateSource]) : '',
      localDay: utcToWall(spentAt, tz ?? 'UTC').slice(0, 10),
    });
  }
  if (parsed.length === 0) throw new Error('The file has no spendings that could be read.');
  parsed.sort((a, b) => a.spentAt.localeCompare(b.spentAt));

  // Currencies: home first; average rate from rows marked "Average", else the median rate used.
  const codes = [home, ...new Set(parsed.map((p) => p.code).filter((x) => x !== home))];
  const currencies = codes.map((code) => {
    if (code === home) return { code, avgRate: 1 };
    const rows = parsed.filter((p) => p.code === code && p.rate && p.rate > 0);
    const avg = rows.filter((p) => /average/i.test(p.rateSource)).map((p) => p.rate!);
    const r = mostCommon(avg) ?? median(rows.map((p) => p.rate!));
    return { code, avgRate: r ? Math.round(r * 10000) / 10000 : null };
  });

  // Cities: time zone and currency are the most common ones used there.
  const cityNames = [...new Set(parsed.map((p) => p.city).filter((x): x is string => Boolean(x)))];
  const locations = cityNames.map((name) => {
    const rows = parsed.filter((p) => p.city === name);
    return { name, timeZone: mostCommon(rows.map((p) => p.tz).filter((x): x is string => Boolean(x))), code: mostCommon(rows.map((p) => p.code)) };
  });
  const zoneOf = (city: string) => locations.find((l) => l.name === city)?.timeZone ?? 'UTC';

  // Stops: consecutive runs of the same "Trip stop" (or, without that column, the same city).
  // Rows without a stop or city don't break a run.
  const runs: { label: string; rows: Parsed[] }[] = [];
  for (const p of parsed) {
    const label = p.stop || p.city || '';
    if (!label) continue;
    const last = runs[runs.length - 1];
    if (last && last.label === label) last.rows.push(p);
    else runs.push({ label, rows: [p] });
  }
  const stops: ImportPlan['stops'] = [];
  for (const run of runs) {
    const city = mostCommon(run.rows.map((p) => p.city).filter((x): x is string => Boolean(x)));
    if (!city) continue;
    if (stops.length && stops[stops.length - 1].city === city) continue;
    const first = run.rows.find((p) => p.city === city) ?? run.rows[0];
    const wall = utcToWall(first.spentAt, zoneOf(city));
    stops.push({ city, arrival: stops.length === 0 ? `${wall.slice(0, 10)}T00:00` : wall.slice(0, 16) });
  }

  // Dates: from the first to the last spending in a city, plus spendings without a city up to 2 days around that.
  const located = parsed.filter((p) => p.city);
  let start = (located[0] ?? parsed[0]).localDay;
  let end = (located[located.length - 1] ?? parsed[parsed.length - 1]).localDay;
  for (const p of parsed) {
    if (p.city) continue;
    if (p.localDay < start && p.localDay >= addDays(start, -2)) start = p.localDay;
    if (p.localDay > end && p.localDay <= addDays(end, 2)) end = p.localDay;
  }
  if (stops.length) start = stops[0].arrival.slice(0, 10) < start ? stops[0].arrival.slice(0, 10) : start;

  // Daily rates the old app used, so the same values show up (only when they are per EUR).
  const dailyRates: ImportPlan['dailyRates'] = [];
  if (home === 'EUR') {
    const seen = new Set<string>();
    for (const p of parsed) {
      if (!p.rate || p.code === 'EUR' || !/daily/i.test(p.rateSource)) continue;
      const day = toDay(p.rateSource.replace(/^\D*/, '')) ?? p.localDay;
      const key = `${day}|${p.code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      dailyRates.push({ date: day, code: p.code, perEur: p.rate });
    }
  }

  const places = stops.map((s) => {
    const tz = zoneOf(s.city);
    return ZONE_COUNTRY[tz] ?? s.city;
  });

  return {
    name: tripName(places, start, end),
    start, end, home, currencies, locations, stops,
    types: [...new Set(parsed.map((p) => p.type).filter((x): x is string => Boolean(x)))],
    spendings: parsed.map(({ spentAt, quantity, code, city, type, category: cat, notes, by }) => ({ spentAt, quantity, code, city, type, category: cat, notes, by })),
    dailyRates,
    skipped,
  };
}
