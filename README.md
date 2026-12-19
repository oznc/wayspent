# Wayspent

An offline-first holiday spending tracker for Android and the web ([wayspent.expo.app](https://wayspent.expo.app)). It uses only open-source pieces: Expo / React Native, SQLite on the phone, and Supabase for sync. The design is in [SPEC.md](SPEC.md).

## How it works
- **Offline first:** every screen reads and writes the SQLite database on the phone, so the app opens and saves spendings without internet. Changes go to an outbox. They're pushed to Supabase when the phone is online, when the app comes to the foreground, and every 3 minutes. Then changes from your travel partner are pulled in. The most recent edit wins.
- **Trips:** every spending belongs to a trip. A trip has its own currencies, cities with a time zone, stops (where you are when) and payment types. The trip wizard can find stop dates in the calendars on the phone. Any city it can't find asks for its dates.
- **Time:** all times are stored in UTC. A spending is shown in the time zone of its city, converted once, in `src/lib/time.ts`.

## One-time setup: Supabase (to share between phones)
1. Create a free project at supabase.com (or self-host Supabase).
2. Open **SQL editor**, paste [supabase/schema.sql](supabase/schema.sql) and run it, then [supabase/grants.sql](supabase/grants.sql).
3. Optional: under **Authentication → Providers → Email**, turn off *Confirm email*, so you can sign in straight after signing up.
4. Copy `.env.example` to `.env` and fill in **Project URL** and **anon public key** from *Project Settings → API*.
5. Rebuild the app. The `.env` values are built into the APK.

Without `.env` the app still works, as "on this phone only".

## Optional: AI search
Advanced search works offline without any setup. Its **Ask AI** button uses a free Google Gemini key through a Supabase Edge Function, limited to 25 searches per user per day.
1. Run [supabase/ai_search.sql](supabase/ai_search.sql) in the SQL editor.
2. Deploy the function: `npx supabase functions deploy ai-search --no-verify-jwt`
3. Create a key at aistudio.google.com and store it: `npx supabase secrets set GEMINI_API_KEY=...`

## Web version
```powershell
npx expo export --platform web
npx eas-cli deploy --prod
```
The web version keeps its data in the browser (SQLite in OPFS) and syncs the same way. Outlook and Google Calendar need OAuth client IDs in `.env` (`EXPO_PUBLIC_MICROSOFT_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_CLIENT_ID`) with `<site>/oauth-callback` as redirect address.

## Build the APK (Windows)
The path to the project must contain only ASCII characters, which is why it lives in `C:\dev`.

```powershell
$env:JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"
$env:ANDROID_HOME="C:\Android\sdk"
$env:GRADLE_USER_HOME="C:\Android\gradle"
$env:JAVA_TOOL_OPTIONS="-Djdk.net.unixdomain.tmpdir=C:\Android\tmp -Djava.io.tmpdir=C:\Android\tmp"
npx expo prebuild --platform android
cd android; .\gradlew.bat assembleRelease
```

The APK is written to `android/app/build/outputs/apk/release/app-release.apk`. It's signed with the debug key, which is fine for installing on your own phones. For Google Play you need a real upload key.

## Install on a phone
- **Over USB:** turn on USB debugging, then run `C:\Android\sdk\platform-tools\adb.exe install -r app-release.apk`.
- **Without USB:** copy the APK to the phone, open it, and allow installing apps from that source.

## Tests
```powershell
npx tsc --noEmit
npx tsx tests/time.test.ts
npx tsx tests/stops.test.ts
```
