import { router } from 'expo-router';
import React from 'react';
import { ScrollView, View } from 'react-native';
import { showAlert } from '../lib/dialogs';
import { SyncChip } from '../components/SyncChip';
import { Body, Button, Card, Muted, Screen, Select, Title, ToggleRow } from '../components/ui';
import { useAuth } from '../lib/auth';
import { supabaseConfigured } from '../lib/supabase';
import { useSync } from '../lib/syncProvider';
import { useTheme } from '../lib/theme';

export default function SettingsScreen() {
  const { settings, update } = useTheme();
  const { mode, user, signOut } = useAuth();
  const { status, sync } = useSync();

  const confirmSignOut = () => {
    const warn = status.pending > 0 ? `\n\n${status.pending} change(s) are not synced yet and will stay on this phone until you sign in again.` : '';
    showAlert('Sign out?', `You can sign in again any time.${warn}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut().then(() => router.replace('/login')) },
    ]);
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Card>
          <Title>Display</Title>
          <Select
            value={settings.theme}
            onChange={(v) => update({ theme: (v as 'system' | 'light' | 'dark') ?? 'system' })}
            title="Theme"
            options={[
              { value: 'system', label: 'Theme: same as phone' },
              { value: 'light', label: 'Theme: light' },
              { value: 'dark', label: 'Theme: dark' },
            ]}
          />
          <ToggleRow
            label="Show amounts in home currency"
            value={settings.showHome}
            onChange={(v) => update({ showHome: v })}
            hint="The original amount is always kept and shown underneath."
          />
          <ToggleRow
            label="Use the real rate of each day"
            value={settings.useDailyRates}
            onChange={(v) => update({ useDailyRates: v })}
            hint="When online, fetches the rate of each spending's day from currency-api (open source) and keeps it on the phone. Days without a published rate yet use today's rate; offline, the trip's average rate is used."
          />
        </Card>

        <Card>
          <Title>Account and sync</Title>
          {mode === 'signed-in' ? (
            <>
              <Body>{user.name}</Body>
              <Muted>{user.email}</Muted>
              <View style={{ marginTop: 10 }}>
                <SyncChip />
              </View>
              {status.error && <Muted style={{ marginTop: 6 }}>Last error: {status.error}</Muted>}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <Button kind="secondary" title="Sync now" onPress={() => void sync()} style={{ flex: 1 }} />
                <Button kind="danger" title="Sign out" onPress={confirmSignOut} style={{ flex: 1 }} />
              </View>
            </>
          ) : (
            <>
              <Body>Using Wayspent on this phone only, as {user.name}.</Body>
              <Muted style={{ marginTop: 4 }}>
                {supabaseConfigured
                  ? 'Sign in to back up your trips and share them with your travel partner.'
                  : 'This build has no sync server configured.'}
              </Muted>
              {supabaseConfigured && (
                <Button title="Sign in or create account" onPress={() => void signOut().then(() => router.replace('/login'))} style={{ marginTop: 12 }} />
              )}
            </>
          )}
        </Card>

        <Muted style={{ textAlign: 'center', marginTop: 8 }}>Wayspent 1.0 · open source stack: Expo, SQLite, Supabase</Muted>
      </ScrollView>
    </Screen>
  );
}
