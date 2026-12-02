# S1 — Sözleşme Alımı (Contract Intake)

> **Ajan:** A1 Supabase & Backend Integration Engineer
> **Tarih:** 2026-12-01
> **Kaynak (salt okunur):** `C:\Users\yusuf\Desktop\BEUN Academy Web`
> **Bağlayıcı:** `docs/master/00_MASTER_DIREKTIF_V10.md` §5 (Supabase Only) ve §6/S1
> **S1 durumu:** Tamamlandı — sözleşme envanteri, snapshot, migration durumu, RLS/Storage/RPC özeti, veri ailesi eşlemesi ve gap listesi üretildi.
> Bu belge **mobil tarafın** referansıdır. Tablo/kolon/RPC adları yalnız burada yazılı olanlardan alınır; burada olmayan hiçbir ad tahmin edilmez.

---

## 0. Yöntem ve sınırlar

- Web deposuna **hiçbir yazma** yapılmadı. Yalnız `ls`, `Read`, `grep`, `git log/status/ls-tree`, `md5sum` kullanıldı.
- Hosted Supabase'e **bağlanılmadı**; migration push, canlı sorgu, veri yazma yapılmadı.
- Hosted gerçekliği hakkındaki tek kanıt web tarafının `MIGRATION_STATUS.md` içindeki salt-okunur HTTP gözlemidir; A1 bunu **bağımsız doğrulamadı** (yasak). Bu nedenle "hosted uygulandı" ifadesi hiçbir yerde kullanılmaz.
- Secret değeri yazılmadı; yalnız ortam değişkeni adları listelendi.
- Sözleşme beyanı ile gerçek SQL çapraz kontrol edildi (bkz. §4.3 "doğrulanan" / "beyan" ayrımı).

---

## 1. Erişim doğrulaması

| Kontrol | Sonuç |
|---|---|
| `ls` web kökü | Erişilebilir (`ACCEPTANCE.md`, `docs/`, `server/`, `src/`, `supabase/`, `tests/` vb.) |
| Web branch | `main` |
| Web HEAD | `fb7f4d68c2c7b0dcac06775f80684f36c680a53b` (`fb7f4d6`, 2026-11-30 13:36:17 +0300) |
| Çalışma ağacı | **Kirli** — sözleşme paketi ve tüm migration'lar takip edilmiyor (bkz. §2) |

---

## 2. Sözleşme envanteri — 16 / 16 VAR

`C:\Users\yusuf\Desktop\BEUN Academy Web\docs\shared-backend\`

| # | Dosya | Bayt | MD5 |
|---|---|---|---|
| 1 | `README.md` | 4072 | `7b7addb41e898949bb3a53a1de85fd3d` |
| 2 | `BACKEND_CONTRACT.md` | 7005 | `77701f3fdb96aa1d50aa3c8998b4bb29` |
| 3 | `SCHEMA.md` | 11260 | `03964f32b19b9caadd6270c4f63e93fb` |
| 4 | `RELATIONSHIPS.md` | 5291 | `9a75850098127026ef6b1feb2a313f6f` |
| 5 | `AUTH_CONTRACT.md` | 6997 | `9adc6c21a734837bf397e0a3c1fd0bdc` |
| 6 | `PROVIDER_CONTRACT.md` | 6152 | `62006e92b0200c5c62ba4580475d9886` |
| 7 | `RPC_CONTRACT.md` | 7364 | `92489d824671e8c5875ba4c5060616d7` |
| 8 | `RLS_MATRIX.md` | 5149 | `09b42f8cd490261d58ad4938660d4ad6` |
| 9 | `STORAGE_CONTRACT.md` | 3205 | `caa5e2808a540955ff089761721acbef` |
| 10 | `CONTENT_BLOCKS.md` | 3803 | `f404c2f144d480220445fdce39818a27` |
| 11 | `QUIZ_CONTRACT.md` | 5176 | `3622a8cc1e7b5ddabeae22b454a279d6` |
| 12 | `SYNC_CONTRACT.md` | 4207 | `beb0015b24bc974d1d2ed83f2be1af97` |
| 13 | `ID_MAPPING.md` | 3396 | `b3f52489190f05bdba0303f18f8d5f68` |
| 14 | `MIGRATION_STATUS.md` | 4228 | `e86ca5153c089d2d7a36dcb3b5840536` |
| 15 | `MOBILE_INTEGRATION.md` | 5696 | `f7d056f1a3ac1785fae754f4cce5ccbc` |
| 16 | `database.types.ts` | 7880 | `efecb761aded52ca692ba5369c81cdc1` |

**Eksik sözleşme dosyası: 0.** Önceki `BACKEND_GAPS.md` sürümündeki "web'de `docs/shared-backend/` yok" tespiti **geçersizdir**; paket mevcuttur ve gap listesi buna göre yeniden yazıldı.

---

## 3. Contract snapshot ve sürüm — KRİTİK BULGU

**Sözleşme paketi ve migration zinciri web deposunda commit edilmemiştir.**

```
$ git status --short -- docs/shared-backend supabase
?? docs/shared-backend/
?? supabase/functions/
?? supabase/migrations/202611300001_web_core.sql
?? supabase/migrations/202611300002_storage.sql
?? supabase/migrations/202612010001_web_api.sql
?? supabase/migrations/202612010002_web_hardening_and_parity.sql
?? supabase/seed/
$ git ls-tree -r --name-only HEAD -- docs/shared-backend
(boş)
```

Sonuçları:

1. **Commit hash sözleşmeyi pinlemez.** `fb7f4d6` bu 16 dosyayı ve 4 migration'ı içermez. Sürüm kimliği olarak commit hash kullanılamaz.
2. **Sürüm numarası yok.** Hiçbir sözleşme dosyasında `contract_version` alanı yok; README yalnız `PROVISIONAL / NOT YET APPLIED REMOTELY` der.
3. Bu nedenle sözleşme kimliği olarak **MD5 snapshot** (§2) kullanılacaktır. Mobil, S2'de çalışma zamanı sürüm kontrolünü bu MD5 setine veya web tarafının ekleyeceği açık bir `contract_version` alanına bağlamalıdır.
4. Web dosyaları değişirse (mtime: 2026-12-01 13:26–13:34) snapshot sessizce kayar. `MIGRATION_STATUS.md`'deki "kaynak = HEAD" iddiası **yanlıştır**; düzeltilmesi web sahibinden istenmelidir.

**Mobil kararı:** sözleşme sürümü açıkça ilan edilene kadar mobil, `docs/shared-backend/database.types.ts` MD5 `efecb761…` + §2 tablosunu referans alır ve uyuşmazlıkta tahmin etmek yerine **fail-closed** davranır.

---

## 4. Migration durumu (dosya var ≠ uygulanmış)

### 4.1 Zincir

| # | Dosya | Boyut | Yerel (web iddiası) | Hosted |
|---|---|---|---|---|
| 1 | `202611300001_web_core.sql` | 37.550 B | PASS (2× idempotent) | **UYGULANMADI** |
| 2 | `202611300002_storage.sql` | 1.108 B | PASS | **UYGULANMADI** |
| 3 | `202612010001_web_api.sql` | 39.097 B | PASS | **UYGULANMADI** |
| 4 | `202612010002_web_hardening_and_parity.sql` | 26.660 B | PASS | **UYGULANMADI** |

- Yerel PASS kanıtı web tarafının `vitest tests/db` (21 test) + `scripts/migration-rehearsal.mjs` (PGlite) çıktısıdır. **A1 bu testleri çalıştırmadı**; beyan olarak kaydedildi.
- Hosted kanıtı (web `MIGRATION_STATUS.md`, salt okunur): `/auth/v1/health` → 200 (GoTrue `v2.199.0`), `GET /rest/v1/{categories,courses,v_course_catalog,profiles,quizzes}` → **404 PGRST205**, `GET /storage/v1/bucket` → `[]`.
- Yorum: Auth canlı, `public` şeması boş, **0 bucket**. Yani bugün mobil için kullanılabilir hosted veri yüzeyi yoktur.
- Seed: `server/db/seed-catalog.sql` + `supabase/seed/0001_normalize_brand_accent.sql` (hosted'a uygulanmadı). Demo hesaplar (`server/db/seed.ts`) hosted'a asla uygulanmaz.
- Edge: `supabase/functions/account-delete/` kod olarak var, **deploy edilmedi**.
- Uyarı (web runbook): mobilin eski `0001–0013` migration'ları bu zincirle aynı projede **paralel çalıştırılmaz**.

### 4.2 Mobilin bugünkü tuzakları

- Hosted boş olduğu için mobil Supabase provider'ı bugün **hiçbir gerçek sorguya** cevap alamaz; "local fallback" yasak olduğundan doğru davranış açık `NOT_DEPLOYED` / `CONTRACT_UNAVAILABLE` hatasıdır.
- `supabase/.temp/` dizini web çalışma ağacında mevcut (link artefaktı); içerik okunmadı, hidden/environment değerleri dokümana alınmadı.

### 4.3 Beyan ↔ SQL çapraz kontrolü

Gerçek SQL'den sayılanlar (doğrulanmış):

- `CREATE TABLE public.*` → **30** (SCHEMA.md ile uyumlu).
- `CREATE OR REPLACE FUNCTION public.*` → **33**, `app_private.*` → **1** (toplam 34).
- `CREATE VIEW v_course_catalog` → 1.
- `storage.buckets` → **3** (`course-covers`, `lesson-images`, `avatars`), hepsi `public = true`, `file_size_limit = 2097152`, MIME `png/jpeg/webp`.
- `CREATE POLICY … ON storage.objects` → **5** (`beun_public_read_covers`, `beun_admin_write_covers`, `beun_avatars_owner_insert/update/delete`).

Doküman kayması (düzeltilmesi web sahibinden istenmeli, mobil için blokaj değil):

- `api_empty_answer(jsonb)` ve `api_score_question(text, integer, jsonb, jsonb)` migration'larda **açık `REVOKE` almıyor**; yalnız `search_path` pinleniyor. `RPC_CONTRACT.md` §4 "asla `/rpc`'den çağrılamaz" listesine dahil değiller. PostgreSQL varsayılanı `EXECUTE → PUBLIC` olduğundan bu iki fonksiyonun PostgREST yüzeyi **S2 contract testinde doğrulanmalıdır** (iddia değil, kontrol maddesi).
- `RPC_CONTRACT.md` trigger fonksiyonu sayısı 7'dir; SQL'de `api_limit_*` 4 + `touch_updated_at` + `courses_sync_search_vector` + `prevent_profile_role_escalation` = 7. Uyumlu.
- `docs/SUPABASE_MIGRATION.md`/`PRODUCTION_SUPABASE_MIGRATION.md` gibi web dokümanları çalışma ağacında değiştirilmiş (`M`) durumda; snapshot stabil değil.

---

## 5. Auth, callback ve redirect

- **Motor:** Supabase GoTrue `v2.199.0`; `flowType: 'pkce'`, `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false` (mobil).
- **Tek kimlik:** `auth.users.id` (UUID) → `profiles.id`. Web↔mobil aynı hesap.
- **Signup trigger:** `on_auth_user_created` → `handle_new_user()`; `profiles` + `user_settings` varsayılan satırları; rol daima `'user'`; ilk admin ataması operatör tarafından Dashboard/SQL ile.
- **Mobil callback:** `beunacademy://auth/callback` (signup/OAuth), `beunacademy://reset-password` (recovery).
- **Callback parametreleri:** `code` → `exchangeCodeForSession(code)`; `token_hash` + `type` (`signup|invite|magiclink|recovery|email_change|email`) → `verifyOtp({ token_hash, type })`; `error` / `error_description` → `TOKEN_INVALID` / `AUTH_CALLBACK_ERROR`.
- **Desktop/web callback'leri:** `https://<web-origin>/auth/callback`, `/reset-password`.
- **Redirect allowlist durumu:** **YAPILANDIRILMAMIŞ** — Dashboard adımı operatör runbook'unda bekliyor (MIGRATION_STATUS §4/5). Bu yapılandırma olmadan mobil e‑posta onay/recovery linkleri çalışmaz.
- **CAPTCHA/Turnstile:** koşullu ("hosted Auth'ta açıksa"). Mobil için token edinimi WebView challenge ile; **hosted'da açık mı: UNKNOWN — contract missing**. Secret mobilde yok.
- **Hesap silme:** `POST /functions/v1/account-delete`, gövde `{ password, confirmation: "HESABIMI SİL", captchaToken? }`; sunucu `admin.auth.admin.deleteUser` + `audit_logs` yazar; `APP_ORIGIN` allowlist'i tarayıcı için zorunlu, `Origin` başlığı olmayan native istekler geçer. **Deploy edilmedi → BLOCKED.**
- **Şifre değiştirme:** mevcut parola ile yeniden kimlik doğrulama → `updateUser({ password })` → `signOut({ scope: 'global' })`.
- **Hata eşlemesi:** `EMAIL_NOT_VERIFIED`(403), `INVALID_CREDENTIALS`(401), `EMAIL_IN_USE`(409), `RATE_LIMITED`(429), `CAPTCHA_FAILED`(400), `TOKEN_INVALID`(400), `SAME_PASSWORD`/`WEAK_PASSWORD`(422), `AUTH_REQUIRED`(401).

---

## 6. RLS ve yetki özeti

- **30/30 `public` tablosunda RLS açık.** `app_private` şeması `PUBLIC, anon, authenticated`'dan tamamen `REVOKE`.
- **Sunucu otoriteli (istemci yalnız `SELECT`) 5 tablo:** `enrollments`, `lesson_progress`, `course_progress`, `quiz_attempts`, `quiz_answers`. Mutasyon yalnız `SECURITY DEFINER` RPC.
- Ek sunucu-yazılı: `quiz_receipts`, `learning_activity`, `operation_idempotency`, `publication_receipts`, `audit_logs`, `course_revisions`.
- **Cevap anahtarı:** `answer_options` → `REVOKE ALL FROM PUBLIC, anon, authenticated`; `questions.explanation` sütun düzeyinde gizli. Studio tek okuma yolu `api_studio_quiz_detail`; öğrenci tek okuma yolu submit sonrası `api_quiz_result`.
- **Rol yükseltme koruması:** `REVOKE UPDATE (role)` + `trg_profiles_role_guard` (`ROLE_CHANGE_DENIED`) + `p_profiles_update`.
- **Katalog okuma:** yayınlanmamış kurs/quiz `anon` ve öğrenciye görünmez; `lesson_blocks`/`lesson_assets` için `preview = true` **veya** enrollment gerekir.
- **View güvenliği:** `v_course_catalog` `security_invoker = true`; `enrollments_count` guest-safe `course_enrollment_count()` ile; yayınlanmamış kurs için `0`.
- **Yazma hız limitleri** (`app_private.write_rate_events`, churn-proof, admin bypass):

| Tablo | Bucket | Limit | Pencere |
|---|---|---|---|
| `quiz_attempts` INSERT | `quiz_attempts` | 10 | 1 dk |
| `course_bookmarks` INSERT | `bookmarks` | 60 | 1 dk |
| `search_history` INSERT | `search_history` | 60 | 1 dk |
| `learning_notes` INSERT/UPDATE | `learning_notes` | 30 | 1 dk |

- **Admin yüzeyi:** çoğu katalog tablosunda doğrudan PostgREST + admin RLS; RPC'ler `api_publish_course`, `api_restore_course`, `api_save_quiz_questions`, `api_studio_summary/students/analytics/quiz_detail`.
- **Audit:** `audit_logs` yalnız admin `SELECT`; yazım RPC/Edge içinden.

---

## 7. Storage sözleşmesi

| Bucket | Public read | Limit | MIME | SVG |
|---|---|---|---|---|
| `course-covers` | evet | 2 MB | png/jpeg/webp | hayır |
| `lesson-images` | evet | 2 MB | png/jpeg/webp | hayır |
| `avatars` | evet | 2 MB | png/jpeg/webp | hayır |

- **Path kuralları:** `course-covers/<course_id>/cover.webp`, `lesson-images/uploads/<uuid>.<ext>`, `avatars/<auth.uid()>/<dosya>.<ext>`.
- **Politikalar:** herkese okuma; yazma admin (`is_admin()`); `avatars` için `<auth.uid()>` klasöründe sahip INSERT/UPDATE/DELETE.
- **İstemci doğrulaması:** 2 MB sınırı, magic-byte (PNG/JPEG/WebP) ile beyan edilen MIME eşleşmesi, SVG reddi (`INVALID_IMAGE`), `profiles.avatar_url` CHECK (≤500, `https?://` veya tek `/`).
- **Private içerik:** sözleşmede private bucket yok; tüm bucket'lar public read. "Signed URL" maddesi master §5.5'te var ama hosted sözleşmede private medya yok → materyal dosyaları için **UNKNOWN — contract missing**.
- **Video:** YouTube kopyalanmaz; `lesson_blocks.type = 'youtube'` `{ videoId, title? }` + `youtube-nocookie` embed.
- **Materyal/dosya bucket'ı yok** (PDF, zip vb.). `lesson_assets` tablosu var, bucket yok.

---

## 8. Revision / publish / rollback semantiği

- `courses.published` (boolean) + `published_at` + `content_version`; içerik sürümleri `lessons.blocks_version`, `quizzes.quiz_version`.
- **Yayınlama:** `api_publish_course(p_course)` → ön doğrulama (başlık ≥ 3, açıklama ≥ 20, ≥ 1 modül, her modülde ders, her derste blok, `quiz_pass` dersi için boş olmayan quiz) → `course_revisions` snapshot (`status='published'`) + `publication_receipts` + `audit_logs` + broadcast notification. Hata: `PUBLISH_VALIDATION` (422).
- **Geri alma:** `api_restore_course(p_course, p_revision)` → snapshot'tan kurs/modül/ders/blok geri yüklenir, yeni `'restored'` revision + audit.
- **Revision durumları:** `draft | published | restored`.
- **Bilinen tuzak:** `course_revisions` ↔ `publication_receipts` arasında **FK yok**; PostgREST embedded join `PGRST200` verir. Ayrı sorgulanıp `revision` üzerinden birleştirilir.
- **Quiz düzenleme kilidi:** attempt varsa `api_save_quiz_questions` → `QUIZ_HAS_ATTEMPTS` (409).
- **Idempotency:** `enroll_course_self` `ON CONFLICT DO NOTHING`; `complete_lesson_self` `ON CONFLICT DO UPDATE` (`completed_at` korunur); `api_quiz_submit` tamamlanmış attempt'te `api_quiz_result` döner; `api_quiz_start(p_client_attempt)` `UNIQUE (profile_id, client_attempt_id)`.
- **Concurrency:** `revision` kolonları (`profiles`, `user_settings`, `learning_notes`, `enrollments`, `lesson_progress`) → stale revision `REVISION_CONFLICT` (409).
- **Mobil uyum kolonları (additive):** `enrollments.operation_id`, `lesson_progress.position_seconds`, `learning_notes.deleted_at`, `quiz_attempts.request_hash`.

---

## 9. RPC kataloğu (ad + parametre + dönüş)

### 9.1 Öğrenci — öğrenme

| RPC | Parametreler | Dönüş | Hatalar |
|---|---|---|---|
| `enroll_course_self` | `p_course text` | `{courseId, enrolled}` | `AUTH_REQUIRED`, `COURSE_NOT_AVAILABLE` |
| `complete_lesson_self` | `p_lesson text` | `{lessonId, courseId, percent, completedLessons, totalLessons, courseCompleted}` | `AUTH_REQUIRED`, `LESSON_NOT_FOUND`, `ACCESS_DENIED`, `QUIZ_REQUIRED` |

### 9.2 Öğrenci — quiz

| RPC | Parametreler | Dönüş |
|---|---|---|
| `api_quiz_intro` | `p_quiz text` | `QuizIntroDto` (+`lastAttempt`) |
| `api_quiz_start` | `p_quiz text, p_client_attempt text DEFAULT NULL` | `AttemptDto` (cevap anahtarı içermez) |
| `api_quiz_save` | `p_attempt uuid, p_question text, p_response jsonb` | `void` |
| `api_quiz_submit` | `p_attempt uuid, p_answers jsonb DEFAULT NULL` | `QuizResultDto` (+`review`) |
| `api_quiz_result` | `p_attempt uuid` | `QuizResultDto` |
| `api_quiz_state` | `p_attempt uuid` | `{status, result\|attempt}` |

Quiz hataları: `QUIZ_NOT_FOUND`, `QUIZ_NOT_AVAILABLE`, `ENROLLMENT_REQUIRED`, `QUIZ_EMPTY`, `RATE_LIMITED`, `ATTEMPT_NOT_FOUND`, `ATTEMPT_COMPLETED`, `TIME_EXPIRED`, `QUESTION_MISMATCH`, `ATTEMPT_INCOMPLETE`.

### 9.3 Studio (admin)

| RPC | Parametreler | Dönüş |
|---|---|---|
| `api_studio_summary` | — | `StudioSummaryDto` |
| `api_studio_students` | — | dizi (email, enrollment, tamamlanan ders, son aktivite) |
| `api_studio_analytics` | — | `{perCourse, activity[14g], quizzes{attempts,avgPercent,passRate}}` |
| `api_studio_quiz_detail` | `p_quiz_id text` | `StudioQuizEditDto` (explanation + answer_options) |
| `api_save_quiz_questions` | `p_quiz text, p_questions jsonb` | `{ok:true}` |
| `api_publish_course` | `p_course text` | `{revision, publishedAt}` |
| `api_restore_course` | `p_course text, p_revision int` | `{revision}` |

### 9.4 Guest-safe yardımcılar

- `course_enrollment_count(p_course_id text) → integer`
- `tr_normalize_text(text) → text`, `tr_sort_key(text) → text`

### 9.5 Mobilin ASLA çağırmayacağı (revoked)

`recompute_course_progress(uuid, text)`, `enroll_course(uuid, text)`, `complete_lesson(uuid, text)`, `api_quiz_attempt_json(uuid)`, `handle_new_user()`, `app_private.enforce_write_rate_limit(uuid, text, integer, interval)`, 7 trigger fonksiyonu.

**Not:** mobil legacy tip dosyasındaki `enroll_in_course`, `mark_lesson_started`, `save_video_position`, `submit_quiz_verified`, `read_verified_receipt`, `set_bookmark_v2`, `normalize_tr_answer`, `current_streak`, `longest_streak`, `is_content_manager`, `is_course_published`, `get_course_text_download_manifest` RPC'lerinin **hiçbiri** bu zincirde yoktur (bkz. §12).

---

## 10. Şema envanteri — 30 `public` tablo + 1 view + 1 private tablo

`app_meta`, `profiles`, `user_settings`, `categories`, `courses`, `course_modules`, `lessons`, `lesson_blocks`, `lesson_assets`, `quizzes`, `questions`, `answer_options`, `enrollments`, `lesson_progress`, `course_progress`, `quiz_attempts`, `quiz_answers`, `quiz_receipts`, `course_bookmarks`, `learning_notes`, `notifications`, `notification_reads`, `search_history`, `learning_activity`, `course_revisions`, `publication_receipts`, `announcements`, `audit_logs`, `media_assets`, `operation_idempotency` + view `v_course_catalog` + `app_private.write_rate_events`.

**Bu listede OLMAYAN ve hiçbir ekranda varsayılmayacak aileler:**
`practice_attempts`, `course_finals`/`final_*`, `mini_projects`/`project_steps`/`project_progress`, `learning_paths`/`learning_path_courses`, `content_reports`, `feedback`/`contact_messages`, `user_devices`/push token, `learning_events`, `content_downloads`, `saved_items`, `user_preferences`, `xp_*`, `missions`, `achievements`, `streak_days`, `videos`.

---

## 11. Mobil veri ailesi ↔ hosted şema eşlemesi

Durum kodları: **SUPPORTED** = sözleşme + tablo + RPC/RLS tam · **PARTIAL** = var ama mobil ihtiyacın bir kısmı karşılanmıyor · **MISSING** = hosted'da yok · **PROVISIONAL** = artefakt var, uygulanmamış · **NOT DEPLOYED** = hosted'da mevcut değil · **BLOCKED** = dış onay/operatör gerekiyor · **UNKNOWN** = sözleşme yok.
**Tüm satırlar için deployment durumu: NOT DEPLOYED** (hosted `public` şeması boş, 0 bucket).

| Aile | Hosted karşılığı | Durum | Kanıt / eksik |
|---|---|---|---|
| profiles, users | `profiles`, `auth.users`, `on_auth_user_created` | SUPPORTED | `avatar_url` CHECK, `onboarding_completed`, `revision` |
| roller / yetkilendirme | `profiles.role CHECK ('user','admin')`, `is_admin()` | PARTIAL | Mobil `'creator'`,`'moderator'`,`is_content_manager()` bekliyor — hosted'da yok |
| categories | `categories` | SUPPORTED | `slug`, `accent (#0032A0/#E30613)`, `position`, admin CRUD |
| courses + revision/publish | `courses`, `course_revisions`, `publication_receipts`, `v_course_catalog` | SUPPORTED | `api_publish_course` / `api_restore_course`; FK'sız join uyarısı |
| modules / lessons | `course_modules`, `lessons` | SUPPORTED | `completion_rule ('view','quiz_pass')`, `preview`, `position` |
| content_blocks | `lesson_blocks` (`type text` serbest) | PARTIAL | Web 13 tip render eder; mobil 272 blok manifestinde `term`, `knowledge_check`, `predict`, `warning`, `expandable`, `summary`, `references`, `comparison` var — web renderer'ı yok |
| videos | `lesson_blocks.type='youtube'` + `lesson_assets` | PARTIAL | Ayrı video tablosu yok; resume yazma yolu yok (§12) |
| materials | `lesson_assets` (admin CRUD / kayıtlıya okuma) | PARTIAL | Dosya bucket'ı yok, learner indirme manifesti yok |
| learning_paths / path_courses | — | MISSING | Tablo/RPC yok; ekranlar: `learning-paths/index`, `learning-paths/[id]` |
| enrollments | `enrollments`, `enroll_course_self` | SUPPORTED | `UNIQUE (profile_id, course_id)`, `operation_id` yazılamıyor |
| lesson_progress (tamamlama) | `lesson_progress`, `complete_lesson_self` | SUPPORTED | `status`, `progress_percent`, `completed_at` korunur |
| video konum / resume | `lesson_progress.position_seconds` | PARTIAL | Kolon var; **istemci yazma yolu yok** (tablo SELECT-only, RPC parametresi yok) |
| course_progress / istatistik | `course_progress`, `recompute_course_progress` | SUPPORTED | Sunucu yeniden hesaplar; `last_lesson_id` |
| quizzes / questions / options | `quizzes`, `questions`, `answer_options` | SUPPORTED | 7 tip; legacy alias `multi→multiple`, `truefalse→boolean` normalize edilmeli |
| attempts / answers / results | `quiz_attempts`, `quiz_answers`, `quiz_receipts` | SUPPORTED | `api_quiz_*`, receipt immutable, limit 10/dk |
| practice_attempts | — | MISSING | `quiz/[id]/practice` ekranı; alt küme puanlama RPC yok |
| final_assessments | — | MISSING | `final/[courseId]`, `course/[id]/completed` |
| completion policy | — | MISSING | `requires_projects`, `min_quiz_percent`, `requires_final` yok; web tamamlama ders bazlı |
| mini_projects / steps / progress | — | MISSING | `projects/*`, `course/[id]/projects` |
| bookmarks | `course_bookmarks` (yalnız kurs) | PARTIAL | Mobil `saved_items` `course|lesson` ayrımı istiyor; ders bookmark'ı yok |
| notifications / announcements | `notifications`, `notification_reads`, `announcements` | SUPPORTED | `audience ('all','user')`, `href` CHECK, broadcast on publish |
| preferences | `user_settings` | PARTIAL | `font_scale`, `reminder_time`, `reminders_enabled`, `notify_achievements/missions/weekly_summary` hosted'ta yok; `user_preferences` ↔ `user_settings` eşlemesi |
| content_reports | — | MISSING | Ders raporlama + admin triage yok |
| feedback / contact | — | MISSING | `contact_messages` hosted'ta yok |
| audit_logs | `audit_logs` | SUPPORTED | Yalnız admin `SELECT`; sunucu yazar |
| admin studio | doğrudan PostgREST + 7 RPC | PARTIAL | final/proje/path/rapor admin RPC'si yok; quiz edit `QUIZ_HAS_ATTEMPTS` kilitli |
| push / device tokens | — | MISSING | `user_devices` yok, kayıt RPC yok |
| search / geçmiş | `v_course_catalog`, `search_vector`, `search_history` | SUPPORTED | `tr_normalize_text`, 60/dk limit |
| calendar | `learning_activity` (kind/occurred_at) | MISSING | Mobil `learning_events` okuyor; hosted'da karşılığı yok |
| notes (mobil) | `learning_notes` (web'de var) | OUT OF SCOPE | Master §5.9: mobilde Notes UI/provider açılmaz |
| hesap silme | `account-delete` Edge | BLOCKED | Kod var, deploy yok; `APP_ORIGIN` secret + onay gerekir |

**Sayım:** SUPPORTED **12** · PARTIAL **8** · MISSING **9** · BLOCKED **1** · OUT OF SCOPE **1** (toplam 31 satır).

---

## 12. Mobil legacy sözleşme sapması — en yüksek riskli teknik bulgu

Mobil depo kendi üretilmiş tip dosyasını taşıyor: `src/data/supabase/database.types.ts` (36 tablo + 18 RPC). Bu dosya **paylaşılan sözleşme değildir** ve hosted zincirle uyuşmaz:

| Konu | Mobil legacy | Paylaşılan sözleşme |
|---|---|---|
| Rol | `'user'|'creator'|'moderator'|'admin'` (`src/contracts/models.ts`) | `'user'|'admin'` |
| Ayar tablosu | `user_preferences` (`tz`, `font_scale`, `reminder_time`, `level`, `interests_json`) | `user_settings` (`timezone`, `reduce_motion`, `high_contrast`, `profile_visibility`) |
| Bookmark | `saved_items` (`item_type course|lesson`, `revision`) | `course_bookmarks` (kurs) |
| Video ilerleme | `save_video_position_v2(p_lesson_id, p_position_seconds, p_revision, …)` | **yok** |
| Quiz gönderim | `submit_quiz_verified(p_quiz_id, p_quiz_version, p_client_attempt_id, p_request_hash, p_answers)` | `api_quiz_submit(p_attempt, p_answers)` |
| Enrollment | `enroll_in_course(p_course_id, p_operation_id)` / `enroll_in_course_v2` | `enroll_course_self(p_course)` |
| Ders başlatma | `mark_lesson_started_v2` | **yok** |
| Path'ler | `learning_paths`, `learning_path_courses` | **yok** |
| Gamification | `xp_transactions`, `user_levels`, `missions`, `mission_progress`, `achievements`, `user_achievements`, `streak_days`, `current_streak()`, `longest_streak()` | kapsam dışı (master §5.10) |
| Cihaz/indirme | `user_devices`, `content_downloads`, `get_course_text_download_manifest()` | **yok** (indirme kapsam dışı) |
| Etkinlik | `learning_events` | `learning_activity` |
| Mesaj | `contact_messages` | **yok** |

Buna bağlı olarak mobilde **12 Supabase repository** (`assessment`, `auth`, `bookmarks`, `calendar`, `courses`, `downloads`, `gamification`, `learning`, `notifications`, `personal`, `profile`, `studio`) legacy API'ye karşı yazılmıştır. S2/S3'te bunların tamamı ya paylaşılan sözleşmeye yeniden bağlanacak ya da kapsam dışı olduğu için kaldırılacaktır. **Bu intake'in sonucu: mevcut repository'lerin hosted'a "zaten bağlı" olduğu iddia edilemez.**

---

## 13. Bilinmeyenler (tahmin yok)

| Konu | Durum |
|---|---|
| Hosted şema gerçekten push edildi mi | **UNKNOWN — hosted boş olduğu beyan edildi, A1 doğrulamadı (yasak)** |
| Hosted'da Turnstile/CAPTCHA açık mı, site key hangisi | **UNKNOWN — contract missing** |
| OTP/token uzunluğu ve e-posta şablonları | **UNKNOWN — contract missing** (GoTrue yapılandırması) |
| SMTP/redirect allowlist canlı mı | **UNKNOWN — dashboard adımı bekliyor** |
| Private içerik / signed URL semantiği | **UNKNOWN — contract missing** (tüm bucket'lar public) |
| Materyal (PDF/zip) yükleme yolu | **UNKNOWN — contract missing** |
| `course-covers` gerçek nesneleri yüklendi mi | **UNKNOWN** (bucket listesi boş) |
| `api_empty_answer` / `api_score_question` PostgREST görünürlüğü | **DOĞRULANMADI** — açık `REVOKE` yok, S2 contract testi gerekir |
| Mobil↔web aynı hesap testi | **NOT RUN** — hosted gerekiyor |
| `v_course_catalog` hosted performansı / index planı | **UNKNOWN** |

---

## 14. Antigravity'ye devredilecek gap listesi

Ayrıntılı capability kartları (ID, senaryo, ekran, I/O, auth/RLS/idempotency, acceptance) → [`BACKEND_GAPS.md`](./BACKEND_GAPS.md). Özet sıra:

**P0 (blokaj):** `BE-G14` deployment gate · `BE-G02` final · `BE-G03` completion policy · `BE-G01` practice · `BE-G06` video resume write · `BE-G11` rol modeli.
**P1:** `BE-G04` mini projeler · `BE-G05` learning paths · `BE-G07` content reports · `BE-G08` feedback · `BE-G10` preferences parity · `BE-G12` block registry · `BE-G15` bookmark item_type.
**P2:** `BE-G09` push token · `BE-G13` materyal dosyaları · `BE-G16` bildirim toplu okundu · `BE-G17` idempotency replay RPC.

---

## 15. S1 çıkış kontrolü

- [x] 16/16 sözleşme dosyası envanterlendi, MD5 snapshot alındı
- [x] Commit hash ile pinlenemeyeceği kanıtlandı (untracked)
- [x] Migration: dosya var / hosted uygulanmadı ayrımı yazıldı
- [x] Auth callback + redirect + Edge + Turnstile durumu yazıldı
- [x] RLS matrisi, hız limitleri, storage bucket/path, revision semantiği yazıldı
- [x] 30 tablo + 1 view + 1 private tablo SQL'den sayıldı
- [x] 31 satırlık veri ailesi eşlemesi: 12 SUPPORTED / 8 PARTIAL / 9 MISSING / 1 BLOCKED
- [x] Bilinmeyenler "UNKNOWN — contract missing" olarak listelendi
- [x] Antigravity gap batch'i yazıldı
- [x] Web deposuna yazma yok · hosted bağlantısı yok · secret yok
- [ ] **Açık engel:** hosted `db push` + seed + redirect allowlist + Edge deploy operatör onayı bekliyor (BE-G14) → S2 sonrası gerçek entegrasyon testleri NOT RUN.
