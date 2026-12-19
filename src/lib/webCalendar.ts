import { calendarWindow, CalEvent, CalendarResult, proposeStops } from './calendar';
import type { Location, Trip } from './types';

// Web only: reads events from Google Calendar or Outlook (Microsoft 365 / outlook.com) with a short-lived,
// read-only access token. Sign-in happens in a pop-up; the token is never stored.
//
// The pop-up returns to /oauth-callback on this site, which hands the token back through localStorage:
// the page is cross-origin isolated (needed by the browser database), so the pop-up can't reach window.opener.

export type CalendarProvider = 'google' | 'microsoft';

const GOOGLE_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const MICROSOFT_CLIENT_ID = process.env.EXPO_PUBLIC_MICROSOFT_CLIENT_ID ?? '';
export const OAUTH_RESULT_KEY = 'wayspent-oauth-result';

export function providerConfigured(p: CalendarProvider): boolean {
  return Boolean(p === 'google' ? GOOGLE_CLIENT_ID : MICROSOFT_CLIENT_ID);
}

export const PROVIDER_NAME: Record<CalendarProvider, string> = { google: 'Google Calendar', microsoft: 'Outlook' };

function authUrl(p: CalendarProvider, state: string): string {
  const redirect = `${window.location.origin}/oauth-callback`;
  const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
  if (p === 'google') {
    return `https://accounts.google.com/o/oauth2/v2/auth?${q({
      client_id: GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'token', state,
      scope: 'https://www.googleapis.com/auth/calendar.readonly', include_granted_scopes: 'true', prompt: 'select_account',
    })}`;
  }
  return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${q({
    client_id: MICROSOFT_CLIENT_ID, redirect_uri: redirect, response_type: 'token', response_mode: 'fragment', state,
    scope: 'https://graph.microsoft.com/Calendars.Read', nonce: state, prompt: 'select_account',
  })}`;
}

/**
 * Opens the provider's sign-in pop-up. Call this straight from a button press: browsers only allow
 * pop-ups opened directly by a click. Resolves with an access token, or rejects if cancelled.
 */
export function signIn(p: CalendarProvider): Promise<string> {
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  localStorage.removeItem(OAUTH_RESULT_KEY);
  const popup = window.open(authUrl(p, state), 'wayspent-calendar', 'width=520,height=680');
  if (!popup) return Promise.reject(new Error('The sign-in window was blocked. Allow pop-ups for this site and try again.'));
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      const raw = localStorage.getItem(OAUTH_RESULT_KEY);
      if (raw) {
        const params = new URLSearchParams(JSON.parse(raw).hash.replace(/^#/, ''));
        if (params.get('state') === state) {
          localStorage.removeItem(OAUTH_RESULT_KEY);
          cleanup();
          const token = params.get('access_token');
          if (token) resolve(token);
          else reject(new Error(params.get('error_description') ?? params.get('error') ?? 'Sign-in was cancelled.'));
          return;
        }
      }
      if (Date.now() - started > 5 * 60_000) {
        cleanup();
        reject(new Error('Sign-in took too long. Try again.'));
      }
    };
    const onStorage = (e: StorageEvent) => e.key === OAUTH_RESULT_KEY && check();
    const timer = setInterval(check, 500);
    const cleanup = () => {
      clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
    window.addEventListener('storage', onStorage);
  });
}

async function getJson(url: string, token: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, ...headers } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

export type WebCalendar = { id: string; name: string; color: string | null; primary: boolean };

/** Lists the calendars of the signed-in account, primary first. */
export async function listWebCalendars(p: CalendarProvider, token: string): Promise<WebCalendar[]> {
  const cals: WebCalendar[] = [];
  if (p === 'google') {
    const list = await getJson('https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader', token);
    for (const c of list.items ?? []) {
      cals.push({ id: c.id, name: c.summaryOverride ?? c.summary ?? c.id, color: c.backgroundColor ?? null, primary: Boolean(c.primary) });
    }
  } else {
    let url: string | null = 'https://graph.microsoft.com/v1.0/me/calendars?$select=id,name,hexColor,isDefaultCalendar&$top=100';
    while (url) {
      const data: any = await getJson(url, token);
      for (const c of data.value ?? []) {
        cals.push({ id: c.id, name: c.name ?? 'Calendar', color: c.hexColor || null, primary: Boolean(c.isDefaultCalendar) });
      }
      url = data['@odata.nextLink'] ?? null;
    }
  }
  return cals.sort((a, b) => Number(b.primary) - Number(a.primary));
}

async function googleEvents(token: string, calendarIds: string[], from: Date, to: Date): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  for (const id of calendarIds) {
    const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', maxResults: '500' });
    const data = await getJson(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(id)}/events?${q}`, token);
    for (const e of data?.items ?? []) {
      if (e.status === 'cancelled') continue;
      const allDay = Boolean(e.start?.date);
      out.push({
        id: e.id ?? null, title: e.summary ?? '', location: e.location ?? '', allDay,
        start: new Date(allDay ? `${e.start.date}T00:00:00Z` : e.start.dateTime),
        end: new Date(allDay ? `${e.end.date}T00:00:00Z` : e.end.dateTime),
      });
    }
  }
  return out;
}

async function microsoftEvents(token: string, calendarIds: string[], from: Date, to: Date): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  for (const id of calendarIds) {
    let url: string | null = `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(id)}/calendarView?${new URLSearchParams({
      startDateTime: from.toISOString(), endDateTime: to.toISOString(), $top: '200',
      $select: 'id,subject,location,start,end,isAllDay,isCancelled',
    })}`;
    while (url) {
      const data: any = await getJson(url, token, { Prefer: 'outlook.timezone="UTC"' });
      for (const e of data.value ?? []) {
        if (e.isCancelled) continue;
        out.push({
          id: e.id ?? null, title: e.subject ?? '', location: e.location?.displayName ?? '', allDay: Boolean(e.isAllDay),
          start: new Date(`${e.start.dateTime.slice(0, 19)}Z`), end: new Date(`${e.end.dateTime.slice(0, 19)}Z`),
        });
      }
      url = data['@odata.nextLink'] ?? null;
    }
  }
  return out;
}

/** Reads the events within the trip dates from the chosen calendars and proposes stops. */
export async function findStopsInWebCalendar(
  p: CalendarProvider, token: string, calendarIds: string[], trip: Trip, locations: Location[],
): Promise<CalendarResult> {
  if (!trip.start_date || !trip.end_date) return { ok: false, reason: 'no-dates', message: 'Enter the trip dates first.' };
  try {
    const { from, to } = calendarWindow(trip);
    const events = p === 'google' ? await googleEvents(token, calendarIds, from, to) : await microsoftEvents(token, calendarIds, from, to);
    return proposeStops(trip, locations, events);
  } catch (e) {
    return { ok: false, reason: 'error', message: `Could not read ${PROVIDER_NAME[p]} (${e instanceof Error ? e.message : String(e)}). Enter the dates yourself below.` };
  }
}
