# Changelog

## [0.1.2] — 2026-12-07

Canonical product version. Tek ürün, tek repository.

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
