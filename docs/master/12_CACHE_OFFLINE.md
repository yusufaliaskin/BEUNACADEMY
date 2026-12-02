> **TARİHSEL — V10.1 ALTI FAZ (2026-12-02):** Bu belge yürürlükten kaldırılmıştır. Bağlayıcı direktif `BEUN_Academy_Qoder_DeepSeek_6_Faz_MASTER (1).md` (V10.1→V11.0). Yalnız tarihsel ürün/iş envanteri olarak okunur; yeni master üretilmez.

> **YÜRÜRLÜKTEN KALDIRILDI (V10, 2026-12-01):** Offline paket, SQLite/cache database ve local fallback yasaktır. Bağlayıcı mimari: `00_MASTER_DIREKTIF_V10.md` §5 (Supabase Only; offline'ta açık network-error/retry). Bu belge yalnız tarihseldir.

# Beün Academy — Cache, .beun ve senkronizasyon

**Faz / sorumluluk:** 15_FAZLAR.md içindeki ilgili paket; Terra lead ve atanmış Luna owner.

**Aktif profil:** Gerçek yerel SQLite. Aşağıdaki sunucu, remote receipt, Storage, RPC, RLS ve Realtime ifadeleri gelecekteki Supabase profilinin sözleşmesini korur; mevcut işte yerel eşdeğerleri ve ayrı receipt/capability durumları zorunludur. Uzak servis çalıştırmak mevcut fazın çıkış koşulu değildir. 09_DATABASE.md ve bu belgenin sonundaki yerel profil bölümü önceliklidir.
## OFF-01 — Dört katmanlı cache

L1 Memory Query Cache, L2 hesap kapsamlı SQLite, L3 FileSystem cache, L4 kalıcı .beun paketleri. Veri türüne uygun cache-first/network-first/stale-while-revalidate, TTL, LRU, pagination, deduplication, cancellation, retry/backoff/invalidation. Auth → doğru hesap alanı → uygun cache hydration → sunucu yenileme → doğrulama → cache/UI güncellemesi; eski veri uygun işaretlenir, her refresh'te ekran boşaltılmaz. Misafir/öğrenci/admin ayrımı; cache temizliği kalıcı paket, not ve outbox'ı silmez. YouTube audiovisual içeriği uygulama cache'ine kopyalanmaz.

## OFF-02 — .beun paketleri

Mevcut iki arşiv biçimini oku. Kurs/modül/ders kapsamı; özgün metin, kurs/modül metadata, kod örnekleri, izinli görsel/PDF/materyal, gizli cevapsız güvenli quiz, politikaya uygun YouTube referansı, manifest/sürüm/hash. Video/ses kopyası, gizli cevap veya token yok. Kaynak/provenance ve gerekiyorsa imza doğrula; hash tek başına özgünlük ispatı değildir. Hesap kapsamı, erişim, uyumluluk, path traversal, zip bomb, boyut sınırı, bounded memory ve atomik kurulum. Yeni geçerli paket kurulana kadar eskiyi koru; crash recovery ve temizleme güvenli.

## OFF-03 — Offline ve sync

Offline özgün ders/materyal, not, izinli etkinlik, quiz cevap taslağı; YouTube için internet gerekir, temiz offline bilgi durumu. SQLite outbox ve noteMutationQueue: atomik not+kuyruk, kalıcı intent ID, user/entity/type/payload/base revision, retry/receipt/conflict. Restart sonrası dayanıklı; reconnect sync; işlem kimliği sabit, doğrulanmış server receipt olmadan kesin skor/XP/başarı yok. Çift kayıt ve hesaplar arası sync engellenir; cache temizliği bekleyen kayıtları silmez.

### Local schema and lifecycle
SQLite versioned migrations, atomic upgrades and `PRAGMA foreign_keys=ON`; WAL/transaction mode and prepared parameters where supported; crash safe migration and integrity check; no destructive reset on upgrade. Per-account database or strictly enforced user scoped rows; guest/public cache separate. Store allowed published content cache, enroll/progress snapshot, policy-permitted video checkpoint, notes/quiz draft, bookmark/calendar local snapshot, remote receipt cache, outbox and sync metadata. No private answer keys, service-role, raw passwords, refresh tokens; secure tokens platform secure storage. SQLite encryption if threat model and compatible dev-client justify; never claim SQLite plain db encrypted. Private files OS sandbox and appropriate backup exclusion, storage quotas, cache eviction only safe non-durable data. Offline access respects entitlement/cache policy; expired auth cannot authorize new privileged remote work. User can see durable pending and actual sync status. Account logout/switch cancels in-flight sync, stops visible private cache, preserves pending safely scoped or explicitly asks discard; never replay A's queue under B. Account deletion follows policy/explicit consent, secure purge where appropriate.

### Outbox contract
`operation_id`, `account_id`, `entity_id`, `kind`, `payload`, `payload_hash` or version, `revision`, `created_at`, `status`, `attempt_count`, `next_retry_at`, `last_error_code`, optional dependency. Create/update draft and enqueue in same local transaction. Stable logical key reused after process restart. Immutable submitted quiz payload separate from editable draft. Queue statuses `PENDING`, `IN_FLIGHT`, `RETRYABLE`, `CONFLICT`, `TERMINAL`, `VERIFIED`; stale IN_FLIGHT recover using same key, timeout unknown, backoff + jitter, bounded per-sync attempts, no tight loop. Only one coordinator per account; use app lifecycle/network signals, manual retry, foreground resume; do not promise OS background always runs. In-flight ack deletes/marks only matching operation ID and expected revision; newer mutation survives. Durable receipt and queue ack local atomic; response lost → same remote receipt. Permanent permission/validation failure not infinite retry. Partial batch processes per item; no whole-cache deletion on partial list. `sync_pending` UI count honest, not fake successful. 

### Conflict rules
| Entity | Policy |
|---|---|
| Quiz | Immutable client attempt + payload; server receipt authority; no merge of scored answers |
| XP/streak | Server ledger/derived, local read cache only; no local award |
| Lesson completion | Idempotent, server policy; do not regress without explicit reset |
| Bookmark | Desired state with revision/operation key; reconcile latest server state |
| Notes | Local newer revision never lost; explicit conflict copy/resolution; tombstone on delete |
| Calendar | Versioned edit/delete with timezone, conflict surfaced; no partial response delete |
| YouTube konumu | Yalnız politikaya uygun kişisel resume; source revision/session izolasyonu, geri sarma meşru |
| Content/download | Version/checksum; authorized signed content; stale cache indicated; eviction safe |

**Kabul:** SQLite actual tests (not just mocks): migrate old fixture forward, restart drafts/deletions, integrity, enqueue atomic, concurrent/old ack, partial results, duplicate receipt/XP, retry network loss, auth switch, terminal failure, notes/calendar conflict, cleanup and disk full error. Learning/personal service integration sync, no fabricated online verified.

## Paket ve download lifecycle
Mevcut iki arşiv formatı read compatibility. Manifest: scope (course/module/lesson), account/entitlement, format version/min reader, content revision, file paths/sizes/hashes, trusted source/provenance ve gerekli authenticity kontrolü (hash tek başına imza değildir). İzinli özgün metin, kod, PDF/görsel/materyal, güvenli quiz verisi ve yalnız izinli YouTube referansı. YouTube video/ses veya yetkisiz captions, answer key, auth token yok. Bounded streaming, path traversal/symlink/zip bomb/size sınırı, disk free, temporary staging, integrity, atomic install ve index reconciliation/crash recovery. Yeni doğrulanmış paket gelmeden eski geçerli paket silinmez. Range/ETag varsa resume; destek yoksa dürüst restart. Wi-Fi policy, cancel/retry/pause, gerçek byte progress; OS background kısıtını bildir. Cache temizliği pending outbox ve kalıcı paket silmez. Logout ve misafir erişimi account-scope; indirme silmek server progress silmez. App kill/restart, disk full, invalid signature/source, broken hash, interrupted upgrade ve offline sync negatif testleri. YouTube için internet gerekir.

## OFF-04 — Yerel otorite profili
Yukarıdaki sunucu senkronu, verified receipt ve server ledger kuralları uzak profil içindir. Şu anda `beun_academy_local.db` kalıcı otorite, `beun_public.db` yeniden üretilebilir projection ve `beun_user_<id>.db` hesap cache/outbox/paket indeksi. SQLite commit ile yerel not/quiz/XP kesinleşebilir; `LOCAL_EVALUATED` etiketi, uzaktan onay değil. Cache temizleme otorite verisini silmez. Gelecekteki sync outbox kayıtlarını doğrudan production'a replay etme; kullanıcı/işlem/revizyon eşleme ve ayrı onay gerekir. Aynı cihazda restart ve ağsız kullanım test edilir; YouTube internet ister.
