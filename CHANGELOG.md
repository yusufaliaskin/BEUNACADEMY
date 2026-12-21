# Changelog

## [0.1.3] — 2026-12-16

Sürüm senkronu ve üretim release hattı düzeltmeleri (V24 yerel onaylı tur). Yayınlanmadı.

- **Sürüm tek kaynaktan ilerletildi:** `package.json` `0.1.2 → 0.1.3`, `package-lock.json` kendi
  sürüm alanları (satır 3 ve 9) ile birlikte senkron — aksi hâlde `npm ci` kilit uyumsuzluğuyla
  düşüyor. `app.config.ts` `version: '0.1.3'` ve `android.versionCode: 10` (9 → 10, sıkı artan
  `versionCode` sözleşmesi gereği). `android/app/build.gradle` üretilen yansımadır (`versionCode 9`
  → prebuild sonrası 10); yapılandırma otoritesi değildir.
- **F-1 — CI release hattı artık gerçekten derlenebiliyor:** `.github/workflows/release.yml`
  production build adımında `EXPO_PUBLIC_DISTRIBUTION_CHANNEL` hiç set edilmediği için
  `app.config.ts` prebuild sırasında exception fırlatıyordu (dalga, commit'lenmiş haliyle asla
  release APK üretemezdi). Workflow artık `EXPO_PUBLIC_APP_ENV=production` +
  `EXPO_PUBLIC_DISTRIBUTION_CHANNEL=github` ile birlikte `EXPO_PUBLIC_SUPABASE_URL` ve
  `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` girizgâhlarını da secret referansı olarak besliyor,
  kanonik hosted uç nokta / publishable-anahtar şeklini build'den **önce** doğruluyor ve
  `EXPO_PUBLIC_TURNSTILE_SITE_KEY`'i boş bırakılabilen (unset = CAPTCHA yok) opsiyonel bir girdi
  olarak taşıyor. Sırlar script metnine enjekte edilmiyor, `env:` eşlemesiyle veriliyor.
- **Yerel kanıt (F-1):** workflow'un env bloğu aynen yeniden üretildi; `app.config.ts` yüklemesi
  `{"throws":false,"version":"0.1.3","versionCode":10,"package":"dev.beun.academy",
  "scheme":"beunacademy","installPermission":true,"appEnv":"production",
  "distributionChannel":"github"}` üretti (exit `0`). Negatif yön de doğrulandı: kanal yok /
  `development` / `Internal` / `play-internal` hepsinde `throws:true` ve orijinal hata mesajları.
- **CI sertleştirmesi (aynı işi yerel yapan `scripts/android/build-release.ps1` eklendi):** keystore
  sertifikasının pin'e eşitliği build'den önce `keytool` ile doğrulanıyor (JDK 17'de
  `-storepass:env` yok; sır argv yerine stdin ile veriliyor), prebuild sonrası üretilen
  `versionCode`/`versionName` kaynakla karşılaştırılıyor, gömülü JS bundle'ı zorla yeniden
  üretilip mtime + Hermes sihirli numarası + hosted URL + publishable anahtar + `sb_secret_`/JWT
  yokluğu denetleniyor, manifest sürüm-izole dizine (`--out artifacts/release/vX.Y.Z`) yazılıyor ve
  `verify-apk.cjs --verify-only` çıktısı **alan alan** `scripts/release/assert-release-artifact.cjs`
  ile doğrulanıyor. Yayın adımı artık mevcut tag/release varsa reddediyor (değiştirilemezlik).
- **F-5/F-4 — `docs/RELEASE.md` gerçekle çelişiyordu:** " üretime imzalama gerçekleşmedi" iddiası
  yanlıştı; versionCode 9 artifact'i V22 dalgasında onaylı production sertifikasıyla imzalanmıştı.
  Öte yandan brief'in "yayınlandı" ön kabulü de ölçüyle düşürüldü: `origin`'de **0 release, 0 tag**,
  repo son push `2026-12-04`, asset URL'i HTTP `404`. Doküman artık sürüm otoritelerini, imza
  sözleşmesini, pipeline'ı, değiştirilemezlik kuralını ve artifact defterini (vc9 "üretildi ama
  hiç yayınlanmadı, vc10 tarafından geçersiz kılındı") ölçülen değerlerle anlatıyor.
- **vc9 artifact üçlüsü kaybolmadan arşivlendi:** SHA-256'ları yeniden ölçülüp manifest ve
  `SHA256SUMS.txt` ile birebir eşleştiği doğrulandıktan **sonra**
  `artifacts/release/published/v0.1.2-vc9/` altına taşındı (APK `108,799,772` B /
  `8bd1f1b6…9fd9bfd`, manifest `568a2537…dd28d1d`, sums `5864470d…a9fda6a0`); `minSdk 24`,
  `targetSdk 36`, dört ABI ve `channel: stable` korundu. Silme yok; `PROVENANCE.md` ile build commit
  `e909f46`, kullandığı env, ölçülen HTTP durumları ve canonical doğrulamanın 16/17 sonucu kayıtlı.
- **Kapı durumları ve bekleyenler:** fiziksel cihaz doğrulaması `0` ADB cihaz nedeniyle `PENDING`;
  hosted `0067` + `account-delete` Edge deploy ve CAPTCHA etkinleştirme sahibi onayı bekliyor
  (bkz. `0.1.2` bölümü); `git push`, tag ve GitHub release bu turda **yapılmadı**.

### UI/UX Overhaul, Backend Sözleşme Sıkılaştırması ve Yerel QA (2026-12-21)

- **UI/UX Overhaul & Erişilebilirlik:**
  - Home & ortak kartlar: `ContinueCourseCard` ve `ContinueCard` üzerinde `Devam Et` CTA'sı geniş
    ekranlarda progress bar ile aynı yatay satırda sağa alındı (`minHeight: 44`, dar/büyük fontScale'de
    alt satır fallback); `CategoryCard` ve `HomeScreen` kategori şeridi eşit genişlik/yüksekliğe
    çekildi (`138×112` telefon, `152×112` tablet); `CourseCard` `rail` kapağı `aspectRatio={2}` ile
    kompaktlaştırıldı ve `HomeScreen` kart genişliği doğal peek için `232` px oldu; alt tab bar
    temizliği doğrulandı (`clearsTabBar=true`, `46px` boşluk).
  - Tema & token: Dark ve High-Contrast Dark modlarında `brand.red` / `accent.brandHighlight`
    belirteçleri `danger` renginden semantik olarak ayrıldı; Light modda `ThemeProvider` web
    `document.body.style.backgroundColor` değerini `colors.canvas` ile senkronize ediyor.
  - Modallar & dokunma hedefleri: `EditProfileScreen` kaydedilmemiş değişiklik onayında
    `window.confirm` / `Alert.alert` yerine ortak `<Dialog destructive />` kullanıyor;
    `LegalConsentGate` (3 `<Skeleton />` satırı ile `ActivityIndicator` kaldırıldı) ve
    `UpdateAvailableModal` üzerine web `role="dialog"`, `aria-modal` ve `useModalReturnFocus`
    eklendi; `Segment` (`minWidth: 44`) ve `CourseLikeButton` (`minHeight/minWidth: 45`,
    `flexShrink: 0`) `>= 44×44px` garantisi kazandı; `SavedScreen` `useMeasuredGridColumns` ile
    responsive hale getirildi; `UserManagementScreen` çift `"Ara Ara"` etiketi `"Kullanıcı ara"`
    olarak düzeltildi; `motion.ts` `contentReveal.default` `180ms` bandına çekildi.
  - Çeviri & lint: `src/localization/en.ts` içine eksik 2 İngilizce karşılık eklendi; `ListRow.tsx`
    ve `legal-consents-screen.test.tsx` kullanılmayan import uyarıları temizlendi.
- **Backend Sözleşme & Güvenlik Sıkılaştırması (TDD):**
  - `supabaseStudioRepository.ts` (`saveFinal`, `saveQuizQuestions`) ve `courseRevisionRepository.ts`
    (`quizSchema`, `finalSchema`) içinde katı `0–100` tamsayı `passPercent` doğrulaması eklendi;
    `QuizBuilder` ve `CourseRevisionEditor` UI'ları sessiz kırpma yerine inline hata gösteriyor.
  - `supabaseQuizHistoryRepository.ts` içine `accountScope` (`epoch`/`abortSignal`/`isStale`),
    `quizzes`/`courses` hata propagasyonu ve `.in('id', ...)` filtreleri eklendi (`BE-W2-01`).
  - `adminUsersRepository.ts` `promoteInstructor` e-posta trim/format doğrulaması (`BE-W2-02`),
    `supabaseProfileRepository.ts` `uploadAvatar` abortable `fetch(..., { signal })` (`BE-W2-03`),
    `supabaseLearningRepository.ts` `markLessonStarted` `accountScope` koruması (`BE-W2-05`) ve
    `supabaseStudentExtras.ts` mini-project sorgu hata propagasyonu (`checkedRows`) eklendi.
- **Yerel Veritabanı & Doğrulama:**
  - `0068_learning_path_position_uniqueness.sql` ve `ROLLOUT_MANIFEST.md` güncellemeleri korundu;
    **10/10** yerel DB kapısı ve PostgreSQL 17.12 replay/restore/twice-apply `PASS` (`exit 0`).
  - `199/199` Jest suite (`1,393/1,393` test, `exit 0`), `npm run typecheck` (`exit 0`),
    `npm run lint` (`exit 0`, uygulama/test `0/0`), canlı Expo Web `80/80` route × `10` genişlik
    (`320..1024px`) + Ek 2 Home Playwright kabulü `VERIFIED PASS`.
- **Dokümantasyon & Sürüm Uyumu:** `README.md` ve `AGENTS.md` `0.1.3` (`versionCode 10`) ile
  hizalandı. Açık `BLOCKED_EXTERNAL` öğeleri: fiziksel cihaz doğrulaması, hosted TLS preflight
  (`exit 2`), `0066`/`0067`/`0068` hosted apply onayı, canlı SMTP/CAPTCHA ve GitHub yayın/imzalama
  onayı.

### Multi-Platform Paketleme & Final Kapanış (2026-12-21)

- **Son UI/Route Düzeltmeleri:**
  - `src/app/quiz/[id]/result.tsx`: `clientAttemptId` birincil parametresi korunarak `attemptId`
    için geriye dönük fallback eklendi (`FE-W2-01`; `80/80` Playwright route `VERIFIED PASS`).
  - `src/features/studio/ui/StudioCoverField.tsx`: kapak `<Image>` üzerinde `failedImageUrl` /
    `onError` placeholder fallback ve URL değişiminde otomatik kurtarma eklendi (`QA-W2-03`).
- **3-Platform Final Paketler (`artifacts/release/v0.1.3-final/`, `SHA256SUMS.txt`):**
  - **Expo Web:** `BEUN-Academy-v0.1.3-web.zip` (`2,364,355` B, `wa-sqlite.wasm` dahil, `0` secret).
  - **Windows x64 Masaüstü (`.NET 10 + Edge WebView2`, imzasız):**
    `BEUN-Academy-v0.1.3-windows-x64-portable.exe` (`54,478,220` B, `--smoke-check` exit `0`) ve
    `BEUN-Academy-v0.1.3-windows-x64-setup.exe` (`54,734,051` B, user-scope installer, UAC yok).
    Kaynaklar: `desktop/windows/`, `desktop/windows-installer/`, `scripts/windows/build-windows.ps1`.
  - **Android (`dev.beun.academy`, production pin `c271cf36…`, `versionCode 10`):**
    `BEUN-Academy-v0.1.3-android.apk` (`107,636,936` B, `verify-apk` 17/17 + `RELEASE_ARTIFACT_OK`)
    ve `BEUN-Academy-v0.1.3-android.aab` (`75,301,408` B, `jarsigner -verify` exit `0`).
    `scripts/android/build-release.ps1` içine opsiyonel `-BuildAab` desteği eklendi.

### V25 görsel-inceleme araç zinciri (2026-12-17, yalnız geliştirici araç/test — ürün sürümü değişmedi)

Yalnız developer-facing hat; `0.1.3` / `versionCode 10` ürün sürümünü ve kullanıcıya görünen hiçbir
şeyi değiştirmez (ölçüldü: `git diff --name-only cb55f7e..6c577a8` → **`13` dosya**: `7` script
(`scripts/{android,release,v25}/`), `4` suite (`__tests__/scripts/`) ve `2` durum dokümanı;
**`src/` dosyası yok, count = `0`**, `supabase/` count = `0`, `app.config.ts`/`package.json` count = `0`).
Dalga boyunca **`0` gerçek ekran görüntüsü ve `0` harici inceleme ZIP'i üretilmedi** — araç zinciri hazır,
baseline henüz alınmadı. Yerel commit'ler, push yok.

- **Eklenen araçlar:** `scripts/android/v25-device-capture.mjs` (tekil screencap),
  `scripts/android/v25-campaign-runner.mjs` (`--params` JSON, DRY-RUN, VIEW intent QA paketinine sabit,
  `--help`), `scripts/android/v25-contact-sheet.cjs` (kontakt sayfası üreticisi),
  `scripts/release/v25-package-visual-review.cjs` (harici görsel-inceleme ZIP hattı + gömülü sızıntı
  kapısı), `scripts/v25/v25-personal-screen.cjs` (kişisel-kare ad filtresi modülü).
- **Sızıntı/hiyerlileme kapısı:** cihaz seri numarası, gerçek e-posta, Supabase proje ref/pooler host ve
  Windows kullanıcı adı taraması; çıplak seri ŞEKLİ (`device` alanı veya düz metin içinde) `3f7536f`'te
  eklendi, `08df712`'de **harf/rakam iç içeliği (interleaving) şartıyla bilinçli olarak daraltıldı** ve
  eşleşen değer stderr'de maskeleniyor — gerçek iç içe (interleaved) seri biçimi hâlâ yakalanıyor, zararsız
  harf-önce-rakam-sonra token (ör. `BEUNACADEMY25`) artık geçiyor (A04 W6-4 kabul artık). `ok:false`/kırpık
  kare `3f7536f`'te reddediliyor. **Düzeltme:** önceki "`0 PNG` ... reddediliyor, ZIP yazılmıyor" ifadesi
  `db43f65`'te abartılıydı — paketleyici o an `entryCount 3, appPngCount 0` ile exit 0 ZIP üretiyordu (A04
  W6-5). Artık `08df712` kodunda `empty-package` ve `missing-stage-dir` **exit 1** reddi olarak doğru ve
  **bağımsızca doğrulandı**: A04 `6a` senaryosunda exit `1` / ZIP yok ölçtü, `5703f22` ve `6c577a8`'de de
  aynı gerekçeyle sürüyor — gerçek ağaçta `--stage before` hâlâ exit `1` `empty-package` veriyor ve `ZIP`
  yazılmıyor. `00768ff`'in "bağımsız yeniden doğrulama bekleniyor" kaydı bu satırdan itibaren **geçerli değil**.
- **Dosya hapsi (08df712, A04 W6-1..W6-3):** `--v25/--idx/--csv/--stagedir/--out` yalnız `artifacts/`
  içine çözümleniyor (dışı → exit 1); kontakt-sayfası muafiyeti klasör adına değil kanonik dizindeki
  SHA-doğrulamalı kardeş manifeste dayanıyor; provenance `bytes`/`sha256` diskle kıyaslanıyor;
  `--min-png` yalnız 1024 tabanını **yükseltebilir**.
- **Fiziksel hapsi + türetilen side-car denetimi (`5703f22`, A04 W7 → W8-1/W8-2 ve üç side-car açığı):**
  hapsi artık metinsel değil **fiziksel** — ortak `scripts/v25/v25-path-guard.cjs` her yolu reparse
  bileşeni olmadığı + `realpath` hedefin içinde kaldığı şeklinde doğruluyor (NTFS junction ile `artifacts/`
  dışına PNG kaçırma ve `--out` ile ZIP'i ağaç dışına bırakma kanalları kapandı), ve üç araca da
  uygulandı (paketleyici, kontakt-sayfa üreticisi, cihaz yakalama yardımcısı). Düşürülen kişisel karenin
  manifest side-car'ı artık paketlenmiyor; "hak edilmiş" kontakt-sayfa manifestesi diskte kare kare
  yeniden doğrulanıyor; `00-index/export/` altındaki her PNG ya provenance satırına ya maskeleme-variant
  kuralına hesap vermek zorunda. Yerel scrubber gizlediği serinin düz metin kopyasını taşımıyor — değeri
  çalışma zamanında paylaşılan şekil öncikatıyla buluyor. **Kaçış düğmesi eklenmedi.**
- **ZIP hedefi ve ad doğrulaması (`6c577a8`, A04 W8-1/W8-2 → W9):** hedefte önceden var olan ya da **sert
  bağlantılı** (hard link) ZIP artık `mkdirSync` ve ilk bayttan **önce** reddediliyor — `nlink > 1` ise
  `zip-target-hardlinked`, değilse `zip-target-exists` (exit `1`); paketleyici kendi oluşturmadığı dosyayı
  asla silmiyor. `--zip-name` tek doğrulayıcıdan geçiyor: ayırıcı, akış iki noktası (`:hidden`), `<>|?"`,
  kontrol karakteri ve uç nokta/boşluk yasak — böylece NTFS arşivi alternate data stream'e gizleyip görünen
  dosyayı `0` bayt bırakamıyor. `v25-secret-shape.cjs` artık artık sınıfı doğru bölümde adlandırıyor.
  **Sonuç (çalışma şekli değişti):** aynı `--out` dizinine tekrar çalıştırmak exit `1` `zip-target-exists`
  verir; her koşum **taze** `--out` ister. Otomatik çağıran yok, bu yalnız elle çalıştırmayı etkiler.
- **Eklenen testler:** `__tests__/scripts/` altında `4` suite — hedefli kapı dalgası boyunca
  `5 → 8 → 11 → 17 → 24 → 39 → 57 → 72` teste büyüdü (`08df712` ile `24 → 39`, `5703f22` ile `39 → 57`,
  `6c577a8` ile `57 → 72`; `jest __tests__/scripts/` exit `0`, `4` suite / `72` test — A04 bağımsız
  yeniden koşumda da `72/72` ölçtü).
- **Gerçek seri numarası izlenen dosyalardan temizlendi:** `git grep` artık `0` eşleşme; fixture'lar
  `<device-serial>` placeholder kullanıyor. Yayınlanmış geçmişin rewrite'u sahibi kararı olarak açık.
- **Durum:** araç zinciri `capture→scrub→package` için hazır, ancak `SCREENSHOT_BASELINE_READY: NO`
  (`0` PNG) ve `EXTERNAL_VISUAL_REVIEW: PENDING_OWNER_RELEASE`. Ayrıntı:
  `.argon/v25/CONTINUATION_STATE.md` ve `docs/PROJECT_STATUS.md`.

## [0.1.2] — 2026-12-07


Canonical product version. Tek ürün, tek repository.

### Auth CAPTCHA sertleştirme ve bekletilen 0067 silme koruması (2026-12-16)

- Cloudflare Turnstile uçtan uca bağlandı: widget yeniden yazıldı (tipli site-key çözümlemesi,
  CSP'li kilitli native WebView, tembel `react-native-webview` yüklemesi, web'de açık render
  yükleyicisi, enjekte edilen script'ten çıkılamaması için inline HTML'de `<` kaçışı) ve ortak
  `useTurnstileCaptcha` kancası Giriş, Kayıt, Şifre Sıfırlama, E-posta Doğrulama ile hesap
  silme diyaloğuna takıldı. `src/config/env.ts` artık `EXPO_PUBLIC_TURNSTILE_SITE_KEY` için tek
  yetkili kaynak: şekil denetimi `unset`/`valid`/`invalid` ayırıyor, bozuk anahtar değeri
  yankılamayan bir açılış hatasıyla düşürülüyor; `isTurnstileConfigured` ile
  `isTurnstileCaptchaExpected` ayrıştırıldı.
- Token aktarımı **her iki** yolda da fail-closed: Edge Function dalında ve functions-API'si
  olmayan uyumluluk yolunda. Ölü `SupabaseProfileRepository.deleteAccount` kopyası silindi, tek
  uygulama kaldı. `errorMapper` Edge Function hata gövdesini çözüyor ve CAPTCHA dalı
  zaman-aşımı sezgilerinden **önce** geliyor. Auth geri çağırma derin bağlantıları yalnız
  izinli parametreleri iletiyor; bilinmeyen `next`/`redirect` anahtarı açık yönlendirme
  oluşturamıyor. Derin bağlantı girişinde kod/token/ham URL hiçbir dalda loglanmıyor.
- **YAYINA GİRMEDİ — bekletiliyor:** `account-delete` Edge Function yaması deploy edilmedi,
  `0067_guard_direct_deletion_requests.sql` (ham SHA-256 `9e9532ec…3cb0`, `4820` B, staged adım
  `20261214090007`) hosted'a uygulanmadı, `TURNSTILE_SECRET_KEY` tanımlı değil ve hosted
  `security_captcha_enabled` hâlâ `false`. Yani **yayınlanan hiçbir yapımda bot koruması etkin
  değil**; bu yalnız istemci tarafının hazır olduğunun kaydıdır. Yalnız istemci kapısı deploy
  edilirse hiçbir şey korunmaz, yalnız `0067` uygulanırsa her silme isteği başarısız olur —
  dördü tek atomik adımda koşulmalı.
- `0067` (additif, idempotent, başlığında ROLLBACK bloğu) `privacy_requests` üzerindeki doğrudan
  PostgREST açığını kapatıyor: BEFORE INSERT tetikleyicisi `anon`/`authenticated`/`service_role`
  için `request_type='deletion'` satırlarını reddediyor, `file_deletion_request()` sabit
  `search_path` ile SECURITY DEFINER RPC'ye dönüştürülüyor ve EXECUTE yetkisi `PUBLIC`'ten de
  alınıyor — PostgreSQL'in varsayılan fonksiyon ACL'i örtük bir PUBLIC yetkisi bıraktığı için
  yalnız `anon`'u geri almak bunu sıyırmıyor (PGlite üzerinde ölçüldü).
- Kapılar `7aedea1` üzerinde: tam Jest **178 suite / 1138 test** exit `0`, `tsc --noEmit` exit
  `0`, `npx eslint .` exit `0` ve **0 uyarı**, `db:check` exit `0` (`0067` dahil), gerçek
  PostgreSQL 17.12 rehearsal exit `0`, manifest self-test `19/19`, migration güvenlik denetimi
  `22/22`. Test paketi tamamen eklemeli: hiçbir test silinmedi veya zayıflatılmadı.
- **Bu oturaktan doğrulanamayan:** fiziksel Android/iOS davranışı (tüm dalga boyunca `0` ADB
  cihaz — her native madde `PENDING`), hosted CAPTCHA'nın canlı uygulaması, üretim Turnstile
  alan adı izin listesi, gerçek gelen kutusundan kurtarma/davet kullanımı, imzalı release APK
  davranışı. Gerçek tarayıcıda widget mount olup gönderimi çözülene kadar blokluyor
  (Chromium/Firefox/WebKit), ancak Cloudflare'ın **test** widget'ı `cf-turnstile-response`
  üretmediği için auth POST'u gerçek yakalı istemle değil Jest ile kanıtlandı; auth uçlarında
  CAPTCHA'yı etkinleştirmeden önce üretim site-key'i ile gerçek cihazda doğrulayın.

### V14.2 final implementasyon dalgası (2026-12-14)

- Font düzeltmesinden sonra dört ABI'li internal QA APK'sı yeniden derlendi ve **ölçüldü**:
  `100.732.883 B` — önceki `102.908.399 B` artifact'e göre `−2.175.516 B` (`−2,11 %`). SHA-256
  `a0998f96…9de965b1`, paket `dev.beun.academy.qa`, versionName 0.1.2 / versionCode 9, minSdk 24,
  targetSdk 36, kaynak commit `9cb534c`. 4/4 ABI × 26 native kütüphane PASS, ABI başına 26/26 ELF
  16 KiB page-aligned, `res/CU.ttf` baytları Ionicons ile birebir, `res/RV.ttf` Roboto Medium
  (3.316 B), gömülü JS bundle `6.999.580 → 6.655.040`. İmza sertifikası `fac61745…1033b9c`
  (Android Debug) ve manifest'te `android:debuggable` yok (AAPT2 ile doğrulandı) — bu artifact
  **yalnız iç QA'dır, production sürüm değildir**. Eski QA ve `artifacts/release/` artifact'leri
  silinmedi.
- Kaynak küçültme (`shrinkResources`) **uygulanmadı** ve gerekçesi ölçüldü: üst sınır 2,86 MB
  (`%2,84`), oysa APK'nın 85,66 MB'ı sözleşme gereği taşınan native yük; kazanç cihaz testi olmadan
  doğrulanamıyor, risk ise AAPT2 kısa adlandırması nedeniyle resource-id kırılması. Direktif
  "ölçülebilir fayda sağlamayan optimizasyonu uygulama" kuralı gereği bırakıldı.
- Belirsiz davet teslimatının kalıcı kilidi yetkili yolla çözüldü: `0061` yönetici-only
  `admin_reconcile_instructor_invitation_delivery(uuid)` RPC'sini ekledi — `auth.users` kanıtına
  bakarak claim'i temizliyor (`not_delivered`), teslim olmuşsa `auth_user_id` bağlayıp
  `delivered` diyor, önceden var olan hesapta kimlik bağlamadan `existing_account` dönüyor;
  90 saniyelik lease içinde `reconcile_too_soon`. Edge Function artık kilitli yanıtta önce bu
  RPC'yi çağırıp tek kez yeniden claim deniyor (`planAfterReconciliation`).
- İstemci hata eşlemesi düzeltildi: supabase-js Edge Function gövdesini yalnız
  `error.context` üzerinden verdiği için `instructorAdminRepository.resendInvitation` artık
  `readFunctionErrorToken` ile token okuyor; `invitation_already_delivered` ve
  `invite_delivery_unconfirmed` non-retryable CONFLICT, `invite_rate_limited` retryable RATE_LIMIT
  olarak Türkçe mesajla gösteriliyor, token yoksa genel mapper'a düşüyor.
- Hosted GoTrue sürümü kaynak üzerinden sabitlendi: `auth.schema_migrations.max(version)` =
  `20261116120000` → release `v2.198.0`; `internal/api/invite.go` aynı tag'de davet oluşturma +
  göndermenin tek transaction içinde olduğunu ve e-posta varsa `422 EmailExists` döndüğünü doğruladı,
  yani 429/408/transport sınıflandırması canlı sürümle uyumlu.
- Rollout manifesti **28** adıma çıkarıldı (`0061` staging sürümü `20261214090001`); yeni
  migration zincire eklendikten sonra kapılar yeniden koştu: PGlite parity **PASS**, gerçek
  PostgreSQL 17.12 rehearsal **PASS** (66 dosya; envanter `59/135/188/592/224/67/57`; döküm-geri
  yükleme şeması birebir; küme silindi), draft gate 19/19, güvenlik denetimi 16 kontrol.
  Hosted'a hiçbir yazım yapılmadı; `P01` satır düzeyi yedek hâlâ
  `BEUN Academy:database-backup` kimliğine bağlı.
- Physical signing sözleşmesi değer yazmadan belgelendi: `.env.example` altına yorumlu
  `BEUN_RELEASE_*` bloğu eklendi; `plugins/with-release-signing.js` değişkenlerden biri eksikken
  Gradle'ı fail-closed durdurmaya devam ediyor (guard devre dışı bırakılmadı).
- Fiziksel cihaz: tek yoklamada `adb devices` boş → **NOT_RUN_DEVICE** korundu, polling yapılmadı.

### V13 devamlılık dalgası (2026-12-13)

- Edge Function davet sözleşmesi kaynağından düzeltildi: `admin-invite-instructor` bugüne kadar hiçbir
  durumda `release_instructor_invitation_delivery` RPC'sini çağırmıyordu; `validation.ts` içindeki
  sınıflandırıcılar ölü koddu ve provider kesin olarak reddetse bile claim 0058 yüzünden sonsuza dek
  kilitli kalıyordu (davet yeniden denenenemez, operatör müdahalesi gerekirdi). Artık yalnız provider
  **4xx** ile reddederse claim serbest bırakılıyor (`invite_released`), transport hatası / 5xx / kaybolan
  yanıt / kırık link durumunda claim korunuyor (`invite_delivery_unconfirmed`). Sunucu tarafı sözleşme
  değişmedi; üç yeni sonuç dalı ve `classifySendError` / `classifyReleaseRpcResult` 14 testle bağlandı,
  `tsc --noEmit` ve ESLint temiz.
- Hosted migration paketi 22 adımdan **27** adıma çıkarıldı: `stage-hosted-batch.cjs` ve
  `prepare-atomic-preview.cjs` artık `0060`, `20261213130000` ve `20261213150000` dosyalarını da
  kapsıyor; staging dosyaları yalnız `--emit-batch` ile yenileniyor, eski 22'lik dizin
  `batch-SUPERSEDED-22steps/` olarak karantinaya alındı. `20261213130000` korumalı migration'ı
  yüzeydeki ham INSERT'in yerini aldı (çalıştırılırsa nesne eksikse RAISE ile geri alıyor).

- Derin bağlantıyla soğuk giriş yapan ekranlarda geri butonu sessizce çalışmıyordu. Geçmiş kontrolü
  artık tek yerde (`src/design-system/navigation/safeBack.ts`); 53 ekranda 92 çağrı noktası kendi
  üst ekranına düşecek şekilde taşındı ve bu kural hem statik hem 8 ekranlık çalışma testiyle bağlandı.
- Hosted veritabanında yaşayan `course_likes` tablosu ve `api_set_course_like` fonksiyonunun hiçbir
  commit edilmiş migration'da tanımlı olmadığı ölçüldü; repository'den kurulan bir yedek beğeni
  özelliğini sessizce kıracağı için korumalı, idempotent parity backfill eklendi (hosted'a yazım gerekmez).
- APK doğrulayıcı artık imza türünü raporluyor: debug sertifikalı bir yapı `internal-qa-debug` olarak
  etiketlenir ve çıktısında "NOT a production release" yazar; production imza doğrulaması yalnız
  onaylı sertifikada `true` olur.
- Dört ABI'li taze internal QA APK üretildi: `dev.beun.academy.qa`, versionCode 9, 102.908.399 B,
  dört ABI × 26 native kütüphane PASS, 16 KiB hizalama doğrulanmış, gömülü bundle taze. Eski QA
  artifact'i ve `artifacts/release/` aynen korundu. Bu APK debug imzalılıdır, production sürüm değildir.
- Güncelleme akışının güvenlik sözleşmesi kaynak üzerinden denetlendi: imza pin'i, kurulu uygulama ile
  aynı signer, paket kimliği, versionCode, minSdk, ABI, SHA-256, byte boyutu, timeout, sınırlı retry ve
  iptal kurulmadan önce uygulanıyor; doğrulayıcı yoksa kurulum engelleniyor ve hiçbir adım oturum veya
  kullanıcı verisini silmiyor.
- Onaylı salt-okunur yedek doğrulaması tamamlandı: hosted kataloğun 11 kategorilik parmak izi, 55
  tablonun satır sayısı + sıradan bağımsız hash'i ve 89 fonksiyon imzası `artifacts/backup-20261213/`
  altına alındı; `scripts/db/test-restore-parity.cjs` bu imzaları boş bir izole PGlite üzerinde 65
  commit edilmiş dosyayı yeniden çalıştırarak üretilen şemayla karşılaştırıyor ve **PASS** veriyor
  (hosted'a özel tablo/fonksiyon yok; views ve sequences digest'leri birebir). Bu koşu sırasında
  `public.course_like_counts`'ın da hosted-only olduğu ölçüldü — zincir `v14_secure_catalog_views.sql`
  adımında kırıyordu — bu yüzden parity backfill'e korumalı view bloğu eklendi.
- Yedek kapsamı dürüstçe sınırlandı: yapı geri yüklenebilir, veri değil. 39 tabloda 1.218 canlı satır,
  4 auth kullanıcısı (149 refresh token, yalnız e-posta sağlayıcısı) ve 5 bucket'ta 13 Storage nesnesi
  (5.874.486 B) migration kapsamı dışında. `pg_dump`/`psql` 17.12 çalıştırılabilirleri zaten
  `artifacts/tools/postgresql-17.12-portable/` altında hash ile sabitlenmiş durumda ve
  `supabase/.temp/pooler-url` doğrulanmış session-pooler ucunu veriyor; fiziksel döküm için eksik olan
  tek şey veritabanı parolası. `scripts/db/preflight-hosted-connection.py` Windows genel kimliği
  `BEUN Academy:database-backup` kaydı bulunmadığını bildiriyor (CredRead 1168), repodaki hiçbir
  `.env*` dosyasında da parola taşıyan bir veritabanı URL'i yok. Parola kullanıcı tarafından işetiminde
  tutulmadan satır düzeyi yedek **BLOCKED_EXTERNAL** kalır ve production migration onayını bekletir.
  `0049:63` replays `learning_path_courses.learning_path_id` sütununu yeniden adlandırır, ancak bu
  adım sütun-varlık koruması içindedir ve canlı veritabanı zaten `path_id` + hedef PK/FK ile
  ölçüldüğü için hosted üzerinde hiçbir satıra dokunmaz. Canlıda gerçekten görünen tek yıkıcı adım
  `0037:51-55`: profil rol koruyucusu `trg_profiles_guard_role BEFORE INSERT OR UPDATE` olarak
  birleştirilir (kapsam daralmaz, genişler) ve uygulaması sonrası QA smoke testi ister.

### Tam revizyon yayını (2026-12-09)

- Yayımlanmış eğitim taslakları artık yalnız metin değil tüm müfredatı kapsıyor: yeni modül,
  ders, sıralama, ders taşıma, içerik blokları, video/kapak, quiz soruları, final ve mini
  projeler tek transaction içinde yayımlanıyor (`0045`).
- Öğrenci ilerlemesi, notu, kaydı veya sınav geçmişi bulunan içerik kaldırılamıyor; başarısız
  yayın tamamen geri alınıyor. Quiz/final içeriği değiştiğinde yalnız o sınavın sürümü artıyor,
  eski denemeler başladıkları sürüme bağlı kalıyor.
- Revizyon editörü sekmeli hale geldi (Eğitim, Müfredat, Sınavlar, Projeler); kapak ve video
  yükleme taslak snapshot'ına yazıyor, yayın öncesi canlı içerik değişmiyor.
- Yayımlanmış eğitim revizyonları için kapak yükleme politikası genişletildi (yeni değişmez
  anahtar; eski kapak silinmiyor).

### Codex çalışma alanı devri (2026-12-08)

- Eğitmen ve yönetici panelleri ayrı iş akışları ve doğrudan bağlantı korumaları kazandı.
- Askıya alınan veya devre dışı bırakılan hesaplar korumalı ekranlardan ayrı bir hesap durumu görür.
- Yapılandırılmış sosyal giriş sağlayıcıları kimlik doğrulama ekranlarında dinamik olarak gösterilir.
- Eğitmen daveti, içerik revizyonu ve özel video için yeni yerel sözleşmeler hazırlandı.
- Expo Web ekran envanteri gerçek tarayıcıda açılır ve rol, genişlik, tema ve erişilebilirlik kanıtı toplar.

### Fixed (internal build, 2026-12-08)
- Splash/entry router artık oturum geri yüklenirken `/(tabs)/home`'a erken yönlenmiyor ve
  `restoreError`'u gizlemiyor.
- `AUTHENTICATING` sırasında gelen boş auth olayı girişi `UNAUTHENTICATED`'a düşürmüyor; gerçek
  `SIGNED_OUT` iptali yine de işleniyor ve harici iptalde widget verisi temizleniyor.
- Geç dönen `resolveSession` sonucu guest/giriş geçişini ezemiyor.
- `pushRegistration` yapısal port ile auth modül döngüsü kırıldı; Home sonsuz-sorgu effect'leri
  kararlı bağımlılıklara geçirildi. Internal APK versionCode 8, zorla yeniden bundle ile üretildi.
- Bildirim merkezi artık cursor sayfalama kullanıyor (`useInfiniteQuery` + "Daha fazla yükle").
- Ağ dedupe kimliği FNV özeti yerine birebir auth/apikey/header kimliği; çakışma yapısal olarak
  imkânsız. Build pipeline'ı her koşuda bundle'ı yeniden üretip stale APK'yı reddediyor.

### Added
- Kalıcı oturum: proaktif token yenileme, token içermeyen çevrimdışı kimlik anlık görüntüsü,
  foreground yeniden doğrulama, yalnız gerçek iptalde logout.
- Merkezi izin yöneticisi (8 durum) ve Ayarlar → İzinler ve Cihaz.
- Expo Push kanalları, foreground gösterimi, allowlist'li tap yönlendirmesi, sessiz cihaz kaydı,
  logout iptali; `push_devices` migration'ı hazır (uygulanmadı).
- Dört gerçek Android AppWidget + pin isteği + olay güdümlü veri köprüsü.
- Launcher kısayolları ve sabit `beunacademy://` bağlantı şeması.
- Adaptive/legacy/round/monochrome launcher ikonları, bildirim ikonu ve splashe uyumlu kimlik.

### Changed
- Görünen ad her yerde `BEÜN Academy`; internal test yalnız paket kimliğinde (`.qa`).
- Sürüm tek kaynaktan 0.1.2; Android versionCode 5 (gerçek cihaz P0/P1 düzeltmeleri: `BeunLiquidGlassView.kt` yerleşim düzeltmesi, `BeunTabBar.android.tsx` statik yüzey, `timedFetch` / `AuthGateContext` giriş donması düzeltmesi, misafir veri izolasyonu ve `#0032A0` kurumsal mavi kök tokenları ile yeniden derlendi).
- Splash/intro katmanı sınırlı JS temizliği ve watchdog ile kapanır.
- Android tab bar klavye olaylarında unmount edilmez; güvenli alan insetlerini kullanır.
- İzin seti küçültüldü: kamera, mikrofon, geniş depolama, overlay ve badge izinleri kaldırıldı.

### Repository
- Eski V-numaralı artifact ve dokümanlar repository dışına arşivlendi.
- Canonical doküman seti `docs/` altında toplandı.

### Added (role architecture, source-only; APK frozen)
- Üç ürün rolü: Kullanıcı, Eğitmen, Yönetici. Merkezi yetenek sözleşmesi ve rol tabanlı
  çalışma alanı yönlendirmesi (kullanıcı → sekmeler, eğitmen/yönetici → stüdyo).
- Misafir modu tamamen kaldırıldı: misafir girişi/onboarding CTA'ları, misafir katalog bypass'ı,
  `GUEST` auth durumu ve misafir sorgu kapsamı silindi; ürün yüzeyleri oturum zorunlu,
  yalnızca kayıt sırasında `/legal/*` okunabilir.
- Kayıt ekranı Ad/Soyad ayrımı, Türkçe/Unicode ad doğrulaması ve rol seçicisiz akış.
- Eğitmen çalışma alanı: kendi kurslarını oluşturma/düzenleme, incelemeye gönderme; yayın
  yalnızca yöneticide. Yönetici Eğitmenler ekranı: e-posta ile yetkilendirme, davet kaydı,
  askıya alma, yetki kaldırma (audit kaydı).
- Migration 0035 (uygulanmadı): ad/soyad, hesap durumu, `instructor` rolü, kurs sahipliği ve
  inceleme akışı, sahiplik tabanlı RLS, denetim kayıtları, eğitmen davetleri ve admin RPC'leri.
- `admin-invite-instructor` Edge Function kaynağı (deploy onayı bekliyor).
- Expo Web rol smoke: `scripts/e2e/role-architecture-smoke.cjs`.

### Added (admin content review queue, source-only)
- `/studio/review`: yönetici, eğitmenlerin incelemeye gönderdiği eğitimleri listeler; onaylama,
  düzeltme isteme ve yayınlama `admin_review_course` RPC'sine bağlıdır (migration 0035 onayı
  bekliyor). Eğitmenler yalnızca kendi taslaklarını incelemeye gönderebilir.
