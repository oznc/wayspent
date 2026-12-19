import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { showAlert } from '../../../lib/dialogs';
import { BarChart, PieChart } from 'react-native-gifted-charts';
import { Text as SvgText } from 'react-native-svg';
import { Button, Card, Muted, Pill, Screen, Title } from '../../../components/ui';
import { exportTripToExcel } from '../../../lib/export';
import { formatMoney, homeValue } from '../../../lib/money';
import { localDayOfSpending } from '../../../lib/stops';
import { useTheme } from '../../../lib/theme';
import { formatWall } from '../../../lib/time';
import { CATEGORIES } from '../../../lib/types';
import { useTrip } from '../../../lib/useTrip';

const CATEGORY_COLORS: Record<string, string> = {
  Transport: '#5EEAD4', Accommodation: '#C4B5FD', 'Food & drinks': '#0D9488', Shopping: '#8B5CF6', Activities: '#99F6E4', Other: '#B0A8B9',
};
const PALETTE = ['#5EEAD4', '#C4B5FD', '#0D9488', '#8B5CF6', '#99F6E4', '#A78BFA', '#14B8A6', '#DDD6FE', '#2DD4BF', '#B0A8B9'];

type Slice = { label: string; value: number; color: string };

/** A round axis maximum with room above the highest bar for its value label. */
function niceMax(max: number, sections: number) {
  if (max <= 0) return sections;
  const raw = (max * 1.15) / sections;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw)!;
  return step * sections;
}

/** Short money label for chart annotations: € 950, € 1.2k, € 12k. */
function shortMoney(v: number, symbol: string) {
  const n = v >= 10000 ? `${Math.round(v / 1000)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`;
  return `${symbol} ${n}`;
}

export default function Overview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, settings } = useTheme();
  const { width } = useWindowDimensions();
  const { data, spendings, rates } = useTrip(id);
  const [exporting, setExporting] = useState(false);

  const model = useMemo(() => {
    if (!data) return null;
    const val = (s: (typeof spendings)[number]) => homeValue(s, data, rates, settings.useDailyRates).value ?? 0;
    const cityName = (locId: string | null) => data.locations.find((l) => l.id === locId)?.name ?? 'No city';
    const cityColor = (name: string) => data.locations.find((l) => l.name === name)?.color ?? '#B0A8B9';
    const perDay = new Map<string, number>();
    const byCatCity = new Map<string, Map<string, number>>();
    const byCityCat = new Map<string, Map<string, number>>();
    const byType = new Map<string, number>();
    const byCurrency = new Map<string, number>();
    const byCat = new Map<string, number>();
    let total = 0;
    for (const s of spendings) {
      const v = val(s);
      total += v;
      const day = localDayOfSpending(data, s);
      perDay.set(day, (perDay.get(day) ?? 0) + v);
      const city = cityName(s.location_id);
      const cat = s.category ?? 'Other';
      const m1 = byCatCity.get(cat) ?? new Map();
      m1.set(city, (m1.get(city) ?? 0) + v);
      byCatCity.set(cat, m1);
      const m2 = byCityCat.get(city) ?? new Map();
      m2.set(cat, (m2.get(cat) ?? 0) + v);
      byCityCat.set(city, m2);
      const type = data.types.find((t) => t.id === s.spending_type_id)?.name ?? 'No type';
      byType.set(type, (byType.get(type) ?? 0) + v);
      const code = data.currencies.find((c) => c.id === s.currency_id)?.code ?? '?';
      byCurrency.set(code, (byCurrency.get(code) ?? 0) + v);
      byCat.set(cat, (byCat.get(cat) ?? 0) + v);
    }
    const cities = [...new Set([...data.locations.map((l) => l.name), ...byCityCat.keys()])].filter((c) => byCityCat.has(c));
    const toSlices = (m: Map<string, number>, colorOf: (k: string, i: number) => string): Slice[] =>
      [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([label, value], i) => ({ label, value, color: colorOf(label, i) }));
    return {
      total,
      perDay: [...perDay.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      catStacks: CATEGORIES.filter((c) => byCatCity.has(c)).map((cat) => ({
        label: cat,
        stacks: cities.filter((c) => byCatCity.get(cat)?.get(c)).map((c) => ({ value: byCatCity.get(cat)!.get(c)!, color: cityColor(c) })),
      })),
      cityStacks: cities.map((city) => ({
        label: city,
        stacks: CATEGORIES.filter((c) => byCityCat.get(city)?.get(c)).map((c) => ({ value: byCityCat.get(city)!.get(c)!, color: CATEGORY_COLORS[c] })),
      })),
      cities: cities.map((c) => ({ label: c, color: cityColor(c) })),
      types: toSlices(byType, (_, i) => PALETTE[i % PALETTE.length]),
      currencies: toSlices(byCurrency, (_, i) => PALETTE[(i + 3) % PALETTE.length]),
      categories: toSlices(byCat, (k) => CATEGORY_COLORS[k] ?? '#B0A8B9'),
    };
  }, [data, spendings, rates, settings.useDailyRates]);

  if (!data || !model) {
    return (
      <Screen style={{ alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </Screen>
    );
  }

  const homeSymbol = data.currencies.find((c) => c.code === data.trip.home_currency)?.symbol ?? data.trip.home_currency;
  const chartWidth = width - 32 - 32 - 40;
  const axis = { yAxisTextStyle: { color: colors.textMuted, fontSize: 10 }, xAxisLabelTextStyle: { color: colors.textMuted, fontSize: 10 }, rulesColor: colors.border, xAxisColor: colors.border, yAxisColor: colors.border };

  const doExport = async () => {
    setExporting(true);
    try {
      await exportTripToExcel(data, spendings, rates, settings.useDailyRates);
    } catch (e) {
      showAlert('Export failed', e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  };

  const Legend = ({ items }: { items: { label: string; color: string }[] }) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
      {items.map((i) => (
        <View key={i.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: i.color }} />
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>{i.label}</Text>
        </View>
      ))}
    </View>
  );

  const Donut = ({ title, slices }: { title: string; slices: Slice[] }) => {
    const sum = slices.reduce((a, s) => a + s.value, 0) || 1;
    const items = slices.map((s) => ({ ...s, label: `${s.label} ${Math.round((s.value / sum) * 100)}% · ${formatMoney(s.value, homeSymbol, 0)}` }));
    // Slices under 4% get no label on the chart (they would overlap); the legend still shows them.
    // Slices run clockwise from 12 o'clock, so a slice whose middle is past halfway sits on the left: its label is
    // right-aligned so it ends at the arrow's tail instead of running off the left edge.
    let cum = 0;
    const labelled = slices.map((s) => {
      const mid = (cum + s.value / 2) / sum;
      cum += s.value;
      return { value: s.value, color: s.color, show: s.value / sum >= 0.04, left: mid > 0.5 };
    });
    return (
      <Card>
        <Title>{title}</Title>
        {slices.length === 0 ? (
          <Muted>No data yet.</Muted>
        ) : (
          <View style={{ alignItems: 'center' }}>
            <PieChart
              data={labelled.map((s) => ({
                value: s.value, color: s.color,
                labelLineConfig: s.show ? undefined : { length: 0, tailLength: 0, thickness: 0 },
              }))}
              donut radius={72} innerRadius={38} innerCircleColor={colors.card}
              showExternalLabels extraRadius={58}
              labelLineConfig={{ length: 6, tailLength: 12, color: colors.textMuted, thickness: 1, labelComponentWidth: 52, labelComponentMargin: 4, avoidOverlappingOfLabels: true }}
              externalLabelComponent={(item, i) =>
                labelled[i ?? 0]?.show ? (
                  <SvgText fontSize={11} fontWeight="700" fill={colors.text} fontFamily={Platform.OS === 'web' ? 'system-ui, sans-serif' : undefined} x={labelled[i ?? 0].left ? 52 : 0} textAnchor={labelled[i ?? 0].left ? 'end' : 'start'}>
                    {shortMoney(item?.value ?? 0, homeSymbol)}
                  </SvgText>
                ) : null
              }
            />
          </View>
        )}
        <Legend items={items} />
      </Card>
    );
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Title style={{ marginBottom: 0 }}>{data.trip.name}</Title>
          <Pill text={`Total ${formatMoney(model.total, homeSymbol, 0)}`} />
        </View>
        <Button kind="secondary" title="⇩  Export to Excel" onPress={doExport} busy={exporting} disabled={spendings.length === 0} />

        <Card>
          <Title>Per day</Title>
          {model.perDay.length === 0 ? (
            <Muted>No data yet.</Muted>
          ) : (
            <BarChart
              data={model.perDay.map(([day, v]) => ({ value: Math.round(v), label: formatWall(day, false).slice(0, 5), frontColor: colors.primary }))}
              barWidth={22}
              spacing={14}
              noOfSections={4}
              width={chartWidth}
              maxValue={niceMax(Math.max(...model.perDay.map(([, v]) => Math.round(v))), 4)}
              overflowTop={16}
              showValuesAsTopLabel
              topLabelTextStyle={{ color: colors.textMuted, fontSize: 9 }}
              isAnimated
              {...axis}
            />
          )}
        </Card>

        <Card>
          <Title>By category, per city</Title>
          {model.catStacks.length === 0 ? <Muted>No data yet.</Muted> : (
            <BarChart stackData={model.catStacks} barWidth={26} spacing={18} noOfSections={4} width={chartWidth} isAnimated {...axis}
              xAxisLabelTextStyle={{ color: colors.textMuted, fontSize: 9 }} />
          )}
          <Legend items={model.cities} />
        </Card>

        <Card>
          <Title>By city, per category</Title>
          {model.cityStacks.length === 0 ? <Muted>No data yet.</Muted> : (
            <BarChart stackData={model.cityStacks} barWidth={26} spacing={18} noOfSections={4} width={chartWidth} isAnimated {...axis}
              xAxisLabelTextStyle={{ color: colors.textMuted, fontSize: 9 }} />
          )}
          <Legend items={CATEGORIES.map((c) => ({ label: c, color: CATEGORY_COLORS[c] }))} />
        </Card>

        <Donut title="By payment type" slices={model.types} />
        <Donut title="By currency" slices={model.currencies} />
        <Donut title="Category share" slices={model.categories} />
      </ScrollView>
    </Screen>
  );
}
