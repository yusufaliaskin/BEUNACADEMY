# BEÜN Academy — Supabase Manuel Uygulama Paketi

Bu klasör, hosted Supabase projesi (`uyallpcykygkdcezpgym`) için **elle** çalıştırılacak SQL setini içerir.
Amaç: ortak şemayı (web migration'ları) + mobil köprüleri + eksik domainleri sırayla, güvenli biçimde uygulamak.

> Bu dosyalar hazırlandı == uygulandı değildir. Uygulamadan sonra hosted doğrulama yeniden yapılmalıdır.

## Klasör içeriği

| Dosya | Ne yapar |
|---|---|
| `PRECHECK.sql` | **Salt okunur** ön kontrol: mevcut şema/rol/bucket durumu |
| `01_web_core.sql` | Ortak kimlik, katalog, ilerleme, quiz tabloları + RLS/grants |
| `02_web_storage.sql` | Storage bucket ve politikaları |
| `03_web_api.sql` | Ortak API RPC'leri (quiz lifecycle, publish/restore, studio okumaları) |
| `04_web_hardening_and_parity.sql` | Güvenlik sıkılaştırma, studio yazma politikaları, `api_studio_quiz_detail` |
| `05_mobile_quiz_bridges.sql` | `api_quiz_detail`, `api_quiz_receipt_by_client` |
| `06_mobile_missing_domains.sql` | Practice, final, completion policy, mini projeler, öğrenme yolları, içerik raporları |
| `00_ALL_IN_ONE.sql` | Yukarıdaki altı dosyanın sırayla birleşimi (tek yapıştırma) |
| `VERIFY.sql` | Uygulama sonrası doğrulama (salt okunur + `notify pgrst`) |

## Uygulama sırası (Dashboard → SQL Editor)

1. `PRECHECK.sql` → Run. Çıktıyı sakla (özellikle bölüm 2: web nesneleri **false** olmalı).
2. Sırayla uygula:
   1. `01_web_core.sql`
   2. `02_web_storage.sql`
   3. `03_web_api.sql`
   4. `04_web_hardening_and_parity.sql`
   5. `05_mobile_quiz_bridges.sql`
   6. `06_mobile_missing_domains.sql`
3. Her dosyadan sonra hata yoksa devam et. Hata varsa **dur**, çıktıyı olduğu gibi kaydet.
4. Altısı da bittikten sonra `VERIFY.sql` → Run. Bölüm 1–6'da tümü `true` olmalı.
5. Dashboard → **Integrations → Data API** açık mı kontrol et. 404 sürerse `VERIFY.sql` sonundaki `notify pgrst, 'reload schema';` yeterlidir.

Alternatif: tek seferde uygulamak istersen `00_ALL_IN_ONE.sql` dosyasını yapıştırabilirsin.
Çok büyük dosya SQL Editor'da zaman aşımına uğrarsa **sıralı dosyaları** kullan.

## Neden tek dosya riskli olabilir?

- 01–04 web sahibinin migration'larıdır; commit edilmemişlerse migration geçmişiyle uyum için CLI önerilir:
  `supabase db push --dry-run --remote` → dört dosyayı listelemeli → `supabase db push --remote`.
- SQL Editor'den uygulanan dosyalar `supabase_migrations.schema_migrations` tablosuna **kaydolmayabilir**.
  Bu bir hata değildir; `docs/shared-backend/MANUAL_MIGRATION_PACK.md` "manual" notuyla belgelenir.
- 05/06 mobil sahipliğindedir ve yalnız ekleme yapar (`IF NOT EXISTS`, `CREATE OR REPLACE`). Çakışma üretmez.
- `06`, `courses` tablosuna üç kolon ekler (`requires_projects`, `requires_final`, `min_quiz_percent`).
  Hepsi `NOT NULL DEFAULT` olduğu için mevcut satırlar bozulmaz.

## Sahiplik ve çakışma notları

- Web ↔ mobil aynı `public` şemasını kullanır. Ayrı schema/tablo oluşturulmaz.
- `practice_*`, `course_finals`, `mini_projects*`, `learning_paths*`, `content_reports` bugün **web sözleşmesinde yok** (BACKEND_GAPS: MISSING).
  Web tarafı ileride aynı adları farklı kolonlarla eklemek isterse **önce bu dosyayla karşılaştırmalıdır**.
- `answer_options` ve `final_answer_options` tabloları istemciye `REVOKE ALL`; cevap anahtarı yalnız RPC ile, sadece gönderim sonrası döner.

## Geri dönüş (rollback)

- 05: `drop function if exists public.api_quiz_receipt_by_client(text);`
  `drop function if exists public.api_quiz_detail(text);`
- 06: veri yoksa `drop table public.content_reports, public.learning_path_courses, public.learning_paths, public.mini_project_progress, public.mini_projects, public.practice_answers, public.practice_attempts, public.final_answers, public.final_attempts, public.final_answer_options, public.final_questions, public.course_finals cascade;`
  Ardından (yalnız bu paketle eklendiyse):
  `alter table public.courses drop column if exists min_quiz_percent, drop column if exists requires_final, drop column if exists requires_projects;`
- Veri yazıldıysa **silme**; yedek alıp öyle ilerle. 01–04'ü geri alma yetkisi web sahibindedir.

## SQL dışı Dashboard adımları

1. **Authentication → URL Configuration**: `beunacademy://auth/callback`, `beunacademy://reset-password` ve web callback'leri.
2. **Authentication → Providers**: Google/Apple kapalı kalır (mobilde BLOCKED).
3. **Storage**: `avatars` ve içerik bucket'ları 02'den gelir; bucket sayısını doğrula.
4. İlk admin: `profiles.role='admin'` yalnız yetkili operatör tarafından, audit kaydıyla.

## Uygulama sonrası bana iletmen gerekenler

- `PRECHECK.sql` çıktısı (bölüm 2–3)
- Her dosyanın "Success. No rows returned" veya hata çıktısı
- `VERIFY.sql` tam çıktısı
- `select id, name, public from storage.buckets;` sonucu

Bu çıktılarla hosted doğrulamayı (TASK 06) gerçek veriyle yapacağım; öncesinde PASS iddiası yok.

## İzole PostgreSQL doğrulaması (PGlite, 2026-12-02)

Altı dosya bağımlılık sırasıyla izole PGlite üzerinde çalıştırıldı (`verify/run.mjs`; Supabase auth/storage şemaları `verify/00_bootstrap_supabase.sql` ile taklit edilir):

- 01–06: **hepsi PASS** (tek hata yok).
- RLS: `course_finals`, `practice_attempts`, `mini_projects`, `learning_paths`, `content_reports` = **enabled**.
- `anon` yeni SECURITY DEFINER fonksiyonlarını **çalıştıramaz** (`api_final_start`, `api_practice_submit` = false).
- `answer_options` istemci SELECT = **false**; `final_answer_options` grant var ama RLS yalnız admin satırlarını döndürür; öğrenci izolasyonu 0 satır ile doğrulandı.
- Practice duplicate guard: `(profile_id, client_attempt_id)` unique kısıtı mevcut.
- Bu doğrulama sırasında bulunan gerçek eksik: yeni tablolarda `authenticated` tablo grant'leri yoktu (RLS değil ACL hatası veriyordu) → 0015'e grant bloğu eklendi ve paket yeniden üretildi.

Tekrar çalıştırma: `node artifacts/supabase-manual/verify/run.mjs` (yerel `@electric-sql/pglite` ile).

## Manuel uygulama ↔ CLI migration geçmişi farkı

Manuel SQL Editor uygulaması `supabase_migrations.schema_migrations` tablosuna kayıt **yazmaz**. Bu durumda `supabase db push` aynı dosyaları "uygulanmamış" görüp tekrar çalıştırmak ister.

Güvenli prosedür (repair yapmadan):

1. Önce `VERIFY.sql` ile nesnelerin gerçekten var olduğunu kanıtla.
2. `supabase migration list --linked` çıktısını sakla; yerel dosyalar "local" görünür, remote boş olabilir.
3. Web sahibiyle koordine et: dört web dosyası için tercih edilen yol `supabase db push --remote` (history doğru yazılır).
4. Manuel uygulama kaçınılmazsa, **repair komutu çalıştırma**; `docs/shared-backend/MIGRATION_STATUS.md` içine dosya adı + uygulama tarihi + çıktı hash'i "manual applied" olarak yaz. CI/push öncesi bu not esas alınır.
5. 05/06 mobil sahipli dosyalar için ileride `supabase db push` ile history eşitlemesi planlanır; o zamana kadar 0014/0015'in tekrar çalıştırılması zararsızdır (idempotent) ancak `courses` kolon ALTER'ı `IF NOT EXISTS` olduğu için güvenlidir.

## MOBILE_ALL_IN_ONE.sql (mobil tek parça)

`artifacts/supabase-manual/MOBILE_ALL_IN_ONE.sql` — yalnız mobil sahipli nesneleri (0014 + 0015) içerir; dört web migration'ı **içermez**.

- Başta ön koşul `DO` bloğu: ortak web şeması (profiles, courses, quizzes, answer_options, is_admin, api_score_question vb.) yoksa **hiçbir değişiklik uygulamadan** açık hata verir:
  `BEUN mobile SQL: ortak web semasi eksik. Once web sahibinin 01-04 migration paketi uygulanmali. Eksik: ...`
- `BEGIN; ... COMMIT;` tek transaction; tüm DDL idempotent.
- PGlite doğrulaması (`verify/verify-mobile-all.mjs`):
  - Web 01–04 sonrası uygulama **iki kez** çalıştırıldı → ikisi de PASS, RLS enabled, `anon` RPC EXECUTE = false.
  - Web şeması yokken çalıştırma → hata, `practice_attempts` dahil hiçbir mobil tablo oluşmadı.
- Uygulama sonrası `VERIFY.sql` çalıştır; Dashboard'da `notify pgrst, 'reload schema';` gerekirse VERIFY sonunda mevcut.

Sıra: web sahibi 01–04 → bu dosya → VERIFY. History notu için yukarıdaki "Manuel uygulama ↔ CLI" bölümü geçerli.

## BEUN_SUPABASE_COMPLETE.sql (tam kurulum — 01–06)

- Ortak web (01–04) + mobil (05/06) tek dosyada, tek transaction; web SQL içeriği değiştirilmedi (yalnız dosya içindeki BEGIN/COMMIT'ler birleşik transaction için normalize edildi).
- Başlangıç kontrolleri: Supabase ortamı (auth/storage) + **temiz şema** zorunlu; kuruluysa `ZATEN uygulanmis`, kısmiyse `YARIM/UYUMSUZ kurulum` hatası — hiçbir değişiklik uygulanmaz.
- PGlite doğrulaması `verify/verify-complete.mjs`: temiz kurulum, ikinci çalıştırma reddi (42 tablo sabit), kısmi şema reddi, Supabase-dışı ortam reddi, anon draft 0 satır, anon kurs insert denied, answer_options istemci SELECT false, anon RPC EXECUTE false.
- Panoya alma: `Set-Clipboard -Value (Get-Content -Raw -Encoding UTF8 'C:\Users\yusuf\Desktop\BEUN Academy\artifacts\supabase-manual\BEUN_SUPABASE_COMPLETE.sql')`
- Kurulum sonrası: `VERIFY_COMPLETE.sql`; history: `MIGRATION_HISTORY_GUIDE.md`; Dashboard adımları: `SUPABASE_SETUP_TR.md`.
