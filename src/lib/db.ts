import * as SQLite from 'expo-sqlite';

// Local SQLite is the source of truth for the UI. Synced tables mirror the
// Supabase tables one to one; outbox, meta and daily_rates are local only.

export const AUDIT_COLS = ['created_at', 'created_by', 'updated_at', 'updated_by', 'deleted_at'] as const;

export const SYNC_TABLES = {
  trips: ['id', 'name', 'start_date', 'end_date', 'home_currency', 'invite_code', 'owner_id'],
  trip_members: ['id', 'trip_id', 'user_id', 'user_name', 'role'],
  currencies: ['id', 'trip_id', 'code', 'name', 'symbol', 'decimals', 'avg_rate', 'sort'],
  locations: ['id', 'trip_id', 'name', 'currency_id', 'time_zone', 'color', 'sort'],
  trip_stops: ['id', 'trip_id', 'location_id', 'arrival_local', 'departure_local', 'source', 'calendar_event_id'],
  spending_types: ['id', 'trip_id', 'name', 'sort'],
  spendings: [
    'id', 'trip_id', 'quantity', 'currency_id', 'spent_at', 'location_id', 'spending_type_id', 'category', 'notes',
    'created_by_name', 'updated_by_name',
  ],
} as const;

export type SyncTable = keyof typeof SYNC_TABLES;
/** Push order: parents before children. */
export const TABLE_ORDER: SyncTable[] = ['trips', 'trip_members', 'currencies', 'locations', 'trip_stops', 'spending_types', 'spendings'];

export function columnsOf(table: SyncTable): string[] {
  return [...SYNC_TABLES[table], ...AUDIT_COLS];
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = OFF;
CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, start_date TEXT, end_date TEXT,
  home_currency TEXT NOT NULL DEFAULT 'EUR', invite_code TEXT, owner_id TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS trip_members (
  id TEXT PRIMARY KEY NOT NULL, trip_id TEXT NOT NULL, user_id TEXT NOT NULL, user_name TEXT, role TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS currencies (
  id TEXT PRIMARY KEY NOT NULL, trip_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT, symbol TEXT,
  decimals INTEGER DEFAULT 2, avg_rate REAL, sort INTEGER DEFAULT 0,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS locations (
  id TEXT PRIMARY KEY NOT NULL, trip_id TEXT NOT NULL, name TEXT NOT NULL, currency_id TEXT,
  time_zone TEXT NOT NULL, color TEXT, sort INTEGER DEFAULT 0,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS trip_stops (
  id TEXT PRIMARY KEY NOT NULL, trip_id TEXT NOT NULL, location_id TEXT NOT NULL,
  arrival_local TEXT NOT NULL, departure_local TEXT, source TEXT DEFAULT 'manual', calendar_event_id TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS spending_types (
  id TEXT PRIMARY KEY NOT NULL, trip_id TEXT NOT NULL, name TEXT NOT NULL, sort INTEGER DEFAULT 0,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS spendings (
  id TEXT PRIMARY KEY NOT NULL, trip_id TEXT NOT NULL, quantity REAL NOT NULL, currency_id TEXT,
  spent_at TEXT NOT NULL, location_id TEXT, spending_type_id TEXT, category TEXT, notes TEXT,
  created_by_name TEXT, updated_by_name TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS ix_spendings_trip ON spendings(trip_id, spent_at);
CREATE TABLE IF NOT EXISTS outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, row_id TEXT NOT NULL, queued_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT);
CREATE TABLE IF NOT EXISTS daily_rates (
  rate_date TEXT NOT NULL, code TEXT NOT NULL, units_per_eur REAL NOT NULL, PRIMARY KEY (rate_date, code));
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('asyam.db');
      await db.execAsync(SCHEMA);
      return db;
    })();
  }
  return dbPromise;
}

export async function getMeta(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM meta WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string | null): Promise<void> {
  const db = await getDb();
  await db.runAsync('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}
