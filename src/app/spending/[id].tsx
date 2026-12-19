import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { showAlert } from '../../lib/dialogs';
import { Button, Card, DateTimeField, Field, Label, Muted, Screen, Select } from '../../components/ui';
import { useQuery } from '../../lib/events';
import { formatMoney, homeValue } from '../../lib/money';
import { getSpending, save, softDelete } from '../../lib/repo';
import { useTheme } from '../../lib/theme';
import { deviceTimeZone, formatInZone, shortZoneName, utcToWall, wallToUtc } from '../../lib/time';
import { CATEGORIES, Spending } from '../../lib/types';
import { useTrip } from '../../lib/useTrip';

export default function EditSpending() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: spending } = useQuery(() => getSpending(id), [id], null as Spending | null);
  if (!spending) {
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </Screen>
    );
  }
  return <Editor key={spending.id} s={spending} />;
}

function Editor({ s }: { s: Spending }) {
  const { settings } = useTheme();
  const { data, rates } = useTrip(s.trip_id);
  const [quantity, setQuantity] = useState(String(s.quantity));
  const [currencyId, setCurrencyId] = useState(s.currency_id);
  const [locationId, setLocationId] = useState(s.location_id);
  const [typeId, setTypeId] = useState(s.spending_type_id);
  const [category, setCategory] = useState(s.category);
  const [notes, setNotes] = useState(s.notes ?? '');
  const [wall, setWall] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const zoneOf = (locId: string | null) => data?.locations.find((l) => l.id === locId)?.time_zone ?? deviceTimeZone();
  const zone = zoneOf(locationId);

  // Show the stored UTC time as wall-clock time of the spending's city, once.
  useEffect(() => {
    if (data && wall === null) setWall(utcToWall(s.spent_at, zoneOf(s.location_id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!data || wall === null) {
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </Screen>
    );
  }

  const qty = Number(quantity.replace(',', '.'));
  const preview = homeValue({ ...s, quantity: qty || 0, currency_id: currencyId, location_id: locationId }, data, rates, settings.useDailyRates);
  const homeCur = data.currencies.find((c) => c.code === data.trip.home_currency);

  const saveIt = async () => {
    setBusy(true);
    try {
      // Unchanged wall time + unchanged city keeps the exact stored instant (no drift).
      const unchanged = wall === utcToWall(s.spent_at, zoneOf(s.location_id)) && locationId === s.location_id;
      const spentAt = unchanged ? s.spent_at : wallToUtc(wall, zone).toISOString();
      await save<Spending>('spendings', {
        id: s.id, quantity: qty, currency_id: currencyId, location_id: locationId, spending_type_id: typeId,
        category, notes: notes.trim() || null, spent_at: spentAt,
      });
      router.back();
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    showAlert('Delete spending?', 'It is removed for everyone on this trip.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void softDelete('spendings', s.id).then(() => router.back()) },
    ]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <Card>
          <Label>Quantity</Label>
          <Field big value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" />
          <Label>Currency</Label>
          <Select value={currencyId} onChange={setCurrencyId} options={data.currencies.map((c) => ({ value: c.id, label: `${c.code} · ${c.name ?? ''}` }))} />
          {preview.source !== 'home' && <Muted style={{ marginTop: 6 }}>≈ {formatMoney(preview.value, homeCur?.symbol ?? data.trip.home_currency)}</Muted>}
          <Label>Date & time ({shortZoneName(zone)} time)</Label>
          <DateTimeField value={wall} onChange={setWall} />
          <Label>City</Label>
          <Select value={locationId} onChange={setLocationId} allowEmpty placeholder="No city" options={data.locations.map((l) => ({ value: l.id, label: l.name }))} />
          <Label>Payment type</Label>
          <Select value={typeId} onChange={setTypeId} allowEmpty placeholder="No type" options={data.types.map((t) => ({ value: t.id, label: t.name }))} />
          <Label>Category</Label>
          <Select value={category} onChange={setCategory} allowEmpty placeholder="No category" options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
          <Label>Notes</Label>
          <Field value={notes} onChangeText={setNotes} multiline style={{ minHeight: 70, textAlignVertical: 'top' }} />
          <View style={{ marginTop: 14, gap: 2 }}>
            {s.created_at && <Muted>Created {formatInZone(s.created_at, zoneOf(s.location_id))} by {s.created_by_name ?? '?'}</Muted>}
            {s.updated_at && <Muted>Updated {formatInZone(s.updated_at, zoneOf(s.location_id))} by {s.updated_by_name ?? '?'}</Muted>}
          </View>
        </Card>
        <Button title="Save" onPress={saveIt} busy={busy} disabled={!(qty > 0)} />
        <Button kind="secondary" title="Cancel" onPress={() => router.back()} />
        <Button kind="danger" title="Delete" onPress={remove} />
      </ScrollView>
    </Screen>
  );
}
