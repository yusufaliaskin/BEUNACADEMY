# Changelog

## [1.0.0] — 2026-12-03

### Added
- Hosted Supabase entegrasyonu: auth, katalog, quiz/practice/final, ders tamamlama, mini projeler, öğrenim yolları, içerik raporları, bildirimler, Admin Studio.
- 49 Expo Router rotası; beş sekmeli navigasyon; light/dark/system tema; Liquid Glass ve Apple tarzı motion.
- MCP ile üretilen hosted TypeScript tipleri (`hosted.types.ts`).
- Hosted kabul ve E2E doğrulama script'leri (`artifacts/supabase-manual/verify/`).

### Changed
- Tek veri kaynağı hosted Supabase; tüm sorgular ortak şemaya ve RPC sözleşmelerine taşındı.
- Bookmark `course_bookmarks`, bildirim okuma `notification_reads` üzerinde.
- Erişilebilirlik: switch/radio/checkbox `aria-checked`, scroll bölgeleri klavye erişimi.

### Removed
- SQLite veritabanı, local authority, local auth/API, Metro proxy, outbox/sync, offline cache, download/package manager.
- Legacy repository/adapter/provider'lar, demo seed ve PGlite dev test harness'ı.
- `expo-sqlite`, `expo-file-system`, `expo-network` bağımlılıkları.

### Security
- 42 SECURITY DEFINER fonksiyonun tamamı explicit `search_path`; public/anon erişimleri kısıtlı.
- 40 FK index eksiği kapatıldı (0 kaldı); RLS politikaları sahiplik bazlı.
