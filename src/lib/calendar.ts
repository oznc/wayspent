import * as Calendar from 'expo-calendar/legacy';
import { addDays, utcToWall } from './time';
import type { Location, Trip } from './types';

export type StopProposal = {
  location: Location;
  arrival_local: string;
  departure_local: string | null;
  events: string[];
  calendar_event_id: string | null;
};

export type CalendarResult =
  | { ok: true; proposals: StopProposal[]; missing: Location[]; eventCount: number }
  | { ok: false; reason: 'denied' | 'no-dates' | 'no-calendars' | 'error'; message: string };

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/**
 * Looks through the calendars on the phone (including synced Google and
 * Outlook accounts) for events within the trip dates whose title or location
 * mentions one of the trip's cities, and proposes a stop per city.
 */
export async function findStopsInCalendar(trip: Trip, locations: Location[]): Promise<CalendarResult> {
  if (!trip.start_date || !trip.end_date) {
    return { ok: false, reason: 'no-dates', message: 'Enter the trip dates first.' };
  }
  try {
    const perm = await Calendar.requestCalendarPermissionsAsync();
    if (perm.status !== 'granted') {
      return { ok: false, reason: 'denied', message: 'Calendar access was not allowed. You can enter the dates yourself.' };
    }
    const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    if (calendars.length === 0) {
      return { ok: false, reason: 'no-calendars', message: 'No calendars on this phone. Add a calendar account, or enter the dates yourself below.' };
    }
    const { from, to } = calendarWindow(trip);
    const raw = await Calendar.getEventsAsync(calendars.map((c) => c.id), from, to);
    const events: CalEvent[] = raw.map((e) => ({
      id: e.id ?? null, title: e.title ?? '', location: e.location ?? '',
      start: new Date(e.startDate), end: new Date(e.endDate), allDay: Boolean(e.allDay),
    }));
    return proposeStops(trip, locations, events);
  } catch (e) {
    return { ok: false, reason: 'error', message: `Could not read the calendar (${e instanceof Error ? e.message : String(e)}). Enter the dates yourself below.` };
  }
}

/** A calendar event from any source: the phone, Google Calendar or Outlook. */
export type CalEvent = { id: string | null; title: string; location: string; start: Date; end: Date; allDay: boolean };

/** The period searched for events: a day before the trip until two days after. */
export function calendarWindow(trip: Trip): { from: Date; to: Date } {
  return {
    from: new Date(`${addDays(trip.start_date!, -1)}T00:00:00Z`),
    to: new Date(`${addDays(trip.end_date!, 2)}T00:00:00Z`),
  };
}

/** Proposes a stop per city from the events whose title or location mentions that city. */
export function proposeStops(trip: Trip, locations: Location[], events: CalEvent[]): CalendarResult {
  const proposals: StopProposal[] = [];
  const missing: Location[] = [];
  for (const loc of locations) {
    const name = fold(loc.name);
    const matches = events.filter((e) => fold(`${e.title} ${e.location}`).includes(name));
    if (matches.length === 0) {
      missing.push(loc);
      continue;
    }
    const first = matches.reduce((a, b) => (b.start < a.start ? b : a));
    const start = first.start;
    const end = new Date(Math.max(...matches.map((e) => e.end.getTime())));
    // All-day events carry no time: assume arrival in the afternoon.
    const arrival = first.allDay ? `${start.toISOString().slice(0, 10)}T14:00` : utcToWall(start, loc.time_zone);
    const departure = first.allDay ? `${addDays(end.toISOString().slice(0, 10), -1)}T12:00` : utcToWall(end, loc.time_zone);
    proposals.push({
      location: loc,
      arrival_local: arrival,
      departure_local: departure,
      events: matches.slice(0, 3).map((e) => e.title || '(no title)'),
      calendar_event_id: first.id,
    });
  }
  proposals.sort((a, b) => a.arrival_local.localeCompare(b.arrival_local));
  // The first stop of the trip starts at midnight so early spendings resolve too.
  if (proposals[0] && trip.start_date && proposals[0].arrival_local.slice(0, 10) <= trip.start_date) {
    proposals[0] = { ...proposals[0], arrival_local: `${trip.start_date}T00:00` };
  }
  return { ok: true, proposals, missing, eventCount: events.length };
}
