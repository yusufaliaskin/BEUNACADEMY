# BEÜN Academy

Zonguldak Bülent Ecevit Üniversitesi için geliştirilen **Expo / React Native** eğitim uygulaması.
Beş gerçek kurs, yazılı ve videolu dersler, modül sınavları (quiz), final değerlendirmesi, yanlış
cevap pratiği, mini projeler, öğrenme yolları, kaydedilenler, bildirimler ve rol tabanlı
İçerik/Yönetim Stüdyosu (Eğitmen & Yönetici) içerir.

- **Sürüm:** `0.1.3` (`android.versionCode: 10`)
- **Paket:** `dev.beun.academy` (internal test: `dev.beun.academy.qa`)
- **Platformlar:** Android (birincil native hedef; imzalı APK + AAB), Windows x64 masaüstü (.NET 10 + Edge WebView2 portable/setup EXE, **imzasız**), Expo Web (doğrulanmış tarayıcı/tablet deneyimi), iOS/Expo (paylaşılan kod tabanı; fiziksel iOS cihaz doğrulaması bekliyor).

> Tek kalıcı veri otoritesi **hosted Supabase** projesidir. Yerel `expo-sqlite` yalnızca çevrimdışı
> önbellek/kuyruk (outbox) desteği içindir; yerel otorite veya demo seed değildir.

## Doğrulanmış Özellikler

- **Öğrenci:** Kimlik doğrulama (PKCE + SecureStore), yasal/KVKK onay kapısı, 5 sekme (`Ana Sayfa`, `Keşfet`, `Eğitimlerim`, `Kaydedilenler`, `Ara`), öğrenme yolları, yazılı/YouTube/video dersler, quiz, final, yanlış cevap pratiği, mini proje ilerlemesi, bildirimler, profil/ayarlar (açık/koyu/sistem + yüksek kontrast + okuma ölçeği).
- **Eğitmen & Yönetici Stüdyosu:** Kurs/modül/ders yönetimi, revizyon taslağı ve yayın inceleme kuyruğu, sıkı `0–100` tamsayı geçme notu doğrulaması (UI + Repo + Zod + DB CHECK), eğitmen davet akışı, kullanıcı yönetimi ve duyuru/destek ekranları.
- **Tasarım Sistemi & Erişilebilirlik:** Kurumsal BEÜN paleti (`#0032A0` mavi, `#E30A17` kurumsal kırmızı; `danger` belirteçlerinden ayrı), adaptif telefon/tablet düzen (`320..1024px+` ölçülmüş kolon hesabı, rail/sidebar), `>= 44×44px` dokunma hedefleri, ortak `<Dialog>` / ARIA `role="dialog"` / `useModalReturnFocus`, Skeleton yükleyiciler ve `reduceMotion` uyumlu hareket token'ları (`contentReveal: 180ms`).
- **Native Modül:** `modules/beun-widgets` ile dört Android AppWidget; kalıcı native yapılandırma `app.config.ts` ve `plugins/` altındadır.

### Açık / Harici Bağımlı Öğeler (`BLOCKED_EXTERNAL`)

- Fiziksel Android/iOS cihaz testleri (SQLite process death, TalkBack, biometric, Liquid Glass GPU, APK kurulum akışı).
- Hosted Supabase TLS preflight doğrulaması ve kullanıcı onayı bekleyen migration uygulaması (`0066`, `0067`, `0068`) + eşzamanlı `account-delete` Edge Function dağıtımı.
- Canlı SMTP e-posta teslimatı ve hosted Turnstile/CAPTCHA zorlaması.
- GitHub Release/tag yayını (`gh` CLI / operatör onayı) ve üretim imzalama ortam değişkenleri.

## Teknoloji Yığını ve Mimari

- **İstemci:** Expo SDK 58, React 19.3, React Native 0.88, Expo Router (`src/app/`), TypeScript 6, TanStack Query 5, Zod 4, Reanimated 4, `expo-video`, `expo-sqlite`, `expo-secure-store`, `expo-notifications`.
- **Veri & Yetki:** Supabase JS (`@supabase/supabase-js`), PostgreSQL 17, RLS politikaları, `SECURITY DEFINER` RPC'ler (sabit `search_path`), Edge Functions (`account-delete`, `admin-invite-instructor`), Storage (`course-covers`, `lesson-images`, `avatars`, `brand-assets`, `course-media`).
- **Kök Durum İzolasyonu:** Hesap kapsamlı (`accountScope`) TanStack Query cache, epoch/abort iptali ve çıkışta widget/önbellek temizliği.

## Klasör Haritası

```text
src/
  app/              Expo Router ekranları (79 production + 2 __DEV__ route)
  features/         Alan bazlı ekran, hook ve repository katmanları
  design-system/    Token, primitive, öğrenme kartı, navigasyon, motion, skeleton
  providers/        Theme, AuthGate, LegalConsent, AppServices, Update
  localization/     TR metinleri ve EN karşılıkları (src/localization/en.ts)
  services/         Supabase istemcisi, cihaz ve çevrimdışı yardımcı servisler
modules/            Yerel Expo modülü (beun-widgets)
plugins/            Expo config plugin'leri (kalıcı native ayarlar)
supabase/           Migration'lar (0001–0068), Edge Functions, ROLLOUT_MANIFEST.md
scripts/            DB, release, Android, Graphify ve E2E/QA araçları
__tests__/          Jest unit/entegrasyon/UI test paketleri (199 suite)
docs/               Mimari, tasarım, güvenlik, geliştirme ve release belgeleri
artifacts/          Yerel build/release çıktıları (gitignored)
```

## Gereksinimler

- **Node.js** 20+ ve `npm` (`package-lock.json`)
- **Android Build:** JDK 17, Android SDK/NDK, CMake / Ninja
- **Yerel DB Doğrulama:** PGlite (`devDependencies`) ve/veya yerel PostgreSQL 17.12

## Kurulum ve İlk Çalıştırma

```bash
npm ci
cp .env.example .env.local   # public ortam değişkenlerini doldurun
npm start                    # Expo dev server
```

### Expo Web Geliştirme

```bash
npm run web
```

### Android Geliştirme Build

```bash
npm run android
```

`android/` ve `ios/` üretilen dizinlerdir; kalıcı native değişiklikler `app.config.ts`, `plugins/` ve `modules/` içinde yapılır.

### Windows Masaüstü Build (`.NET 10 + Edge WebView2`)

`desktop/windows/` ve `desktop/windows-installer/` projeleri, Expo Web çıktısını (`wa-sqlite.wasm`
dahil) gömülü loopback HTTP sunucusu üzerinden WebView2 penceresinde çalıştırır:

```powershell
./scripts/windows/build-windows.ps1
```

Çıktılar (`artifacts/release/v0.1.3-final/`):
- `BEUN-Academy-v0.1.3-windows-x64-portable.exe` (tek dosya, `--smoke-check` destekli, **imzasız**)
- `BEUN-Academy-v0.1.3-windows-x64-setup.exe` (kullanıcı kapsamlı kurulum, UAC gerekmez, Başlat/Masaüstü kısayolu + Uninstall kaydı, **imzasız**)

> Windows `.exe` paketleri Authenticode sertifikası ile imzalanmamıştır; ilk çalıştırmada Windows
> SmartScreen uyarısı görülebilir.

### Android Release Build (APK & AAB)

```powershell
./scripts/android/build-release.ps1            # imzalı release APK
./scripts/android/build-release.ps1 -BuildAab  # imzalı release APK + AAB
```

## Ortam Değişkenleri (`.env.example`)

Yalnızca **public** değerler `.env.local` içine girilir; service-role anahtarı, DB parolası veya keystore sırrı istemciye asla paketlenmez.

| Değişken | Amaç |
|---|---|
| `EXPO_PUBLIC_APP_ENV` | Çalışma ortamı (`development` / `staging` / `production`) |
| `EXPO_PUBLIC_SUPABASE_URL` | Hosted Supabase proje URL'i |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public Supabase publishable anahtarı |
| `EXPO_PUBLIC_AUTH_POLICY` | Kayıt politikası (ör. `open_registration`) |
| `EXPO_PUBLIC_TURNSTILE_SITE_KEY` | Opsiyonel Cloudflare Turnstile public site key |
| `EXPO_PUBLIC_DISTRIBUTION_CHANNEL` | Build dağıtım kanalı (`development` / `github` / `play`) |
| `BEUN_RELEASE_*` | Yalnızca build shell/CI secret alanında tutulan imzalama değişken adları |

## Test ve Kalite Komutları

| Komut | Açıklama | Doğrulanan Son Durum |
|---|---|---|
| `npm run typecheck` | `tsc --noEmit` | Exit `0` |
| `npm run lint` | ESLint kontrolü | Exit `0` (uygulama/test 0 hata, 0 uyarı) |
| `npm test` | Jest (`--maxWorkers=2 --no-coverage --ci`) | **199/199** suite, **1,393/1,393** test |
| `npm run db:check` | Rollout manifest + migration güvenlik denetimi | **10/10** yerel DB kapısı + PG 17.12 PASS |
| `npm run graphify:surfaces` | Doküman/kod/test/DB yüzey indeksi | `FRESH` |
| `npm start` / `npm run web` | Yerel Expo dev server | Web `80/80` route × `10` genişlik Playwright PASS |

## Yerel vs Hosted Supabase ve Migration Süreci

- Tüm veritabanı değişiklikleri **yalnızca additive** migration olarak `supabase/migrations/` altına eklenir; geçmiş migration'lar (`0001`–`0065`) asla silinmez veya değiştirilmez.
- Production uygulama, Edge Function dağıtımı ve veri silme işlemleri **açık kullanıcı onayı** gerektirir.
- **Held / onay bekleyen migration'lar:** `0066_fix_publish_revision_saved_items.sql`, `0067_guard_direct_deletion_requests.sql` (`account-delete` Edge Function ile aynı dalgada), `0068_learning_path_position_uniqueness.sql`. Güncel plan: `supabase/ROLLOUT_MANIFEST.md`.

## Build ve Release Çıktıları

- Yerel release çıktıları `artifacts/release/` altında sürüm bazlı saklanır (gitignored).
- Android release hattı: `scripts/android/build-release.ps1` ve `.github/workflows/release.yml` (`workflow_dispatch`).
- Dağıtım ve doğrulama sözleşmesi: `docs/RELEASE.md` (SHA-256 doğrulama, imzalama sertifika pin'i, bundle secret taraması).
- GitHub Releases üzerinde sürümler yayımlanır: `v0.1.3-rc.1` (Pre-Release, web export) ve `v0.1.3` (3-platform: Web ZIP, Windows x64 Portable/Setup EXE, imzalı Android APK & AAB).

## Sürümleme

- SemVer `0.x` uygulanır; sürüm tek kaynaktan (`package.json`, `package-lock.json`, `app.config.ts`) ilerletilir.
- Tüm değişiklikler `CHANGELOG.md` dosyasında kayıt altına alınır.
- Üretim onayı veya harici cihaz/hosted doğrulaması bekleyen sürümler `Pre-release` (`rc`) olarak işaretlenir.

## Belgeler ve Katkı

- Kanonik dokümanlar: `docs/ARCHITECTURE.md`, `DEVELOPMENT.md`, `DESIGN_SYSTEM.md`, `BACKEND.md`, `SECURITY.md`, `ANDROID.md`, `TESTING.md`, `RELEASE.md`, `PROJECT_STATUS.md`, `SCREEN_COVERAGE.md`, `USER_ACTIONS.md`.
- Katkı ve güvenlik politikası: `CONTRIBUTING.md`, `SECURITY.md`.

## Lisans

Bu depoda henüz ayrı bir `LICENSE` dosyası eklenmemiştir. Kod ve kurumsal marka varlıklarının hak sahipliği ile kullanım koşulları kurum onayına tabidir.
