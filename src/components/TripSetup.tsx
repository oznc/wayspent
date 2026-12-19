import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { showAlert, showToast } from '../lib/dialogs';
import { CalendarResult, findStopsInCalendar, StopProposal } from '../lib/calendar';
import {
  CalendarProvider, findStopsInWebCalendar, listWebCalendars, PROVIDER_NAME, providerConfigured, signIn, WebCalendar,
} from '../lib/webCalendar';
import { useQuery } from '../lib/events';
import {
  copyTripSetup, createTrip, CURRENCY_CODES, CURRENCY_TIME_ZONE, currencyInfo, deleteTrip, getTripData, listMembers, listSpendings, listTrips,
  LOCATION_COLORS, save, softDelete, softDeleteAllSpendings,
} from '../lib/repo';
import { useAuth } from '../lib/auth';
import { createTripFromPlan, downloadSampleInBrowser, pickExcelPlan, saveSampleExcel, shareSampleExcel } from '../lib/importTrip';
import { useTheme } from '../lib/theme';
import { addDays, COMMON_TIME_ZONES, formatWall, isValidTimeZone, shortZoneName } from '../lib/time';
import type { Currency, Location, Spending, SpendingType, Trip, TripData, TripMember, TripStop } from '../lib/types';
import { Body, Button, Card, DateTimeField, Field, Label, Muted, Pill, Select, Title } from './ui';

const STEPS = ['Basics', 'Currencies', 'Cities', 'Stops', 'Payment types'];

export function TripSetup({ tripId, initialStep = 0 }: { tripId?: string; initialStep?: number }) {
  const { colors } = useTheme();
  const [step, setStep] = useState(tripId ? initialStep : 0);
  const { data } = useQuery(() => (tripId ? getTripData(tripId) : Promise.resolve(null)), [tripId], null as TripData | null);
  const stepBar = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const chipX = useRef<number[]>([]);

  // Keep the active step's chip in view (the last steps are off-screen on a phone).
  useEffect(() => {
    const t = setTimeout(() => {
      if (step === STEPS.length - 1) stepBar.current?.scrollToEnd({ animated: true });
      else stepBar.current?.scrollTo({ x: Math.max(0, (chipX.current[step] ?? 0) - 24), animated: true });
    }, 50);
    return () => clearTimeout(t);
  }, [step]);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView ref={stepBar} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
        {STEPS.map((s, i) => {
          const active = i === step;
          const enabled = Boolean(tripId) || i === 0;
          return (
            <Pressable
              key={s}
              disabled={!enabled}
              onPress={() => setStep(i)}
              onLayout={(e) => { chipX.current[i] = e.nativeEvent.layout.x; }}
              style={{
                paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
                backgroundColor: active ? colors.primary : colors.input, borderWidth: 1,
                borderColor: active ? colors.primary : colors.inputBorder, opacity: enabled ? 1 : 0.4,
              }}
            >
              <Text style={{ color: active ? colors.primaryText : colors.text, fontWeight: '700' }}>{`${i + 1}. ${s}`}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 12, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        {step === 0 && <BasicsStep data={data} onCreated={(id) => router.replace({ pathname: '/trip/[id]/setup', params: { id, step: '1' } })} />}
        {step === 1 && data && <CurrenciesStep data={data} />}
        {step === 2 && data && <CitiesStep data={data} />}
        {step === 3 && data && <StopsStep data={data} />}
        {step === 4 && data && <TypesStep data={data} />}
        {tripId && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {step > 0 && <Button kind="secondary" title="Back" onPress={() => setStep(step - 1)} style={{ flex: 1 }} />}
            {step < STEPS.length - 1 ? (
              <Button title="Next" onPress={() => setStep(step + 1)} style={{ flex: 1 }} />
            ) : (
              <Button title="Done" onPress={() => router.replace({ pathname: '/trip/[id]', params: { id: tripId } })} style={{ flex: 1 }} />
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// ---------- 1. Basics ----------

function BasicsStep({ data, onCreated }: { data: TripData | null; onCreated: (id: string) => void }) {
  const { colors } = useTheme();
  const today = new Date().toISOString().slice(0, 10);
  const [name, setName] = useState(data?.trip.name ?? '');
  const [start, setStart] = useState(data?.trip.start_date ?? today);
  const [end, setEnd] = useState(data?.trip.end_date ?? addDays(today, 14));
  const [home, setHome] = useState(data?.trip.home_currency ?? 'EUR');
  const [busy, setBusy] = useState(false);
  const { data: members } = useQuery(() => (data ? listMembers(data.trip.id) : Promise.resolve([])), [data?.trip.id], [] as TripMember[]);

  useEffect(() => {
    if (data) {
      setName(data.trip.name);
      setStart(data.trip.start_date ?? today);
      setEnd(data.trip.end_date ?? today);
      setHome(data.trip.home_currency);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.trip.id]);

  const valid = name.trim().length > 0 && start <= end;
  const submit = async () => {
    setBusy(true);
    try {
      if (data) {
        await save<Trip>('trips', { id: data.trip.id, name: name.trim(), start_date: start, end_date: end });
        showToast('Trip saved');
      } else {
        const t = await createTrip({ name: name.trim(), start_date: start, end_date: end, home_currency: home });
        onCreated(t.id);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!data && <ImportFromExcel />}
      <Card>
        <Title>Trip</Title>
        <Label>Name</Label>
        <Field value={name} onChangeText={setName} placeholder="e.g. Japan 2027" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Label>First day</Label>
            <DateTimeField mode="date" value={`${start}T00:00`} onChange={(w) => setStart(w.slice(0, 10))} />
          </View>
          <View style={{ flex: 1 }}>
            <Label>Last day</Label>
            <DateTimeField mode="date" value={`${end}T00:00`} onChange={(w) => setEnd(w.slice(0, 10))} />
          </View>
        </View>
        {start > end && <Text style={{ color: colors.danger, marginTop: 6 }}>The last day is before the first day.</Text>}
        <Label>Home currency</Label>
        {data ? (
          <Muted>{home} · totals and charts are shown in this currency</Muted>
        ) : (
          <Select value={home} onChange={(v) => v && setHome(v)} searchable title="Home currency"
            options={CURRENCY_CODES.map((c) => ({ value: c, label: `${c} · ${currencyInfo(c).name}` }))} />
        )}
        <Button title={data ? 'Save' : 'Create trip'} onPress={submit} busy={busy} disabled={!valid} style={{ marginTop: 16 }} />
      </Card>
      {data && (
        <Card>
          <Title>Travellers</Title>
          {members.map((m) => (
            <Body key={m.id} style={{ marginBottom: 4 }}>
              {m.user_name ?? 'Someone'} {m.role === 'owner' ? '· owner' : ''}
            </Body>
          ))}
          <Label>Invite code</Label>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: 4 }}>{data.trip.invite_code}</Text>
            <Button small kind="secondary" title="Share" onPress={() => void Share.share({ message: `Join my trip "${data.trip.name}" in Wayspent with code ${data.trip.invite_code}` })} />
          </View>
          <Muted style={{ marginTop: 6 }}>Your travel partner signs in, taps "Join with code" and enters this code. The trip must have synced once.</Muted>
        </Card>
      )}
      {data && <DangerZone data={data} />}
    </>
  );
}

function ImportFromExcel() {
  const [busy, setBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const sample = () =>
    Platform.OS === 'web' ? downloadSampleInBrowser() : showAlert('Sample Excel', 'Save the sample file on your phone, or share it (to open it in Excel or Sheets, or save it to Drive).', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Share', onPress: () => void withSample(shareSampleExcel) },
      {
        text: 'Save', onPress: () => void withSample(async () => {
          const name = await saveSampleExcel();
          if (name) showToast(`${name} saved`);
        }),
      },
    ]);
  const withSample = async (fn: () => Promise<unknown>) => {
    setSampleBusy(true);
    try {
      await fn();
    } catch (e) {
      showAlert('Could not get the sample', e instanceof Error ? e.message : String(e));
    } finally {
      setSampleBusy(false);
    }
  };
  const run = async () => {
    setBusy(true);
    try {
      const plan = await pickExcelPlan();
      if (!plan) return;
      const trip = await createTripFromPlan(plan);
      router.replace({ pathname: '/trip/[id]', params: { id: trip.id } });
      const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
      showAlert(
        'Trip imported',
        `"${plan.name}" was created with ${n(plan.spendings.length, 'spending')}, ${n(plan.currencies.length, 'currency').replace('currencys', 'currencies')}, ` +
          `${n(plan.locations.length, 'city').replace('citys', 'cities')}, ${n(plan.stops.length, 'stop')} and ${n(plan.types.length, 'payment type')}.` +
          (plan.skipped ? `\n\n${n(plan.skipped, 'row')} could not be read and ${plan.skipped === 1 ? 'was' : 'were'} skipped.` : '') +
          '\n\nYou can rename it or change anything in Setup.',
      );
    } catch (e) {
      showAlert('Import failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Title>Import from Excel</Title>
      <Muted>Pick an Excel export of spendings. The trip is created with its currencies, cities, stops, payment types and spendings, and gets a name you can change later.</Muted>
      <Button kind="secondary" title="Import from Excel" onPress={run} busy={busy} style={{ marginTop: 12 }} />
      <Button kind="ghost" title="⇩  Download sample Excel" onPress={sample} busy={sampleBusy} style={{ marginTop: 4 }} />
    </Card>
  );
}

function DangerZone({ data }: { data: TripData }) {
  const { user } = useAuth();
  const { data: spendings } = useQuery(() => listSpendings(data.trip.id), [data.trip.id], [] as Spending[]);
  const isOwner = data.trip.owner_id === user.id;
  const n = spendings.length;

  const removeSpendings = () =>
    showAlert('Remove all spendings?', `This removes all ${n} spendings of "${data.trip.name}" for everyone in the trip. The trip setup stays. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove all', style: 'destructive', onPress: () => void softDeleteAllSpendings(data.trip.id) },
    ]);

  const removeTrip = () =>
    showAlert('Delete this trip?', `"${data.trip.name}"${n ? ` and its ${n} spending${n === 1 ? '' : 's'}` : ''} will be deleted for everyone in the trip. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete trip', style: 'destructive',
        onPress: async () => {
          await deleteTrip(data.trip.id);
          router.dismissTo('/');
        },
      },
    ]);

  return (
    <Card>
      <Title>Delete</Title>
      <Button kind="danger" title={`Remove all spendings (${n})`} onPress={removeSpendings} disabled={n === 0} style={{ marginTop: 4 }} />
      {isOwner ? (
        <Button kind="danger" title="Delete trip" onPress={removeTrip} style={{ marginTop: 10 }} />
      ) : (
        <Muted style={{ marginTop: 10 }}>Only the person who created the trip can delete it.</Muted>
      )}
    </Card>
  );
}

// ---------- 2. Currencies ----------

function CopyFromTrip({ data }: { data: TripData }) {
  const { user } = useAuth();
  const { data: trips } = useQuery(listTrips, [user.id], [] as Trip[]);
  const others = trips.filter((t) => t.id !== data.trip.id);
  const [from, setFrom] = useState<string | null>(null);
  if (others.length === 0) return null;
  return (
    <Card>
      <Title>Copy from an earlier trip</Title>
      <Muted>Copies its currencies, cities and payment types. Stops are not copied.</Muted>
      <Select value={from} onChange={setFrom} placeholder="Choose a trip" options={others.map((t) => ({ value: t.id, label: t.name }))} style={{ marginTop: 10 }} />
      <Button small title="Copy" disabled={!from} onPress={() => from && void copyTripSetup(from, data.trip.id)} style={{ marginTop: 10 }} />
    </Card>
  );
}

function CurrenciesStep({ data }: { data: TripData }) {
  const [adding, setAdding] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const home = data.trip.home_currency;
  const available = CURRENCY_CODES.filter((c) => !data.currencies.some((x) => x.code === c));
  // Only currencies without an average rate yet; rates entered earlier are kept.
  const missing = data.currencies.filter((c) => c.code !== home && !(c.avg_rate && c.avg_rate > 0));

  const add = async (code: string) => {
    const info = currencyInfo(code);
    await save<Currency>('currencies', {
      trip_id: data.trip.id, code, name: info.name, symbol: info.symbol, decimals: info.decimals,
      avg_rate: code === home ? 1 : null, sort: data.currencies.length,
    });
    setAdding(null);
  };

  const fillRates = async () => {
    setFetching(true);
    try {
      const res = await fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/eur.min.json');
      const json = (await res.json()) as { eur: Record<string, number> };
      const perEur = (c: string) => (c.toUpperCase() === 'EUR' ? 1 : json.eur[c.toLowerCase()]);
      const homeRate = perEur(home);
      for (const c of missing) {
        const r = perEur(c.code);
        if (r && homeRate) await save<Currency>('currencies', { id: c.id, avg_rate: Math.round((r / homeRate) * 10000) / 10000 });
      }
    } catch {
      showAlert('No rates', 'Could not fetch rates. Check the internet connection, or enter them yourself.');
    } finally {
      setFetching(false);
    }
  };

  return (
    <>
      <Card>
        <Title>Currencies</Title>
        <Muted>Every currency you'll pay with. The average rate is used when there's no daily rate.</Muted>
        {data.currencies.map((c) => (
          <CurrencyRow key={c.id} c={c} home={home} />
        ))}
        <Label>Add a currency</Label>
        <Select value={adding} onChange={(v) => v && void add(v)} searchable title="Add a currency" placeholder="Choose a currency"
          options={available.map((c) => ({ value: c, label: `${c} · ${currencyInfo(c).name}` }))} />
        {missing.length > 0 && (
          <Button small kind="secondary" title={`Fill missing average rate${missing.length > 1 ? 's' : ''} (${missing.map((c) => c.code).join(', ')}) from today's rates`}
            onPress={fillRates} busy={fetching} style={{ marginTop: 12 }} />
        )}
      </Card>
      <CopyFromTrip data={data} />
    </>
  );
}

function CurrencyRow({ c, home }: { c: Currency; home: string }) {
  const { colors } = useTheme();
  const [rate, setRate] = useState(c.avg_rate != null ? String(c.avg_rate) : '');
  useEffect(() => setRate(c.avg_rate != null ? String(c.avg_rate) : ''), [c.avg_rate]);
  const isHome = c.code === home;
  const commit = () => {
    const n = Number(rate.replace(',', '.'));
    void save<Currency>('currencies', { id: c.id, avg_rate: rate.trim() && n > 0 ? n : null });
  };
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 10, marginTop: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Body style={{ flex: 1, fontWeight: '700' }}>
          {c.code} <Muted>{c.name}</Muted>
        </Body>
        {isHome ? <Pill text="Home" /> : <Button small kind="ghost" title="Remove" onPress={() => void softDelete('currencies', c.id)} />}
      </View>
      {!isHome && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <Muted>1 {home} =</Muted>
          <Field value={rate} onChangeText={setRate} onEndEditing={commit} keyboardType="decimal-pad" placeholder="rate" style={{ flex: 1, paddingVertical: 6 }} />
          <Muted>{c.code}</Muted>
        </View>
      )}
    </View>
  );
}

// ---------- 3. Cities ----------

function zoneOptions(extra?: string) {
  const zones = [...new Set([...(extra ? [extra] : []), ...COMMON_TIME_ZONES])];
  return zones.map((z) => ({ value: z, label: shortZoneName(z), hint: z }));
}

function CitiesStep({ data }: { data: TripData }) {
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [currencyId, setCurrencyId] = useState<string | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const currencyOptions = data.currencies.map((c) => ({ value: c.id, label: c.code }));

  const pickCurrency = (id: string | null) => {
    setCurrencyId(id);
    const code = data.currencies.find((c) => c.id === id)?.code;
    if (code && !zone) setZone(CURRENCY_TIME_ZONE[code] ?? null);
  };

  const add = async () => {
    await save<Location>('locations', {
      trip_id: data.trip.id, name: name.trim(), currency_id: currencyId, time_zone: zone ?? 'UTC',
      color: LOCATION_COLORS[data.locations.length % LOCATION_COLORS.length], sort: data.locations.length,
    });
    setName('');
    setZone(null);
  };

  return (
    <>
      <Card>
        <Title>Cities</Title>
        <Muted>Each place you'll stay, with its currency and time zone. Spendings get the city you're in automatically.</Muted>
        {data.locations.map((l) => (
          <CityRow key={l.id} l={l} data={data} currencyOptions={currencyOptions} />
        ))}
      </Card>
      <Card>
        <Title>Add a city</Title>
        <Label>Name</Label>
        <Field value={name} onChangeText={setName} placeholder="e.g. Kyoto" />
        <Label>Currency</Label>
        <Select value={currencyId} onChange={pickCurrency} options={currencyOptions} placeholder="Choose a currency" />
        <Label>Time zone</Label>
        <Select value={zone} onChange={setZone} options={zoneOptions(zone ?? undefined)} searchable placeholder="Choose a time zone" />
        {data.currencies.length <= 1 && <Text style={{ color: colors.accent, marginTop: 8 }}>Tip: add the local currencies in step 2 first.</Text>}
        <Button title="Add city" onPress={add} disabled={!name.trim() || !zone} style={{ marginTop: 14 }} />
      </Card>
    </>
  );
}

function CityRow({ l, data, currencyOptions }: { l: Location; data: TripData; currencyOptions: { value: string; label: string }[] }) {
  const { colors } = useTheme();
  const [name, setName] = useState(l.name);
  useEffect(() => setName(l.name), [l.name]);
  const inUse = data.stops.some((s) => s.location_id === l.id);
  const remove = () => {
    if (inUse) {
      showAlert('City has stops', 'Remove its stops in step 4 first.');
      return;
    }
    void softDelete('locations', l.id);
  };
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 10, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: l.color ?? colors.primary }} />
        <Field value={name} onChangeText={setName} onEndEditing={() => name.trim() && void save<Location>('locations', { id: l.id, name: name.trim() })}
          style={{ flex: 1, paddingVertical: 6 }} />
        <Button small kind="ghost" title="Remove" onPress={remove} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Select value={l.currency_id} onChange={(v) => void save<Location>('locations', { id: l.id, currency_id: v })} options={currencyOptions} style={{ flex: 1 }} />
        <Select value={l.time_zone} onChange={(v) => v && isValidTimeZone(v) && void save<Location>('locations', { id: l.id, time_zone: v })}
          options={zoneOptions(l.time_zone)} searchable style={{ flex: 2 }} />
      </View>
    </View>
  );
}

// ---------- 4. Stops ----------

function StopsStep({ data }: { data: TripData }) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<StopProposal[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const withoutStop = data.locations.filter((l) => !data.stops.some((s) => s.location_id === l.id));

  const [webBusy, setWebBusy] = useState<CalendarProvider | null>(null);
  // After sign-in: the account's calendars, and which of them to search. The token lives only in memory.
  const [picker, setPicker] = useState<{ p: CalendarProvider; token: string; calendars: WebCalendar[]; selected: string[] } | null>(null);

  // Web: sign in to Google Calendar or Outlook in a pop-up, then let the user choose which calendars to search.
  const searchWeb = (p: CalendarProvider) => {
    if (!providerConfigured(p)) {
      setMessage(`${PROVIDER_NAME[p]} isn't set up for this site yet. Enter the dates yourself below.`);
      return;
    }
    if (!data.trip.start_date || !data.trip.end_date) {
      setMessage('Enter the trip dates first.');
      return;
    }
    const token = signIn(p); // opens the pop-up right away, while the click still counts
    setWebBusy(p);
    setMessage(null);
    setPicker(null);
    setProposals(null);
    token
      .then(async (t) => {
        const calendars = await listWebCalendars(p, t);
        if (calendars.length === 0) {
          setMessage(`No calendars found in this ${PROVIDER_NAME[p]} account. Enter the dates yourself below.`);
          return;
        }
        setPicker({ p, token: t, calendars, selected: calendars.map((c) => c.id) });
      })
      .catch((e) => setMessage(e instanceof Error ? e.message : String(e)))
      .finally(() => setWebBusy(null));
  };

  const toggleCalendar = (id: string) =>
    setPicker((pk) => pk && { ...pk, selected: pk.selected.includes(id) ? pk.selected.filter((x) => x !== id) : [...pk.selected, id] });

  const searchPicked = async () => {
    if (!picker || picker.selected.length === 0) return;
    setBusy(true);
    setMessage(null);
    await showResult(findStopsInWebCalendar(picker.p, picker.token, picker.selected, data.trip, data.locations));
    setBusy(false);
  };

  const search = async () => {
    setBusy(true);
    setMessage(null);
    await showResult(findStopsInCalendar(data.trip, data.locations));
    setBusy(false);
  };

  const showResult = async (pending: Promise<CalendarResult>) => {
    const r = await pending;
    if (!r.ok) {
      setMessage(r.message);
      return;
    }
    setProposals(r.proposals);
    setMessage(
      r.proposals.length === 0
        ? `No events mention your cities (${r.eventCount} events checked). Enter the dates below.`
        : r.missing.length
          ? `Not found in the calendar: ${r.missing.map((m) => m.name).join(', ')}. Enter those dates yourself after applying.`
          : `Found all ${r.proposals.length} cities in ${r.eventCount} events.`,
    );
  };

  const apply = async () => {
    if (!proposals) return;
    for (const p of proposals) {
      for (const old of data.stops.filter((s) => s.location_id === p.location.id)) await softDelete('trip_stops', old.id);
      await save<TripStop>('trip_stops', {
        trip_id: data.trip.id, location_id: p.location.id, arrival_local: p.arrival_local,
        departure_local: p.departure_local, source: 'calendar', calendar_event_id: p.calendar_event_id,
      });
    }
    setProposals(null);
  };

  const addManual = async (loc?: Location) => {
    const last = data.stops[data.stops.length - 1];
    const startDay = last?.departure_local?.slice(0, 10) ?? data.trip.start_date ?? new Date().toISOString().slice(0, 10);
    const first = data.stops.length === 0;
    await save<TripStop>('trip_stops', {
      trip_id: data.trip.id,
      location_id: (loc ?? withoutStop[0] ?? data.locations[0]).id,
      arrival_local: `${startDay}T${first ? '00:00' : '14:00'}`,
      departure_local: `${addDays(startDay, 3)}T12:00`,
      source: 'manual',
    });
  };

  if (data.locations.length === 0) {
    return (
      <Card>
        <Title>Stops</Title>
        <Muted>Add the cities in step 3 first.</Muted>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <Title>Find dates in my calendar</Title>
        <Muted>Looks for events between the trip dates (hotel bookings, flights, all-day "Tokyo" events…) that mention a city.</Muted>
        {Platform.OS === 'web' ? (
          <>
            <Muted style={{ marginTop: 6 }}>Connect a calendar. Wayspent only reads events, and only for this search.</Muted>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Button kind="secondary" title="Outlook" onPress={() => searchWeb('microsoft')} busy={webBusy === 'microsoft'} disabled={webBusy !== null} style={{ flex: 1 }} />
              <Button kind="secondary" title="Google Calendar" onPress={() => searchWeb('google')} busy={webBusy === 'google'} disabled={webBusy !== null} style={{ flex: 1 }} />
            </View>
            {picker && (
              <View style={{ marginTop: 12, gap: 2 }}>
                <Label>Calendars to search ({PROVIDER_NAME[picker.p]})</Label>
                {picker.calendars.map((c) => {
                  const on = picker.selected.includes(c.id);
                  return (
                    <Pressable key={c.id} onPress={() => toggleCalendar(c.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                      <View style={{
                        width: 20, height: 20, borderRadius: 5, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
                        borderColor: on ? colors.accent : colors.border, backgroundColor: on ? colors.accent : 'transparent',
                      }}>
                        {on && <Text style={{ color: colors.bg, fontSize: 13, fontWeight: '800', lineHeight: 15 }}>✓</Text>}
                      </View>
                      {c.color && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.color }} />}
                      <Body style={{ flex: 1 }}>{c.name}{c.primary ? '  (main)' : ''}</Body>
                    </Pressable>
                  );
                })}
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                  <Button title={picker.selected.length === 1 ? 'Search 1 calendar' : `Search ${picker.selected.length} calendars`}
                    onPress={searchPicked} busy={busy} disabled={picker.selected.length === 0} style={{ flex: 1 }} />
                  <Button kind="ghost" title="Close" onPress={() => setPicker(null)} />
                </View>
              </View>
            )}
          </>
        ) : (
          <Button title="Find in my calendar" onPress={search} busy={busy} style={{ marginTop: 12 }} />
        )}
        {message && <Body style={{ marginTop: 10 }}>{message}</Body>}
        {proposals && proposals.length > 0 && (
          <View style={{ marginTop: 10, gap: 8 }}>
            {proposals.map((p) => (
              <View key={p.location.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 }}>
                <Body style={{ fontWeight: '700' }}>{p.location.name}</Body>
                <Muted>
                  {formatWall(p.arrival_local)} → {p.departure_local ? formatWall(p.departure_local) : '?'}
                </Muted>
                <Muted>From: {p.events.join(', ')}</Muted>
              </View>
            ))}
            <Button title="Use these dates" onPress={apply} />
          </View>
        )}
      </Card>

      <Card>
        <Title>Stops</Title>
        <Muted>
          Times are local to each city. On travel days, the arrival time decides which city a spending belongs to.
        </Muted>
        {data.stops.map((s) => (
          <StopRow key={s.id} s={s} data={data} />
        ))}
        {withoutStop.length > 0 && (
          <Text style={{ color: colors.accent, marginTop: 10 }}>No dates yet for: {withoutStop.map((l) => l.name).join(', ')}</Text>
        )}
        <Button kind="secondary" title="＋ Add stop" onPress={() => void addManual()} style={{ marginTop: 12 }} />
      </Card>
    </>
  );
}

function StopRow({ s, data }: { s: TripStop; data: TripData }) {
  const { colors } = useTheme();
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 10, gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Select value={s.location_id} onChange={(v) => v && void save<TripStop>('trip_stops', { id: s.id, location_id: v })}
          options={data.locations.map((l) => ({ value: l.id, label: l.name }))} style={{ flex: 1 }} />
        {s.source === 'calendar' && <Pill text="Calendar" />}
        <Button small kind="ghost" title="Remove" onPress={() => void softDelete('trip_stops', s.id)} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Muted>Arrival</Muted>
          <DateTimeField value={s.arrival_local} onChange={(w) => void save<TripStop>('trip_stops', { id: s.id, arrival_local: w, source: 'manual' })} />
        </View>
        <View style={{ flex: 1 }}>
          <Muted>Departure</Muted>
          <DateTimeField value={s.departure_local ?? s.arrival_local}
            onChange={(w) => void save<TripStop>('trip_stops', { id: s.id, departure_local: w, source: 'manual' })} />
        </View>
      </View>
    </View>
  );
}

// ---------- 5. Payment types ----------

const TYPE_SUGGESTIONS = ['Cash', 'Exchanged cash', 'Withdrawn cash', 'Credit card', 'Debit card', 'Revolut', 'Wise'];

function TypesStep({ data }: { data: TripData }) {
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const add = async (n: string) => {
    if (!n.trim() || data.types.some((t) => t.name.toLowerCase() === n.trim().toLowerCase())) return;
    await save<SpendingType>('spending_types', { trip_id: data.trip.id, name: n.trim(), sort: data.types.length });
    setName('');
  };
  return (
    <Card>
      <Title>Payment types</Title>
      <Muted>How you pay on this trip: cash, cards, apps.</Muted>
      {data.types.map((t) => (
        <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 8, marginTop: 6 }}>
          <Body style={{ flex: 1 }}>{t.name}</Body>
          <Button small kind="ghost" title="Remove" onPress={() => void softDelete('spending_types', t.id)} />
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <Field value={name} onChangeText={setName} placeholder="e.g. Revolut" style={{ flex: 1 }} onSubmitEditing={() => void add(name)} />
        <Button small title="Add" onPress={() => void add(name)} disabled={!name.trim()} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        {TYPE_SUGGESTIONS.filter((s) => !data.types.some((t) => t.name.toLowerCase() === s.toLowerCase())).map((s) => (
          <Pressable key={s} onPress={() => void add(s)} style={{ borderWidth: 1, borderColor: colors.inputBorder, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: colors.text }}>＋ {s}</Text>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}
