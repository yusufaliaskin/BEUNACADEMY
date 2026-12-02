# Beün Academy — Backend, API ve öğrenme motoru

**Faz / sorumluluk:** 15_FAZLAR.md içindeki ilgili paket; Terra lead ve atanmış Luna owner.

**Aktif profil:** Gerçek yerel SQLite. Aşağıdaki sunucu, remote receipt, Storage, RPC, RLS ve Realtime ifadeleri gelecekteki Supabase profilinin sözleşmesini korur; mevcut işte yerel eşdeğerleri ve ayrı receipt/capability durumları zorunludur. Uzak servis çalıştırmak mevcut fazın çıkış koşulu değildir. 09_DATABASE.md ve bu belgenin sonundaki yerel profil bölümü önceliklidir.
## BE-01 — Mimari

React Native/Expo/TypeScript presentation, navigation, design system, application services, domain logic, repository/data access, memory query cache, SQLite, FileSystem, .beun, Supabase Auth/PostgreSQL/Storage/Realtime/RPC/gerektiğinde Edge Functions, YouTube integration. UI'ya karmaşık SQL veya tekrarlanan domain kuralları doldurma; ortak tipli sözleşme ve platform adaptörleri. Çalışan mimariyi sebepsiz baştan kurma.

## BE-02 — Servisler ve sözleşmeler

AuthService, PublicCatalogService, CatalogService, EnrollmentService, LearningService, YouTubeSourceService, PlayerSessionService, QuizService, NotesService, BookmarkService, AchievementService, AdminContentService, PublishingService, MediaService, DownloadService, OfflineSyncService, NotificationService. Kavramsal isimler; mevcut eşdeğerleri kullan. Tipli input/output ve sınır validation; auth/authorization; tutarlı error code (validation/auth/permission/not found/conflict/network/rate limit/server), güvenli kullanıcı mesajı; pagination, cancellation, retry/backoff, idempotency, transaction, cache invalidation ve test. Kalıcı işlem kimliği intent'e bağlı, tekrar denemede değişmez; atomik unique claim, farklı payload reddi, unknown timeout receipt ile çözülür; mükerrer XP/kayıt/quiz/not yok. Her ekranın servis ve veri kaynağı belirlenir.

## BE-03 — Kalıcı veri modeli

Kullanıcı/profil/rol/tercih; kategori/kurs/modül/ders; içerik blokları/YouTube referansı/revizyon/materyal; quiz/soru/seçenek/gizli cevap; kayıt/öğrenme ilerlemesi; quiz deneme/sonuç/XP ledger/başarım; not/favori; taslak/yayındaki sürüm/audit; offline paket sürümü. Mevcut tablo/ID sözleşmesi korunur, slug değişimi geçmişi silmez, eski MP4/Storage revizyon geçmişi güvenli migration ile korunur fakat yeni derslerde YouTube kullanılır. Supabase PostgreSQL metadata; Storage yalnız izinli materyaller, video binary değil. Publishable key güvenli RLS ile; service role istemciye girmez.

## Ortak API/data sözleşmesi
Denetim ve database owner ile `docs/contracts/api.md` ve TS domain types tek gerçek kaynak. Şema/table/RPC isimleri öneri, mevcut Supabase audit sonucuna göre eşle. Backend ve database ekipleri aynı RPC'yi iki farklı biçimde tasarlamaz. UI `src/features/.../ui` → hooks → use case → repository interface; Supabase adapter ve SQLite adapter izolasyonu. Query key user/account scope, pagination cursor, auth session reset. Use cases UI bileşenlerinden Supabase'e doğrudan çağrı istemez. Supabase JS tipi doğrulanmış generated DB types; dış payload runtime validation (gerekirse tek şema kütüphanesi), client payload whitelist, strict DTO. Errors: AUTH_REQUIRED, FORBIDDEN, NOT_FOUND, VALIDATION, CONFLICT, RATE_LIMIT, NETWORK, UNKNOWN, PENDING; güvenli kullanıcı metni locale'den; correlation ID logda, secret yok. Timeout sonucu UNKNOWN olabilir, başarısız diye yeni intent yaratma. Query cancellation veya request revision; optimistic mutation yalnız rollback/reconcile mümkünse. List endpoints cursor/pagination, safe sorting allowlist, fetch cache TTL veri türüne göre. Error code anlamını değiştirerek eski istemciyi kırma.

Örnek conceptual contract (kesin API yolu değildir):
| İşlem | Girdi | Yetkili çıktı / koşul |
|---|---|---|
| getSession / signIn | valid credentials / callback | Auth session, user scope; server/SDK source |
| listCourses | query, category, cursor, allowed sort | Published courses + nextCursor, metadata nullable |
| getCourse | courseId | Course DTO + enrollment/bookmark permission |
| enroll | courseId, operationId | Tek user-course relation ve başlangıç |
| completeLesson | lessonId, operationId | Yetkili completion + computed progress |
| saveVideoPosition (politika izin verirse) | lessonId, position, source revision, session | Kişisel resume, completion ayrı |
| saveNote | lessonId, noteId, text, revision | Saved/pending/conflict |
| submitQuiz | quizId, version, clientAttemptId, answers | Verified receipt veya pending/conflict/error |
| readReceipt | clientAttemptId | Aynı user ve receipt; retry güvenli |
| setBookmark | courseId, desiredState, operationId | Yetkili state; idempotent add/remove |
| savePlan | id, fields, revision | Saved/conflict, timezone |
| getProgress / getXP | courseId veya user scope | Server-verified summary/ledger |

Her mutation: user identity server-side, operation key intent başında bir kere üretilir, retry aynı key; değişmiş payload farklı intent veya validation error. Yalnız izinli read/query; RLS database owner, receipt transaction database owner, queue offline owner. Interface değişiminde ADR, backward-compatible mümkünse additive, migration ve client release sırala.

## Öğrenme domain kuralları
Server enrollment/lesson permission; published version ve sıralı modüller; typed content union; arbitrary HTML/JS yok. Course progress gereken özgün ders/etkinlikler üzerinden derived; %100 ancak gerçek kriterler. Stable content ID, lastLessonId silinmiş/locked ise güvenli next valid fallback. Revision/server timestamp, iki cihazda çakışma ve authorized reset politikası. CompleteLesson istemciden gelen video izleme kanıtıyla değil özgün eğitim etkinliğiyle yetkilendirilir. YouTube kişisel konumu yalnız politika izin verdiğinde; source revision/session ve eski callback guard. Notes draft/revision/tombstone; download ayrı entitlement. Auth/catalog public/private DTO, cursor/pagination, safe filter/sort, cancellation, stale request guard; duplicate enrollment server unique relation.

### Assessment contract
Discriminated union for `single`, `multiple`, `boolean`, `fill`, `ordering`, `matching`, `image`. Authenticated Question DTO (yalnız yetkili öğrenci; misafire kapalı): question ID, quiz version, type, prompt, options/public media/accessibility, validation shape only; private correct answers and scoring policy stored protected on server. Answer Draft per user, quiz version, client attempt: selected option, set, bool, text, ordered stable IDs, matching pairs, image answer contract. Validate shape and ownership, valid options IDs, duplicates, bounds. Fill answer normalization (Unicode Turkish case, whitespace, case-sensitive policy) explicit versioned rule, not random trim/lowercase. Reorder stable ID list exactly allowed subset/permutation; matching correct pair domains and cardinality. Never score authoritative attempt in UI.

State machine `DRAFT → READY → SUBMITTING → PENDING_REMOTE → VERIFIED` or retryable ERROR / terminal REJECTED. Persist draft changes transactionally; delete answer remains deleted after restart; app kill/return restore. Before submit, stable `client_attempt_id` per logical attempt and canonical payload/hash persisted; immutable submitted payload. New user intent/new attempt only policy permits. On timeout or offline, pending remote; replay same ID. Same ID with altered answer payload rejected. Database atomic transaction: verify user, enrollment, quiz version and policy; claim key, compute score, attempt/answers/receipt and one XP ledger in one consistent operation; replay previous receipt. While in progress duplicate returns chosen contract (pending/conflict) rather than execute twice. Client reads verified receipt by user+attempt; no guessing success. Receipt includes authoritative score/max, pass/completion status, awarded XP, timestamps/versions and safe reveal. Repeated quiz awarding rules versioned, prior history preserved; idempotency alone doesn't prevent rewards on distinct attempts if policy forbids repeat, ledger business uniqueness needed. Offline answers don't contain answer key. Results show pending distinctly, verified XP only.

### Gamification
XP ledger server authority; explicit event source and unique reward identity; derived balance no client writable totals. Streak daily boundary: configured account timezone and server timestamp; day transition/DST/backdated events policy; daily goals from real qualifying completions. Achievement version/criteria, unique user-achievement awards, no repeat notifications/rewards. Leaderboard not in initial scope without privacy/consent. Calendar and metrics consistent with real data. 
**Kabul:** real unit/integration test with all seven question types, invalid/missing input, Turkish normalization, version changes, restart draft, offline retry, lost response, double tap/concurrent requests, two users/attempts, changed payload, duplicate XP policy; server-only answer keys inaccessible; progress/position separation, last lesson, notes persistence. Test backend and database same receipt contract; never apply production migration to make tests pass.

## Kişisel servisler
Bookmark desired state (retry toggle değil), unique user+entity, optimistic rollback/reconcile. Profil allowlist, avatar path owner; role/XP immutable client alanı. Calendar UTC + IANA timezone, DST/çakışma/revision; gerçek etkinlikler. Bildirim read-state, safe route, opt-in device token; provider ve ücretli push ancak ayrı izin. Account deletion reauth, gerçek silme/retention; logout outbox güvenliği. XP/streak/achievement yalnız verified özgün etkinlik, ledger unique business reward; leaderboard yok. YouTube etkileşim ve izleme ödülü yok.

## Integration gate
Her UI CTA typed use case/repository'ye bağlanır. Actual auth/session/cache cancellation, timeout unknown, receipt replay, validation, pagination, service errors ve backward compatibility. Gerçek SQLite auth, yerel dosya ve commit/invalidation ile guest/student/admin end-to-end; PGlite yalnız PostgreSQL SQL regresyonu. Uzak Auth/Storage/Realtime gelecekte ayrı kabul. Doğrudan query permission, two-user isolation, answer key ve client XP deny. TDD ve bağımsız QA. Canlıya yazmadan hazır sözleşme ve regression.

## BE-04 — Bağlayıcı geçici çalışma profili
Bu belgedeki server/remote/RLS/verified ifadeleri nihai Supabase sözleşmesini tanımlar; şu an aynı use case ve DTO'lar SQLite repository adapter'ında çalışır. `appServices.ts` tek composition root; `LOCAL_SQLITE` ve gelecekte `REMOTE_SUPABASE` explicit profile, bir oturumda karışık veri otoritesi yok. Native ve web kurulumları bağımsız olabilir. LocalAuth/LocalCatalog/LocalLearning/LocalAssessment/LocalStudio ve dosya adapter'ları mevcut portlara uygulanır. SQL doğrudan UI'ya girmez. Local işlem kimliği+canonical payload hash+unique claim+transaction ile sonucu üret. Receipt discriminant `LOCAL_EVALUATED`/`LOCAL_COMMITTED` vs `REMOTE_VERIFIED`; local skor/XP gerçek yerel veri ama sunucu güvenliği değildir. Pending yerel commit hatası ile pending remote ayrı. Kayıt/başarı/XP yalnız commit'ten sonra. Local quiz anahtarı public/question DTO'ya girmez, fakat cihaz sahibinden gizlilik garantisi yok. Local publish olayı yalnız aynı authority içinde invalidation ve refetch; Realtime taklidi yok. Remote reset/OTP, push, cihazlar arası sync UI'sı açık capability durumu döndürür; sahte başarı yok. 09_DATABASE.md yerel otorite için bağlayıcıdır.
