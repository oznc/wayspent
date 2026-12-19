import assert from 'node:assert/strict';
import { locationAt, localDayOfSpending } from '../src/lib/stops';
const loc = (id: string, name: string, tz: string) => ({ id, name, time_zone: tz, trip_id: 't', currency_id: null, color: null, sort: 0 } as any);
const stop = (location_id: string, arrival_local: string) => ({ id: location_id + arrival_local, trip_id: 't', location_id, arrival_local, departure_local: null } as any);
const data: any = {
  trip: { id: 't', home_currency: 'EUR' }, currencies: [], types: [],
  locations: [loc('han', 'Hanoi', 'Asia/Ho_Chi_Minh'), loc('hk', 'Hong Kong', 'Asia/Hong_Kong'), loc('tyo', 'Tokyo', 'Asia/Tokyo')],
  stops: [stop('han', '2026-11-16T00:00'), stop('hk', '2026-11-25T14:00'), stop('tyo', '2026-11-29T14:00')],
};
// Travel day: morning in Hanoi still counts as Hanoi... (HK arrival 14:00 HK time = 06:00 UTC)
assert.equal(locationAt(data, new Date('2026-11-25T05:59:00Z')).name, 'Hanoi');
assert.equal(locationAt(data, new Date('2026-11-25T06:00:00Z')).name, 'Hong Kong');
assert.equal(locationAt(data, new Date('2026-12-01T00:00:00Z')).name, 'Tokyo');
// Before the first stop -> first city
assert.equal(locationAt(data, new Date('2026-11-01T00:00:00Z')).name, 'Hanoi');
assert.equal(localDayOfSpending(data, { location_id: 'tyo', spent_at: '2026-11-30T16:00:00Z' }), '2026-12-01');
console.log('stops tests passed');
