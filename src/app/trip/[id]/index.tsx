import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, SectionList, Text, useWindowDimensions, View } from 'react-native';
import { SpendingList } from '../../../components/SpendingList';
import { SyncChip } from '../../../components/SyncChip';
import { Body, Button, Card, Field, Muted, Pill, Screen, Select, Toast, useToast } from '../../../components/ui';
import { formatMoney, homeValue, RateMap } from '../../../lib/money';
import { save } from '../../../lib/repo';
import { currencyOfLocation, localDayOfSpending, locationAt, zoneOfSpending } from '../../../lib/stops';
import { useSync } from '../../../lib/syncProvider';
import { Settings, useTheme } from '../../../lib/theme';
import { formatInZone, formatWall, weekdayOfDay } from '../../../lib/time';
import { CATEGORIES, Spending, TripData } from '../../../lib/types';
import { useTrip } from '../../../lib/useTrip';

export default function Spendings() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, settings } = useTheme();
  const { width } = useWindowDimensions();
  const { online, status } = useSync();
  const { data, spendings, rates, loading } = useTrip(id);
  const [quantity, setQuantity] = useState('');
  const [currencyId, setCurrencyId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [typeId, setTypeId] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [extraOpen, setExtraOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, showToast] = useToast();

  const now = new Date();
  const currentLoc = data ? locationAt(data, now) : null;
  const autoCurrency = data ? currencyOfLocation(data, currentLoc) : null;
  const effectiveCurrencyId = currencyId ?? autoCurrency?.id ?? null;
  const homeCur = data?.currencies.find((c) => c.code === data.trip.home_currency);
  const homeSymbol = homeCur?.symbol ?? data?.trip.home_currency ?? '';

  const total = useMemo(
    () => (data ? spendings.reduce((a, s) => a + (homeValue(s, data, rates, settings.useDailyRates).value ?? 0), 0) : 0),
    [data, spendings, rates, settings.useDailyRates],
  );

  if (loading || !data) {
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </Screen>
    );
  }

  const setupIncomplete = data.locations.length === 0 || data.stops.length === 0;
  const qty = Number(quantity.replace(',', '.'));
  const canPay = quantity.trim() !== '' && qty > 0 && Boolean(effectiveCurrencyId);

  const pay = async () => {
    setBusy(true);
    try {
      await save<Spending>('spendings', {
        trip_id: data.trip.id,
        quantity: qty,
        currency_id: effectiveCurrencyId,
        spent_at: new Date().toISOString(),
        location_id: currentLoc?.id ?? null,
        spending_type_id: typeId,
        category,
        notes: notes.trim() || null,
      });
      setQuantity('');
      setNotes('');
      setTypeId(null);
      setCategory(null);
      setCurrencyId(null);
      showToast(online && status.state !== 'local' ? 'Saved' : 'Saved on this phone · syncs when online');
    } finally {
      setBusy(false);
    }
  };


  const header = (
    <View style={{ gap: 12, padding: 16, paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <SyncChip />
        <Pill text={`Total ${formatMoney(total, homeSymbol, 0)}`} />
      </View>
      {setupIncomplete && (
        <Pressable onPress={() => router.push({ pathname: '/trip/[id]/setup', params: { id: data.trip.id, step: data.locations.length ? '3' : '2' } })}>
          <Card style={{ backgroundColor: colors.primarySoft, borderColor: colors.primary }}>
            <Body style={{ fontWeight: '700' }}>Finish the trip setup</Body>
            <Muted>Add cities and stops so spendings get the right city and currency automatically.</Muted>
          </Card>
        </Pressable>
      )}
      <Card>
        <Muted style={{ fontWeight: '600' }}>
          {currentLoc ? `In ${currentLoc.name} · ${formatInZone(now.toISOString(), currentLoc.time_zone)}` : 'Amount'}
        </Muted>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
          <Field big value={quantity} onChangeText={setQuantity} placeholder="0" keyboardType="decimal-pad" style={{ flex: 2 }} />
          <Select value={effectiveCurrencyId} onChange={setCurrencyId} title="Currency"
            options={data.currencies.map((c) => ({ value: c.id, label: c.code, hint: c.name ?? undefined }))} style={{ flex: 1 }} />
        </View>
        <Button title="💸" accessibilityLabel="Paid" fontSize={26} onPress={pay} busy={busy} disabled={!canPay} style={{ marginTop: 12 }} />
        <Pressable onPress={() => setExtraOpen((v) => !v)} style={{ marginTop: 12 }}>
          <Muted style={{ fontWeight: '700' }}>{extraOpen ? '▾' : '▸'} EXTRA</Muted>
        </Pressable>
        {extraOpen && (
          <View style={{ gap: 8, marginTop: 8 }}>
            <Field value={notes} onChangeText={setNotes} placeholder="Notes" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Select value={typeId} onChange={setTypeId} allowEmpty placeholder="Type" options={data.types.map((t) => ({ value: t.id, label: t.name }))} style={{ flex: 1 }} />
              <Select value={category} onChange={setCategory} allowEmpty placeholder="Category" options={CATEGORIES.map((c) => ({ value: c, label: c }))} style={{ flex: 1 }} />
            </View>
          </View>
        )}
      </Card>
      <Button kind="secondary" title="🔍  Advanced search" onPress={() => router.push({ pathname: '/trip/[id]/search', params: { id: data.trip.id } })} />
    </View>
  );

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: data.trip.name,
          // The web header doesn't shorten long titles on its own, so the name would run into Overview/Setup.
          ...(Platform.OS === 'web' && {
            headerTitle: () => (
              <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '700', fontSize: 17, maxWidth: width - 190 }}>{data.trip.name}</Text>
            ),
          }),
          headerRight: () => (
            <View style={{ flexDirection: 'row', gap: 16, marginRight: Platform.OS === 'web' ? 16 : 0 }}>
              <Pressable hitSlop={8} onPress={() => router.push({ pathname: '/trip/[id]/overview', params: { id: data.trip.id } })}>
                <Text style={{ color: colors.link, fontWeight: '700' }}>Overview</Text>
              </Pressable>
              <Pressable hitSlop={8} onPress={() => router.push({ pathname: '/trip/[id]/setup', params: { id: data.trip.id } })}>
                <Text style={{ color: colors.link, fontWeight: '700' }}>Setup</Text>
              </Pressable>
            </View>
          ),
        }}
      />
      <SpendingList data={data} spendings={spendings} rates={rates} header={header}
        empty={<Muted style={{ textAlign: 'center', marginTop: 24 }}>No spendings yet.</Muted>} />
      <Toast message={toast} />
    </Screen>
  );
}
