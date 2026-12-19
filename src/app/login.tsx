import { Redirect } from 'expo-router';
import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Body, Button, Card, Field, Label, Muted, Screen } from '../components/ui';
import { useAuth } from '../lib/auth';
import { supabaseConfigured } from '../lib/supabase';
import { useTheme } from '../lib/theme';

export default function Login() {
  const { colors } = useTheme();
  const { mode, signIn, signUp, continueOffline } = useAuth();
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (mode === 'signed-in' || mode === 'local') return <Redirect href="/" />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (isSignUp) {
        const r = await signUp(email, password, name);
        if (r === 'confirm-email') setInfo('Check your email to confirm your account, then sign in.');
      } else {
        await signIn(email, password);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', marginVertical: 16 }}>
            <Image source={require('../../assets/wayspent-logo.png')} style={{ width: 96, height: 96, borderRadius: 20 }} />
            <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 12 }}>Wayspent</Text>
            <Muted>Track holiday spendings, online or offline.</Muted>
          </View>

          {supabaseConfigured ? (
            <Card>
              <Body style={{ fontWeight: '700', fontSize: 17 }}>{isSignUp ? 'Create an account' : 'Sign in'}</Body>
              <Muted style={{ marginTop: 4 }}>Needed once, to share trips between phones. After that the app also opens without internet.</Muted>
              {isSignUp && (
                <>
                  <Label>Your name</Label>
                  <Field value={name} onChangeText={setName} placeholder="First name" autoCapitalize="words" />
                </>
              )}
              <Label>Email</Label>
              <Field value={email} onChangeText={setEmail} placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
              <Label>Password</Label>
              <Field value={password} onChangeText={setPassword} placeholder="Password" secureTextEntry autoComplete={isSignUp ? 'new-password' : 'password'} />
              {error && <Text style={{ color: colors.danger, marginTop: 10 }}>{error}</Text>}
              {info && <Text style={{ color: colors.success, marginTop: 10 }}>{info}</Text>}
              <Button
                title={isSignUp ? 'Create account' : 'Sign in'}
                onPress={submit}
                busy={busy}
                disabled={!email || password.length < 6 || (isSignUp && !name.trim())}
                style={{ marginTop: 16 }}
              />
              <Button
                kind="ghost"
                title={isSignUp ? 'I already have an account' : 'Create a new account'}
                onPress={() => setIsSignUp((v) => !v)}
                style={{ marginTop: 6 }}
              />
            </Card>
          ) : (
            <Card>
              <Body style={{ fontWeight: '700' }}>No sync server configured</Body>
              <Muted style={{ marginTop: 4 }}>
                This build has no Supabase settings, so everything stays on this phone. Add them in .env and rebuild to share trips.
              </Muted>
            </Card>
          )}

          <Card>
            <Body style={{ fontWeight: '700' }}>Use without an account</Body>
            <Muted style={{ marginTop: 4 }}>Keep everything on this phone. If you sign in later, your trips are uploaded.</Muted>
            {!supabaseConfigured && (
              <>
                <Label>Your name</Label>
                <Field value={name} onChangeText={setName} placeholder="First name" />
              </>
            )}
            <Button kind="secondary" title="Continue on this phone" onPress={() => void continueOffline(name)} style={{ marginTop: 12 }} />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
