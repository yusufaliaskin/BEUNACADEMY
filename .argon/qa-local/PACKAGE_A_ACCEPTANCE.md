# Package A — Bağımsız Kabul Planı (Quality Lead)

Durum: **HAZIRLIK / ÇALIŞTIRILMADI**. Bu belge kabul yöntemini ve kanıt matrisini tanımlar; hiçbir satır
şu anda PASS değildir. Ürün kodu, `package.json`, config ve seed değiştirilmedi.

- Snapshot: **2026-11-29 16:01 +03:00**, HEAD `f890cca`, dirty izleme 106 satır (worker'lar açık).
- Hedef **hareketli**: kabul başlamadan önce freeze gerekir (aşağıdaki "Freeze" bölümü).
- Kapsam: Expo Web + gerçek local authority (node:sqlite) + gerçek Chromium.
- Kapsam dışı: native cihaz/APK, iOS, Supabase canlı, production, Figma, yeni bağımlılık kurulumu.

## 0. Ortam ve sabitler

| Öğe | Değer |
| --- | --- |
| Web origin | `http://localhost:18081` (host **localhost** olmalı; proxy host'u birebir doğrular) |
| Authority | `http://127.0.0.1:18782`, yalnız loopback, `node:sqlite` |
| DB | `<LOCALAPPDATA>\BEUN Academy\dev\beun_academy_local.db` (kabulde izole `LOCALAPPDATA`) |
| Origin allowlist | `http://localhost:18081` (server + Metro proxy) |
| Session | `beun_local_session`, HttpOnly, SameSite=Strict; reload'da korunur |
| CSRF | Non-GET: `Origin` + `Sec-Fetch-Site: same-origin` zorunlu |
| Env adları | `BEUN_LOCAL_AUTHORITY_PORT`, `BEUN_LOCAL_AUTHORITY_WEB_ORIGIN`, `BEUN_LOCAL_AUTHORITY_PROXY`, `EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY`, `EXPO_NO_DOTENV` |
| Test hesabı | `/api/auth/register` + UI login; parola yalnız çalışma anında env, diske yazılmaz |

Paylaşılan varsayılan dev DB **kullanılmaz**. Her kabulde `LOCALAPPDATA` geçici dizine yönlendirilir.

## 1. Durum tanımları

- **PASS**: Komut/gerçek tarayıcı adımı yürütüldü; beklenen kanıt dosyası üretildi ve ürün davranışı doğrulandı.
- **FAIL**: Ürün gereksinimi karşılamıyor (route yok, 4xx/5xx, yanlış UI, kalıcılık yok).
- **BLOCKED**: Araç/ortam/ağ yok (Playwright yok, internet yok, port dolu). Ürün kusuru sayılmaz ama PASS da değildir.
- **INFO**: Kapı dışı gözlem (ör. quiz sonucu reload durumu). Exit kodunu etkilemez.
- Worker raporu, eski ekran görüntüsü veya tahmin kanıt yerine geçmez.

## 2. Freeze (kabulden hemen önce)

```bash
git rev-parse HEAD
git status --porcelain=v1 | wc -l
date "+%Y-%m-%d %H:%M:%S %z"
npx tsc --noEmit
```
- Orkestratörden "worker yazımı durdu" onayı alınmadan kabul çalıştırılmaz.
- HEAD + dirty sayısı + saat, kanıt klasörüne yazılır. Freeze sonrası ürün dosyası değişirse kabul geçersizdir.

## 2.5 Komut / test envanteri (salt-okunur inceleme)

| Amaç | Komut | Not |
| --- | --- | --- |
| Authority | `npx --no-install tsx scripts/run-local-authority-server.ts` | `package.json` script'i **yok**; port `BEUN_LOCAL_AUTHORITY_PORT` (varsayılan 8782), origin env; kabulde 18782 |
| Seed | Authority açılışında `seedAuthorityContent` | Ayrı seed/reset script'i **yok**; aynı kimlik korunur, çakışmada hata; temiz reset = yeni `LOCALAPPDATA` |
| Expo Web | `npx --no-install expo start --web --localhost --port 18081` | `npm run web` bayraksız; proxy env'leri ayrıca gerekir |
| Typecheck | `npm run typecheck` | A01 |
| Jest | `npm test` / `--runTestsByPath` | RNTL; hedefli set A24 |
| DB (Supabase fixture) | `npm run test:db` | PGlite izole; local authority kanıtı değildir |
| QA klasörü | `.argon/qa-local/` | Önceden yalnız `kurs-katilim-390.jpg` var; e2e/tests dizini yok |

Playwright proje bağımlılığı değildir; kabul runner'ı kurulu cache'teki `playwright` paketini kullanır (kurulum yok).

## 2.6 Kabulde kullanılan rotalar

| Akış | URL (Expo Router) | Not |
| --- | --- | --- |
| Keşfet | `/explore` | Public catalog, guest |
| Kurs detayı | `/course/python-temelleri` | Public slug; guest CTA "Giriş Yap" |
| Preview (ayrı) | `/course-preview/python-temelleri` | Guest; `course-preview-screen` |
| Müfredat (local) | `/course/python-temelleri/curriculum` | 3 modül / 6 ders |
| Katıl | detayda `course-primary-cta` | `POST /api/courses/:id/enroll` |
| Öğrenimim | `/my-learning` | `local-my-learning-course-<id>` |
| Yazılı ders | `/lesson/lesson-beun-python-m1-l2?courseId=course-beun-python-101` | Video + quiz bağlantısı |
| Quiz | `/quiz/quiz-beun-python-m1?courseId=...&lessonId=...` | 7 tip / 3 quiz |
| Sonuç | `/quiz/[id]` içinde verified kart | `quiz-result-verified` |

Seçiciler: `data-testid` (RN Web `testID`), `getByLabel('E-posta'/'Parola')`, `getByRole('button', {name})`,
`getByText('Dersi önizle' / 'Müfredat' / 'MODÜL')`. Metinler değişebilir; harness testID + metin fallback kullanır.

## 3. Kanıt matrisi (Durum sütunu kabulde doldurulacak)

| No | Gereksinim | Yöntem / komut / tarayıcı adımı | Beklenen kanıt | Durum |
| --- | --- | --- | --- | --- |
| A01 | `tsc --noEmit` exit 0 | `npm run typecheck 2>&1 \| tee .argon/qa-local/evidence/typecheck.txt` | exit 0, hata yok; log dosyası | |
| A02 | Authority boot + seed bütünlüğü | Runbook T1–T3; `curl` session probe; DB read-only sorgu | 5/15/30/15/60; `local_schema_migrations`; log | |
| A03 | Keşfet 5 kurs (local HTTP) | `node .argon/qa-local/package-a-check.cjs --phase=guest`; `/explore` | `screens/guest-explore-390.png`; 5 kurs kartı | |
| A04 | Misafir kurs detayı + açık müfredat başlıkları | Harness adımı `/course/python-temelleri`; CTA "Giriş Yap"; Müfredat sekmesi | `guest-detail-390.png`; `guest-curriculum-390.png`; ders gövdeleri kilitli | |
| A05 | Ayrı `course-preview/[id]`, misafir | `/course-preview/python-temelleri` + detaydaki "Önizlemeyi tam ekran aç" | `screens/guest-preview-route-390.png`; `course-preview-screen` | |
| A06 | Önizleme local (Supabase değil) | A05 açıkken network/HTTP log; `GET /api/public/courses/<slug>/preview` 200 | `screens/http-guest-*.jsonl`; bloklar; Supabase isteği yok | |
| A07 | Local kayıt/giriş | Harness `--phase=learning` (API bootstrap + UI login fallback) | `AUTH-API`/`AUTH-LOGIN` PASS; `login-filled-390.png` | |
| A08 | Katıl → enrollment | Detayda `course-primary-cta` "Kursa Kaydol" → "Başla/Devam et" | `screens/learning-enrolled-390.png`; DB enrollment=1 | |
| A09 | Öğrenimim | `/my-learning`, `local-my-learning-course-course-beun-python-101` | `screens/learning-my-learning-390.png` | |
| A10 | Modüller / müfredat local | Detay "Müfredat" veya `/course/python-temelleri/curriculum`; 3 modül / 6 ders | `screens/learning-modules-390.png`; MODÜL 1..3 | |
| A11 | Yazılı ders | `/lesson/lesson-beun-python-m1-l2?courseId=course-beun-python-101` | `screens/learning-lesson-390.png`; bloklar | |
| A12 | Tamamlama + reload kalıcılığı | `local-lesson-complete` → reload → "Ders tamamlandı" | `screens/learning-reload-completed-390.png`; progress revision | |
| A13 | Authority restart kalıcılığı | `--hold-for-restart`: authority kapat/aç, aynı tarayıcıda reload | `screens/learning-restart-completed-390.png`; oturum + ilerleme | |
| A14 | ≥5 doğrulanmış YouTube ID seed | `content/courses/*.json` youtube blokları; en az 5 benzersiz ID; `VIDEO_SOURCE_INVENTORY.md` durumu CANDIDATE değil doğrulanmış olmalı | Sayım çıktısı + oEmbed/başlık/embed erişim kanıtı (en az 5) | |
| A15 | Web resmî IFrame embed | Ders m1-l2'de `iframe[src*="youtube"]`; `enablejsapi=1`; `title` | `screens/learning-youtube-390.png`; iframe src logu | |
| A16 | Video oynatma (ağ varsa) | iframe içi player state / hata metni; ağ yoksa BLOCKED | Ekran + not; oynatma iddiası yok | |
| A17 | Native WebView | Bu turda ayrı ve **BLOCKED** (emülatör/cihaz yok; `react-native-webview@14.0.1` bildirilmiş olsa da native çalışma doğrulanamaz) | Ayrı native kabul kaydı | |
| A18 | Quiz 7 tip | `--phase=quiz`; 3 Python quizi; `single/multiple/boolean/fill/ordering/matching/image` | `screens/quiz-*-390.png`; tip seti | |
| A19 | Çift submit = tek attempt | Hızlı iki submit; POST sayısı + DB `local_quiz_attempts` | 1 POST / 1 satır; `screens/quiz-result-390.png` | |
| A20 | Quiz sonucu reload | Submit sonrası reload; verified receipt veya açık hata | `screens/quiz-reload-result-390.png` | |
| A21 | Yasak UI yok | Görünür metin taraması: XP/seri/taç/premium/fiyat/mentor | `ui-nofake-*` ekranları; yanlış pozitif elle ayıklanır | |
| A22 | 5 kurs korunur | `/api/public/catalog` 5 kayıt; slug/id listesi değişmemiş | JSON + ekran; Python/Web/SQL/Siber/YZ | |
| A23 | Konsol/API temizliği | `console-*.jsonl`, `http-*.jsonl`; beklenmeyen 4xx/5xx yok | Loglarda hata yok (bilinen dev uyarıları ayrıştırılır) | |
| A24 | Hedefli regresyon | `npm test -- --runInBand __tests__/services/local-authority-server.test.ts __tests__/services/local-auth-wiring.test.ts __tests__/services/local-catalog-http-repository.test.ts __tests__/storage/local-authority.test.ts __tests__/storage/local-authority-metro-proxy.test.ts __tests__/frontend/local-learning-written-lesson.test.tsx` | exit 0; suite/test sayısı logda | |
| A25 | Responsive spot | Aynı akış 390×844 ve 1024×768 (tablet) en az detay + ders | İki ekran seti; taşma/kırılma yok | |
| A26 | Ürün kodu değişmedi | Freeze/defreeze hash veya `git status` karşılaştırması | Aynı dirty set; QA yalnız `.argon/qa-local` yazdı | |

## 4. Hazırlık anı gözlemleri (verdict değil)

Aşağıdakiler 2026-11-29 15:5x itibarıyla salt-okunur incelemedir; worker'lar aktif olduğu için kabulde yeniden doğrulanmalıdır.

1. **Typecheck hareketli**: 15:57'de `npx tsc --noEmit` exit 2 (7 hata; `localAssessmentHttpRepository`, `CourseDetailScreen`, `CoursePreviewScreen`, `ExploreScreen`, `HomeScreen` typed-route/AppError). 16:01'de aynı komut **exit 0**. Worker yazımı sürdüğü için A01 yalnız freeze sonrası sonuçla işaretlenir.
2. **Ayrı preview route kaynağı artık var**: `src/app/course-preview/[id].tsx` + `CoursePreviewScreen` (`course-preview-screen`, CTA "Kursa Katıl", misafir notu). Runtime doğrulanmadı.
3. **YouTube seed**: `content/courses` içinde 15 `youtube` bloğu, 15 benzersiz 11 karakter ID (her kursta 3). Ancak `VIDEO_SOURCE_INVENTORY.md` kayıtları **CANDIDATE** ve "official embed/device check pending"; embed denemeleri cache-miss ile başarısız. Bu haliyle "doğrulanmış ID" kanıtı yok; A14 PASS değildir. Kabulde ID'lerin oynatılabilirliği ayrı kanıtlanmalı.
4. **Quiz HTTP + repo kodu var**: server `/api/quizzes/:id`, `POST /api/quizzes/:id/attempts`, `GET /api/quiz-attempts/:id`; `LocalAssessmentHttpRepository` ve `appServices` seçimi mevcut. Ancak **Metro proxy allowlist'inde quiz yolları yok** (son taramada 0 eşleşme) → tarayıcıdan quiz çağrıları 404 olabilir. Kabulde proxy preflight zorunlu.
5. **Tarayıcı otomasyonu**: Node Playwright CLI **1.65.1** ve `chromium-1255` önbelleği mevcut; `about:blank` Chromium launch probe'u başarılı. `@playwright/test` projede kurulu değil. Runner, `%LOCALAPPDATA%\npm-cache\_npx\...\playwright` paketini çözer; kurulum yapmaz. Python Playwright 1.57 kurulu ama uygun Chromium sürümü yok (`webapp-testing` Python harness'i bu makinede çalışmaz; kurulum yasak). `npx playwright test` bir spec'i `@playwright/test` importu olmadan çözemez; bu yüzden harness bağımlılıksız CJS runner'dır.
6. **Native**: `react-native-webview@14.0.1` artık `package.json`/lock içinde bildiriliyor (worker değişikliği). Native WebView yine de emülatör/cihaz olmadığı için bu turda doğrulanamaz.
7. **`src/content` yok**: içerik kökte `content/` altında. Kabul path'leri buna göre yazıldı.
8. **Hesap bootstrap (planlanan)**: Hazır seed hesap yok; `developmentAdminBootstrap` server'da kapalı. En güvenilir yol: sayfa içinden same-origin `POST /api/auth/register` (proxy üzerinden) → HttpOnly `SameSite=Strict` çerez; uygulama AuthGate'i reload'da `/api/auth/session` ile doğrular. UI login fallback. Doğrudan `page.request` authority'ye gitmez (Host/Origin/Sec-Fetch-Site ve SameSite host kısıtı). Cookie/storageState diske yazılmaz; restart sonrası taze UI login kullanılır.

## 5. Kabul sırası

1. Freeze + ortam (Runbook T0–T1).
2. Authority + Expo + proxy preflight (T2–T4).
3. A01, A24 (hızlı kapılar).
4. `--phase=guest` → A03–A06, A21, A22.
5. `--phase=all --hold-for-restart` → A07–A13, A18–A21, A23.
6. DB read-only sorgu → A02, A08, A12, A19.
7. `--phase=after-restart` (opsiyonel ikinci restart kanıtı) → A13.
8. A14–A17 kanıtları ayrı ayrı; native BLOCKED.
9. A25 responsive tekrar; A26 freeze karşılaştırması.
10. Matris doldurulur; FAIL/BLOCKED olanlar sahibine gider. Hiçbir PASS, kanıt dosyası olmadan yazılmaz.

## 6. Statik denetim doldurması — 2026-11-29 16:21 +03:00

Bu tur uygulama/sunucu/Expo/tarayıcı çalıştırılmadı; ürün dosyası değiştirilmedi. HEAD `f890cca`, dirty 106 satır (QA öncesi/sonrası aynı). `npx tsc --noEmit` exit 0. Hedefli Jest: 11 suite / 86 test PASS, exit 0 (`--forceExit`; doğal çıkış ~6 dk içinde olmadı; FE testinde `act(...)` uyarısı). Kanıt: `.argon/qa-local/evidence/package-a-targeted-jest.txt`, `package-a-targeted-jest-extra.txt`.

| No | Durum | Statik kanıt / not |
| --- | --- | --- |
| A01 | PASS (komut) | `npx tsc --noEmit` exit 0, hata yok. |
| A02 | STATİK / ÇALIŞTIRILMADI | `scripts/run-local-authority-server.ts`, `seed.ts` 5/15/30/15/60 doğrulaması; boot bu tur yasak. |
| A03 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `ExploreScreen` → `appServices.publicCatalog`; validator 5 kurs. |
| A04 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `CourseDetailScreen.tsx:552,645` misafir CTA + müfredat; ders gövdesi kilitli. |
| A05 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `src/app/course-preview/[id].tsx`, `course-preview-screen`. |
| A06 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `LocalCatalogHttpRepository.getPreview` → `/api/public/courses/:slug/preview`; Supabase yok. |
| A07 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `LocalAuthHttpRepository`, login/register ekranları; gerçek oturum bu tur yok. |
| A08 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `localLearning.enroll` + enrollment invalidation (`CourseDetailScreen.tsx:491-497`). |
| A09 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `(tabs)/my-learning.tsx` `LocalMyLearningScreen`. |
| A10 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `CurriculumScreen` local public catalog; 3 modül/6 ders seed validator. |
| A11 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `LocalWrittenLessonScreen` + `LessonBlockRenderer`; m1-l2 YouTube bloğu var. Quiz CTA yok (gap). |
| A12 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `saveLessonProgress` revision; `local-lesson-complete`; reload kanıtı yok. |
| A13 | ÇALIŞTIRILMADI | Authority restart bu tur yasak. |
| A14 | KISMİ | 15 blok/15 benzersiz ID; bağımsız oEmbed 15/15 HTTP 200; `VIDEO_SOURCE_INVENTORY.md` hâlâ CANDIDATE; playback yok. |
| A15 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `YouTubePlayer.web.tsx` official IFrame API + nocookie embed; iframe runtime yok. |
| A16 | TARAYICI BEKLİYOR | Oynatma bu tur çalıştırılmadı. |
| A17 | BLOCKED | `react-native-webview@14.0.1` + native WebView kodu var; cihaz/emülatör yok. |
| A18 | KISMİ | 7 tip component + server grading testleri PASS; ürün içi quiz girişi yok, yalnız doğrudan URL. |
| A19 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `localSubmitGuardRef` + `submittingGuardRef`; server PK idempotent; proxy testi PASS. |
| A20 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | `readReceipt` + account-scoped draft; reload bu tur yok. |
| A21 | STATİK DOĞRULANDI / TARAYICI BEKLİYOR | Home/Profile/Explore/Detail/Preview kaynak taraması XP/seri/taç/premium/fiyat/mentor bulmadı; görünür metin taraması yok. |
| A22 | PASS (statik) | `validate-catalog.ts` 5 kurs: Python, Web, SQL, Siber, YZ. |
| A23 | TARAYICI BEKLİYOR | Konsol/HTTP logu bu tur yok. |
| A24 | PASS (kısmi kapsam) | 11 suite / 86 test PASS, exit 0; force-exit; tam suite değil. |
| A25 | TARAYICI BEKLİYOR | 390/1024 viewport bu tur yok. |
| A26 | PASS (bu tur) | Dirty 106→106; QA yalnız `.argon/qa-local/evidence` ve continuation yazdı. |

Öncelikli FE düzeltmesi: `LocalWrittenLessonScreen.tsx` + yerel lesson DTO (`scripts/local-authority-server.ts`, `src/features/learning/data/localLearningHttpRepository.ts`) quiz özeti taşımalı; quiz-pass derste "Dersi tamamla" gizlenmeli, "Sınava Geç" CTA'sı eklenmeli. Ayrıca `LocalCurriculumService` tüketicisiz; `VIDEO_SOURCE_INVENTORY.md` doğrulama durumu güncellenmeli. Tarayıcı kabulü bunlardan sonra.