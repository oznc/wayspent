import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import * as XLSX from 'xlsx';
import { downloadInBrowser } from './dialogs';
import { homeValue, RateMap } from './money';
import { zoneOfSpending } from './stops';
import { utcToWall, weekdayOfDay } from './time';
import type { Spending, TripData } from './types';

/** Writes all spendings of a trip, oldest first, to an .xlsx file and opens the share sheet. */
export async function exportTripToExcel(data: TripData, spendings: Spending[], rates: RateMap, useDaily: boolean): Promise<void> {
  const home = data.trip.home_currency;
  const rows = [...spendings]
    .sort((a, b) => a.spent_at.localeCompare(b.spent_at))
    .map((s) => {
      const cur = data.currencies.find((c) => c.id === s.currency_id);
      const loc = data.locations.find((l) => l.id === s.location_id);
      const type = data.types.find((t) => t.id === s.spending_type_id);
      const tz = zoneOfSpending(data, s);
      const wall = utcToWall(s.spent_at, tz);
      const hv = homeValue(s, data, rates, useDaily);
      return {
        Id: s.id,
        'Local date': wall.slice(0, 10),
        'Local time': wall.slice(11, 16),
        Weekday: weekdayOfDay(wall.slice(0, 10)),
        'Time zone': tz,
        'UTC date/time': s.spent_at,
        Quantity: s.quantity,
        Currency: cur?.code ?? '',
        [`Value (${home})`]: hv.value,
        'Rate used': hv.rate,
        'Rate source': hv.source,
        City: loc?.name ?? '',
        Type: type?.name ?? '',
        Category: s.category ?? '',
        Notes: s.notes ?? '',
        'Created on (UTC)': s.created_at,
        'Entered by': s.created_by_name ?? '',
        'Updated on (UTC)': s.updated_at,
        'Updated by': s.updated_by_name ?? '',
      };
    });
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Spendings');
  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string;
  const safe = data.trip.name.replace(/[^\w-]+/g, '_').slice(0, 40) || 'trip';
  if (Platform.OS === 'web') {
    downloadInBrowser(base64, `${safe}-spendings.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return;
  }
  const uri = `${FileSystem.cacheDirectory}${safe}-spendings.xlsx`;
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  await Sharing.shareAsync(uri, {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    dialogTitle: `Export ${data.trip.name}`,
  });
}
