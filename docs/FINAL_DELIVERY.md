# BEÜN Academy — Final Delivery (2026-12-03)

## Durum

| Faz | Sonuç |
|---|---|
| V10.2 | PASS — tüm öğrenci/admin ekranları hosted Supabase'e bağlı |
| V10.3 | PASS — 45/45 rota, 21/21 tarayıcı E2E, axe 0 ihlal (8 rota) |
| V10.4 | PASS — SQLite/local authority kaldırıldı, hosted tipler tek kaynak |
| V10.5 | PASS — final regresyon, Android build, GitHub paketi (cihaz NOT_RUN) |
| V11.0 | BLOCKED — production signing yetkisi/keystore yok, cihaz yok |

## Ölçümler

- TypeScript: 0 hata. ESLint: 0 hata (13 uyarı, çoğu test mock `require`).
- Jest: 43 suite / 327 test PASS.
- Hermes bundle (android export): 7.07 MB; export çıktısı 12 MB.
- Debug APK (arm64): 98,109,653 B — SHA-256 `86edc6dd…9bbe2`.
- Release APK (arm64, R8 + shrink, debug keystore test artefaktı): 37,554,861 B — SHA-256 `a13fe55e…0cb115a`.
- Release AAB üretildi (30,019,303 B, SHA-256 `51307e34…07abcb0`) ancak production imzasız olduğu için delivery paketinden çıkarıldı.
- Paket: `dev.beun.academy`, versionCode 1, versionName 1.0.0, minSdk 24, targetSdk 36, ABI arm64-v8a.
- Disk: eski 295 MB debug APK silindi; Android build cache 2.5 GB → 1.0 MB temizlendi.
- Güvenlik: 42 SECURITY DEFINER, 0 eksik `search_path`; 0 indekssiz FK; RLS sahiplik politikaları.
- Hosted bağlantı: auth health 200, published courses REST 200.

## Build

```bash
npx expo prebuild --platform android
cd android
./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Windows uzun yol ayarları: `expo.android.cmakeObjectPathMax=250`, `android.cmakeVersion=3.31.6`.

## Açık noktalar

- **Production signing:** keystore/şifre kullanıcıda; release artefaktı Android debug sertifikasıyla imzalıdır. `plugins/with-release-signing.js` eksik keystore'da release build'i hata ile durdurur (`assembleRelease` denemesi: BUILD FAILED, 'Release signing is not configured'). Keystore env değişkenleri sağlandığında `assembleRelease`/`bundleRelease` production imza ile üretilir.
- **Cihaz testi:** ADB cihazı/emülatörü yok → kurulum ve native motion/Liquid Glass cihaz doğrulaması NOT_RUN.
- **Backend boşlukları:** `user_devices` (push token), video konum RPC'si ve çalışma dakikası RPC'si hosted şemada yok; `docs/shared-backend/BACKEND_GAPS.md`.
- **Dashboard:** Google/Apple OAuth ve leaked-password protection açık değil (kullanıcı adımı).


## V11.0 QA kapanışı (2026-12-03)

- **Şema:** hosted güncel durum 42 public tablo + 1 view. 2026-12-02'deki "49 tablo" ölçümü eskimişti; mevcut web migration'ları 30, mobil 0015 12 tablo tanımlar (30+12=42). Mobilin kullandığı tablo/view/RPC'lerin eksiksiz olduğu `hosted-types-coverage` ve contract guard testleriyle doğrulandı; tablo silinmedi. Eski `answer_options_view`/`course_stats` view'ları mevcut migration'larda yok ve mobil legacy okuyucu kaldırıldı. Enum yok.
- **Video konum:** `api_save_video_position(p_lesson, p_position_seconds, p_revision)` migration 0017 ile eklendi; auth.uid + enrollment + published kontrolü, monotonik revision, anon EXECUTE revoke. Mobil `saveVideoPosition` artık bu RPC'yi kullanır (sentetik değer yok).
- **Push:** `user_devices` tablosu ve push provider (proje/credential, expo-notifications paketi) kapsam dışı/eksik → **BLOCKED**. Token kaydı push kapalıyken FORBIDDEN döner; sahte kayıt yok.
- **Study duration:** aktif ekran kullanmıyor; kullanılmayan API sözleşmesi kaldırıldı.
- **learning_notes:** mobil ders notu özelliği hosted `learning_notes` (RLS self) üzerinde; web tablosuna dokunulmadı.
- **Güvenlik:** `questions.payload_json` ve `final_questions.explanation` authenticated/anon kolon erişimi kaldırıldı (0018); öğrenci `final_questions` SELECT policy'si kaldırıldı (0019), final içeriği yalnız `api_final_*` üzerinden. 42 SECURITY DEFINER fonksiyonun tamamında explicit search_path; tüm admin API'leri `is_admin`, kullanıcı API'leri `auth.uid` sahiplik kontrolü yapıyor. Advisor'da kalan uyarılar: bilinçli anon `is_admin`/`course_enrollment_count`, authenticated API'leri ve Dashboard'da açılacak leaked-password protection.
- **OAuth:** `/auth/v1/settings` google=false, apple=false; yalnız email açık. Provider açılışı kullanıcı adımı (BLOCKED).
- **Regresyon:** tsc 0, ESLint 0 error, Jest 46 suite / 332 test PASS (bookmarks, notifications, video RPC repo testleri eklendi).
- **APK incelemesi:** `dev.beun.academy` 1.0.0 (1), minSdk 24 / targetSdk 36, yalnız arm64-v8a, 25 native lib (sqlite yok), gömülü `assets/index.android.bundle` 5,871,168 B, hosted Supabase URL gömülü, secret token/JWT yok; imza Android Debug sertifikası. Cihaz/emülatör yok → kurulum NOT_RUN.
- **Teslimat paketi:** `artifacts/v10.5/` yalnız test APK + SHA-256 içerir; debug APK, AAB ve log'lar temizlendi.
