import { useEffect, useState } from 'react';
import { notifyChanged, useDataVersion, useQuery } from './events';
import { ensureLatest, ensureRates, loadRates, RateMap } from './money';
import { getTripData, listSpendings } from './repo';
import { localDayOfSpending } from './stops';
import { useSync } from './syncProvider';
import { useTheme } from './theme';
import type { Spending, TripData } from './types';

/** Trip data, its spendings and cached daily rates; fetches missing rates when online. */
export function useTrip(tripId: string) {
  const { settings } = useTheme();
  const { online } = useSync();
  const v = useDataVersion();
  const { data, loading } = useQuery(() => getTripData(tripId), [tripId], null as TripData | null);
  const { data: spendings } = useQuery(() => listSpendings(tripId), [tripId], [] as Spending[]);
  const [rates, setRates] = useState<RateMap>(new Map());

  useEffect(() => {
    void loadRates().then(setRates);
  }, [v]);

  useEffect(() => {
    if (!data || !online || !settings.useDailyRates || spendings.length === 0) return;
    const days = spendings.map((s) => localDayOfSpending(data, s));
    const codes = [...data.currencies.map((c) => c.code), data.trip.home_currency];
    void (async () => {
      const gotLatest = await ensureLatest();
      const stored = await ensureRates(days, codes);
      if (gotLatest || stored) notifyChanged();
    })();
  }, [data, spendings, online, settings.useDailyRates]);

  return { data, spendings, rates, loading };
}
