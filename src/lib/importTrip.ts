import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import * as XLSX from 'xlsx';
import { downloadInBrowser } from './dialogs';
import * as Sharing from 'expo-sharing';
import { SAMPLE_EXCEL_BASE64, SAMPLE_EXCEL_NAME } from './sampleExcel';
import { getDb } from './db';
import { ImportPlan, planFromWorkbook } from './excelImport';
import { createTrip, currencyInfo, insertMany, LOCATION_COLORS, newId } from './repo';
import { notifyChanged } from './events';
import type { Trip } from './types';

export type ImportResult = { trip: Trip; plan: ImportPlan };

/** Lets the user pick an .xlsx file and reads it into an import plan. Returns null if they cancel. */
export async function pickExcelPlan(): Promise<ImportPlan | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/octet-stream',
    ],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (res.canceled || !res.assets?.[0]) return null;
  const asset = res.assets[0];
  let wb: XLSX.WorkBook;
  try {
    if (Platform.OS === 'web') {
      // In a browser the picked file is a File/blob URL, not a path on disk.
      const buf = asset.file ? await asset.file.arrayBuffer() : await (await fetch(asset.uri)).arrayBuffer();
      wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
    } else {
      const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
      wb = XLSX.read(base64, { type: 'base64' });
    }
  } catch {
    throw new Error('This file could not be opened as an Excel file.');
  }
  return planFromWorkbook(wb);
}

/** Creates the trip with all its setup and spendings from a plan. */
export async function createTripFromPlan(plan: ImportPlan): Promise<Trip> {
  const trip = await createTrip({ name: plan.name, start_date: plan.start, end_date: plan.end, home_currency: plan.home });
  const db = await getDb();
  const homeRow = await db.getFirstAsync<{ id: string }>('SELECT id FROM currencies WHERE trip_id = ? AND code = ?', trip.id, trip.home_currency);

  const currencyId = new Map<string, string>([[plan.home, homeRow!.id]]);
  const currencies = plan.currencies.filter((c) => c.code !== plan.home).map((c, i) => {
    const id = newId();
    currencyId.set(c.code, id);
    const info = currencyInfo(c.code);
    return { id, trip_id: trip.id, code: c.code, name: info.name, symbol: info.symbol, decimals: info.decimals, avg_rate: c.avgRate, sort: i + 1 };
  });
  await insertMany('currencies', currencies);

  const locationId = new Map<string, string>();
  const locations = plan.locations.map((l, i) => {
    const id = newId();
    locationId.set(l.name, id);
    return {
      id, trip_id: trip.id, name: l.name, time_zone: l.timeZone ?? 'UTC', currency_id: l.code ? currencyId.get(l.code) ?? null : null,
      color: LOCATION_COLORS[i % LOCATION_COLORS.length], sort: i,
    };
  });
  await insertMany('locations', locations);

  await insertMany('trip_stops', plan.stops.map((s, i) => ({
    id: newId(), trip_id: trip.id, location_id: locationId.get(s.city)!, arrival_local: s.arrival,
    departure_local: plan.stops[i + 1]?.arrival ?? null, source: 'import', calendar_event_id: null,
  })));

  const typeId = new Map<string, string>();
  await insertMany('spending_types', plan.types.map((name, i) => {
    const id = newId();
    typeId.set(name, id);
    return { id, trip_id: trip.id, name, sort: i };
  }));

  await insertMany('spendings', plan.spendings.map((s) => ({
    id: newId(), trip_id: trip.id, quantity: s.quantity, currency_id: currencyId.get(s.code) ?? null, spent_at: s.spentAt,
    location_id: s.city ? locationId.get(s.city) ?? null : null, spending_type_id: s.type ? typeId.get(s.type) ?? null : null,
    category: s.category, notes: s.notes, created_by_name: s.by ?? undefined,
  })));

  // Keep the daily rates the old app used, so amounts match the file.
  if (plan.dailyRates.length) {
    await db.withTransactionAsync(async () => {
      for (const r of plan.dailyRates) {
        await db.runAsync(
          'INSERT INTO daily_rates(rate_date, code, units_per_eur) VALUES (?, ?, ?) ON CONFLICT(rate_date, code) DO UPDATE SET units_per_eur = excluded.units_per_eur',
          r.date, r.code, r.perEur,
        );
      }
    });
  }
  notifyChanged();
  return trip;
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Saves the sample Excel into a folder the user picks. Returns the file name, or null if they cancel. */
export async function saveSampleExcel(): Promise<string | null> {
  const saf = FileSystem.StorageAccessFramework;
  const perm = await saf.requestDirectoryPermissionsAsync(saf.getUriForDirectoryInRoot('Documents'));
  if (!perm.granted) return null;
  const uri = await saf.createFileAsync(perm.directoryUri, SAMPLE_EXCEL_NAME.replace(/\.xlsx$/, ''), XLSX_MIME);
  await FileSystem.writeAsStringAsync(uri, SAMPLE_EXCEL_BASE64, { encoding: FileSystem.EncodingType.Base64 });
  return SAMPLE_EXCEL_NAME;
}

/** Opens the share sheet with the sample Excel (to open it in Sheets/Excel, mail it, or save it to Drive). */
export async function shareSampleExcel(): Promise<void> {
  if (Platform.OS === 'web') return downloadSampleInBrowser();
  const uri = `${FileSystem.cacheDirectory}${SAMPLE_EXCEL_NAME}`;
  await FileSystem.writeAsStringAsync(uri, SAMPLE_EXCEL_BASE64, { encoding: FileSystem.EncodingType.Base64 });
  await Sharing.shareAsync(uri, { mimeType: XLSX_MIME, dialogTitle: 'Sample Excel', UTI: 'org.openxmlformats.spreadsheetml.sheet' });
}

/** Web: the browser downloads the sample straight into its Downloads folder. */
export function downloadSampleInBrowser(): void {
  downloadInBrowser(SAMPLE_EXCEL_BASE64, SAMPLE_EXCEL_NAME, XLSX_MIME);
}
