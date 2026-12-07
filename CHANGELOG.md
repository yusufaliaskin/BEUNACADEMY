# Changelog

## [0.1.2] — 2026-12-07

Canonical product version. Tek ürün, tek repository.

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
