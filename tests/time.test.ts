import assert from 'node:assert/strict';
import { wallToUtc, utcToWall, dayKey, formatInZone, addDays, weekdayOfDay } from '../src/lib/time';
// 11:08 Dutch winter time = 10:08 UTC
assert.equal(wallToUtc('2026-12-12T11:08', 'Europe/Amsterdam').toISOString(), '2026-12-12T10:08:00.000Z');
// Hong Kong 21:32 = 13:32 UTC (the ODC bug case)
assert.equal(utcToWall('2026-12-08T13:32:00Z', 'Asia/Hong_Kong'), '2026-12-08T21:32');
assert.equal(formatInZone('2026-12-08T13:32:00Z', 'Asia/Hong_Kong'), '08.12.2026 21:32');
// Tokyo
assert.equal(utcToWall('2026-12-12T10:08:00Z', 'Asia/Tokyo'), '2026-12-12T19:08');
// DST: Amsterdam summer (+2), and the spring-forward day
assert.equal(wallToUtc('2026-07-01T12:00', 'Europe/Amsterdam').toISOString(), '2026-07-01T10:00:00.000Z');
assert.equal(wallToUtc('2026-03-29T12:00', 'Europe/Amsterdam').toISOString(), '2026-03-29T10:00:00.000Z');
assert.equal(wallToUtc('2026-03-28T12:00', 'Europe/Amsterdam').toISOString(), '2026-03-28T11:00:00.000Z');
// round trip without drift across many instants and zones
for (const tz of ['Europe/Amsterdam','Asia/Tokyo','America/New_York','Asia/Kathmandu','Australia/Adelaide']) {
  for (let i = 0; i < 400; i++) {
    const t = new Date(Date.UTC(2026, 0, 1) + i * 22 * 3600e3 + 7 * 60e3);
    t.setUTCSeconds(0, 0);
    const w = utcToWall(t, tz);
    const back = wallToUtc(w, tz).getTime();
    // ambiguous fall-back hour may map to either instant; otherwise exact
    if (back !== t.getTime()) assert.equal(Math.abs(back - t.getTime()), 3600e3, `${tz} ${t.toISOString()}`);
  }
}
// day key across midnight: 23:30 UTC is next day in Hanoi
assert.equal(dayKey('2026-11-16T23:30:00Z', 'Asia/Ho_Chi_Minh'), '2026-11-17');
assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.equal(weekdayOfDay('2026-12-08'), 'Tuesday');
console.log('time tests passed');
