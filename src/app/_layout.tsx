import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '../lib/auth';
import { getDb } from '../lib/db';
import { SyncProvider } from '../lib/syncProvider';
import { ThemeProvider, useTheme } from '../lib/theme';
import { OAUTH_RESULT_KEY } from '../lib/webCalendar';

function Navigator() {
  const { colors } = useTheme();
  return (
    <>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      {/* The app draws edge-to-edge, so Android no longer shrinks the window for the keyboard: shrink it here,
          and scroll views then keep the focused field above the keyboard. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.card },
          headerTintColor: colors.link,
          headerTitleStyle: { color: colors.text, fontWeight: '700' },
          contentStyle: { backgroundColor: colors.bg },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Wayspent' }} />
        <Stack.Screen name="login" options={{ title: 'Welcome', headerBackVisible: false }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="trip/new" options={{ title: 'New trip' }} />
        <Stack.Screen name="trip/[id]/index" options={{ title: 'Spendings' }} />
        <Stack.Screen name="trip/[id]/setup" options={{ title: 'Trip setup' }} />
        <Stack.Screen name="trip/[id]/overview" options={{ title: 'Overview' }} />
        <Stack.Screen name="trip/[id]/search" options={{ title: 'Advanced search' }} />
        <Stack.Screen name="spending/[id]" options={{ title: 'Edit spending' }} />
      </Stack>
      </KeyboardAvoidingView>
    </>
  );
}

// Web: Google / Microsoft calendar sign-in returns to /oauth-callback in a pop-up. That pop-up must not open the
// app (the browser database can only be open in one tab), so it just hands the result to the app's tab and closes.
const IS_OAUTH_CALLBACK = Platform.OS === 'web' && typeof window !== 'undefined' && window.location.pathname === '/oauth-callback';

function OAuthCallback() {
  useEffect(() => {
    const hash = window.location.hash || `#${window.location.search.slice(1)}`;
    localStorage.setItem(OAUTH_RESULT_KEY, JSON.stringify({ hash, at: Date.now() }));
    history.replaceState(null, '', window.location.pathname); // drop the token from the address bar
    setTimeout(() => window.close(), 300);
  }, []);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#16151C' }}>
      <Text style={{ color: '#EEEDF2', fontSize: 18, fontWeight: '700' }}>Calendar connected</Text>
      <Text style={{ color: '#B0A8B9', marginTop: 8 }}>You can close this window and go back to Wayspent.</Text>
    </View>
  );
}

export default function RootLayout() {
  return IS_OAUTH_CALLBACK ? <OAuthCallback /> : <AppRoot />;
}

function AppRoot() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    getDb().then(() => setReady(true));
  }, []);
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <SyncProvider>
            <Navigator />
          </SyncProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
