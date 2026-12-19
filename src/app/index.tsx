import { Redirect, Stack, router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Platform, Pressable, Text, View } from 'react-native';
import { SyncChip } from '../components/SyncChip';
import { Body, Button, Card, Field, Muted, Pill, Screen, Title } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useQuery } from '../lib/events';
import { listTrips } from '../lib/repo';
import { supabaseConfigured } from '../lib/supabase';
import { joinTrip } from '../lib/sync';
import { useSync } from '../lib/syncProvider';
import { useTheme } from '../lib/theme';
import { formatWall } from '../lib/time';
import type { Trip } from '../lib/types';

// Set once per app launch: the current trip opens automatically only on start,
// not every time the user goes back to the trips list.
let startDecided = false;

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tripState(t: Trip): 'current' | 'upcoming' | 'past' {
  const today = localToday();
  if (t.start_date && t.end_date && t.start_date <= today && today <= t.end_date) return 'current';
  if (t.start_date && t.start_date > today) return 'upcoming';
  return 'past';
}

export default function Trips() {
  const { colors } = useTheme();
  const { mode, user } = useAuth();
  const { sync, online } = useSync();
  const { data: trips, loading } = useQuery(listTrips, [user.id], [] as Trip[]);
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const ready = mode !== 'loading' && mode !== 'signed-out' && !loading;
  const current = ready
    ? trips.filter((t) => tripState(t) === 'current').sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''))[0]
    : undefined;
  const [deciding, setDeciding] = useState(!startDecided);

  useEffect(() => {
    if (startDecided || !ready) return;
    startDecided = true;
    if (current) router.push(`/trip/${current.id}`);
    // Keep the spinner for a moment so the list doesn't flash before the trip opens.
    // No cleanup on purpose: a later re-render must not cancel this and leave the spinner up.
    setTimeout(() => setDeciding(false), current ? 400 : 0);
  }, [ready, current]);

  if (mode === 'loading' || (mode !== 'signed-out' && deciding)) {
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </Screen>
    );
  }
  if (mode === 'signed-out') return <Redirect href="/login" />;

  const sorted = [...trips].sort((a, b) => {
    const rank = { current: 0, upcoming: 1, past: 2 } as const;
    return rank[tripState(a)] - rank[tripState(b)] || (b.start_date ?? '').localeCompare(a.start_date ?? '');
  });

  const doJoin = async () => {
    setJoinBusy(true);
    setJoinError(null);
    try {
      const tripId = await joinTrip(code, user.name);
      await sync();
      setJoinOpen(false);
      setCode('');
      router.push(`/trip/${tripId}`);
    } catch (e) {
      setJoinError(e instanceof Error ? e.message : String(e));
    } finally {
      setJoinBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: 'Wayspent',
          headerTitle: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Image source={require('../../assets/wayspent-logo.png')} style={{ width: 32, height: 32, borderRadius: 8 }} accessibilityIgnoresInvertColors />
              <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}>Wayspent</Text>
            </View>
          ),
          headerRight: () => (
            <Pressable onPress={() => router.push('/settings')} hitSlop={10} style={{ marginRight: Platform.OS === 'web' ? 16 : 0 }}>
              <Text style={{ color: colors.link, fontSize: 15, fontWeight: '700' }}>Settings</Text>
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={sorted}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Title style={{ flex: 1, marginBottom: 0 }}>Hi {user.name}</Title>
              <SyncChip />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="＋ New trip" onPress={() => router.push('/trip/new')} style={{ flex: 1 }} />
              {mode === 'signed-in' && supabaseConfigured && (
                <Button title="Join with code" kind="secondary" onPress={() => setJoinOpen(true)} style={{ flex: 1 }} />
              )}
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? undefined : (
            <Card>
              <Body style={{ fontWeight: '700' }}>No trips yet</Body>
              <Muted style={{ marginTop: 4 }}>
                Create a trip before you leave: add its currencies, cities, stops and payment types. Spendings are entered per trip.
              </Muted>
            </Card>
          )
        }
        renderItem={({ item }) => {
          const st = tripState(item);
          return (
            <Pressable onPress={() => router.push(`/trip/${item.id}`)}>
              <Card style={st === 'current' ? { borderColor: colors.primary, borderWidth: 2 } : undefined}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Body style={{ flex: 1, fontWeight: '700', fontSize: 17 }}>{item.name}</Body>
                  {st === 'current' && <Pill text="Now" />}
                  {st === 'upcoming' && <Pill text="Upcoming" color={colors.textMuted} bg={colors.input} />}
                </View>
                <Muted style={{ marginTop: 4 }}>
                  {item.start_date ? formatWall(item.start_date, false) : '?'} – {item.end_date ? formatWall(item.end_date, false) : '?'} · {item.home_currency}
                </Muted>
              </Card>
            </Pressable>
          );
        }}
      />

      <Modal visible={joinOpen} transparent animationType="fade" onRequestClose={() => setJoinOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 }}>
          <Card>
            <Title>Join a trip</Title>
            <Muted>Enter the 6-character code from the trip owner's Trip setup screen. Joining needs internet.</Muted>
            <Field
              value={code}
              onChangeText={(t) => setCode(t.toUpperCase())}
              placeholder="ABC234"
              autoCapitalize="characters"
              maxLength={6}
              style={{ marginTop: 12, letterSpacing: 4, fontSize: 22, textAlign: 'center' }}
            />
            {!online && <Text style={{ color: colors.accent, marginTop: 8 }}>You're offline right now.</Text>}
            {joinError && <Text style={{ color: colors.danger, marginTop: 8 }}>{joinError}</Text>}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <Button kind="secondary" title="Cancel" onPress={() => setJoinOpen(false)} style={{ flex: 1 }} />
              <Button title="Join" onPress={doJoin} busy={joinBusy} disabled={code.length !== 6 || !online} style={{ flex: 1 }} />
            </View>
          </Card>
        </View>
      </Modal>
    </Screen>
  );
}
