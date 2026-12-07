# BEÜN Academy

BEÜN Academy — Zonguldak Bülent Ecevit Üniversitesi için Expo/React Native Android eğitim
uygulaması. Beş gerçek kurs, yazılı/videolu dersler, quiz, final, pratik, mini projeler, öğrenme
yolları, kaydedilenler, bildirimler ve Admin Studio içerir.

**Sürüm:** `0.1.2` · **Paket:** `dev.beun.academy` (internal test: `dev.beun.academy.qa`) ·
**Platform:** Android (Expo SDK 58 / React Native 0.88)

Tek kalıcı veri kaynağı hosted Supabase projesidir. SQLite, local authority, demo seed ve
indirilebilir kurs sistemi yoktur.

## Gereksinimler

- Node.js 20+ (doğrulanan v24/v26), npm (`package-lock.json`)
- JDK 17, Android SDK + NDK, CMake 3.31.6 / Ninja 1.12

## Kurulum

```bash
npm ci
cp .env.example .env.local   # public Supabase URL + publishable key
```

`.env.local` yalnız public değerler içerir. Service-role anahtarı, DB parolası, keystore veya
OAuth secret pakete girmez.

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Jest |
| `npm start` / `npm run web` | Expo dev server |
| `npm run android` | Metro gerektiren development build |

## Mimari özeti

- Expo Router (`src/app`), beş sekme, hesap kapsamlı TanStack Query cache ve epoch iptali.
- Supabase Auth (PKCE + SecureStore), RLS/RPC tabanlı veri ve yetki.
- Design token tabanlı light/dark/system tema, Reanimated motion, kontrollü Liquid Glass.
- Yerel Expo modülü `modules/beun-widgets` ile dört gerçek Android AppWidget.
- Native kimlik, izinler, bildirim kanalları ve kısayollar config plugin'lerle prebuild'e taşınır.

## Doğrulama

Güncel sayılar ve durumlar `docs/PROJECT_STATUS.md` içinde tutulur. Native cihaz sonuçları
yalnız ADB/cihaz kanıtıyla PASS sayılır.

## Android build

```bash
EXPO_PUBLIC_APP_ENV=staging EXPO_PUBLIC_DISTRIBUTION_CHANNEL=internal \
  npx expo prebuild --platform android
cd android && ./gradlew assembleInternal
```

`android/` üretilen ağaçtır; kalıcı yapılandırma `app.config.ts` ve `plugins/` altındadır.
Ayrıntılar: `docs/ANDROID.md`, `docs/DEVELOPMENT.md`, `docs/RELEASE.md`.

## Belgeler

`docs/ARCHITECTURE.md` · `DEVELOPMENT.md` · `DESIGN_SYSTEM.md` · `BACKEND.md` · `SECURITY.md` ·
`ANDROID.md` · `TESTING.md` · `RELEASE.md` · `PROJECT_STATUS.md` · `SCREEN_COVERAGE.md` ·
`USER_ACTIONS.md`
