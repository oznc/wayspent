# Wayspent: draft spec (v0.1)

A new Android app built from scratch for upcoming trips. It's an open-source stack, separate from the ODC version, and no data is migrated.

## Stack
- **App:** React Native 0.88 with Expo SDK 58, written in TypeScript. Navigation uses Expo Router.
- **On the phone:** `expo-sqlite` holds all data, so the app opens, reads and saves without internet.
- **Server:** Supabase, an open-source Postgres server with auth and row-level security. It holds the shared copy that you and your partner sync to.
- **Calendar:** `expo-calendar` reads the calendars on the phone, including Google accounts synced to it. No Google Cloud keys are needed.
- **Charts:** `react-native-gifted-charts` (SVG).
- **Excel export:** SheetJS `xlsx`, shared through the Android share sheet.

## Concepts
Every entity has a UUID generated on the phone. It also has `created_at/by`, `updated_at/by` and `deleted_at` (soft delete), so records can be created offline and synced safely later.

| Entity | Fields | Notes |
|---|---|---|
| **Trip** | name, start date, end date, home currency (default EUR), owner | Must exist before any spending is entered. |
| **TripMember** | trip, user, role (owner / member) | The owner shares a 6-character invite code, and the partner joins with it. |
| **Currency** | trip, code (ISO, e.g. JPY), name, symbol, decimals, average rate per home currency (optional, manual) | Entered per trip. Can be copied from an earlier trip. |
| **Location** | trip, name, currency, time zone (IANA, chosen from a list), colour | Entered per trip. Its currency sets the default currency of a spending. |
| **TripStop** | trip, location, arrival (local date and time), departure, source (calendar / manual), calendar event id | Defines where you are when. On travel days the arrival time decides which city counts. |
| **SpendingType** | trip, name, sort order | Entered per trip (e.g. Cash, Revolut, ABN AMRO). Can be copied from an earlier trip. |
| **Category** | fixed list: Transport, Accommodation, Food & drinks, Shopping, Activities, Other | Not editable in v1. |
| **Spending** | trip, quantity, currency, spent at (UTC), location, spending type, category, notes | The location is assigned automatically from the TripStop at that moment. The currency comes from that location. |
| **DailyRate** | date, currency code, units per home currency | Kept on the phone, fetched from the open-source currency-api. Falls back to the trip currency's average rate. |

Time rule: all times are stored in UTC. Each spending is shown in its location's own time zone, converted once, on the phone.

## Creating a trip (wizard)
1. **Basics:** name, dates and home currency.
2. **Currencies:** add the currencies, or copy them from an earlier trip.
3. **Locations:** add each city with its currency and time zone.
4. **Stops:**
   - Tap *Find in my calendar*. The app searches the phone's calendars within the trip dates for events whose title or location matches a city: hotel bookings, flights, or all-day events such as "Tokyo".
   - It proposes stops, and you confirm or adjust each one.
   - Any city without a match asks you for its arrival and departure dates.
5. **Spending types:** add them, or copy them from an earlier trip.

## Screens
- **Sign in:** Supabase email and password. Needed only the first time; after that the session stays on the phone and the app opens offline.
- **Trips:**
  - Lists your trips and lets you create a trip or join one with an invite code.
  - Shows the current trip at the top.
  - Opening a trip shows its Spendings.
- **Spendings (main):** the same layout as the original OutSystems app:
  - Amount and currency, then a "Paid" button, with an *Extra* section for notes, type and category.
  - Search, group by day / city / category / type, and sort.
  - Collapsible groups with totals, and expandable cards with a sticky group header.
  - A sync status chip: "Offline · 3 to sync", "Synced 2 min ago".
- **Edit spending:** every field, delete, and created/updated lines in local time.
- **Overview:**
  - Per day, by category by city, by city by category, and by payment type.
  - By currency, and category share in %.
  - Export to Excel.
- **Trip settings:** edit the trip's data from the wizard and share its invite code.
- **App settings:** dark mode, show amounts in the home currency, use daily rates, sign out.

## Offline and sync
- **The phone's database is always used.** Every screen reads and writes the phone's SQLite database and never waits for the network.
- **Unsent changes are queued.** Every change is also written to a local *outbox* table.
- **When sync runs:** when the phone gets a connection, when the app comes to the foreground, and every few minutes while it's open.
- **How sync works:**
  1. It sends the outbox to Supabase as upserts keyed by UUID, so sending the same change twice does no harm.
  2. It then pulls rows of your trips that changed since the last sync.
- **Conflicts:** the most recent `updated_at` wins. Deletes are soft, so they sync too.
- **Access:** row-level security in Supabase allows only the trip's members to read or write its data.

## Not in v1 (next steps)
- Budgets
- Splitting costs between travellers
- Receipt scanning
- An iOS build
