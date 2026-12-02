# K0 — Baseline Doğrulama Raporu (A7 Independent QA)

- **Tarih:** 2026-12-01 19:58 (TSS, UTC+03)
- **Ajan:** A7 — Independent QA & Verification (read-only)
- **Bağlayıcı belge:** `docs/master/00_MASTER_DIREKTIF_V10.md` §9 K0 (satır 531), §10 QA ve Kanıt Standardı (satır 542–563)
- **Çalışma dizini:** `C:\Users\yusuf\Desktop\BEUN Academy`
- **Kabuk:** Git Bash (win32), commit `f890cca`
- **Kural uyumu:** `src/**`, `__tests__/**`, `package.json`, lockfile, `jest.config.js` değiştirilmedi. Test silinmedi/skip edilmedi. Paket kurulmadı. Destructive git komutu çalıştırılmadı. Yalnızca `artifacts/qa/**` altına yazıldı.

---

## 1. Ortam

| Kalem | Değer |
|---|---|
| Node | v26.13.1 (`node --version`) |
| npm | 11.20.0 (`npm --version`) |
| expo (package.json) | ~58.1.0 |
| react-native (package.json) | 0.88.1 |
| Jest preset | `jest-expo`, özel `jest.resolver.js`, `--runInBand --silent` |

> Not: oturum ortam bilgisi Node v24.22.1 bildiriyor; komut çıktısı v26.13.1. Rapor **komut çıktısını** esas alır. Bu fark Node sürüm sapması olarak izlenmeli (P3).

---

## 2. Komut Sonuçları (özet tablo)

| # | Komut | Exit | Sonuç |
|---|---|---|---|
| 1 | `git status --short \| head -60` / `git log --oneline -3` | 0 | Kirli ağaç, 1 commit (`f890cca`) |
| 2 | `npx tsc --noEmit` | **0** | **PASS** — 0 satır çıktı (temiz) |
| 3 | `npx eslint .` | **1** | **FAIL** — 16 error / 28 warning (44 problem) |
| 4 | `EXPO_NO_DOTENV=1 npx jest --runInBand --silent` | **1** | **FAIL** — 6/62 suite, 10/390 test başarısız |
| 5 | `find src/app -name "*.tsx" \| sort \| wc -l` | 0 | 49 dosya (3 `_layout.tsx` + 46 ekran) |
| 6 | `netstat -ano \| grep -E "18081\|18782"` | 0 | **Her iki port LISTENING** |
| 7 | `ls docs/shared-backend` / web repo yolu | 0 | Mobil: yalnız `BACKEND_GAPS.md`; web: 16 dosya mevcut |
| 8 | `node --version` / `npm --version` | 0 | v26.13.1 / 11.20.0 |

---

## 3. Git durumu

`git log --oneline -3` → tek commit: `f890cca chore(p00): greenfield Expo SDK 58 baseline, brand/Figma refs, and contracts v1.0`

Çalışma ağacı kirli (P00 sonrası çok sayıda değişiklik + izlenmeyen `artifacts/`, `__tests__/backend|config|design-system|frontend|media|services|storage`, `content/`, `assets/courses/`, `supabase/`, `.agents/`). **Değişikliklerin hiçbiri commit edilmemiştir**; K0 kanıtı bu commit edilmemiş snapshot üzerindedir.

`git status --short | head -60` ilk 60 satır: 12 modified, 8 deleted (`docs/master/*` eski belgeler), 40+ untracked. Silinen belgeler V10 geçişiyle tutarlı (02/04/05/06/07/08 eski master dosyaları).

---

## 4. TypeScript (`npx tsc --noEmit`)

```
TSC_EXIT=0
çıktı satırı: 0
```

**PASS.** Kanıt: `artifacts/qa/logs/tsc.log` (0 byte).

---

## 5. ESLint (`npx eslint .`)

```
✖ 44 problems (16 errors, 28 warnings)
  0 errors and 15 warnings potentially fixable with the `--fix` option.
ESLINT_EXIT=1
```

### 5.1 Error dağılımı (16)

| Dosya | Error | Kural | Sınıf |
|---|---|---|---|
| `.argon/qa-local/admin-smoke.cjs` | 2 | `no-undef` (`__dirname`) | QA yardımcı script (kapsam dışı, `.eslintignore` yok) |
| `.argon/qa-local/explore-smoke.cjs` | 4 | `no-undef` (`__dirname`) | QA yardımcı script |
| `.argon/qa-local/package-a-check.cjs` | 2 | `no-undef` (`__dirname`) | QA yardımcı script |
| `.argon/qa-local/routes-smoke.cjs` | 2 | `no-undef` (`__dirname`) | QA yardımcı script |
| `.argon/qa-local/tmp-enrich.cjs` | 1 | `no-undef` (`__dirname`) | QA yardımcı script |
| `.argon/qa-local/visual-audit.cjs` | 2 | `no-undef` (`__dirname`) | QA yardımcı script |
| `jest.setup.js` | 2 | `no-undef` (`jest`) | Test altyapısı; `env: node` eksik |
| `src/features/studio/ui/StudioScreen.tsx` | **1** | `react-hooks/rules-of-hooks` | **Gerçek ürün kodu hatası** |

`src/**` içinde **tek** ESLint error var; kalan 13 error `.argon/qa-local` yardımcı scriptlerinden, 2 error `jest.setup.js`'ten geliyor (kök neden: `eslint.config.js` içinde bu dosyalar için `node`/`jest` globals tanımlı değil ve `.cjs` QA scriptleri ignore edilmiyor).

### 5.2 Kritik bulgu — P1: koşullu `useState`

`src/features/studio/ui/StudioScreen.tsx:186`

```
186:51  error  React Hook "useState" is called conditionally. React Hooks must be called in the exact same order in every component render
```

- Satır 129: `if (!isAuthorized) { return (<Screen ... ErrorState .../>); }` erken çıkış var.
- Satır 186: `const [confirmUnpublish, setConfirmUnpublish] = useState<CourseSummary | null>(null);` bu erken çıkıştan **sonra**.
- `isAuthorized = Boolean(role && STUDIO_ALLOWED_ROLES.includes(role))` (satır 54) ve `role` oturum/profil yüklemesine bağlı → render sırasında `false → true` geçişi olur.
- Sonuç: yetkisiz ekran ilk render edildikten sonra yetki yüklendiğinde hook sayısı değişir; React "Rendered more hooks than during the previous render" hatası verir. Mevcut testler bu geçişi yakalamıyor (StudioScreen testi sabit `isAuthorized` ile render ediyor).

### 5.3 Warning özeti (28)

`src/**` içinde 7 warning: kullanılmayan import (`Href`, `Result`, `TR_STRINGS`), `react-hooks/exhaustive-deps` (`CategoriesScreen.tsx:48`), `array-type` (`profilePreferencesRepository.ts:248`), kullanılmayan `setDraftSort`. Kalan 21 warning `__tests__/design-system/*`, `__tests__/frontend/f3-*` (import/first, `require()`), `scripts/local-authority-server.ts`, `.argon/qa-local` içinde.

Tam liste: `artifacts/qa/logs/eslint.log` (88 satır). İlk 20 dosya yukarıdaki tablo + warning listesinde.

---

## 6. Jest — Tam Regresyon

Komut: `EXPO_NO_DOTENV=1 npx jest --runInBand --silent`

```
Test Suites: 6 failed, 56 passed, 62 total
Tests:       10 failed, 380 passed, 390 total
Snapshots:   0 total
Time:        306.603 s
JEST_EXIT=1
```

- **Durum: FAIL** (exit 1). Kesilme yok, `INTERRUPTED` değil — tam koşu tamamlandı.
- **Suite PASS: 56 / 62** · **Suite FAIL: 6** · **Test PASS: 380 / 390** · **Test FAIL: 10**
- Skip/todo yok (Jest özetinde skipped satırı yok).
- `npx jest --listTests` → 62 dosya (Jest'in koştuğu küme ile birebir).
- Kanıt: `artifacts/qa/logs/jest-full.log` (120 KB), `artifacts/qa/logs/jest-listtests.log`.

### 6.1 Başarısız suite'ler ve kök neden

| # | Suite | Test(ler) | Hata imzası | Kök neden |
|---|---|---|---|---|
| 1 | `__tests__/frontend/f3-discovery-course.test.tsx` | 4 test (`omits null metadata…`, `collapses and reopens…`, `passes the course id…`, `renders CurriculumScreen…`) | `TypeError: Cannot read properties of undefined (reading 'duration')` @ `src/features/courses/ui/ModuleAccordion.tsx:57` (3 test) + `Unable to find an element with text: Giriş ve Karmaşıklık` (1 test) | Suite'in `jest.mock('react-native-reanimated')` bloğu (satır 46–83) `LinearTransition` **ve** `Easing` dışındaki yeni API'leri sağlamıyor; `ModuleAccordion` satır 57 `LinearTransition.duration(...)` çağırıyor → `LinearTransition` undefined. Karşılaştırma: `f4-learning-quiz-ui` ve `local-curriculum-screen` suite'leri bu mock'u içeriyor (`LinearTransition: { duration: () => ({}) }`). |
| 2 | `__tests__/frontend/f2-nav-glass-motion.test.tsx` | `renders all 5 clean tab shells…` | `Unable to find testID: tab-slot-home`; konsolda error boundary: `interpolate is not a function` | Aynı sınıf: suite reanimated mock'u (satır 86–116) `interpolate`/`Extrapolation`/`Easing` sağlamıyor; tab bar `interpolate` çağırınca render çöküyor, hata ekranı basılıyor. |
| 3 | `__tests__/frontend/f5-personal-auth.test.tsx` | 2 test (`5. CalendarScreen …`, `9b. Studio create and publish failures…`) | `AggregateError` → `ReferenceError: Element is not defined` @ `react-native-gesture-handler/src/findNodeHandle.web.ts:21` | `jest.resolver.js` gesture-handler'ı `.web.ts` varyantlarına çözüyor; web varyantı DOM `Element` globaline ihtiyaç duyuyor, jest-expo (node) ortamında yok. Test ortamı / resolver uyumsuzluğu. |
| 4 | `__tests__/frontend/course-completion-ui.test.tsx` | `shows the remaining requirements without faking completion` | `expect(received).toHaveLength(2)` → alınan 3; 3 × `Bekliyor` metni | Gerçek assertion uyuşmazlığı: tamamlanma ekranında `Bekliyor` etiketi 3 kez basılıyor (biri 17 px ana metin + iki 12 px badge). Test beklentisi 2. Test/kaynak sözleşmesi netleşmeli (kopya metin mi, fazladan badge mi?). |
| 5 | `__tests__/design-system/shell.test.tsx` | `F1 Mobile Shell & Routes › renders DevGalleryScreen in __DEV__ mode…` | `Unable to find an element with text: Bileşen Galerisi (DEV)` | DevGallery ekranı `__DEV__` koşulunda beklenen başlığı render etmiyor (koşul/`testID` drift'i). |
| 6 | `__tests__/backend/local-auth-authority.test.ts` | `resets a password with a single-use recovery code and revokes every session` | `Exceeded timeout of 5000 ms for a test` | Test süre aşımı (kripto/hash veya çoklu session iptali döngüsü yavaş; `jest.setTimeout` artırılmamış). Diğer 9 testi PASS. |

### 6.2 Sınıflandırma

| Kategori | Suite | Not |
|---|---|---|
| Test mock drift (kaynak gelişti, mock geride) | f3, f2 | Ürün kodu çalışıyor olabilir; mock tamamlanmadan gate yeşile dönmez |
| Test altyapısı / ortam | f5, local-auth-authority (timeout) | Resolver web-varyantı + 5 s limiti |
| Gerçek assertion/UI uyuşmazlığı | course-completion-ui, shell (DevGallery) | Doğrulanmalı; "sahte başarı" riski yok, tersine test gerçek durumu yakalıyor |

> §10 kuralı gereği bunların hiçbiri "PASS" sayılmaz. Mock tabanlı PASS hosted/native PASS değildir; bu raporda yalnızca Jest seviyesi raporlanmıştır.

---

## 7. Route envanteri

`find src/app -name "*.tsx" | sort` → **49 dosya**: 3 `_layout.tsx` (kök, `(auth)`, `(tabs)`) + 46 ekran. V10 §9 K0 beklentisi "49 route" ile **sayısal olarak uyumlu**.

```
src/app/(auth)/_layout.tsx              src/app/course/[id]/projects.tsx         src/app/quiz/[id].tsx
src/app/(auth)/callback.tsx             src/app/dev/gallery.tsx                  src/app/quiz/[id]/practice.tsx
src/app/(auth)/login.tsx                src/app/dev/glass-lab.tsx                src/app/quiz/[id]/result.tsx
src/app/(auth)/onboarding.tsx           src/app/final/[courseId].tsx             src/app/session-expired.tsx
src/app/(auth)/register.tsx             src/app/index.tsx                        src/app/settings/about.tsx
src/app/(auth)/reset-password.tsx        src/app/learning-paths/[id].tsx          src/app/settings/index.tsx
src/app/(auth)/verify-email.tsx          src/app/learning-paths/index.tsx         src/app/settings/language.tsx
src/app/(tabs)/_layout.tsx               src/app/lesson/[id].tsx                  src/app/settings/legal.tsx
src/app/(tabs)/explore.tsx               src/app/notifications/index.tsx          src/app/settings/password.tsx
src/app/(tabs)/home.tsx                  src/app/profile/edit.tsx                 src/app/studio/[courseId].tsx
src/app/(tabs)/my-learning.tsx           src/app/profile/index.tsx                src/app/studio/index.tsx
src/app/(tabs)/saved.tsx                 src/app/projects/[id].tsx                src/app/studio/manage.tsx
src/app/(tabs)/search.tsx                src/app/projects/index.tsx
src/app/+not-found.tsx                   src/app/quiz-history/[attemptId].tsx
src/app/_layout.tsx                      src/app/quiz-history/index.tsx
src/app/calendar/index.tsx               src/app/categories/index.tsx
src/app/category/[id].tsx                src/app/course-preview/[id].tsx
src/app/course/[id]/completed.tsx        src/app/course/[id]/curriculum.tsx
src/app/course/[id]/index.tsx
```

---

## 8. Preview port durumu

```
TCP  127.0.0.1:18081  LISTENING  PID 50004
TCP  127.0.0.1:18782  LISTENING  PID 36400
```

| Port | PID | Süreç |
|---|---|---|
| 18081 | 50004 | `expo start --web --localhost --port 18081` (Expo Web dev server) |
| 18782 | 36400 | `tsx scripts/run-local-authority-server.ts` (local authority server) |

**Durum: AÇIK (çalışıyor).** Bu, `.argon/CONTINUATION_STATE.md` satır 10'daki "preview services currently NOT running (ports 18081/18782 free)" iddiasıyla **çelişiyor** → checkpoint kaydı güncel değil (P3 doküman doğruluğu). Ayrıca port 18782'de local-authority server ayakta; V10 S0–S8 kapsamında SQLite/local authority kaldırma işi başladığında bu süreç envanteri A6'ya girdi olmalı.

---

## 9. Paylaşılan backend belgeleri

| Yol | İçerik |
|---|---|
| `docs/shared-backend/` (mobil) | Yalnız `BACKEND_GAPS.md` mevcut |
| `C:/Users/yusuf/Desktop/BEUN Academy Web/docs/shared-backend/` | 16 dosya: `AUTH_CONTRACT.md`, `BACKEND_CONTRACT.md`, `CONTENT_BLOCKS.md`, `ID_MAPPING.md`, `MIGRATION_STATUS.md`, `MOBILE_INTEGRATION.md`, `PROVIDER_CONTRACT.md`, `QUIZ_CONTRACT.md`, `README.md`, `RELATIONSHIPS.md`, `RLS_MATRIX.md`, `RPC_CONTRACT.md`, `SCHEMA.md`, `STORAGE_CONTRACT.md`, `SYNC_CONTRACT.md`, `database.types.ts` |

Web tarafındaki sözleşme kaynağı erişilebilir; K2 (A1) için gerçek zemin var. Bu rapor **içerik doğrulaması yapmadı** (K0 kapsamı dışı).

---

## 10. Tarihsel baseline vs bugünkü sonuç

| Kaynak | Suite | Test | Not |
|---|---|---|---|
| **Tarihsel (checkpoint-reported, DOĞRULANMAMIŞ)** | 61 suite | 388 test | `.argon/CONTINUATION_STATE.md:472` — "exit 0, 61 suites / 388 tests PASS" (başka bir snapshot'a ait iddia) |
| **Bugün doğrulanmış (2026-12-01)** | **62 total / 56 PASS / 6 FAIL** | **390 total / 380 PASS / 10 FAIL** | exit 1; 306.6 s; tam koşu |

Fark: bugün 1 suite ve 2 test daha fazla koşuyor (sonradan eklenen test dosyası) **ve 6 suite / 10 test kırmızı**. Tarihsel "61/388 PASS" iddiası bugünün snapshot'ında **doğrulanmamıştır**; iki satır karıştırılmamalıdır.

---

## 11. K0 Kapı Kararı

| Kapı kalemi | Sonuç |
|---|---|
| `tsc --noEmit` | **PASS** (exit 0) |
| ESLint | **FAIL** (exit 1; 1 adet `src/**` rules-of-hooks hatası = P1) |
| Tam Jest regresyonu | **FAIL** (exit 1; 6 suite / 10 test) |
| Route sayımı | **PASS** (49 dosya, V10 beklentisiyle uyumlu) |
| Port durumu | Kayıt altına alındı (ikisi de açık; checkpoint iddiası eskimiş) |
| `docs/shared-backend` | Mobil kısmi, web kaynağı mevcut |

**K0 genel sonuç: FAIL — kapı yeşil değil.** Jest ve ESLint kırmızı olduğu için K1/K2 paralel dalgasına geçiş kararı orchestrator'a aittir; ancak bu raporda PASS iddiası üretilmemiştir.

### 12. NOT RUN / BLOCKED (kapsam dışı, açıkça ayrılmıştır)

- **NOT RUN:** Native cihaz/emülatör kanıtı, Android standalone APK, iOS build — K0 kapsamı değil, cihaz/Mac gerekir.
- **NOT RUN:** Hosted Supabase entegrasyon testleri (`supabase/tests/` Jest dışında, `test:db` script'i bu koşuda çalıştırılmadı).
- **NOT RUN:** Gerçek Expo Web tarayıcı matrisi + screenshot/console kanıtı (§10 gereği UI PASS için zorunlu).
- **NOT RUN:** `npm run test:db`, `expo start` üzerinden gerçek cihaz smoke.
- **BLOCKED:** Yok (hiçbir komut izin/ağ/kota nedeniyle engellenmedi).

### 13. Kanıt dosyaları

- `artifacts/qa/k0-baseline.md` (bu rapor)
- `artifacts/qa/logs/tsc.log` — 0 byte, exit 0
- `artifacts/qa/logs/eslint.log` — 88 satır, 16 error / 28 warning
- `artifacts/qa/logs/jest-full.log` — 120 KB, tam regresyon + `JEST_EXIT=1`
- `artifacts/qa/logs/jest-listtests.log` — 62 test dosyası listesi

### 14. A7 önerisi (düzeltme sahipliği)

1. **A2 (P1):** `src/features/studio/ui/StudioScreen.tsx` — `useState` satır 186'yı erken `return` (satır 129) öncesine taşı.
2. **A2 (P1):** `__tests__/frontend/f3-discovery-course.test.tsx` reanimated mock'una `LinearTransition`/`Easing` ekle; `f2-nav-glass-motion.test.tsx` mock'una `interpolate`/`Extrapolation` ekle (f4 ve local-curriculum suite'leriyle aynı desen).
3. **A2/A6 (P2):** `jest.resolver.js` gesture-handler web-varyantı çözümü `Element` globalini gerektiriyor; `testEnvironmentOptions` veya `findNodeHandle` mock'u ile giderilmeli (CalendarScreen, StudioScreen).
4. **A2 (P2):** `course-completion-ui` `Bekliyor` sayısı (2 vs 3) ve DevGallery `Bileşen Galerisi (DEV)` başlığı — test mi kaynak mı doğru, sözleşmeyle karara bağlanmalı.
5. **A2 (P3):** `local-auth-authority` recovery-code testi 5 s timeout; `jest.setTimeout` veya hash maliyeti ayarlanmalı.
6. **Orchestrator/A2 (P3):** `eslint.config.js` — `.argon/qa-local/**` ve `jest.setup.js` için globals/ignores tanımla; `src/**` dışı gürültü gerçek regresyonu maskeliyor.
7. **Orchestrator (P3):** `.argon/CONTINUATION_STATE.md:10` port iddiasını güncelle.
