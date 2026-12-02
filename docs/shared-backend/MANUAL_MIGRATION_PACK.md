# Manual migration pack — hosted Supabase (owner applied)

Hedef proje: `uyallpcykygkdcezpgym` (`https://uyallpcykygkdcezpgym.supabase.co`).
Kaynak: web deposu dört ortak migration + mobil köprüler (0014) + eksik domainler (0015).
Uygulama **web sahibi / yetkili operatör** tarafından yapılır. Mobil ajan canlı şema değiştirmez.

## 0. Ön koşullar ve yedekleme

1. Supabase Dashboard → **Database → Backups** üzerinden mevcut yedeğin tarihini doğrula.
2. Dashboard → **Integrations → Data API** ekranında `public` şemasının açık olduğunu teyit et.
3. Yerel doğrulama (web kökünde, salt okunur):

```bash
supabase migration list --linked
supabase db push --dry-run --remote   # yalnız dört web dosyasını listelemeli
```

Beklenen dry-run listesi (dosya adları birebir):

1. `202611300001_web_core.sql`
2. `202611300002_storage.sql`
3. `202612010001_web_api.sql`
4. `202612010002_web_hardening_and_parity.sql`

Bu dört dosya web çalışma ağacında **untracked**; commit edilmeden push edilirse migration geçmişi kaynaksız kalır. Push öncesi web sahibi commit etmeli.

## 1. Uygulama sırası

| Sıra | Dosya | Ne yapar | Nasıl |
|---|---|---|---|
| 1 | dört web migration | Shared core şema, RLS/grants, API RPC'leri, storage, quiz | `supabase db push --remote` (CLI) |
| 2 | web katalog seed | 5 gerçek kurs/15 modül/30 ders | `supabase db query --remote --file server/db/seed-catalog.sql` (onaylıysa) |
| 3 | `supabase/migrations/0014_quiz_mobile_bridges.sql` (mobil repo) | `api_quiz_detail`, `api_quiz_receipt_by_client` | SQL Editor → dosyayı yapıştır → Run |
| 4 | `supabase/migrations/0015_mobile_missing_domains.sql` (mobil repo) | practice, final, completion policy, mini projeler, öğrenme yolları, içerik raporları | SQL Editor → Run |

0014/0015 **idempotenttir** (`CREATE ... IF NOT EXISTS`, `CREATE OR REPLACE`). Tekrar çalıştırmak veriyi silmez.
Migration geçmişi: 0014/0015 manuel uygulandığında `supabase_migrations.schema_migrations`'a **kaydolmayabilir**. Kaydetmek için CLI ile uygulamak (mobil repo `supabase/` kökünde `supabase db push --linked`) veya kaydı bilinçli olarak atlamak ve `docs/shared-backend/MIGRATION_STATUS.md` içinde "manual" not etmek gerekir. Kontrolsüz history yazımı yapılmaz.

## 2. SQL Editor talimatı

1. Her dosyayı **tek transaction** olarak çalıştır (dosya sonunda `commit;` yoksa SQL Editor otomatik commit eder; hata görürsen devam etme).
2. Hata alırsan çıktıyı olduğu gibi kaydet; aynı dosyayı değiştirip tekrar çalıştırmadan önce hatanın hangi nesnede olduğunu tespit et.
3. 0014 ve 0015'i **ayrı ayrı** çalıştır; çıktı satırlarını (`Success. No rows returned`) sakla.

## 3. Doğrulama sorguları (sonra çalıştır)

```sql
-- Şema görünürlüğü
select to_regclass('public.categories'), to_regclass('public.courses'),
       to_regclass('public.course_finals'), to_regclass('public.practice_attempts'),
       to_regclass('public.mini_projects'), to_regclass('public.learning_paths'),
       to_regclass('public.content_reports');

-- RPC erişimi (authenticated olarak; admin/learner token ile)
select public.api_quiz_intro('quiz-beun-python-m1');
select public.api_quiz_detail('quiz-beun-python-m1');
select public.api_course_completion('course-beun-python-101');
select public.api_final_intro('course-beun-python-101');
select public.api_studio_missing_domains();

-- PostgREST cache tazele (Data API 404 devam ederse)
notify pgrst, 'reload schema';
```

REST kanıtı (mobil repo kökünde):

```bash
KEY=sb_publishable_…   # public publishable key
curl -s -H "apikey: $KEY" "https://uyallpcykygkdcezpgym.supabase.co/rest/v1/categories?select=id&limit=1"
# 404/PGRST205 değil, 200 + veri beklenir (RLS anon için kategori okuması açık).
```

## 4. Güvenli geri dönüş

- 0014: `drop function public.api_quiz_receipt_by_client(text); drop function public.api_quiz_detail(text);`
- 0015: yalnızca **boş/unused** tablolar için `drop table public.<name> cascade;`. Veri yazıldıysa silme; önce yedek.
- Migration'lar mevcut tabloları **DEĞİŞTİRMEZ**; tek istisna `courses` tablosuna eklenen üç kolon (`requires_projects`, `requires_final`, `min_quiz_percent`). Kolonlar `NOT NULL DEFAULT` olduğu için mevcut satırlar etkilenmez.
- Dashboard Auth/Storage ayarları (Google/Apple, redirect URL) SQL dışıdır; değişiklik yapılmadan önce mevcut değerleri not al.

## 5. SQL dışı Dashboard adımları

1. **Authentication → URL Configuration**: `beunacademy://auth/callback`, `beunacademy://reset-password` ve web callback'leri allowlist'e ekle.
2. **Authentication → Providers**: Google/Apple kapalı kalır; açılırsa mobil `BLOCKED` durumu güncellenir.
3. **Storage**: dört web migration `avatars` ve içerik bucket'larını oluşturur; bucket sayısının 3 (veya sözleşmede tanımlı sayı) olduğunu doğrula.
4. İlk admin ataması: `profiles.role='admin'` güncellemesi yalnız yetkili operatör tarafından, audit kaydıyla yapılır.

## 6. Mobile tarafı hazır olma durumu

- Quiz Engine (TASK 02) `api_quiz_start/submit/result/receipt_by_client` ile hazır; 0014 uygulanınca `api_quiz_detail` pre-start görünümü de gerçek veriyle çalışır.
- Studio, practice, final, completion, projects, paths, reports mobil repository'leri 0015 sonrası bağlanacak (TASK 01/03/04 sırası). Uygulanmadığı sürece bu ekranlar `BACKEND_NOT_SUPPORTED` / BLOCKED gösterir; sahte başarı yok.


## Migration history uzlaştırma — 2026-12-02

- Supabase MCP `list_migrations` başlangıçta yalnız `fk_indexes_0016` gösteriyordu.
- Mobil sahipli 0014/0015 için **önce nesne doğrulaması** yapıldı (tablolar + fonksiyon imzaları), sonra `schema_migrations`'a `202612020014 mobile_quiz_bridges` ve `202612020015 mobile_missing_domains` kayıtları eklendi (yeniden çalıştırma yok, repair komutu yok).
- 0016 MCP `apply_migration` ile uygulandı ve kaydedildi.
- Web sahibine ait dört migration (202611300001..202612010002) history'ye **yazılmadı** — sahiplik web tarafında; CLI `db push` ile doğal kayıt bekleniyor. Bu durum `MIGRATION_STATUS` notu olarak burada kayıtlıdır.
- Gelecekteki mobil migration'lar MCP `apply_migration` ile uygulanır; repo dosyası ve hosted history birlikte ilerler.
