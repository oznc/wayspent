// All instants are stored as ISO strings in UTC. "Wall" times are local
// clock times of a location, formatted 'YYYY-MM-DDTHH:mm'. Conversion between
// the two happens only here, so nothing gets shifted twice.

export type WallParts = { y: number; m: number; d: number; h: number; mi: number; s: number };

const fmtCache = new Map<string, Intl.DateTimeFormat>();

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function formatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Wall-clock parts of an instant in a time zone. */
export function partsInZone(date: Date, tz: string): WallParts {
  try {
    const parts = formatter(tz).formatToParts(date);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
    let h = get('hour');
    if (h === 24) h = 0;
    return { y: get('year'), m: get('month'), d: get('day'), h, mi: get('minute'), s: get('second') };
  } catch {
    return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate(), h: date.getHours(), mi: date.getMinutes(), s: date.getSeconds() };
  }
}

/** Offset of a time zone from UTC at a given instant, in minutes. */
export function offsetMinutes(date: Date, tz: string): number {
  const p = partsInZone(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

const pad = (n: number, l = 2) => String(n).padStart(l, '0');

export function parseWall(wall: string): WallParts {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(wall);
  if (!m) throw new Error(`Invalid local time: ${wall}`);
  return { y: +m[1], m: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, s: 0 };
}

export function wallString(p: WallParts): string {
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}

/** Converts a wall-clock time in a zone to a UTC instant (handles DST). */
export function wallToUtc(wall: string, tz: string): Date {
  const p = parseWall(wall);
  const guess = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, 0);
  const t1 = guess - offsetMinutes(new Date(guess), tz) * 60000;
  const t2 = guess - offsetMinutes(new Date(t1), tz) * 60000;
  return new Date(t2);
}

export function utcToWall(iso: string | Date, tz: string): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return wallString(partsInZone(d, tz));
}

/** 'YYYY-MM-DD' of an instant in a zone. */
export function dayKey(iso: string | Date, tz: string): string {
  return utcToWall(iso, tz).slice(0, 10);
}

export function formatWall(wall: string, withTime = true): string {
  const p = parseWall(wall);
  const date = `${pad(p.d)}.${pad(p.m)}.${p.y}`;
  return withTime ? `${date} ${pad(p.h)}:${pad(p.mi)}` : date;
}

export function formatInZone(iso: string, tz: string, withTime = true): string {
  return formatWall(utcToWall(iso, tz), withTime);
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function weekdayOfDay(day: string): string {
  const p = parseWall(day);
  return WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
}

export function todayIso(): string {
  return new Date().toISOString();
}

export function addDays(day: string, n: number): string {
  const p = parseWall(day);
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function shortZoneName(tz: string): string {
  const parts = tz.split('/');
  return parts[parts.length - 1].replace(/_/g, ' ');
}

export const COMMON_TIME_ZONES = [
  'Europe/Amsterdam', 'Europe/London', 'Europe/Lisbon', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid',
  'Europe/Rome', 'Europe/Vienna', 'Europe/Zurich', 'Europe/Prague', 'Europe/Copenhagen', 'Europe/Stockholm',
  'Europe/Oslo', 'Europe/Helsinki', 'Europe/Warsaw', 'Europe/Budapest', 'Europe/Athens', 'Europe/Istanbul',
  'Europe/Dublin', 'Atlantic/Reykjavik', 'Africa/Casablanca', 'Africa/Cairo', 'Africa/Nairobi',
  'Africa/Johannesburg', 'Asia/Dubai', 'Asia/Qatar', 'Asia/Tehran', 'Asia/Karachi', 'Asia/Kolkata',
  'Asia/Kathmandu', 'Asia/Colombo', 'Asia/Dhaka', 'Asia/Yangon', 'Asia/Bangkok', 'Asia/Ho_Chi_Minh',
  'Asia/Jakarta', 'Asia/Kuala_Lumpur', 'Asia/Singapore', 'Asia/Manila', 'Asia/Hong_Kong', 'Asia/Shanghai',
  'Asia/Taipei', 'Asia/Seoul', 'Asia/Tokyo', 'Australia/Perth', 'Australia/Adelaide', 'Australia/Sydney',
  'Australia/Brisbane', 'Pacific/Auckland', 'Pacific/Fiji', 'Pacific/Honolulu', 'America/Anchorage',
  'America/Los_Angeles', 'America/Vancouver', 'America/Denver', 'America/Phoenix', 'America/Chicago',
  'America/Mexico_City', 'America/New_York', 'America/Toronto', 'America/Havana', 'America/Bogota',
  'America/Lima', 'America/Santiago', 'America/Buenos_Aires', 'America/Sao_Paulo', 'UTC',
];
