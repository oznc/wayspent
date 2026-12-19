import { router } from 'expo-router';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { formatMoney, homeValue, RateMap } from '../lib/money';
import { zoneOfSpending } from '../lib/stops';
import { useTheme } from '../lib/theme';
import { formatInZone } from '../lib/time';
import type { Spending, TripData } from '../lib/types';
import { Body, Card, Muted } from './ui';

export function SpendingCard({ s, data, rates, expanded, onToggle, mark }: {
  s: Spending; data: TripData; rates: RateMap; expanded: boolean; onToggle: () => void; mark?: string;
}) {
  const { colors, settings } = useTheme();
  const cur = data.currencies.find((c) => c.id === s.currency_id);
  const homeCur = data.currencies.find((c) => c.code === data.trip.home_currency);
  const hv = homeValue(s, data, rates, settings.useDailyRates);
  // Home-currency amounts use the symbol (€ 4.83); other currencies keep their code (840 JPY).
  const original = hv.source === 'home'
    ? formatMoney(s.quantity, homeCur?.symbol ?? cur?.symbol ?? cur?.code ?? '', cur?.decimals ?? 2)
    : formatMoney(s.quantity, cur?.code ?? '', cur?.decimals ?? 2);
  const homeText = formatMoney(hv.value, homeCur?.symbol ?? data.trip.home_currency);
  const showHomeFirst = settings.showHome && hv.source !== 'home';
  const loc = data.locations.find((l) => l.id === s.location_id);
  const type = data.types.find((t) => t.id === s.spending_type_id);
  return (
    <Pressable onPress={onToggle} style={{ marginHorizontal: 16, marginTop: 10 }}>
      <Card style={{ paddingVertical: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>{showHomeFirst ? homeText : original}</Text>
            {showHomeFirst && <Muted>{original}</Muted>}
            {!expanded && s.notes ? <Muted numberOfLines={1} style={{ marginTop: 2 }}>{s.notes}</Muted> : null}
          </View>
          {mark ? <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '800', marginRight: 14 }}>{mark}</Text> : null}
          <Text style={{ color: colors.link, fontSize: 18, marginRight: 18 }}>{expanded ? '▴' : '▾'}</Text>
          <Pressable hitSlop={10} onPress={() => router.push({ pathname: '/spending/[id]', params: { id: s.id } })}>
            <Text style={{ color: colors.link, fontSize: 18 }}>✎</Text>
          </Pressable>
        </View>
        {expanded && (
          <View style={{ borderTopWidth: 1, borderTopColor: colors.border, marginTop: 10, paddingTop: 8, gap: 3 }}>
            {s.notes ? <Body>{s.notes}</Body> : null}
            <Muted>{[type?.name, s.category, loc?.name].filter(Boolean).join(' · ') || 'No details'}</Muted>
            <Muted>{formatInZone(s.spent_at, zoneOfSpending(data, s))}{loc ? ` (${loc.name} time)` : ''}</Muted>
            <Muted>
              {hv.source === 'daily' ? `Daily rate: 1 ${data.trip.home_currency} = ${hv.rate?.toFixed(2)} ${cur?.code}` :
                hv.source === 'latest' ? `Today's rate (no rate for that day yet): 1 ${data.trip.home_currency} = ${hv.rate?.toFixed(2)} ${cur?.code}` :
                hv.source === 'average' ? 'Average rate used (no daily rate)' :
                hv.source === 'none' ? 'No rate available' : ''}
            </Muted>
            {s.created_by_name ? <Muted>Entered by {s.created_by_name}</Muted> : null}
          </View>
        )}
      </Card>
    </Pressable>
  );
}
