import { dayKey, deviceTimeZone, wallToUtc } from './time';
import type { Currency, Location, Spending, TripData } from './types';

export type ResolvedStop = { location: Location; startUtc: number };

/** Stops sorted by their arrival instant (arrival is local time of the stop's city). */
export function resolvedStops(data: TripData): ResolvedStop[] {
  const out: ResolvedStop[] = [];
  for (const s of data.stops) {
    const loc = data.locations.find((l) => l.id === s.location_id);
    if (!loc) continue;
    out.push({ location: loc, startUtc: wallToUtc(s.arrival_local, loc.time_zone).getTime() });
  }
  return out.sort((a, b) => a.startUtc - b.startUtc);
}

/** The city you are in at an instant: the last stop that started before it. */
export function locationAt(data: TripData, at: Date): Location | null {
  const stops = resolvedStops(data);
  if (stops.length === 0) return data.locations[0] ?? null;
  let current = stops[0].location;
  for (const s of stops) {
    if (s.startUtc <= at.getTime()) current = s.location;
    else break;
  }
  return current;
}

export function currencyOfLocation(data: TripData, loc: Location | null): Currency | null {
  if (loc?.currency_id) {
    const c = data.currencies.find((x) => x.id === loc.currency_id);
    if (c) return c;
  }
  return data.currencies.find((c) => c.code === data.trip.home_currency) ?? data.currencies[0] ?? null;
}

/** Time zone used to show a spending: its city's, else the device's. */
export function zoneOfSpending(data: TripData, s: Pick<Spending, 'location_id'>): string {
  const loc = data.locations.find((l) => l.id === s.location_id);
  return loc?.time_zone ?? deviceTimeZone();
}

export function localDayOfSpending(data: TripData, s: Pick<Spending, 'location_id' | 'spent_at'>): string {
  return dayKey(s.spent_at, zoneOfSpending(data, s));
}
