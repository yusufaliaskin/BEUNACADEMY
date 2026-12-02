> **TARİHSEL — V10.1 ALTI FAZ (2026-12-02):** Bu belge yürürlükten kaldırılmıştır. Bağlayıcı direktif `BEUN_Academy_Qoder_DeepSeek_6_Faz_MASTER (1).md` (V10.1→V11.0). Yalnız tarihsel ürün/iş envanteri olarak okunur; yeni master üretilmez.

> **YÜRÜRLÜKTEN KALDIRILDI (V10, 2026-12-01):** SQLite otoritesi nihai mimariden kaldırılmıştır. Bağlayıcı mimari: `00_MASTER_DIREKTIF_V10.md` §5–§6 (Supabase Only + S0–S8 çıkış planı). Bu belge yalnız tarihsel veri envanteri için okunur.

# BEÜN ACADEMY — SQLite otoritesi ve gelecekte Supabase

## DB-01 — Şimdiki kapsam
Canlı Supabase bağlantısı, CLI/Docker/WSL2 kurulumu ve uzak schema işlemleri yok. Mevcut Expo SQLite ve cache migration v1–v4, PGlite PostgreSQL regresyonu, eski .beun okuyucular, Supabase adapter ve migration 0001–0012 (güncelini doğrula) korunur. Yerel gerçek SQLite otoritesi eklenir. Tek composition root; açık local/remote profil, fail closed; başarısız adaptörden sessizce başka DB'ye geçme. UI doğrudan DB açmaz.

## DB-02 — Otorite ve veri modeli
- `beun_academy_local.db` önerilen ad: hesap/verifier/rol/oturum, tam katalog, draft/snapshot/publish, quiz keys/attempt/receipt/XP, kişisel kayıtlar, operation ledger ve audit. İlişkili atomik yazımlar aynı authority dosyasında. Gerçek isimleri mevcut kaynakla eşle.
- `beun_public.db`: yalnız yayımlanmış metadata projection (course/category/module/lesson header/cover). Commit sonrası revizyonla yeniden üretilebilir. Quiz anahtarı, video ID, private materyal veya gövde yok.
- `beun_user_<id>.db`: mevcut account cache, outbox, package index; kalıcı otoriteyi tekrar oluşturma. Cache temizleme otoriteyi silmez.

| Varlık | Alanlar / ilişki / constraint (kavramsal) |
|---|---|
| account, profile, role, session | UUID, normalized email UNIQUE, verifier/salt/version, display name, role allowlist, session expiry/generation |
| category, course, module, lesson | stable id/slug, FK, order, state, revision, title/summary/cover/locale/level |
| lesson_block, source, asset | lesson FK, block type/safe payload/order, YouTube ID/version/verification, local path/mime/size/hash/rights |
| quiz, question, option, private_answer | quiz version, course/lesson FK, seven typed payloads, answer/rule protected by repo; student DTO excludes key |
| enrollment, progress, checkpoint | unique user-course/user-lesson, completion source, last lesson, permitted personal position+source revision |
| attempt, answer, receipt, xp_ledger, achievement | stable attempt ID, canonical payload hash, version, local receipt, unique reward identity, immutable history |
| note, bookmark, calendar, notification, preference | user FK, revision, desired state, tombstone, UTC/timezone, safe route |
| draft, published_snapshot, active_pointer, audit | expected revision, immutable version, publish operation ID, actor/time, prior version reference |
| operations, downloads, package, outbox | owner, operation ID, payload hash, state/receipt, package scope/version/hash, retry and conflict |

FK enforcement per connection, unique constraints/indexes by real query plans, parameterized SQL, validation at boundary, safe integer/dates, explicit NULL semantics, check constraints, no user input concatenation. Migration transaction + ledger with version/checksum; additive/backward compatible; no drop/reset user data. Separate authority schema version from cache. Unknown newer DB fail safe. Concurrency tests and transaction rollback, lost response replay, same key/different payload reject, separate business reward uniqueness. Quiz and publish commit snapshot/receipt/audit/XP atomically; local labels distinct from remote. Cache event after successful commit; failed projection rebuild on next read. Race tests for two sessions and simultaneous publish/quiz. Local event is not Supabase Realtime.

## DB-03 — Seed, backup, migration
Use actual five manifests, stable IDs; validate 5/15/30/15/60+ and 7 types. Repeat seed idempotent; do not overwrite admin revisions. Dev credentials generated or user-provided securely, not committed or exported. Snapshot using safe SQLite backup/checkpoint supported by actual engine; never copy only live WAL-backed main file without consistency. Restore isolated DB, migration fixture, integrity_check/foreign_key_check, count+ownership+sample query, corrupt snapshot error. Preserve current data and dirty source. Versioned content export excludes local password verifiers/session/secret/test answers unless explicit protected backup and purpose. Do not import local roles, credentials, XP as production-authoritative; stable content ID mapping and verified migration later.

## DB-04 — Platform feasibility (first technical spike)
Native uses existing expo-sqlite driver; verify actual lockfile, API, async transactions and lifecycle. Web driver currently reported as throwing; choose after real test. First try compatible Expo SQLite web WASM/OPFS with required server headers and storage persistence. Verify actual reload, browser restart, multi-tab locking, quota, guest/account switch, parameterized CRUD, YouTube embed with required origin/referrer and isolation headers. If fails, approved local loopback node:sqlite service, same-origin routing, explicit Host/Origin allowlist, local auth/session and CSRF protection; bind loopback, no public tunnel, do not disable browser security. Persistent DB path isolated and not in public assets. Adapter selection fixed by dev profile, no silent fallback or mock. Separate browser and phone DB unless explicitly shared via approved local service; do not imply cross-device sync. Record real command, endpoint, path (no secrets), reopen proof and player proof. Native test uses physical device or clearly labeled simulator; no physical proof if unavailable.

## DB-05 — Auth and security implementation
Versioned password verifier (prior plan candidate PBKDF2-HMAC-SHA256, parameter strength calibrated against current recommendations; random salt, constant-time verify, async/nonblocking), review real crypto API and native secure RNG, cross-platform test vector, safe session storage. Do not install unreviewed deps or improvise crypto. Public and student DTO access controlled in repo; local device owner can inspect database, so not production. Validate role on every write, local admin bootstrap dev only, no plain passwords, no privileged tokens. Real Auth/Storage/Realtime and production RLS later.

## DB-06 — Future Supabase (not current Goal)
Project ref `xomqxukvehzxgodsxtpy`, URL `https://xomqxukvehzxgodsxtpy.supabase.co`. Preserve existing configs and remote contracts; no connection now, no new project. Later separate user approval: verify target identity/environment, permissions, isolated restore (DB + Auth/Storage metadata + actual media objects separately), migration history, additive SQL and seed list, RLS issue fix, test local/staging on authorized environment, data mapping and migration dry run, rollback and compatibility. Docker/CLI/WSL2 installation then only with separate approval. PGlite not full Supabase acceptance. Real remote Auth/Storage/Realtime, RLS and verified receipt required before release. Never remote reset. Credentials/signing excluded from artifacts.

## DB-07 — Future PostgreSQL contract details (not current implementation gate)
The remaining sections specify future Supabase behavior. No requirement to operate a Supabase instance now. Local equivalent maps transactions and DTOs without claiming server security.
### Şema sözleşmesi
Aşağıdaki tablo adları öneridir; mevcut Supabase ile uyumluluk gerekiyorsa gerçek isimleri ve sütunları audit sonrası eşle. Yeni boş ortamda aynı kavramsal model kullan. İlişkiler, nullability, FK delete davranışı, check/unique, timestamps, indexes ve RLS explicit. Her tabloda körlemesine CRUD açma. Public metadata-only catalog read ile private answer keys ayrılır. Private veri user UUID (auth.users id) kapsamlı. IDs UUID veya mevcut stabil primary key; zaman `timestamptz`, revision optimistic concurrency. İçerik publish version; hard delete yerine gerekli yerde archive/tombstone. Deletion/retention kurum politikası ve kullanıcı haklarına göre.

| Alan / tablo grubu | Örnek önemli alanlar | Yetki ve bütünlük |
|---|---|---|
| profiles / roles | user_id, display_name, avatar_path, locale, tz | Kullanıcı kendi izinli alanları; role ayrı protected table; admin yetkisi server |
| categories / courses | id, slug, title, summary, cover, level, published, version | Sadece published/authorized read; creator/admin publish; stable ID |
| modules / lessons / blocks | course_id, module_id, order_index, type, content, version | FK, stable order, type validation, published/entitlement; güvenli content payload |
| enrollments / lesson_progress | user_id, course_id, lesson_id, status, completed_at, revision | unique user-course, user-lesson; authorized completion; progress derived |
| video_positions / notes | user_id, lesson_id, position/source revision, note text | Politika izinli kişisel resume; user scope; video != completion; note revision & tombstone |
| quizzes / questions / options | quiz_id, published version, type, public payload | Authenticated question DTO; answers/scoring key private table/schema and grants |
| attempts / answers / receipts | user_id, quiz_version, client_attempt_id, request_hash, score, receipt | Server only verified writes, unique per user attempt; immutable history |
| xp_ledger / achievements | user_id, event_type, source_id, reward policy/version, value | Server-authoritative ledger, unique business reward, balance derived |
| streak / goals | user_id, date/tz/policy, qualifying events | Verified event aggregation; DST policy |
| bookmarks | user_id, course_id, revision | unique pair, idempotent desired state |
| calendar_sessions | user_id, start/end, tz, revision | Owner, valid time range, conflict handling |
| notifications / preferences / tokens | user_id, type, read_at, preference, device token | Owner; token secure mapping; push only allowed provider |
| assets / downloads metadata | course/lesson id, object path, version, entitlement | Controlled storage access; signed URLs; local files (12_CACHE_OFFLINE.md) |

Index query patterns: category/published/course order, enrollment/user, progress/user-course, receipt/user-attempt, ledger/user/time, calendar/user/date, notification/user/read, bookmark/user-course. EXPLAIN with representative fixture not production PII; avoid redundant indexes and expensive unrestricted wildcard search; pagination. Course publishing and versioning preserve historical attempts. Seed deterministic and clearly dev-only; no seed real DB. Supabase CLI local environment or isolated authorized staging; if Docker/CLI missing report and use safe alternative test env, don't silently point tests at production.

### RLS, grants, Storage
Enable RLS on exposed tables, explicit grants/roles and deny-by-default. Student sees own data only and allowed catalog. Authenticated user cannot set `role`, change XP/score, read answer keys, publish content. `auth.uid()` server identity; user-supplied IDs not proof. RLS `USING` and `WITH CHECK`; direct table access and RPC separately test. Views with appropriate security invoker/permissions, no exposed definer bypass; security-definer functions only when needed, fixed safe `search_path`, schema-qualified references, restricted EXECUTE grants, strict input/identity checks; service role server-only. Auth signup profiles created by trusted mechanism; no user-editable privilege metadata. Storage buckets separate public course covers (only intentionally public) and private user/lesson media, object owner path and policy, MIME/size whitelist, signed URLs expiry; do not use untrusted path as authorization. Cross-user file listing/download denied. 
**Kabul:** clean local migrate/reset only isolated dev, deterministic seed, schema diff, generated types from correct schema, tests unauthenticated/student A/B/admin authorized, own read/write and foreign denied, unpublished/answer key direct/RPC denied, Storage policy. Actual production never reset. Schema freeze and auth/catalog handoff.

## Atomik transaction sözleşmesi

- `submit_quiz_verified` (önerilen isim): derive auth identity; validate quiz published version/access and answer types/IDs/limits; immutable answer snapshot/scoring policy. Stable `client_attempt_id` and canonical payload hash; unique(user_id, attempt_id), atomic claim via unique/transaction lock, no check-then-insert race. Same key/same payload returns stored receipt, same key/different payload fails; in-flight duplicate explicit pending or bounded retry. Do not accept score/XP from client. Store attempt, submitted answers, result, receipt, XP ledger/achievement consistent in a transaction or explicitly safe equivalent. If any critical write fails rollback; no partial success. XP unique reward policy (per first completion or permitted retry rule) independent of transport idempotency; different legitimate attempts not collapse, prohibited repeated reward not granted. Historical version/score immutable; safe receipt output, answer reveal only allowed policy. Key retention >= offline replay lifetime; no expiry causing duplicate while queued. `read_verified_receipt` only owner. SQL advisory locks if needed are supplement to unique constraint, not replacement. 
- Enrollment/completeLesson/bookmark operations idempotent; progress computed server and correct under two devices; policy-permitted video checkpoint separate. `operation_id` persisted before send and hash guards where appropriate. Outbox expects at-least-once, not exactly-once transport. Timestamps server authoritative; revision for mutable records; constraints prevent negative XP/progress and invalid ownership. Define policy for course version changes, repeat quiz, reset and rewards with explicit authorization.
- Test isolated Postgres with real concurrent transactions, duplicate key same payload, different payload, lost response replay, failure mid-transaction, multiple users, mismatched quiz version, unauthorized read/direct writes, distinct attempt policy, duplicate XP/achievement, old client behavior, user/lesson mismatch. No production PII. Test grants and exposed views. 
**Kabul:** atomic receipt and reward proof (row counts, SQL test log), learning adapter contract, negative and concurrency tests fresh, migration compatibility plan; no claim production applied unless separately authorized and evidenced.

## Public/private ve kaynak revizyonu
Anon yalnız yayınlanmış katalog özetleri ve modül/ders başlıkları; korumalı metin, YouTube ID, quiz soruları, özel materyal, answer key ve private kullanıcı satırları yok. Tablo grant, column grant, view security_invoker veya kontrollü RPC ve default grants audit. SECURITY DEFINER gerekiyorsa açık search_path, rol kontrolü, minimum execute grant; auth.uid() gerçek kimlik. Student A/B, anon, admin ve revoked admin negatif testleri. YouTube kaynak referansı ayrı korumalı alan: canonical ID/URL, editör bilgisi, source revision, preview status ve doğrulama zamanı. Eski MP4/Storage ve geçmiş öğrenci kayıtları silinmez; additive geçiş, eski route/DTO uyumu, yeni video upload kapalı.
