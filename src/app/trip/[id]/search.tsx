import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { SpendingList } from '../../../components/SpendingList';
import { Body, Button, Card, Field, Muted, Pill, Screen, Title } from '../../../components/ui';
import { aiSearch, AiResult } from '../../../lib/aiSearch';
import { formatMoney, homeValue } from '../../../lib/money';
import { smartSearch } from '../../../lib/smartSearch';
import { useTheme } from '../../../lib/theme';
import type { Spending } from '../../../lib/types';
import { useTrip } from '../../../lib/useTrip';

export default function AdvancedSearch() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, settings } = useTheme();
  const { data, spendings, rates, loading } = useTrip(id);
  const [query, setQuery] = useState('');
  const [ai, setAi] = useState<{ query: string; result: AiResult } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);

  const local = useMemo(() => (data ? smartSearch(query, spendings, data) : { results: [], alsoSearched: [] }), [query, spendings, data]);

  if (loading || !data) {
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </Screen>
    );
  }

  const homeCur = data.currencies.find((c) => c.code === data.trip.home_currency);
  const homeSymbol = homeCur?.symbol ?? data.trip.home_currency;
  const sum = (list: Spending[]) => list.reduce((a, s) => a + (homeValue(s, data, rates, settings.useDailyRates).value ?? 0), 0);

  const aiCurrent = ai && ai.query === query.trim() ? ai.result : null;
  const localIds = new Set(local.results.map((s) => s.id));
  const aiExtra = aiCurrent?.ok ? aiCurrent.results.filter((s) => !localIds.has(s.id)) : [];
  const all = [...local.results, ...aiExtra];

  const askAi = async () => {
    const q = query.trim();
    if (!q) return;
    setAiBusy(true);
    const result = await aiSearch(q, spendings, data);
    setAi({ query: q, result });
    if (result.remaining !== undefined && result.remaining !== null) setRemaining(result.remaining);
    setAiBusy(false);
  };

  const marks = new Map(aiExtra.map((s) => [s.id, '✨ AI']));
  const goBack = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/trip/[id]', params: { id: data.trip.id } }));

  const header = (
    <View style={{ padding: 16, paddingBottom: 12, gap: 10 }}>
      <Field value={query} onChangeText={setQuery} placeholder="🔍  e.g. Seven Eleven, Donki, konbini, coffee…" autoFocus
        returnKeyType="search" onSubmitEditing={() => all.length === 0 && void askAi()} />
      {query.trim() === '' ? (
        <Muted>
          Searches notes, categories, payment types and cities. Spelling mistakes, "Seven Eleven" vs "7 Eleven" and local names
          (like Donki, Famima or konbini in Japan) are understood. For anything else, ask the AI.
        </Muted>
      ) : (
        <>
          {local.alsoSearched.length > 0 && (
            <Muted>Also looked for: {local.alsoSearched.slice(0, 10).join(', ')}{local.alsoSearched.length > 10 ? '…' : ''}</Muted>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Body style={{ fontWeight: '700', flex: 1 }}>
              {all.length === 0 ? 'No spendings found' : `${all.length} spending${all.length === 1 ? '' : 's'}`}
            </Body>
            {all.length > 0 && <Pill text={`Total ${formatMoney(sum(all), homeSymbol)}`} />}
          </View>
          <Card style={{ gap: 6, borderColor: colors.accent }}>
            <Title style={{ fontSize: 16 }}>✨ Ask AI</Title>
            <Muted>
              Finds what you mean, not just the words: other languages, brands and broader terms ("drinks", "souvenirs").
              Sends only the descriptions of this trip's spendings, not amounts or dates. Free, {remaining === null ? 'limited to 25 a day' : `${remaining} left today`}.
            </Muted>
            <Button kind="secondary" title={aiCurrent?.ok ? 'Ask AI again' : 'Ask AI'} onPress={askAi} busy={aiBusy}
              disabled={aiBusy || remaining === 0} style={{ marginTop: 4 }} />
            {aiCurrent && !aiCurrent.ok && <Body style={{ marginTop: 4 }}>{aiCurrent.message}</Body>}
            {aiCurrent?.ok && (
              <Muted style={{ marginTop: 4 }}>
                {aiExtra.length === 0
                  ? `The AI found nothing more${aiCurrent.results.length ? ` (it agreed with ${aiCurrent.results.length} of the matches below)` : ''}.`
                  : `The AI found ${aiExtra.length} more, marked ✨ AI below.`}
                {aiCurrent.terms.length > 0 ? ` It looked for: ${aiCurrent.terms.join(', ')}.` : ''}
              </Muted>
            )}
          </Card>
        </>
      )}
    </View>
  );

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: 'Advanced search',
          headerBackVisible: false,
          headerLeft: () => (
            <Pressable hitSlop={10} onPress={goBack} accessibilityRole="button" accessibilityLabel="Back"
              style={{ flexDirection: 'row', alignItems: 'center', marginRight: 16, marginLeft: Platform.OS === 'web' ? 16 : 0 }}>
              <Text style={{ color: colors.link, fontSize: 22, fontWeight: '700', marginRight: 4 }}>←</Text>
              <Text style={{ color: colors.link, fontWeight: '700' }}>Back</Text>
            </Pressable>
          ),
        }}
      />
      <SpendingList data={data} spendings={all} rates={rates} header={header} marks={marks} />
    </Screen>
  );
}
