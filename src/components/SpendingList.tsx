import React, { useMemo, useState } from 'react';
import { Pressable, SectionList, Text, View } from 'react-native';
import { formatMoney, homeValue, RateMap } from '../lib/money';
import { localDayOfSpending } from '../lib/stops';
import { Settings, useTheme } from '../lib/theme';
import { formatWall, weekdayOfDay } from '../lib/time';
import type { Spending, TripData } from '../lib/types';
import { SpendingCard } from './SpendingCard';
import { Select } from './ui';

// The grouped spending list with its Group by / Sort dropdowns and expand/collapse buttons.
// Used by the trip's main page and by Advanced search.

type Section = { key: string; title: string; total: number; data: Spending[]; count: number };

export function groupSpendings(data: TripData, list: Spending[], rates: RateMap, settings: Settings): Section[] {
  const sorted = [...list].sort((a, b) => {
    if (settings.sort === 'oldest') return a.spent_at.localeCompare(b.spent_at);
    if (settings.sort === 'highest') {
      return (homeValue(b, data, rates, settings.useDailyRates).value ?? 0) - (homeValue(a, data, rates, settings.useDailyRates).value ?? 0);
    }
    return b.spent_at.localeCompare(a.spent_at);
  });
  const map = new Map<string, Section>();
  for (const s of sorted) {
    let key: string;
    let title: string;
    switch (settings.groupBy) {
      case 'city': {
        const loc = data.locations.find((l) => l.id === s.location_id);
        key = loc?.id ?? 'none';
        title = loc?.name ?? 'No city';
        break;
      }
      case 'category':
        key = s.category ?? 'none';
        title = s.category ?? 'No category';
        break;
      case 'type': {
        const t = data.types.find((x) => x.id === s.spending_type_id);
        key = t?.id ?? 'none';
        title = t?.name ?? 'No payment type';
        break;
      }
      default: {
        key = localDayOfSpending(data, s);
        title = `${formatWall(key, false)} · ${weekdayOfDay(key)}`;
      }
    }
    const sec = map.get(key) ?? { key, title, total: 0, data: [], count: 0 };
    sec.data.push(s);
    sec.count++;
    sec.total += homeValue(s, data, rates, settings.useDailyRates).value ?? 0;
    map.set(key, sec);
  }
  const sections = [...map.values()];
  if (settings.groupBy === 'day') sections.sort((a, b) => (settings.sort === 'oldest' ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key)));
  else sections.sort((a, b) => b.total - a.total);
  return sections;
}

type Props = {
  data: TripData;
  spendings: Spending[];
  rates: RateMap;
  /** Shown above the dropdowns. */
  header: React.JSX.Element;
  /** Shown instead of the dropdowns and list when there are no spendings. */
  empty?: React.JSX.Element;
  /** Spendings to mark on their card, with the mark's text. */
  marks?: Map<string, string>;
};

export function SpendingList({ data, spendings, rates, header, empty, marks }: Props) {
  const { colors, settings, update } = useTheme();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const sections = useMemo(() => groupSpendings(data, spendings, rates, settings), [data, spendings, rates, settings]);
  const homeCur = data.currencies.find((c) => c.code === data.trip.home_currency);
  const homeSymbol = homeCur?.symbol ?? data.trip.home_currency;

  const toggle = (set: Set<string>, key: string, setter: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setter(next);
  };
  const allCollapsed = sections.length > 0 && sections.every((s) => collapsed.has(s.key));

  const listHeader = (
    <View>
      {header}
      {sections.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8 }}>
          <Select value={settings.groupBy} onChange={(v) => v && update({ groupBy: v as Settings['groupBy'] })} title="Group by" style={{ flex: 1 }}
            options={[{ value: 'day', label: 'By day' }, { value: 'city', label: 'By city' }, { value: 'category', label: 'By category' }, { value: 'type', label: 'By payment type' }]} />
          <Select value={settings.sort} onChange={(v) => v && update({ sort: v as Settings['sort'] })} title="Sort" style={{ flex: 1 }}
            options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'highest', label: 'Highest first' }]} />
          <Pressable hitSlop={8} onPress={() => setCollapsed(allCollapsed ? new Set() : new Set(sections.map((s) => s.key)))}
            accessibilityRole="button" accessibilityLabel={allCollapsed ? 'Open all groups' : 'Close all groups'}>
            <Text style={{ color: colors.link, fontSize: 20, fontWeight: '800' }}>{allCollapsed ? '⇊' : '⇈'}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  return (
    <SectionList
      sections={sections.map((s) => ({ ...s, data: collapsed.has(s.key) ? [] : s.data }))}
      keyExtractor={(s) => s.id}
      ListHeaderComponent={listHeader}
      stickySectionHeadersEnabled
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: 40 }}
      ListEmptyComponent={empty ?? undefined}
      renderSectionHeader={({ section }) => {
        const sec = section as unknown as Section;
        const isCollapsed = collapsed.has(sec.key);
        const full = sections.find((s) => s.key === sec.key);
        const ids = full ? full.data.map((s) => s.id) : [];
        const allOpen = !isCollapsed && ids.length > 0 && ids.every((i) => expanded.has(i));
        const toggleGroupCards = () => {
          const next = new Set(expanded);
          ids.forEach((i) => (allOpen ? next.delete(i) : next.add(i)));
          setExpanded(next);
          if (!allOpen && isCollapsed) toggle(collapsed, sec.key, setCollapsed);
        };
        return (
          <Pressable onPress={() => toggle(collapsed, sec.key, setCollapsed)}
            style={{ backgroundColor: colors.dark ? colors.cardAlt : colors.primarySoft, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ color: colors.accent, marginRight: 8 }}>{isCollapsed ? '▸' : '▾'}</Text>
            <Text style={{ flex: 1, color: colors.text, fontWeight: '800', textTransform: 'uppercase', fontSize: 13 }}>
              {sec.title} <Text style={{ color: colors.textMuted, fontWeight: '600' }}>({sec.count})</Text>
            </Text>
            <Text style={{ color: colors.accent, fontWeight: '800' }}>{formatMoney(sec.total, homeSymbol)}</Text>
            <Pressable hitSlop={10} onPress={toggleGroupCards} accessibilityRole="button"
              accessibilityLabel={allOpen ? 'Collapse all spendings in this group' : 'Expand all spendings in this group'}
              style={{ marginLeft: 14, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, borderWidth: 1, borderColor: colors.accent }}>
              <Text style={{ color: colors.accent, fontWeight: '800', fontSize: 15 }}>{allOpen ? '⇈' : '⇊'}</Text>
            </Pressable>
          </Pressable>
        );
      }}
      renderItem={({ item }) => (
        <SpendingCard s={item} data={data} rates={rates} mark={marks?.get(item.id)}
          expanded={expanded.has(item.id)} onToggle={() => toggle(expanded, item.id, setExpanded)} />
      )}
    />
  );
}
