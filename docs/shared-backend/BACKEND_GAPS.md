# Mobile → Shared Backend Gap Batch (S1)

> **A1 · S1 çıkışı · 2026-12-01** · Kaynak: `C:\Users\yusuf\Desktop\BEUN Academy Web` (salt okunur)
> **Sözleşme snapshot:** `docs/shared-backend/` 16/16 dosya, MD5 seti → [`S1_CONTRACT_INTAKE.md`](./S1_CONTRACT_INTAKE.md) §2
> **Web HEAD:** `fb7f4d6` — **sözleşme ve migration'lar commit edilmemiş** (untracked). Commit hash pin olarak kullanılamaz.
> **Hosted, 2026-12-02:** Bağlı production projesinde dört ortak migration eksik. Salt okunur SQL ile beklenen altı nesnenin fiziksel `public` şemasında bulunmadığı doğrulandı. Bu durum `PGRST205` yanıtlarının kök nedenidir. Auth email etkin, Google ve Apple kapalı. Veritabanında Auth kullanıcısı ve Storage bucket sayısı sıfır. [PostgREST hata kodları](https://supabase.com/docs/guides/api/rest/postgrest-error-codes).
> **Mobil yasak:** hosted'a migration push, canlı mutation, tahmini kolon adı, secret yazımı, local fallback.

Bu belge ortak backend sahibiyle koordinasyon kaydıdır. Aşağıdaki SUPPORTED/PARTIAL/MISSING durumları SQL ve yazılı sözleşmeyi ifade eder. Hosted işlev kabulü ayrıca ölçülür.

`node scripts/migration-rehearsal.mjs` web deposundan salt okunur çalıştırıldı. İzole PGlite provası exit 0, dört migration yeniden uygulanabildi, beş kursluk katalog seed'i tekrarlandı, RLS, Storage policy, trigger ve backup/restore kontrolleri geçti. Dört SQL dosyası web çalışma ağacında hâlâ untracked. İncelenen snapshot SHA-256:

| SQL | SHA-256 |
| --- | --- |
| `202611300001_web_core.sql` | `aae0bc44adaee476d1e3a127fb5751c423121501e74aca9341bd1b1dc9137be2` |
| `202611300002_storage.sql` | `604b35b9e9aab2ede7c9dbeec7332be5d9763af565f83505f8041a4dc269ecca` |
| `202612010001_web_api.sql` | `ab1f822bb584e44d5fbeec11b0ee16f6049083d504c065f99e15628101a09fa3` |
| `202612010002_web_hardening_and_parity.sql` | `55629840e7e64137a5d62eb4bc41ca6680aa290592a85e93ba5dde30688fc3a3` |

## Durum özeti (kanıta dayalı)

| Sınıf | Sayı | Aileler |
|---|---|---|
| SUPPORTED | 12 | profiles, categories, courses+revision, modules/lessons, enrollments, lesson_progress, course_progress, quiz/attempts/results, notifications/announcements, audit_logs, search |
| PARTIAL | 8 | roller, content_blocks, videos, materials, video resume, bookmarks, preferences, admin studio |
| MISSING | 9 | learning_paths, practice, final, completion policy, mini projects, content_reports, feedback, push tokens, calendar/learning_events |
| BLOCKED | 1 | account-delete (Edge) + tüm deployment gate |
| OUT OF SCOPE | 1 | notes (mobilde açılmaz, master §5.9) |

**Değişen ana tespit:** erken dönem "web'de sözleşme yok" varsayımı geçersizdir. Sözleşme vardır ve zengindir; asıl eksen (a) hiç var olmayan domain aileleri, (b) hosted deployment'ın hiç yapılmamış olması, (c) mobil legacy tip/repository katmanının bu sözleşmeye göre yazılmamış olmasıdır.

---

# P0 — Blokaj

## BE-G14 — Deployment & sözleşme pinleme gate'i

Supabase CLI 3.4.0, web çalışma dizininde `migration list --linked`, `db query --read-only --remote` ve `db push --dry-run --remote` komutlarını exit 0 ile tamamladı. Bağlı hedef `uyallpcykygkdcezpgym`. `to_regclass` ile `categories`, `courses`, `v_course_catalog`, `profiles`, `user_settings` ve `quizzes` için NULL görüldü. `anon` ve `authenticated` rollerinde `public` şema kullanım izni var. `authenticator` için PostgreSQL rol ayarlarında açık `pgrst.db_schemas` tanımı bulunmadı. Mobil doğru hosted URL'yi kullanıyor. Web development dotenv dosyasında geçerli bir hosted URL yapılandırılmamış.

Yetkili web sahibinin production uygulama sırası:

1. Web kökünde `supabase migration list --remote` ve `supabase db push --dry-run --remote` ile hedefi ve yukarıdaki dört SQL dosyasını doğrula.
2. Açık production onayından sonra aynı kökte `supabase db push --remote` çalıştır. Yeni migration numarası üretme. Katalog yüklemesi için ayrıca onaylandığında `supabase db query --remote --file server/db/seed-catalog.sql` çalıştır.
3. Dashboard **Integrations → Data API** üzerinden `public` erişimini doğrula. Nesneler oluştuğu halde Data API görünürlüğü gecikirse SQL Editor üzerinden `NOTIFY pgrst, 'reload schema';` çalıştır. İlk yönetici ataması, Auth redirect allowlist ve Google/Apple sağlayıcı ayarları web sahibinin kabulüne bağlıdır.

- **Mobil durum:** Profiles ve `user_settings` adapter'ı ile Studio yayın, enrollment ve temel ders tamamlama RPC'leri bağlandı. Tam Studio editörü, bildirimler/kaydedilenler ve değerlendirme yaşam döngüsü için diğer ortak portlar açık.
- **Mobil senaryo:** Şema uygulandıktan sonra hosted RLS/Storage, Auth redirect allowlist ve rol tabanlı akışlar doğrulanacak.
- **Bağımlı ekran:** Tümü (auth, katalog, ders, quiz, profil, studio).
- **Beklenen I/O:** Web tarafı: `supabase link` + `db push` (4 migration) + `seed-catalog.sql` + `0001_normalize_brand_accent.sql`; Storage bucket'ları oluşur; Auth Dashboard'a `beunacademy://auth/callback`, `beunacademy://reset-password` + web callback'leri eklenir; `account-delete` deploy (`APP_ORIGIN` secret). Mobil tarafı: `contract_version` alanı veya MD5 snapshot ile fail-closed kontrol.
- **Auth/RLS/idempotency:** Operatör/yazılı onay zorunlu; mobilde service_role yok. Seed demo kullanıcıları hosted'a girmez.
- **Acceptance:** (1) `GET /rest/v1/categories` → 200 (404 değil). (2) `GET /storage/v1/bucket` → tam 3 bucket. (3) anon `v_course_catalog` 5 kurs döner. (4) `beunacademy://` redirect allowlist'te. (5) Sözleşme dosyaları commit edilmiş ve `contract_version` ilan edilmiş. (6) Mobil `NOT_DEPLOYED` yerine gerçek veri gösterir; kanıt hosted log/yanıtla.
- **Blokaj:** Onay yoksa S7 entegrasyon testleri **NOT RUN**; mock PASS sayılmaz.

## BE-G02 — Course final assessment
- **Mobil senaryo:** Kurs sonu sınavı: başlat → cevapla → gönder → doğrulanmış sonuç + geçmiş.
- **Bağımlı ekran:** `final/[courseId]`, `course/[id]/completed`, quiz-history detayı, admin final editörü.
- **Beklenen I/O:** `api_final_intro(p_course)`, `api_final_start(p_course, p_client_attempt)`, `api_final_save(p_attempt, p_question, p_response)`, `api_final_submit(p_attempt, p_answers)`, `api_final_result(p_attempt)`; tablolar `course_finals`, `final_questions`, `final_answer_options` (private), `final_attempts`, `final_receipts`. Sonuç: `{ attemptId, percent, passPercent, passed, outcomes[], review? }`.
- **Auth/RLS/idempotency:** Kayıtlı öğrenci; `answer_options` eşdeğeri `REVOKE ALL`; puanlama yalnız sunucuda; `UNIQUE (profile_id, client_attempt_id)` + completed attempt'te idempotent dönüş; admin CRUD ayrı RLS.
- **Acceptance:** Aynı `client_attempt_id` ile tekrar start → aynı attempt. Cevap anahtarı pre-submit yanıtta yok. Geçme kuralı **değerlendirme başına** (ortalama değil). Receipt immutable. Owner olmayan attempt → `ATTEMPT_NOT_FOUND`.

## BE-G03 — Completion policy
- **Mobil senaryo:** "Kursu tamamladım" durumu; final/proje/quiz eşikleri.
- **Bağımlı ekran:** `course/[id]` ilerleme, `course/[id]/completed`, admin politika editörü, My Learning kartı.
- **Beklenen I/O:** `courses`/yeni `completion_policy` üzerinde `requires_projects bool`, `min_quiz_percent int`, `requires_final bool`, `policy_version int`; `api_course_completion(p_course)` → `{ completed, requirements[], satisfied[], missing[] }`.
- **Auth/RLS/idempotency:** Kayıtlı öğrenci okur; yazma admin; hesaplama deterministik ve tekrar çağrılabilir (yan etkisiz).
- **Acceptance:** Practice hiçbir eşiği karşılamaz. Geçme yüzdesi ortalama değil, zorunlu değerlendirme başına. `policy_version` artırılmadan eski tamamlanmış kayıt geri alınmaz. Ders bazlı mevcut davranış bozulmaz.

## BE-G01 — Practice attempt (yanlışları tekrar çöz)
- **Mobil senaryo:** Quiz sonucu → "Yanlışları Tekrar Çöz" → değerlendirilmiş, geçmişe/resmi sonuca dokunmayan tekrar.
- **Bağımlı ekran:** `quiz/[id]/practice`, `quiz/[id]/result`, `quiz-history/[attemptId]`.
- **Beklenen I/O:** `api_practice_start(p_original_attempt)` / `api_practice_submit(p_attempt, p_answers)`; `practice_attempts`, `practice_answers`. Girdi yalnız `{ originalAttemptId }` — soru listesi istemciden alınmaz, sunucu orijinal receipt'ten türetir. Çıktı `{ attemptId, percent, outcomes[], reviewOnly: true }`.
- **Auth/RLS/idempotency:** Orijinal attempt sahibi; `profile_id = auth.uid()`; orijinal `quiz_receipts`, `lesson_progress`, `course_progress` **değişmez**; idempotent per `(profile_id, operation_id)`; rate limit (10/dk) uygulanır.
- **Acceptance:** Practice sonrası resmi `percent`/`passed` ve kurs ilerlemesi aynı kalır. Yabancı attempt → `ATTEMPT_NOT_FOUND`. Aynı operation_id ikinci kez → aynı sonuç, yeni satır yok.

## BE-G06 — Video konum kaydetme (resume write path)
- **Mobil senaryo:** Video dersinde konum kaydı; uygulama yeniden açıldığında kaldığı yerden devam.
- **Bağımlı ekran:** `lesson/[id]` (youtube bloğu), My Learning "devam et" kartı.
- **Beklenen I/O:** `api_lesson_position(p_lesson text, p_position_seconds int, p_revision int)` → `{ lessonId, positionSeconds, revision }`. Mevcut `lesson_progress.position_seconds` kolonu kullanılır; **bugün istemci yazamıyor** (`REVOKE INSERT, UPDATE` + RPC parametresi yok).
- **Auth/RLS/idempotency:** Kayıtlı öğrenci, kendi satırı; `position_seconds >= 0` CHECK; monotonic değil (geri sarma serbest), `revision` ile optimistic; 30 sn'de bir yazım için makul limit; `completed_at` ezilmez.
- **Acceptance:** Yazma sonrası `SELECT` ile aynı değer okunur. Yabancı profil yazamaz. Tamamlanmış dersin `completed_at` değişmez. Süre > `time` sınırı reddedilir (ör. `estimated_minutes*60*2`).

## BE-G11 — Rol modeli kararı (creator/moderator)
- **Mobil senaryo:** Studio erişimi `admin|creator|moderator` rollerine göre kapılı (`ProfileScreen`, `supabaseStudioRepository`).
- **Bağımlı ekran:** `(tabs)/profile`, `studio/index`, `studio/manage`, `studio/[courseId]`.
- **Beklenen I/O:** Karar: (a) hosted `profiles.role` genişletilir (`creator`, `moderator`) + `is_content_manager()` + Studio RLS/`GRANT` güncellenir, **veya** (b) mobil yalnız `admin` gösterir ve `creator/moderator` UI'ı kaldırılır. Sözleşme hangisiyse `RLS_MATRIX.md` + `PROVIDER_CONTRACT.md` güncellenir.
- **Auth/RLS/idempotency:** Rol yükseltme yine yalnız operatör; `REVOKE UPDATE (role)` korunur; `trg_profiles_role_guard` genişletilirse `ROLE_CHANGE_DENIED` aynen kalır.
- **Acceptance:** Seçilen model sözleşmede yazılı; mobil rol enum'u hosted CHECK ile birebir; Studio erişimi RLS ile (e-posta karşılaştırmasıyla değil) doğrulanır.

---

# P1 — Sözleşme tamamlama

## BE-G04 — Mini projects + adımlar + ilerleme
- **Mobil senaryo:** Proje listesi → detay → çalışma ekranı → checklist ilerlemesi.
- **Bağımlı ekran:** `projects/index`, `projects/[id]`, `course/[id]/projects`, My Learning girişi, admin proje editörü.
- **Beklenen I/O:** `mini_projects` (`goals`, `requirements_json`, `starter_json`, `solution_ref`, `hints_json`, `published`, `revision`), `project_steps` (position, title, body), `project_progress` (`profile_id`, `project_id`, `step_id`, `status`, `revision`). RPC: `api_project_my_progress(p_course)`, `api_project_toggle_step(p_step, p_done, p_expected_revision)`.
- **Auth/RLS/idempotency:** Yayınlanmış proje kayıtlı öğrenciye okunur; yazma admin; ilerleme yalnız sahibi, `(profile_id, step_id)` upsert idempotent, `revision` optimistic.
- **Acceptance:** Aynı adımı iki kez işaretlemek ikinci satır üretmez. Yabancı ilerleme okunamaz. Yayınlanmamış proje anon'a görünmez. Proje ilerlemesi completion policy'ye (BE-G03) girdi olur.

## BE-G05 — Learning paths
- **Mobil senaryo:** Öğrenim yolu listesi → detay (amaç, hedef kitle, ön koşul, kazanım, sonraki adım) → yola katılma → sıralı kurslar ve türetilmiş ilerleme.
- **Bağımlı ekran:** `learning-paths/index`, `learning-paths/[id]`, keşfet girişi, admin path editörü.
- **Beklenen I/O:** `learning_paths` (slug, title, purpose, audience, prerequisites_json, skills_json, next_steps_json, published), `learning_path_courses` (`path_id`, `course_id`, `position`), `learning_path_enrollments` (`profile_id`, `path_id`, `enrolled_at`). RPC: `join_learning_path_self(p_path)`, `api_path_progress(p_path)` → `{ percent, completedCourses, totalCourses }`.
- **Auth/RLS/idempotency:** Yayınlanmış yol herkese okunur; katılım sahibi + `ON CONFLICT DO NOTHING`; ilerleme `course_progress`'ten türetilir (kopyalanmaz).
- **Acceptance:** Katılım tekrarı duplicate üretmez. Kurs tamamlanınca path yüzdesi artar. Yayınlanmamış yol 404/boş.

## BE-G07 — Content reports (içerik hata raporu)
- **Mobil senaryo:** Derste "Bu içerikte hata var" → kategori + mesaj → gönderim onayı.
- **Bağımlı ekran:** `lesson/[id]` rapor sayfası, admin Studio raporlar sekmesi.
- **Beklenen I/O:** `content_reports` (`content_type`, `content_id`, `revision`, `category`, `message`, `status ('open','triaged','resolved','rejected')`, `resolution_note`, `created_by`, `resolved_by`, `created_at`, `resolved_at`) + audit. RPC: `api_report_content(p_type, p_id, p_category, p_message)` (10/saat limit), `api_resolve_report(p_id, p_status, p_note)` (admin).
- **Auth/RLS/idempotency:** Oluşturan kendi kaydını okur; liste/güncelleme admin; hız limiti `app_private.write_rate_events` ile (churn-proof); aynı `(profile, content, hour)` tekrarında zarif hata.
- **Acceptance:** 11. rapor 429 döner. Öğrenci başkasının raporunu göremez. Çözüm notu audit'e yazılır. Serbest metin uzunluk CHECK'i var.

## BE-G08 — Feedback / iletişim
- **Mobil senaryo:** Ayarlar → geri bildirim/iletişim formu.
- **Bağımlı ekran:** `settings/about`, `settings/legal` yanındaki geri bildirim girişi; admin görünümü.
- **Beklenen I/O:** `feedback` (`profile_id nullable`, `category`, `message`, `contact_email nullable`, `status`, `created_at`) + `api_submit_feedback(...)`; rate limit 5/saat.
- **Auth/RLS/idempotency:** Misafir gönderimi opsiyonel ama kişisel veri minimumu; yalnız admin okur; idempotent `operation_id`.
- **Acceptance:** Gönderim sonrası kullanıcı kendi kaydını listeleyemez (yalnız gönderim onayı). Admin listesi RLS ile. 429 limiti çalışır.

## BE-G10 — Preferences parity
- **Mobil senaryo:** `font_scale`, `reminder_time`, `reminders_enabled`, `notify_achievements/missions/weekly_summary`, `interests_json`, `level` ayarları.
- **Bağımlı ekran:** `settings/index`, `settings/language`, onboarding, bildirim tercihleri.
- **Beklenen I/O:** Karar: (a) `user_settings`'e additive kolonlar (`font_scale numeric`, `reminder_time time`, `reminders_enabled bool`), **veya** (b) bu alanlar yalnız cihazda (SecureStore) tutulur ve sözleşmede açıkça "cihaz-yerel" yazılır. Gamification bildirim bayrakları kapsam dışı → taşınmaz.
- **Auth/RLS/idempotency:** Sahip RLS; `revision` optimistic (`REVISION_CONFLICT`).
- **Acceptance:** Seçilen model sözleşmede yazılı; web↔mobil aynı hesapta aynı tema/dil/azaltılmış hareket değerleri. Cihaz-yerel seçildiyse hiçbir hosted kolon varsayılmaz.

## BE-G12 — Content block type registry
- **Mobil senaryo:** 272 bloklu mobil zengin manifest hosted'a seed edilirse web renderer'ı bilinmeyen tiplerde çökmemeli; iki yüzey aynı bloğu anlamlı göstermeli.
- **Bağımlı ekran:** `lesson/[id]` (mobil), web `LessonRenderer.tsx`.
- **Beklenen I/O:** Kanonik kayıt: `heading, paragraph, bullets, steps, callout, code, youtube, image, table, link, math, practice, flashcards` (web 13) + `term, knowledge_check, predict, warning, expandable, summary, references, comparison` (mobil 8). Her tip için `payload_json` şeması + bilinmeyen tip fallback kuralı.
- **Auth/RLS/idempotency:** `lesson_blocks.type` serbest `text` kalır (forward-compatible); seed değişimi revision/publish akışından geçer.
- **Acceptance:** Her iki renderer bilinmeyen tipte çökmez ve dürüst fallback gösterir. 21 tipin tamamı en az bir yüzeyde render edilir. Seed değişimi `api_publish_course` doğrulamasından geçer (her ders en az 1 blok).

## BE-G13 — Materyal dosyaları (kapsam daraltmalı)
- **Mobil senaryo:** Ders materyali (PDF/zip) bağlantısı veya indirme.
- **Bağımlı ekran:** `lesson/[id]` materyal listesi.
- **Beklenen I/O:** Karar gerekli: (a) yeni private bucket `lesson-materials` + `lesson_assets.kind='material'` + signed URL TTL sözleşmesi, **veya** (b) materyal yalnız dış `https` linki olarak `lesson_blocks.link`/`practice` içinde tutulur ve Storage'a dosya yüklenmez. Not: master §5.10 kurs indirme/offline paketi kapsam dışı — bu kart yalnız **online görüntüleme** içindir.
- **Auth/RLS/idempotency:** Private ise signed URL, public cache'e sızmaz; yükleme admin.
- **Acceptance:** Seçilen model sözleşmede yazılı; bucket private ise anon URL 403; TTL ve yenileme davranışı test edilmiş. İndirme/offline iddiası yok.

## BE-G15 — Bookmark item_type parity
- **Mobil senaryo:** Kurs **ve** ders kaydetme; `saved` sekmesinde iki tür birlikte.
- **Bağımlı ekran:** `(tabs)/saved`, ders ve kurs ekranlarındaki kaydet düğmesi.
- **Beklenen I/O:** Karar: (a) `course_bookmarks`'a `item_type ('course','lesson')` + `item_id` (kırıcı olmayan additive, `course_id` korunur), **veya** (b) mobil yalnız kurs kaydeder. Karar (a) ise `UNIQUE (profile_id, item_type, item_id)`.
- **Auth/RLS/idempotency:** Sahip RLS; 60/dk churn-proof limit; `ON CONFLICT DO NOTHING` idempotent.
- **Acceptance:** Aynı öğeyi iki kez kaydetmek duplicate üretmez. Limit aşımı 429. Silinen ders bookmark'ı yetim kalmaz (FK CASCADE/SET NULL kararı yazılı).

---

# P2 — Koşullu / düşük öncelik

## BE-G09 — Push device tokens (yalnız push açılırsa)
- **Mobil senaryo:** Bildirim izni + token kaydı; çıkışta temizlik.
- **Bağımlı ekran:** `notifications/index`, ayarlar bildirim bölümü, login/logout.
- **Beklenen I/O:** `user_devices` (`profile_id`, `platform ('ios','android')`, `token`, `app_version`, `last_seen_at`, `revoked_at`) + `api_register_device(token, platform)` / `api_unregister_device(token)`.
- **Auth/RLS/idempotency:** Sahip; `UNIQUE (token)`; logout'ta revoke; başka profile bağlanamaz.
- **Acceptance:** Gerçek sağlayıcı olmadan "push çalışıyor" denmez. Token başka hesaba taşınamaz. Logout sonrası revoke doğrulanır.

## BE-G16 — Bildirim toplu okundu
- **Mobil senaryo:** "Tümünü okundu işaretle".
- **Bağımlı ekran:** `notifications/index`.
- **Beklenen I/O:** `api_mark_all_notifications_read()` → `{ marked: n }` (veya istemci `notification_reads` upsert'i — sözleşmede hangisi geçerliyse yazılmalı).
- **Auth/RLS/idempotency:** Sahip; idempotent (ikinci çağrı `marked: 0`).
- **Acceptance:** `audience='all'` + kendi bildirimleri okundu olur; başkasının `notification_reads` satırı oluşmaz.

## BE-G17 — Idempotency replay RPC
- **Mobil senaryo:** Ağ hatasında kuyruğa alınan enrollment/tamamlama işleminin tekrar gönderimi (timeout ≠ kesin başarısız).
- **Bağımlı ekran:** Enrollment akışı, ders tamamlama, quiz submit (arka plan kuyruğu).
- **Beklenen I/O:** `operation_idempotency` tablosu mevcut ama **yazan RPC yok**. `enroll_course_self`/`complete_lesson_self` `operation_id` parametresi almıyor; `quiz_attempts.request_hash` istemciden yazılamıyor. İstenen: bu iki RPC'ye opsiyonel `p_operation_id text` eklenmesi veya `api_replay_operation(p_operation_id, p_kind, p_payload_hash)`.
- **Auth/RLS/idempotency:** Sahip; `(profile_id, operation_id)` PK; aynı hash → cache'lenmiş `result_json`, farklı hash → `409 OPERATION_CONFLICT`.
- **Acceptance:** Aynı operation_id iki kez → tek satır, aynı dönüş. Farklı payload aynı id ile → 409. Mevcut çağrı imzaları geriye dönük bozulmaz.

---

# Mobil tarafında çözülecek

| # | Konu | Kanıt |
|---|---|---|
| M1 | `src/data/supabase/database.types.ts` 36 tablo + 18 RPC ile legacy şemayı temsil ediyor; paylaşılan sözleşmeyle uyuşmuyor (`user_preferences`, `saved_items`, `learning_paths`, `user_devices`, `content_downloads`, `learning_events`, `xp_*`, `missions`, `streak_days`, `contact_messages`). | Intake §12 |
| M2 | 12 Supabase repository legacy RPC adlarına bağlı (`enroll_in_course`, `save_video_position`, `submit_quiz_verified`, `read_verified_receipt`, `set_bookmark_v2`, `mark_lesson_started`, `normalize_tr_answer`) — hosted zincirde hiçbiri yok. | `src/features/*/data/supabase*Repository.ts` |
| M3 | Sözleşmede olmayan ekran veri kaynakları: `calendar` (`learning_events`), `downloads` (`content_downloads`, `lesson-media` bucket). Kapsam kararı bekliyor (indirme master §5.10'da kapsam dışı). | `src/features/calendar`, `src/features/downloads` |
| M4 | `S2`'de doğrulanacak sözleşme boşlukları: `api_empty_answer`, `api_score_question` için açık `REVOKE` yok → PostgREST görünürlüğü contract testi ile kanıtlanmalı. | Intake §4.3 |
| M5 | Quiz tip alias normalizasyonu (`multi→multiple`, `truefalse→boolean`) yazma öncesi zorunlu. | `QUIZ_CONTRACT.md` §2 |

---

## Kabul ve kanıt kuralı

- Sözleşme ve yerel prova doğrulandı. Hosted kabulü Data API, Storage ve rol tabanlı akışlar doğrulanana kadar açık.
- Her mobil kabul testi gerçek yanıt gövdesi, hata kodu veya ekran kanıtıyla kapatılır; mock PASS sayılmaz.
- Secret, token, service_role anahtarı hiçbir dokümana, loga veya bundle'a yazılmaz.
- Sözleşme sürümü ilan edilene kadar mobil bilinmeyen alanda tahmin etmez: açık hata + `NOT_DEPLOYED`/`CONTRACT_UNAVAILABLE` gösterir.

---
## 2026-12-02 — V10.2 TASK 01 mobile progress

Mobil Admin Studio, ortak Supabase sözleşmesindeki desteğe göre genişletildi (`SupabaseStudioRepository implements StudioAdminRepository`):

- Gerçek Supabase: getCourse, updateCourse, addModule, addLesson, updateLesson (markdown bloğa yazar), setLessonPreview, addYoutube, addMaterial/deleteMaterial, getLessonEditor/saveLessonBlocks, listCategories/createCategory/updateCategory, listStudents (api_studio_students), announcements, audit_logs, course_revisions + api_restore_course, getAnalytics, getQuizQuestions (api_studio_quiz_detail), saveQuizQuestions (api_save_quiz_questions).
- Dürüst NOT_SUPPORTED (BACKEND_GAPS: MISSING): completion policy, mini projects, learning paths, content reports, course final.
- UI artık ortak `StudioAdminRepository` arayüzüyle çalışır; kurs/müfredat/quiz/blok/ders editörleri Supabase sağlayıcısında da kullanılabilir. Analitik/kategori kartları hosted doğrulama yapılana kadar yerel modda kalır.
- Yeni test: `__tests__/studio/supabase-studio-question-mapping.test.ts` (7 soru tipi payload/answer-key eşlemesi).
- Hosted doğrulama BE-G14 (dört migration) nedeniyle **BLOCKED**; bu metotlar canlı veriyle doğrulanmadı.

## Eksik Studio/öğrenci domainleri — mobil envanter (2026-12-02)

| Domain | Frontend ekranı | Repository metodu | Gerekli tablo / RPC | Bağımlılık |
|---|---|---|---|---|
| Final assessment | `app/final/[courseId]`, `course/[id]/completed` | `FinalAssessmentPort` (Supabase yok), Studio `saveFinal/getFinalEditor/listCourseFinals` | `course_finals`, `final_questions`, `final_answer_options` (private), `final_attempts`, `final_answers`; `api_final_intro/start/submit/result` — **0015** | Web onayı + migration |
| Mini projects | `course/[id]/projects`, `projects/*`, Studio Projeler sekmesi | `MiniProjectPort` (Supabase yok), Studio `listProjects/saveProject/setProjectPublished` | `mini_projects`, `mini_project_progress`; `api_project_progress` — **0015** | Web onayı + migration |
| Learning paths | `learning-paths/*`, Öğrenimim | `LearningPathPort` (Supabase yok), Studio `listPaths/savePath` | `learning_paths`, `learning_path_courses`; RLS — **0015** | Web onayı + migration |
| Content reports | ders içi rapor sheet, Studio Bildirimler | `ContentReportPort` (Supabase yok), Studio `listReports/updateReport` | `content_reports` + RLS — **0015** | Web onayı + migration |
| Completion policy | `course/[id]/completed`, MyLearning | `CompletionPolicyPort` (Supabase yok), Studio `updateCoursePolicy` | `courses.requires_projects/requires_final/min_quiz_percent`; `api_course_completion`, `api_sync_course_completion` — **0015** | Web onayı + migration |
| Quiz pre-start detail | `quiz/[id]` | `SupabaseAssessmentRepository.getQuiz` | `api_quiz_detail` — **0014** | Migration |
| Receipt replay | quiz sonucu yenileme | `SupabaseAssessmentRepository.readReceipt` | `api_quiz_receipt_by_client` — **0014** | Migration |

Uygulama sırası ve Dashboard adımları: [`MANUAL_MIGRATION_PACK.md`](./MANUAL_MIGRATION_PACK.md).
Uygulanana kadar mobil bu ekranlarda `BACKEND_NOT_SUPPORTED` / BLOCKED gösterir; sahte başarı yok.

## 2026-12-02 — V10.2 TASK 03/04 ilerlemesi (mobil)

- `SupabaseAssessmentExtrasRepository` eklendi: `api_practice_start/submit`, `api_final_intro/start/submit/result`, `api_course_completion` (0015). Practice XP/tamamlanma/not etkilemez; açıklamalar yalnız gönderim sonrası `review` içinde.
- `SupabaseStudioRepository` NOT_SUPPORTED stub'ları gerçek tablolara bağlandı: completion policy (`courses` kolonları), mini projeler + yayın, öğrenme yolları + kurs bağları, içerik raporları, final oluşturma/düzenleme/yayınlama (`course_finals`, `final_questions`, `final_answer_options`).
- 0015'e final tabloları için admin yazma RLS politikaları ve `final_answer_options` insert/update izni eklendi; paket yeniden üretildi.
- Legacy RPC fallback artık yalnız `__DEV__` / test/development ortamında; production Supabase'de sessiz fallback yok.
- Manuel SQL paketi: `artifacts/supabase-manual/` (01–06 sıralı, `00_ALL_IN_ONE.sql`, `PRECHECK.sql`, `VERIFY.sql`, `README.md`).
- Hosted doğrulama hâlâ **BLOCKED**; TASK 01/03/04 mobil implementasyonu PASS değil, PARTIAL.

## 2026-12-03 — V10.4 Supabase-only kapanışı

- Mobil artık SQLite/local authority içermez; tüm kalıcı okuma/yazma hosted Supabase üzerindedir.
- `database.types.ts` = MCP `generate_typescript_types` (42 tablo + `v_course_catalog` + RPC'ler).
- Kaldırılan legacy çağrılar: `enroll_in_course_v2`, `mark_lesson_started_v2`, `complete_lesson_v2`, `save_video_position_v2`, `record_study_minutes_v2`, `submit_quiz_verified`, `read_verified_receipt`, `answer_options_view`, `course_stats`, `saved_items`.
- Yerine: `enroll_course_self`, `complete_lesson_self`, `api_quiz_*`, `api_final_*`, `api_practice_*`, `api_project_progress`, `course_bookmarks`, `learning_notes`, `notification_reads`.
- **Açık boşluklar (web sahibi):**
  - `user_devices` tablosu hosted şemada yok → push token kaydı kapalı (pushEnabled=false).
  - Video konum kaydı için RPC yok (`lesson_progress` yalnız okunabilir) → oynatıcı konumu istemci oturumunda tutulur, kalıcı değildir.
  - Çalışma dakikası RPC'si yok; istatistik yazımı devre dışı.
  - Google/Apple OAuth ve leaked-password protection Dashboard ayarları kullanıcıda (`SUPABASE_SETUP_TR.md` §9).

## 2026-12-03 — V11.0 kapanış güncellemesi

- **Video konum: RESOLVED.** Migration 0017 `api_save_video_position(text, integer, integer)` eklendi; auth + enrollment + published kontrolü, sadece kendi satırı, monotonik revision; anon execute revoke, authenticated grant. Mobil repo RPC'yi kullanıyor.
- **Study duration: KAPSAM DIŞI.** Aktif ekran yok; kullanılmayan `recordStudyMinutes` sözleşmesi kaldırıldı. Sunucu RPC'si gerekmiyor.
- **Push / user_devices: BLOCKED.** Provider credential, Expo projectId ve `expo-notifications` paketi yok. `registerDeviceToken` push kapalıyken FORBIDDEN döner; tablo eklenmedi, sahte kayıt yok.
- **learning_notes: KEEP.** Mobil ders notları hosted `learning_notes` + RLS self üzerinde çalışıyor; web tablosu değiştirilmedi.
- **Quiz/final anahtar güvenliği: HARDENED.** `questions.payload_json` ve `final_questions.explanation` client kolon erişimleri kaldırıldı (0018); öğrenci final_questions SELECT policy'si kaldırıldı (0019). Final review yalnız `api_final_result` (ownership + completed attempt) ile.
