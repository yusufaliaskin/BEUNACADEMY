# BEÜN Academy — Mobile

Expo SDK 58 / React Native 0.88 mobil uygulaması. Beş gerçek BEÜN kursu, yazılı ve videolu dersler, yedi soru tipiyle quiz, kurs finali, mini projeler, öğrenim yolları, kaydedilenler, bildirimler ve Admin Studio içerir.

Uygulamanın tek kalıcı veri kaynağı hosted Supabase projesidir (`uyallpcykygkdcezpgym`). SQLite, local authority, localhost API ve demo seed kaldırılmıştır.

![BEÜN Academy ana ekranı](docs/screenshots/expo-web-home.png)

## Gereksinimler

- Node.js 20+ (doğrulanan: v24/v26) ve npm (`package-lock.json`)
- JDK 17
- Android SDK + NDK (CMake 3.31.6, Ninja 1.12)
- İsteğe bağlı: iOS için Xcode

## Kurulum

```bash
npm ci
cp .env.example .env.local   # public Supabase URL + publishable key
```

`.env.local` yalnız public değerler içerir. Service-role anahtarı, DB parolası veya OAuth secret mobil pakete girmez.

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (flat config) |
| `npm test` | Jest + React Native Testing Library |
| `npm start` | Expo dev server |
| `npm run android` | Android dev client (Metro gerekir) |
| `npm run web` | Expo Web |

## Mimari

- **Veri/yetki:** Supabase Postgres + RLS. Yazma işlemleri `api_quiz_*`, `api_final_*`, `api_practice_*`, `api_project_progress`, `enroll_course_self`, `complete_lesson_self` RPC'leri üzerinden yürür.
- **Rotalar:** Expo Router, 49 dosya tabanlı rota (`src/app`). Beş sekme: Ana Sayfa, Keşfet, Öğrenimim, Kaydet, Ara.
- **Durum:** TanStack Query v5, hesap kapsamlı query key'leri ve epoch iptali.
- **Tasarım:** BEÜN kırmızı/lacivert/beyaz kimliği, light/dark/system tema, Reanimated 4 motion, Liquid Glass sekme çubuğu.
- **Tipler:** `src/data/supabase/hosted.types.ts` MCP `generate_typescript_types` çıktısıdır; `database.types.ts` bunu yeniden dışa aktarır.

## Doğrulama

- TypeScript 0 hata, ESLint 0 hata, Jest 43 suite / 327 test.
- Hosted kabul: kimlik doğrulama, katalog, kayıt, ders tamamlama, quiz/practice/final, proje/yol/rapor, bildirim/materyal E2E doğrulaması yapıldı; kanıt çıktıları yerel QA arşivinde tutulur ve repoya dahil edilmez.
- Erişilebilirlik: axe WCAG 2.0/2.1 A+AA taramasında ana rotalarda 0 ihlal (`scripts/e2e/v103-routes.cjs`).
- Standalone smoke: `npx expo export --platform android` çıktısı Metro/localhost gerektirmez.

## Android build

```bash
npx expo prebuild --platform android
cd android
./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
```

Windows'ta uzun CMake nesne yolları için `android/gradle.properties` içinde `expo.android.cmakeObjectPathMax=250` ve `android.cmakeVersion=3.31.6` ayarlıdır.

Production APK/AAB üretimi için `plugins/with-release-signing.js` keystore zorunluluğu getirir; eksikse release build **hata verir**, debug keystore'a sessiz fallback yapmaz:

```bash
export BEUN_RELEASE_STORE_FILE=/secure/beun-release.keystore
export BEUN_RELEASE_STORE_PASSWORD=*** BEUN_RELEASE_KEY_ALIAS=beun BEUN_RELEASE_KEY_PASSWORD=***
./gradlew bundleRelease -PreactNativeArchitectures=arm64-v8a
```

Keystore ve parolalar repoya girmez. Internal test APK'sı (`assembleInternal`, debug sertifikalı, standalone) ayrı teslimat klasöründe dağıtılır; repoya dahil edilmez.

## Belgeler

- [API sözleşmesi](docs/contracts/api.md)
- [Veri sınırı](docs/contracts/data-boundary.md)
- [Beş kurs sözleşmesi](docs/contracts/five-courses-contract.md)
- [Backend boşlukları](docs/shared-backend/BACKEND_GAPS.md)

## Lisans

Bu depo BEÜN kurum içi kullanım içindir. Ayrıntılar için `SECURITY.md` ve `CONTRIBUTING.md`.
