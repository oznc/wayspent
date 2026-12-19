import * as Crypto from 'expo-crypto';
import { columnsOf, getDb, SyncTable } from './db';
import { notifyChanged } from './events';
import { currentUser } from './session';
import type { Currency, Location, Spending, SpendingType, Trip, TripData, TripMember, TripStop } from './types';

export function newId(): string {
  return Crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newInviteCode(): string {
  const bytes = Crypto.getRandomBytes(6);
  return Array.from(bytes, (b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('');
}

type Row = Record<string, unknown> & { id: string };

/**
 * Inserts or updates a row locally, stamps audit fields, and queues it for
 * sync. `patch` may be partial for existing rows.
 */
export async function save<T extends Row>(table: SyncTable, patch: Partial<T> & { id?: string }): Promise<T> {
  const db = await getDb();
  const user = currentUser();
  const now = nowIso();
  const id = patch.id ?? newId();
  const existing = await db.getFirstAsync<Row>(`SELECT * FROM ${table} WHERE id = ?`, id);
  const row: Row = { ...(existing ?? {}), ...patch, id };
  if (!existing) {
    row.created_at = row.created_at ?? now;
    row.created_by = row.created_by ?? user.id;
  }
  row.updated_at = now;
  row.updated_by = user.id;
  if (table === 'spendings') {
    if (!existing) row.created_by_name = row.created_by_name ?? user.name;
    row.updated_by_name = user.name;
  }
  const cols = columnsOf(table);
  const values = cols.map((c) => (row[c] === undefined ? null : (row[c] as SQLiteValue)));
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})
       ON CONFLICT(id) DO UPDATE SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}`,
      values,
    );
    await db.runAsync('INSERT INTO outbox (tbl, row_id, queued_at) VALUES (?, ?, ?)', table, id, now);
  });
  notifyChanged();
  return row as T;
}

type SQLiteValue = string | number | null;

/** Inserts many new rows in one transaction (used by the Excel import) and queues them for sync. */
export async function insertMany(table: SyncTable, rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  const db = await getDb();
  const user = currentUser();
  const now = nowIso();
  const cols = columnsOf(table);
  const sql = `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
  await db.withTransactionAsync(async () => {
    for (const r of rows) {
      const row: Row = { created_at: now, created_by: user.id, ...r, updated_at: now, updated_by: user.id };
      if (table === 'spendings') {
        row.created_by_name = row.created_by_name ?? user.name;
        row.updated_by_name = row.updated_by_name ?? row.created_by_name;
      }
      await db.runAsync(sql, cols.map((c) => (row[c] === undefined ? null : (row[c] as SQLiteValue))));
      await db.runAsync('INSERT INTO outbox (tbl, row_id, queued_at) VALUES (?, ?, ?)', table, row.id, now);
    }
  });
  notifyChanged();
}

export async function softDelete(table: SyncTable, id: string): Promise<void> {
  await save(table, { id, deleted_at: nowIso() } as Partial<Row> & { id: string });
}

/** Soft-deletes every spending of a trip in one go and queues them for sync. Returns how many. */
export async function softDeleteAllSpendings(tripId: string): Promise<number> {
  const db = await getDb();
  const user = currentUser();
  const now = nowIso();
  const ids = await db.getAllAsync<{ id: string }>('SELECT id FROM spendings WHERE trip_id = ? AND deleted_at IS NULL', tripId);
  if (ids.length === 0) return 0;
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE spendings SET deleted_at = ?, updated_at = ?, updated_by = ?, updated_by_name = ? WHERE trip_id = ? AND deleted_at IS NULL',
      now, now, user.id, user.name, tripId,
    );
    for (const { id } of ids) await db.runAsync('INSERT INTO outbox (tbl, row_id, queued_at) VALUES (?, ?, ?)', 'spendings', id, now);
  });
  notifyChanged();
  return ids.length;
}

/** Deletes a trip for everyone in it. Its spendings and setup disappear with it. */
export async function deleteTrip(tripId: string): Promise<void> {
  await softDeleteAllSpendings(tripId);
  await softDelete('trips', tripId);
}

async function all<T>(sql: string, ...params: SQLiteValue[]): Promise<T[]> {
  const db = await getDb();
  return db.getAllAsync<T>(sql, params);
}

async function one<T>(sql: string, ...params: SQLiteValue[]): Promise<T | null> {
  const db = await getDb();
  return db.getFirstAsync<T>(sql, params);
}

// ---------- Trips ----------

export async function listTrips(): Promise<Trip[]> {
  const uid = currentUser().id;
  return all<Trip>(
    `SELECT t.* FROM trips t
     WHERE t.deleted_at IS NULL
       AND (t.owner_id = ? OR EXISTS (SELECT 1 FROM trip_members m WHERE m.trip_id = t.id AND m.user_id = ? AND m.deleted_at IS NULL))
     ORDER BY COALESCE(t.start_date, '9999') DESC`,
    uid,
    uid,
  );
}

export async function getTrip(id: string): Promise<Trip | null> {
  return one<Trip>('SELECT * FROM trips WHERE id = ?', id);
}

export async function createTrip(input: { name: string; start_date: string; end_date: string; home_currency: string }): Promise<Trip> {
  const user = currentUser();
  const trip = await save<Trip>('trips', {
    ...input,
    home_currency: input.home_currency.toUpperCase(),
    owner_id: user.id,
    invite_code: newInviteCode(),
  });
  await save<TripMember>('trip_members', { trip_id: trip.id, user_id: user.id, user_name: user.name, role: 'owner' });
  await save<Currency>('currencies', {
    trip_id: trip.id,
    code: trip.home_currency,
    name: currencyInfo(trip.home_currency).name,
    symbol: currencyInfo(trip.home_currency).symbol,
    decimals: currencyInfo(trip.home_currency).decimals,
    avg_rate: 1,
    sort: 0,
  });
  return trip;
}

export async function getTripData(tripId: string): Promise<TripData | null> {
  const trip = await getTrip(tripId);
  if (!trip) return null;
  const [currencies, locations, stops, types] = await Promise.all([
    all<Currency>('SELECT * FROM currencies WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort, code', tripId),
    all<Location>('SELECT * FROM locations WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort, name', tripId),
    all<TripStop>('SELECT * FROM trip_stops WHERE trip_id = ? AND deleted_at IS NULL ORDER BY arrival_local', tripId),
    all<SpendingType>('SELECT * FROM spending_types WHERE trip_id = ? AND deleted_at IS NULL ORDER BY sort, name', tripId),
  ]);
  return { trip, currencies, locations, stops, types };
}

export async function listMembers(tripId: string): Promise<TripMember[]> {
  return all<TripMember>('SELECT * FROM trip_members WHERE trip_id = ? AND deleted_at IS NULL ORDER BY role DESC, user_name', tripId);
}

/** Copies currencies, locations and spending types from another trip. */
export async function copyTripSetup(fromTripId: string, toTripId: string): Promise<void> {
  const src = await getTripData(fromTripId);
  const dst = await getTripData(toTripId);
  if (!src || !dst) return;
  const currencyMap = new Map<string, string>();
  for (const c of src.currencies) {
    const existing = dst.currencies.find((d) => d.code === c.code);
    if (existing) {
      currencyMap.set(c.id, existing.id);
      continue;
    }
    const saved = await save<Currency>('currencies', {
      trip_id: toTripId, code: c.code, name: c.name, symbol: c.symbol, decimals: c.decimals, avg_rate: c.avg_rate, sort: c.sort,
    });
    currencyMap.set(c.id, saved.id);
  }
  for (const l of src.locations) {
    if (dst.locations.some((d) => d.name.toLowerCase() === l.name.toLowerCase())) continue;
    await save<Location>('locations', {
      trip_id: toTripId, name: l.name, time_zone: l.time_zone, color: l.color, sort: l.sort,
      currency_id: l.currency_id ? currencyMap.get(l.currency_id) ?? null : null,
    });
  }
  for (const t of src.types) {
    if (dst.types.some((d) => d.name.toLowerCase() === t.name.toLowerCase())) continue;
    await save<SpendingType>('spending_types', { trip_id: toTripId, name: t.name, sort: t.sort });
  }
}

// ---------- Spendings ----------

export async function listSpendings(tripId: string): Promise<Spending[]> {
  return all<Spending>('SELECT * FROM spendings WHERE trip_id = ? AND deleted_at IS NULL ORDER BY spent_at DESC', tripId);
}

export async function getSpending(id: string): Promise<Spending | null> {
  return one<Spending>('SELECT * FROM spendings WHERE id = ?', id);
}

export async function pendingCount(): Promise<number> {
  const r = await one<{ n: number }>('SELECT COUNT(DISTINCT tbl || row_id) AS n FROM outbox');
  return r?.n ?? 0;
}

// ---------- Currency catalogue ----------

const CURRENCIES: Record<string, [string, string, number]> = {
  EUR: ['Euro', '€', 2], USD: ['US dollar', '$', 2], GBP: ['British pound', '£', 2], CHF: ['Swiss franc', 'CHF', 2],
  JPY: ['Japanese yen', '¥', 0], CNY: ['Chinese yuan', '¥', 2], HKD: ['Hong Kong dollar', 'HK$', 2],
  TWD: ['Taiwan dollar', 'NT$', 0], KRW: ['South Korean won', '₩', 0], VND: ['Vietnamese dong', '₫', 0],
  THB: ['Thai baht', '฿', 2], SGD: ['Singapore dollar', 'S$', 2], MYR: ['Malaysian ringgit', 'RM', 2],
  IDR: ['Indonesian rupiah', 'Rp', 0], PHP: ['Philippine peso', '₱', 2], INR: ['Indian rupee', '₹', 2],
  LKR: ['Sri Lankan rupee', 'Rs', 2], NPR: ['Nepalese rupee', 'Rs', 2], KHR: ['Cambodian riel', '៛', 0],
  LAK: ['Lao kip', '₭', 0], MMK: ['Myanmar kyat', 'K', 0], AED: ['UAE dirham', 'AED', 2], QAR: ['Qatari riyal', 'QR', 2],
  TRY: ['Turkish lira', '₺', 2], EGP: ['Egyptian pound', 'E£', 2], MAD: ['Moroccan dirham', 'DH', 2],
  ZAR: ['South African rand', 'R', 2], KES: ['Kenyan shilling', 'KSh', 2], AUD: ['Australian dollar', 'A$', 2],
  NZD: ['New Zealand dollar', 'NZ$', 2], CAD: ['Canadian dollar', 'C$', 2], MXN: ['Mexican peso', 'MX$', 2],
  BRL: ['Brazilian real', 'R$', 2], ARS: ['Argentine peso', 'AR$', 2], CLP: ['Chilean peso', 'CL$', 0],
  COP: ['Colombian peso', 'CO$', 0], PEN: ['Peruvian sol', 'S/', 2], ISK: ['Icelandic króna', 'kr', 0],
  NOK: ['Norwegian krone', 'kr', 2], SEK: ['Swedish krona', 'kr', 2], DKK: ['Danish krone', 'kr', 2],
  PLN: ['Polish złoty', 'zł', 2], CZK: ['Czech koruna', 'Kč', 2], HUF: ['Hungarian forint', 'Ft', 0],
};

export const CURRENCY_CODES = Object.keys(CURRENCIES).sort();

export function currencyInfo(code: string): { name: string; symbol: string; decimals: number } {
  const c = CURRENCIES[code.toUpperCase()];
  return c ? { name: c[0], symbol: c[1], decimals: c[2] } : { name: code.toUpperCase(), symbol: code.toUpperCase(), decimals: 2 };
}

/** Suggested time zone for a currency, used as the default when adding a city. */
export const CURRENCY_TIME_ZONE: Record<string, string> = {
  EUR: 'Europe/Amsterdam', USD: 'America/New_York', GBP: 'Europe/London', CHF: 'Europe/Zurich', JPY: 'Asia/Tokyo',
  CNY: 'Asia/Shanghai', HKD: 'Asia/Hong_Kong', TWD: 'Asia/Taipei', KRW: 'Asia/Seoul', VND: 'Asia/Ho_Chi_Minh',
  THB: 'Asia/Bangkok', SGD: 'Asia/Singapore', MYR: 'Asia/Kuala_Lumpur', IDR: 'Asia/Jakarta', PHP: 'Asia/Manila',
  INR: 'Asia/Kolkata', LKR: 'Asia/Colombo', NPR: 'Asia/Kathmandu', KHR: 'Asia/Bangkok', LAK: 'Asia/Bangkok',
  MMK: 'Asia/Yangon', AED: 'Asia/Dubai', QAR: 'Asia/Qatar', TRY: 'Europe/Istanbul', EGP: 'Africa/Cairo',
  MAD: 'Africa/Casablanca', ZAR: 'Africa/Johannesburg', KES: 'Africa/Nairobi', AUD: 'Australia/Sydney',
  NZD: 'Pacific/Auckland', CAD: 'America/Toronto', MXN: 'America/Mexico_City', BRL: 'America/Sao_Paulo',
  ARS: 'America/Buenos_Aires', CLP: 'America/Santiago', COP: 'America/Bogota', PEN: 'America/Lima',
  ISK: 'Atlantic/Reykjavik', NOK: 'Europe/Oslo', SEK: 'Europe/Stockholm', DKK: 'Europe/Copenhagen',
  PLN: 'Europe/Warsaw', CZK: 'Europe/Prague', HUF: 'Europe/Budapest',
};

export const LOCATION_COLORS = ['#5EEAD4', '#C4B5FD', '#0D9488', '#8B5CF6', '#99F6E4', '#A78BFA', '#14B8A6', '#DDD6FE', '#2DD4BF', '#B0A8B9'];
