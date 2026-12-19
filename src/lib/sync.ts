import { columnsOf, getDb, getMeta, setMeta, SyncTable, TABLE_ORDER } from './db';
import { notifyChanged } from './events';
import { pendingCount } from './repo';
import { currentUser, LOCAL_USER_ID } from './session';
import { supabase } from './supabase';

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error' | 'local';
export type SyncStatus = { state: SyncState; pending: number; lastSyncedAt: string | null; error: string | null };

let status: SyncStatus = { state: 'idle', pending: 0, lastSyncedAt: null, error: null };
const listeners = new Set<(s: SyncStatus) => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l(status));
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function onSyncStatus(l: (s: SyncStatus) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export async function refreshPending(): Promise<void> {
  const pending = await pendingCount();
  const lastSyncedAt = await getMeta('last_synced_at');
  setStatus({ pending, lastSyncedAt });
}

let running: Promise<void> | null = null;

/** Pushes the outbox, then pulls remote changes. Safe to call often. */
export function syncNow(opts: { online: boolean }): Promise<void> {
  if (running) return running;
  running = (async () => {
    try {
      const user = currentUser();
      if (!supabase || user.id === LOCAL_USER_ID) {
        await refreshPending();
        setStatus({ state: 'local' });
        return;
      }
      if (!opts.online) {
        await refreshPending();
        setStatus({ state: 'offline' });
        return;
      }
      setStatus({ state: 'syncing', error: null });
      await push();
      const changed = await pull();
      const now = new Date().toISOString();
      await setMeta('last_synced_at', now);
      await refreshPending();
      setStatus({ state: 'idle', lastSyncedAt: now });
      if (changed) notifyChanged();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('[sync]', msg);
      await refreshPending();
      setStatus({ state: 'error', error: msg });
    } finally {
      running = null;
    }
  })();
  return running;
}

async function push(): Promise<void> {
  const db = await getDb();
  const queued = await db.getAllAsync<{ seq: number; tbl: string; row_id: string }>('SELECT seq, tbl, row_id FROM outbox ORDER BY seq');
  if (queued.length === 0) return;
  const maxSeq = queued[queued.length - 1].seq;
  for (const table of TABLE_ORDER) {
    const ids = [...new Set(queued.filter((q) => q.tbl === table).map((q) => q.row_id))];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const rows = await db.getAllAsync<Record<string, unknown>>(
        `SELECT ${columnsOf(table).join(',')} FROM ${table} WHERE id IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
      if (rows.length === 0) continue;
      const { error } = await supabase!.from(table).upsert(rows, { onConflict: 'id' });
      if (error) throw new Error(`${table}: ${error.message}`);
    }
  }
  await db.runAsync('DELETE FROM outbox WHERE seq <= ?', maxSeq);
}

async function pull(): Promise<boolean> {
  const db = await getDb();
  let changed = false;
  for (const table of TABLE_ORDER) {
    const key = `pull_cursor:${table}`;
    let cursor = (await getMeta(key)) ?? '1970-01-01T00:00:00Z';
    for (;;) {
      const { data, error } = await supabase!
        .from(table)
        .select('*')
        .gt('server_updated_at', cursor)
        .order('server_updated_at', { ascending: true })
        .limit(500);
      if (error) throw new Error(`${table}: ${error.message}`);
      const rows = (data ?? []) as Record<string, unknown>[];
      for (const r of rows) {
        if (await applyRemote(table, r)) changed = true;
      }
      if (rows.length > 0) {
        cursor = String(rows[rows.length - 1].server_updated_at);
        await setMeta(key, cursor);
      }
      if (rows.length < 500) break;
    }
  }
  return changed;
}

const TIMESTAMP_COLS = ['created_at', 'updated_at', 'deleted_at', 'spent_at'];

async function applyRemote(table: SyncTable, remote: Record<string, unknown>): Promise<boolean> {
  const db = await getDb();
  const id = String(remote.id);
  // Postgres returns '…+00:00' (and microseconds); store everything as JS ISO strings.
  for (const c of TIMESTAMP_COLS) {
    if (typeof remote[c] === 'string') remote[c] = new Date(remote[c] as string).toISOString();
  }
  const local = await db.getFirstAsync<{ updated_at: string | null }>(`SELECT updated_at FROM ${table} WHERE id = ?`, id);
  if (local) {
    const pending = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM outbox WHERE tbl = ? AND row_id = ?', table, id);
    const lt = local.updated_at ? Date.parse(local.updated_at) : 0;
    const rt = remote.updated_at ? Date.parse(String(remote.updated_at)) : 0;
    if ((pending?.n ?? 0) > 0 && lt > rt) return false; // our unsent edit wins; it is pushed next time
    if (lt === rt && (pending?.n ?? 0) === 0) return false;
  }
  const cols = columnsOf(table);
  const values = cols.map((c) => {
    const v = remote[c];
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v as string | number;
  });
  await db.runAsync(
    `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})
     ON CONFLICT(id) DO UPDATE SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}`,
    values,
  );
  return true;
}

/** Forces the next pull to fetch everything again (after joining a trip or switching accounts). */
export async function resetPullCursors(): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM meta WHERE key LIKE 'pull_cursor:%'");
}

/**
 * When someone used the app offline-only and then signs in, their local
 * rows are re-owned by the real account and queued for upload.
 */
export async function claimLocalData(userId: string, name: string): Promise<void> {
  const db = await getDb();
  const owned = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM trips WHERE owner_id = ?', LOCAL_USER_ID);
  if (!owned?.n) return;
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE trips SET owner_id = ? WHERE owner_id = ?', userId, LOCAL_USER_ID);
    await db.runAsync('UPDATE trip_members SET user_id = ?, user_name = ? WHERE user_id = ?', userId, name, LOCAL_USER_ID);
    for (const table of TABLE_ORDER) {
      await db.runAsync(`UPDATE ${table} SET created_by = ? WHERE created_by = ?`, userId, LOCAL_USER_ID);
      await db.runAsync(`UPDATE ${table} SET updated_by = ?, updated_at = ? WHERE updated_by = ?`, userId, now, LOCAL_USER_ID);
      await db.runAsync(
        `INSERT INTO outbox (tbl, row_id, queued_at) SELECT ?, id, ? FROM ${table} WHERE created_by = ? OR updated_by = ?`,
        table, now, userId, userId,
      );
    }
    await db.runAsync("UPDATE spendings SET created_by_name = ? WHERE created_by_name = 'Me'", name);
  });
  notifyChanged();
}

export async function joinTrip(code: string, name: string): Promise<string> {
  if (!supabase) throw new Error('No server configured.');
  const { data, error } = await supabase.rpc('join_trip', { p_code: code.trim().toUpperCase(), p_name: name });
  if (error) throw new Error(error.message);
  await resetPullCursors();
  return String(data);
}
