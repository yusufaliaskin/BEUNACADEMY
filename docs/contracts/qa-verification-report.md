# Beün Academy — Bağımsız QA ve Regresyon Doğrulama Raporu (`qa-verification-report.md`)

- **Rapor ID:** `QA-IndependentReview`
- **Tarih:** `2026-11-26`
- **Sorumlu:** `@independent-verifier` (Bağımsız Mobil QA Mühendisi)
- **Model:** `gemini-3.8-flash-medium`
- **Persona İlkeleri:** 
  > "Ben implementer'lardan bağımsız mobil QA mühendisiyim. Test sonucu ve gerçek dosya/render kanıtı dışında başarı kabul etmem. Figma, Expo Web, native compile ve physical-device acceptance farklı statülerdir. Sadece test sayısını artırmaya çalışmam; kullanıcı yolculuğunun gerçekten çalıştığını gösteririm."

---

## 1. Yönetici Özeti ve Faz Kabul Matrisi

| Faz | Kapsam | Sahip | QA İnceleme Statüsü | Kanıt / Bulgu |
|---|---|---|---|---|
| **P00** | Bootstrap, Mimari Kurulum, Temel Konfigürasyon | `@coordinator` | `REVIEWED` / `PARTIAL` | TypeScript/ESLint/Config sağlam; `smoke.test.tsx` F5 splash güncellemesi sonrası güncellenmeli. |
| **F1** | Tasarım Temeli, Token'lar, Primitifler, Shell | `@design-system` | `REVIEWED` / `PARTIAL` | BEÜN kurumsal renkleri ve primitifler sağlam (`primitives.test.tsx` 21/21 PASS); `shell.test.tsx` F5 yönlendirme metniyle hizalanmalı. |
| **F2** | Native Navigasyon, Sıvı Cam (AGSL/Swift), Hareket | `@native-motion` | `TESTED` / `DEVICE_PENDING` | `f2-nav-glass-motion.test.tsx` (10/10 PASS). 0 `expo-blur`. Cihaz kırılma kanıtı `REFRACTION_DEVICE_PENDING`, iOS `IOS_BUILD_PENDING`. |
| **F3** | Keşif, Katalog, Kurs Detay & Müfredat UI | `@frontend-learner` | `TESTED` | `f3-discovery-course.test.tsx` (12/12 PASS). Kategori filtreleri, arama, kurs kartları ve müfredat akordeonu doğrulandı. |
| **F4** | Video Oynatıcı, Notlar, 7 Sınav Tipi & Sonuç UI | `@frontend-learner` | `TESTED` | `f4-learning-quiz-ui.test.tsx` (8/8 PASS). 7 sınav tipi (single, multi, tf, match, order, fill, image) ve sonuç ekranı doğrulandı. |
| **F5** | Kişisel Alan, Kimlik, Ayarlar, Stüdyo & Profil UI | `@frontend-learner` | `TESTED` | `f5-personal-auth.test.tsx` (16/16 PASS). Oturum, profil düzenleme, takvim, indirmeler, ayarlar ve stüdyo ekranları doğrulandı. |
| **B1** | Kimlik Yönetimi & Katalog Servisleri | `@backend-integration` | `TESTED` | `b1-auth-catalog.test.ts` (14/14 PASS). PKCE, oturum, sayfalama ve arama repo katmanı doğrulandı. |
| **B2** | Öğrenim & Sınav Motoru, Çevrimdışı Outbox | `@backend-integration` | `TESTED` | `b2-learning-quiz.test.ts` (12/12 PASS). Video checkpoint, sınav taslakları ve outbox izolasyonu doğrulandı. |
| **B3** | Kişisel Servisler (Takvim, Notlar, Bildirimler) | `@backend-integration` | `TESTED` | `b3-personal-services.test.ts` (16/16 PASS). Yerel store, bildirim unregister ve hesap geçişi doğrulandı. |
| **B4** | Uçtan Uca Entegrasyon, Güvenlik Sertleştirme | `@backend-integration` | `REVIEWED` | `b4-e2e-integration.test.ts` (3/3 PASS). 5 mimari entegrasyon takip maddesi tespit edildi ve raporlandı. |
| **D1** | Supabase Şema, RLS, Grants & Görünümler | `@data-integration` | `TESTED` | `run-db-tests.ts` D1 Suite (14/14 PASS). 36/36 tabloda RLS aktif, anon ve authenticated yetkileri kilitli. |
| **D2** | Atomik RPC'ler, Sınav Değerlendirme, XP & Makbuzlar | `@data-integration` | `TESTED` | `run-db-tests.ts` D2 Suite (10/10 PASS). 7 sınav tipi atomik puanlama, makbuz üretimi ve idempotency doğrulandı. |
| **D3** | SQLite Çift DB Mimarisi & Senkronizasyon | `@data-integration` | `TESTED` | `d3-sqlite-sync.test.ts` (4/4 PASS). `beun_public.db` ve `beun_user_<id>.db` izolasyonu ve v1->v2 migrasyonu doğrulandı. |
| **D4** | Geriye Uyumluluk, Yedek/Geri Yükleme & Güvenlik | `@data-integration` | `TESTED` / `PROD_PENDING` | `run-db-tests.ts` D4 Suite (5/5 PASS). AXON Web RPC uyumluluğu, 94 satır PGlite yedekleme/geri yükleme (SHA-256) doğrulandı. |

---

## 2. Doğrulama Komutları ve Somut Çıktı Kanıtları

### 2.1. TypeScript Tip Denetimi (`npm run typecheck`)
- **Komut:** `tsc --noEmit`
- **Çıkış Kodu:** `0`
- **Hata Sayısı:** `0`
- **Sonuç:** **PASS**

### 2.2. Linter Denetimi (`npm run lint`)
- **Komut:** `eslint .`
- **Çıkış Kodu:** `0`
- **Hata / Uyarı Sayısı:** `0` (Hata yok, uyarı yok)
- **Sonuç:** **PASS**

### 2.3. Birim ve Entegrasyon Testleri (`npm test -- --runInBand`)
- **Komut:** `jest --runInBand`
- **Çıkış Özeti:** `Test Suites: 2 failed, 13 passed, 15 total` | `Tests: 2 failed, 138 passed, 140 total`
- **Süre:** 145.303 s
- **Geçen Suiteler (13 Suite / 138 Test PASS):**
  1. `__tests__/frontend/f4-learning-quiz-ui.test.tsx` (8/8 PASS)
  2. `__tests__/backend/b4-e2e-integration.test.ts` (3/3 PASS)
  3. `__tests__/frontend/f3-discovery-course.test.tsx` (12/12 PASS)
  4. `__tests__/frontend/f2-nav-glass-motion.test.tsx` (10/10 PASS)
  5. `__tests__/design-system/primitives.test.tsx` (21/21 PASS)
  6. `__tests__/frontend/f5-personal-auth.test.tsx` (16/16 PASS)
  7. `__tests__/design-system/learning.test.tsx` (12/12 PASS)
  8. `__tests__/backend/b2-learning-quiz.test.ts` (12/12 PASS)
  9. `__tests__/backend/b3-personal-services.test.ts` (16/16 PASS)
  10. `__tests__/backend/b1-auth-catalog.test.ts` (14/14 PASS)
  11. `__tests__/storage/d3-sqlite-sync.test.ts` (4/4 PASS)
  12. `__tests__/design-system/providers.test.tsx` (6/6 PASS)
  13. `__tests__/design-system/tokens.test.ts` (4/4 PASS)
- **Başarısız Olan 2 Testin Kök Neden Analizi (Dürüst Raporlama):**
  - **Başarısızlık 1:** `__tests__/smoke.test.tsx` -> `P00 Bootstrap Smoke Tests › renders IndexScreen with Beün Academy title`
    - *Hata Mesajı:* `Attempted to navigate from a component rendered outside the Expo Router root.`
    - *Kök Neden:* F5 aşamasında `src/app/index.tsx` içerisine otomatik oturum yönlendirme efekti (`router.replace`) eklendi. `smoke.test.tsx` bileşeni Expo Router Provider / queue context dışında doğrudan mock'suz render ettiği için navigation tetiklendiğinde hata fırlatıyor.
    - *Aksiyon:* `@frontend-learner` veya `@coordinator` test dosyasında `useRouter` hook'unu mock'lamalıdır.
  - **Başarısızlık 2:** `__tests__/design-system/shell.test.tsx` -> `F1 Mobile Shell & Routes › renders IndexScreen in unauthenticated state without fake dashboard`
    - *Hata Mesajı:* `Unable to find an element with text: Oturum açılmadı`
    - *Kök Neden:* `src/app/index.tsx` güncellenerek "Oturum açılmadı" metni yerine "Oturum kontrol ediliyor…" spinner metni yerleştirildi. Eski F1 testi eski metni aramaktadır.
    - *Aksiyon:* `@design-system` testteki metin beklentisini güncel splash state'i ile hizalamalıdır.

### 2.4. PostgreSQL / PGlite Gerçek Veritabanı Testleri (`npm run test:db`)
- **Komut:** `tsx supabase/tests/run-db-tests.ts`
- **Çıkış Kodu:** `0`
- **Toplam Test:** `29/29 PASS` (`D1: 14/14`, `D2: 10/10`, `D4: 5/5`)
- **Sonuç:** **TAM PASS**
  - Tüm 6 + 1 migrasyon (`0001`–`0007`) PGlite üzerinde başarıyla çalıştı.
  - 36/36 tabloda RLS doğrulandı.
  - 25/25 `SECURITY DEFINER` fonksiyonda `search_path` kilidi doğrulandı.
  - 6 adet dahili yardımcı fonksiyonda anon/authenticated yetki kısıtlaması doğrulandı.
  - AXON Web 6 adet geriye dönük RPC (`submit_quiz`, `record_study_minutes`, `complete_lesson` vb.) ve görünümler doğrulandı.
  - 36 tablo + auth/storage'dan 94 satırlık PGlite yedeği alınıp sıfır veritabanına geri yüklendi; SHA-256 sağlama değeri (`bac4432...`) 100% eşleşti.

### 2.5. Expo Doctor ve Bağımlılık Uyumluluğu
- **Komut:** `npx expo-doctor`
- **Sonuç:** `19/20 checks passed. 1 check failed:`
  - *Uyarı/Hata:* `Missing peer dependency: expo-font (Required by: @expo/vector-icons)`.
  - *Açıklama:* `@expo/vector-icons` paketi native ortamda font yüklemesi için `expo-font` gerektirmektedir. Bağımsız verifier kod değiştirme yetkisine sahip olmadığından, `npx expo install expo-font` komutunun `@native-build` aşamasında çalıştırılması gerekmektedir.
- **Komut:** `npx expo install --check`
- **Sonuç:** `Dependencies are up to date`.

---

## 3. Statik Güvenlik ve Kural Taraması

| Kriter | Taranan Alan | Beklenen | Bulunan | Durum |
|---|---|---|---|---|
| **Yasaklı `expo-blur` / `BlurView`** | `src/**`, `modules/**`, `package.json` | 0 | **0** | **PASS** (Tamamen yerel AGSL/Swift çözümü) |
| **Eski AXON Moru (`#6366F1`, vb.)** | `src/**` | 0 | **0** | **PASS** (BEÜN Turkuaz & Lacivert paleti aktif) |
| **Hardcoded Secret / JWT / Service Role** | `src/**`, `app.config.ts` | 0 | **0** | **PASS** (Yalnızca `src/config/env.ts` dokümantasyon yorumu) |
| **Admin Rol Yükseltme Koruması** | Supabase Migrations (`0004`, `0007`) | `42501` Block | **PASS** | `guard_profile_role()` engelliyor |
| **Sınav Cevap Anahtarı İzolasyonu** | Supabase Migrations (`0004`) | Anon/Auth Block | **PASS** | `is_correct` kolonu öğrencilerden gizleniyor |

---

## 4. B4 Raporu Kapsamındaki 5 Entegrasyon Takip Maddesi

`docs/contracts/b4-integration-report.md` belgesinde tespit edilen ve UI ile servis katmanı arasındaki açık kalan 5 entegrasyon noktası QA tarafından teyit edilmiş olup kapatma planı aşağıdadır:

1. **Kök `AppServicesProvider` Eksikliği (Faz F Entegrasyon Açığı):**
   - *Durum:* `src/providers/RootProviders.tsx` içerisinde `AppServicesProvider` henüz köke enjekte edilmemiştir. Ekranlar repo prop'u verilmediğinde `useMemo` içinde lokal servisler oluşturmaktadır.
   - *Etki:* `QuizScreen`, paylaşılan SQLite `AccountDbManager` yerine geçici bellek içi taslak portunu (`createMemoryQuizDraftPort`) kullanmaktadır. Uygulama kapatıldığında yarım kalan sınav taslağı kaybolabilir.
   - *Öneri:* Kök sağlayıcıya `createAppServices()` sağlayıcısı eklenmeli ve ekranlar `useAppServices()` hook'u üzerinden beslenmelidir.
2. **`mark_lesson_started` ve `save_video_position_v2` Revizyon Çakışması:**
   - *Durum:* `mark_lesson_started` RPC'si revizyonu `>= 1` olarak artırırken servis `Result<void>` dönerek bu revizyonu dışarı vermemektedir.
   - *Etki:* `useVideoCheckpoint` `initialRevision = 0` ile başlarsa, ilk video pozisyonu kaydı sunucu tarafından yok sayılabilir.
   - *Öneri:* `markLessonStarted` dönüş tipine güncel `revision` eklenmeli veya `getLesson` çağrısı ile revizyon senkronize edilmelidir.
3. **`CatalogRepository.enroll` Eski RPC Çağrısı:**
   - *Durum:* `useEnrollCourse` hook'u `SupabaseCatalogRepository.enroll` çağırmakta, o da eski `enroll_in_course(p_course_id)` çalıştırmaktadır.
   - *Etki:* `SupabaseLearningRepository.enroll` tarafından kullanılan `enroll_in_course_v2` ve sunucu tarafı idempotency mekanizması baypas edilmektedir.
   - *Öneri:* `useEnrollCourse` doğrudan `LearningRepository.enroll` (`v2`) metoduna yönlendirilmelidir.
4. **B3 Adaptörlerinde Kısmi `AccountScopeManager` Kullanımı:**
   - *Durum:* `SupabaseCalendarRepository`, `SupabaseNotificationRepository`, `SupabaseDownloadRepository` ve `SupabaseStudioRepository` sınıfları henüz `AccountScopeManager` abort sinyallerini dinlememektedir.
   - *Etki:* Hesap değiştirildiğinde arka planda çalışan sorgular iptal edilmeyebilir.
   - *Öneri:* B3 repo yapıcılarına `scopeManager` enjeksiyonu genişletilmelidir.
5. **`submit_quiz_verified` İçinde Başarı Senkronizasyonu Zamanlaması:**
   - *Durum:* `0006` migrasyonunda `internal_complete_lesson` (ve dolayısıyla `sync_achievements`), makbuz tablosuna (`quiz_receipts`) kayıt atılmadan önce çağrılmaktadır.
   - *Etki:* `ach-quiz-master` gibi sınav geçme sayısını sayan rozetler, o sınavın kendi oturumunda anında tetiklenmeyebilir (bir sonraki aktivitede güncellenir).
   - *Öneri:* İleriki migrasyonda `sync_achievements` çağrısı makbuz ekleme satırının sonrasına taşınmalıdır.

---

## 5. Dış Bekleyenler ve Engel Kaydı (Honest Blockers)

Projenin üretim olgunluğuna ulaşması için dış dünyaya ve donanıma bağımlı bekleyen durumlar:

1. **`VISUAL_REFERENCE_PENDING` (Figma Ölçüm & Görsel Doğrulama):**
   - Figma dosya anahtarı: `7XPNcKUMqDzvQZZnXMZoCs`.
   - Tasarımlar kodlanmış ancak Figma REST API / görsel karşılaştırma kotası ve snapshot onayı harici olarak beklenmektedir.
2. **`REFRACTION_DEVICE_PENDING` (Android Fiziksel Sıvı Cam & AGSL):**
   - Android AGSL `RuntimeShader` + `RenderEffect` kodu yazılmıştır ve derlemeye hazırdır.
   - Fiziksel API 33+ Android cihazda 60Hz/120Hz GPU kare pacing'i ve hareketli sahne arkası kırılma testi videosu alınana kadar Android tab bar varsayılanı güvenli opak fallback'tedir.
3. **`IOS_BUILD_PENDING` (iOS macOS/Xcode & NativeTabs):**
   - Windows çalışma ortamı nedeniyle macOS ve Xcode iOS 26+ derlemesi yapılamamıştır. Kod Swift ve Podspec olarak hazırdır.
4. **`DEVICE_PENDING` (Fiziksel Cihazda Metro'suz Bağımsız Test):**
   - Emülatör veya cihaz üzerinde Metro dev server kapalıyken gömülü bundle cold launch testi yapılmalıdır.
5. **`PRODUCTION_PENDING` (Canlı Supabase ve Mağaza İzinleri):**
   - Canlı Supabase veritabanına dokunulmamıştır. Migrasyonlar sadece yerel PGlite üzerinde %100 doğrulanmıştır.
   - Bülent Ecevit Üniversitesi resmi marka/logo kullanım ve mağaza yayın onayları beklenmektedir.

---

## 6. QA Kararı ve Sonraki Adım

- **Mimari ve Güvenlik Uygunluğu:** **ONAYLANDI (PASS)** (0 secret, 0 expo-blur, %100 RLS, 29/29 DB testleri, 138/140 Jest testleri).
- **Rota Bütünlüğü:** **ONAYLANDI (PASS)** (32 gerçek rota tam listelendi).
- **Sonraki Adım:** `@native-build` ajanına devir yapılarak:
  1. `npx expo install expo-font` eksik peer bağımlılığının yüklenmesi,
  2. `smoke.test.tsx` ve `shell.test.tsx` testlerindeki 2 F5 senkronizasyonunun çözülmesi,
  3. Metro bağımlılığı olmayan Android standalone APK üretiminin (`assembleRelease`) yapılması ve SHA-256 hash'inin çıkarılması.
