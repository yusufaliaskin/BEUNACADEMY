# Contributing

## Akış

1. `npm ci`
2. Değişiklikten önce `npm run typecheck && npm test`
3. Değişiklikten sonra aynı kapıları ve ilgili odaklı testleri çalıştırın.
4. Commit mesajı Conventional Commits formatında olsun (`feat:`, `fix:`, `refactor:`, `chore:`).

## Kurallar

- Tek kalıcı veri kaynağı Supabase'dir; ikinci bir veritabanı/offline backend eklemeyin.
- Rota eklerken `src/app` dosya yapısını, `src/design-system` primitiflerini ve mevcut marka token'larını kullanın.
- Supabase şeması değiştirilecekse migration `supabase/migrations/` altında versiyonlanır ve web sahibiyle koordine edilir; history kayıtlarına müdahale edilmez.
- Secret, keystore ve gerçek kullanıcı verisi commit etmeyin.
- Yeni bağımlılık eklerken bundle etkisini ölçün; kullanılmayan bağımlılık bırakmayın.

## Test

- Jest: `npm test`
- TypeScript: `npm run typecheck`
- Lint: `npm run lint`
- Rota duman testi (Expo Web açıkken): `node scripts/e2e/implementation-screen-audit.cjs` (ayrıntı: `docs/TESTING.md`)
