> **TARİHSEL — V10.1 ALTI FAZ (2026-12-02):** Bu belge yürürlükten kaldırılmıştır. Bağlayıcı direktif `BEUN_Academy_Qoder_DeepSeek_6_Faz_MASTER (1).md` (V10.1→V11.0). Yalnız tarihsel ürün/iş envanteri olarak okunur; yeni master üretilmez.

> **YÜRÜRLÜKTEN KALDIRILDI (V10, 2026-12-01):** F00–F09 faz numaralandırması ve Terra/Luna yürütmesi geçersizdir. Bağlayıcı faz planı: `00_MASTER_DIREKTIF_V10.md` §8 (P00–P27 + S0–S8, ajan eşlemesi). Bu belge yalnız tarihsel iş envanteri olarak okunur.

# BEÜN ACADEMY — Adım adım uygulanabilir iş planı

Bu tek faz numaralandırmasıdır. Eski P00/P07 referansları geçmiş kayıt olarak okunur. F00–F09 yerel hedef, F10 ertelenmiş uzak hedef. Üç Terra her paketin gerçek dosya kapsamını F00'da belirler. Her paket çıkışı: çalışan değişiklik + odaklı test + kanıt + Terra review + bağımsız Luna (kritik) + continuation. Plan onayından sonra tekrar plan döngüsü yok. Gereksiz bağımlılık bekleme yok. Her fazın kabulü altında belirtilen işler örnek değil bağlayıcı kapsam; gerçek kaynakta eksik/var olanı ayır.

## F00 — Repo araştırma ve fark analizi (salt okunur)
1. Sol üç Terra'yı gerçek modelle başlatır; her lead kendi alanını okur. Önce AGENTS.md, docs/contracts, devam kaydı, git status, package/lock, config ve kaynak envanteri. User diff'i koru; node_modules/build tarama dışı.
2. Frontend: bütün route ve feature, component token, assets, native, motion, theme, ekran state, mevcut Figma uyumu. 17 PNG (her panel), local klasör ve yetkili Chrome, Style Guide, Apple/Android resmi referans. Node/raster ayrımı; Figma MCP yok.
3. Backend: composition root, repository portları, concrete Supabase bağımlılıkları, auth boundary, catalog, quiz, XP, video, Studio, personal, offline ve test. Her route→service→repo→data haritası.
4. Database: mevcut SQLite driver/migrations/cache/packaging, seed, schema/constraints, Supabase history/grants/RLS/RPC/Storage. Yerel authority için risk, migration ve adapter planı. Canlı DB yok.
5. Skill envanteri: gerçek SKILL.md, scope/uygulanacak karar. Önceki kanıtı güncel snapshot ile karşılaştır. Kaynak kodu veya PNG'yi görmeden PASS verme.
6. Üç lead sonuçlarını ortak requirements/gap matrisi ve tek plan halinde Sol'a sunar. Her satır current/target/gap, path, fix, owner, dependency, tests/acceptance. Bir kez kullanıcı onayı. Plan yeterliyse tekrar tasarım planı onayı isteme.
**Çıkış:** somut plan + gerçek dosya/route envanteri + ilk hazır implementation paketleri. Kullanıcı onayı.

## F01 — Mevcut Expo Web ve güncel baseline
Luna @expo-web eski localhost:8081 kanıtını kontrol eder, gerekiyorsa mevcut app'i açar (13_QA_RELEASE.md). Kullanıcı önceki görünümü gördüyse tekrar onay döngüsü yok. Onay sonrası @qa güncel typecheck/lint/Jest/test:db/Expo Doctor gerçek komutları kaydeder. Failures snapshot ile sınıflandırılır; yeni kod öncesi baseline. Production env izolasyonu; Git değişiklikleri korunur. İlk implementasyon paketi hazırsa aynı Goal içinde ilerle.
**Çıkış:** gerçek URL veya blocker, başlangıç logları, dev profile/production network deny. Baseline sorunları açık ve ilgili karta bağlı.

## F02 — Ortak sözleşme ve fizibilite
- F02-A Frontend: DS tokens + component gallery, Figma reference map, light default, typography/spacing/contrast; all variants, native navbar shell, motion tokens. Design system mevcut yapısını genişlet; route başına ekran sözleşmesi. @design-system/@figma-research.
- F02-B Backend/DB: port/DTO/error/receipt ve local capability flag, explicit appServices profile. Guest projection schema, enrollment/role rules, migration sıra ve test fixtures. @schema/@auth/@backend-security.
- F02-C DB/frontend: Web SQLite WASM/OPFS ve YouTube embed birlikte gerçek spike. Kalıcı reload/locking/headers; fallback loopback yalnız doğrulanırsa. Native crypto ve DB API test vektörü; 09_DATABASE.md. @sqlite/@expo-web/@youtube-engine. İzin gerektiren kurulumda sadece ilgili dal bekler.
**Çıkış:** ilk gerçek local write/read/reopen proof, sabit contracts, component gallery ve reference map; hiçbir sahte fixture production veri gibi değil. A ve B bağımsız ilerler.

## F03 — SQLite ve ilk dikey dilim
- Migration/seed: otorite DB, profile/account/role/session, content IDs, categories, courses, modules, lessons, blocks, source, quiz, private answers, enrollment/attempt/receipt/XP, personal/draft/publish/audit/operation tables. Stable IDs ve idempotent seed, mevcut cache migration korunur.
- Auth/guest: gerçek yerel login/register/logout, dev admin bootstrap, public catalogue projection, protected route boundary, auth sheet ve deferred route. Guest search/list/course/curriculum gerçek sorgularla. İlk çalışan dikey dilim: splash → guest → gerçek kurs → giriş → enroll → yazılı ders → restart.
- Account isolation, rollback, two-account, no data leakage, seed twice, migration failure, DB integrity and restore. Local role and local receipt not remote security.
**Çıkış:** aynı yerel otoritede guest/student/admin oturumu, gerçek katalog ve kalıcı kurs kaydı; app restart kanıtı, SQLite tests. @sqlite/@migration/@seed/@auth/@catalog.

## F04 — Backend ve öğrenme motoru
1. Typed catalog/enrollment/lesson/block/media services; protected private DTO, safe source lookup, pagination and error. 2. Quiz 7 tip, normalized answer, attempt version, atomic grading + receipt + XP ledger + achievements; duplicate same key/different payload, duplicate business reward, rollback. 3. Notes/bookmarks/progress/calendar/profile/notification/preferences real CRUD, stale response/account guards, local event invalidation. 4. Publish domain port and revision contract for Studio. 5. Focused tests and contract review; keep remote adapters. @learning-engine/@quiz-engine/@gamification/@backend-security/@notifications.
**Çıkış:** real local repository tests and end-to-end student journey, no fake scores; known remote-only functions explicitly unavailable.

## F05 — Mobil UI (F02 DS ve F03 public contracts hazır olunca başlar)
Implement in small vertical slices: auth/splash/onboarding; guest/home; search/filter/category; course detail/curriculum; written lesson/player shell/notes/materials; quiz start+7 types+result/review; learning/saved; statistics/achievements/calendar/notifications; profile/settings/language/password/privacy/help; downloads/storage/offline. For each: 17_TASARIM_REFERANSLARI.md and 05_FRONTEND.md, route contract and tokens → component state → real service → motion → a11y/adaptive → real capture → review. Use Figma composition, BEÜN content. 320–1366, keyboard/safe-area, large text, all states. Expo Web stays visible. No screenshot-as-UI. @guest-ui/@student-ui/@adaptive-layout/@accessibility.
**Çıkış:** every guest/student route and CTA real, screenshot evidence, initial motion. No placeholder routes; remote-only capability state allowed with explicit label.

## F06 — YouTube ve eğitimler
@video-content and @content research can start F02. Verify 30 real topic matches, preferably Turkish, channel/title/duration/language/source/revision/actual embed on relevant platform. Preserve 5/15/30/15/60+ existing written content; examples checked, no fake teachers. @youtube-engine uses official IFrame/web and WebView/native, canonical URL validation, origin/referrer, lifecycle/source epoch/fullscreen/rotation/error. Player controls/ad/branding intact, no downloader, no video reward or offline video. Match lesson source and record inventory; protected reference not public. Legacy MP4 history preserved, no new upload. Error UI + open YouTube if appropriate.
**Çıkış:** 30 verified sources and player integration evidence, source switching/restart, all 7 quiz types with real course content; any inaccessible video remains unresolved rather than count as pass.

## F07 — Profesyonel Studio
@studio-ui/@admin-studio/@publishing/@media-storage. Dashboard/list/course metadata/category/module/lesson ordering, source library+official preview, typed block renderer/editor, 7-type quiz editor, permitted material library, draft revision/autosave, preview, publish checklist, atomic snapshot+pointer+audit+receipt, archive/rollback/new version, students/local analytics/announcements. Same renderer student/admin preview. Real local publish commit → same authority guest/student requery; restart and rollback tests, role revoke/repeated publish/old revision denied. Local files via validated file adapter. No remote sync claim. Each Studio screen same premium design, phone and tablet, screenshot and motion acceptance.
**Çıkış:** full admin creates new course+module+lesson+YouTube+quiz+material, publishes, guest sees header, student enrolls and learns; rollback/receipt/audit proven.

## F08 — Motion, native, cache ve offline
@motion/@android-native/@ios-native/@cache/@offline/@performance. Existing native modules, motion preset review. Every screen open/close and key interactions, shared spring/easing, interrupt/gesture/back/IME, Reduce Motion. iOS real supported system glass, Android API 33+ AGSL/RenderNode actual scene sampling and physical GlassLab, fallback separate. Expo Blur forbidden. Landscape/orientation state and responsive; native platform conventions. Cache layers and both .beun formats, bounded extraction/path/manifest/hash/provenance, atomic replacement/low disk/restart, notes/quiz drafts/outbox and account isolation; no YouTube download. Measure 60/120 Hz supported hardware, UI/JS/GPU, jank/cold start; don't fabricate device results. Early motion/offline work may parallel prior packages once contracts stable.
**Çıkış:** native code and available actual device evidence, all motion inventory, package/restart/negative tests. Physical blockers explicit, not fake passed.

## F09 — Yerel hedef kapanışı
@visual-qa/@expo-web/@android-device/@qa independent. Full viewport matrix, every route and critical state PNG 320/390/430/768/1024/1366, contact sheet, real MP4/GIF, reference side-by-side. Full guest/student/admin journey, permission, persistence, publish, quiz duplicate XP, two accounts, offline restart, error/retry, all 30 sources. Real physical Android Dev Client, iOS separate Mac/build/device if available. Full fresh regression typecheck/lint/Jest/SQLite/PGlite/Expo Doctor. Terra and Sol review, owner fixes and recapture. Deliver 13_QA_RELEASE.md artifacts including SQLite and gap closure; explicit LOCAL_ACCEPTANCE not production. No critical/high local defects. If native device/rights/access genuinely blocked, independent work complete, precise remaining blocker and resume action; no completed label for missing proof.

## F10 — Uzak Supabase + dağıtım (DEFERRED; başka onay ve Goal)
After local work and explicit user authorization only: 09_DATABASE.md future migration, actual backup/restore and RLS fix, Auth/Storage/RPC/Realtime production acceptance, no destructive writes. SHIP_GATE before signed APK, Metro-off physical device, signing/package/hash/version/ABI/min OS, separate public GitHub approval+rights. No automatic remote promotion of local roles/XP/verifiers. Separate public website not included.
