# Changelog

## [0.1.2] — 2026-12-07

Canonical product version. Tek ürün, tek repository.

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
