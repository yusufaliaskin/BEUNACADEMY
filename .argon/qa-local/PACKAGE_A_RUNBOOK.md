# Package A — Kabul Runbook (Quality Lead)

Amaç: gerçek Expo Web + gerçek local authority (node:sqlite) üzerinde Package A yolculuğunu **gerçek
Chromium** ile kanıtlamak. Bu runbook ürün kodunu değiştirmez, paket kurmaz, Figma MCP kullanmaz ve
paylaşılan dev DB'ye dokunmaz.

> Ön koşul: worker yazımı durmuş (freeze) ve `npm run typecheck` exit 0. Typecheck kırmızıyken kabul
> başlatılmaz; A01 FAIL kalır.

Sabitler: Web **18081**, authority **18782** (8081 yasak), origin **`http://localhost:18081`**.
DB her zaman izole `LOCALAPPDATA` altında üretilir.

## T0 — Freeze kaydı (repo kökü)

```powershell
Set-Location 'C:\Users\yusuf\Desktop\BEUN Academy'
New-Item -ItemType Directory -Force .argon\qa-local\evidence | Out-Null
git rev-parse HEAD
git status --porcelain=v1 | Measure-Object -Line
Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz'
npx --no-install tsc --noEmit *> .argon\qa-local\evidence\typecheck.txt
"TSC_EXIT=$LASTEXITCODE" | Tee-Object -Append .argon\qa-local\evidence\typecheck.txt
```
Beklenen: exit 0 ve boş çıktı. Değilse dur; A01 FAIL.

## T1 — Portlar boş mu?

```powershell
Get-NetTCPConnection -LocalPort 18081,18782 -State Listen -ErrorAction SilentlyContinue
```
Çıktı varsa kendi eski süreçlerinizi durdurun; başka süreçse port değiştirmek yerine sahibine sorun.
Port değişirse tüm env ve harness `QA_WEB_ORIGIN` birlikte değişir.

## T2 — Authority (PowerShell pencere A)

```powershell
Set-Location 'C:\Users\yusuf\Desktop\BEUN Academy'
$qaRoot = Join-Path $env:TEMP 'BEUN-Academy-package-a'
New-Item -ItemType Directory -Force $qaRoot | Out-Null
$env:LOCALAPPDATA = $qaRoot
$env:BEUN_LOCAL_AUTHORITY_PORT = '18782'
$env:BEUN_LOCAL_AUTHORITY_WEB_ORIGIN = 'http://localhost:18081'
npx --no-install tsx scripts/run-local-authority-server.ts
```
Beklenen çıktı: `{"host":"127.0.0.1","port":18782,"databasePath":"...\\BEUN Academy\\dev\\beun_academy_local.db"}`.
Pencereyi kapatmayın. `tsx` bu makinede ENOMEM verirse README'deki Node TypeScript transpiler
fallback'ini aynı env ile kullanın.

DB yolu: `$qaRoot\BEUN Academy\dev\beun_academy_local.db`.
Bu dizin **disposable**dır; varsayılan `%LOCALAPPDATA%\BEUN Academy\dev` DB'si kullanılmaz.
`LOCALAPPDATA` yalnız authority penceresinde değiştirilir; harness/Playwright penceresinde **değiştirmeyin**
(aksi halde önbellekteki Chromium bulunamaz).

## T3 — Expo Web + same-origin proxy (PowerShell pencere B)

```powershell
Set-Location 'C:\Users\yusuf\Desktop\BEUN Academy'
$env:EXPO_NO_DOTENV = '1'
Remove-Item Env:EXPO_PUBLIC_SUPABASE_URL, Env:EXPO_PUBLIC_SUPABASE_ANON_KEY -ErrorAction SilentlyContinue
Remove-Item Env:EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY -ErrorAction SilentlyContinue
$env:BEUN_LOCAL_AUTHORITY_PROXY = '1'
$env:EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY = '1'
$env:BEUN_LOCAL_AUTHORITY_PORT = '18782'
$env:BEUN_LOCAL_AUTHORITY_WEB_ORIGIN = 'http://localhost:18081'
npx --no-install expo start --web --localhost --port 18081
```
Beklenen: `http://localhost:18081`. Tarayıcıda **localhost** kullanın; `127.0.0.1:18081` proxy host
kontrolünde reddedilir.

## T4 — Readiness probe (üçüncü terminal)

```powershell
curl.exe -s -o NUL -w "web=%{http_code}`n" http://localhost:18081/
curl.exe -s -H "Origin: http://localhost:18081" http://127.0.0.1:18782/api/auth/session
curl.exe -s -H "Origin: http://localhost:18081" -H "Sec-Fetch-Site: same-origin" http://localhost:18081/api/public/catalog
```
Beklenen: `web=200`, `{"data":null}`, katalogda 5 kurs.
Quiz proxy kontrolü (kabulde kayda geçirin):

```powershell
curl.exe -s -o NUL -w "quiz_proxy=%{http_code}`n" -H "Origin: http://localhost:18081" -H "Sec-Fetch-Site: same-origin" http://localhost:18081/api/quizzes/quiz-beun-python-m1
```
`404` ise proxy allowlist quiz yollarını kapsamıyor demektir; A18/A19 FAIL/BLOCKED olarak işaretlenir,
uydurma PASS yazılmaz.

## T5 — Hızlı kapılar

```powershell
Set-Location 'C:\Users\yusuf\Desktop\BEUN Academy'
npx --no-install tsc --noEmit *> .argon\qa-local\evidence\typecheck.txt
"TSC_EXIT=$LASTEXITCODE"
$env:EXPO_NO_DOTENV='1'
npm test -- --runInBand --runTestsByPath __tests__/services/local-authority-server.test.ts __tests__/services/local-auth-wiring.test.ts __tests__/services/local-catalog-http-repository.test.ts __tests__/storage/local-authority.test.ts __tests__/storage/local-authority-metro-proxy.test.ts __tests__/frontend/local-learning-written-lesson.test.tsx *> .argon\qa-local\evidence\targeted-jest.txt
"JEST_EXIT=$LASTEXITCODE"
```
Hedefli suite exit 0 beklenir; tam regresyon değildir.

## T6 — Guest kabulü (misafir, hesap yok)

PowerShell veya Git Bash:

```powershell
$env:QA_WEB_ORIGIN='http://localhost:18081'
node .argon/qa-local/package-a-check.cjs --phase=guest
```
Beklenen: exit 0 veya yalnız BLOCKED; `FAIL` varsa A04/A05/A06 ürün kusurudur.
Kanıt: `.argon/qa-local/screens/summary-guest-*.json`, `guest-*.png`, `console-guest-*.jsonl`,
`http-guest-*.jsonl`.

## T7 — Ana yolculuk + restart (aynı tarayıcı)

Tek kullanımlık, güçlü bir parola; **diske yazmayın**, commit etmeyin:

```powershell
$env:QA_WEB_ORIGIN='http://localhost:18081'
$env:QA_EMAIL='qa.package-a@example.test'
$env:QA_PASSWORD='<tek-kullanimlik-parola>'
node .argon/qa-local/package-a-check.cjs --phase=all --hold-for-restart
```
Akış: API register/login → UI login fallback → kurs detayı → Katıl → Öğrenimim → Müfredat →
m1-l2 yazılı ders → YouTube iframe → tamamla → reload → (prompt) authority restart → reload.

Prompt geldiğinde:
1. Pencere A'da `Ctrl+C`; portun kapandığını doğrulayın (`Get-NetTCPConnection -LocalPort 18782`).
2. T2 komutunu **aynı `$qaRoot`** ile yeniden çalıştırın (DB korunur).
3. T4 authority probe'unu tekrarlayın.
4. Harness terminalinde `Enter`.

Beklenen: reload ve restart sonrası "Ders tamamlandı" + Öğrenimim kartı korunur.
Kanıt: `summary-all-*.json`, `learning-*.png`, `quiz-*.png`, loglar.
Not: YouTube oynatma başsız tarayıcıda iddia edilmediği için runner exit **3** dönebilir
(`A-YOUTUBE-PLAYBACK=BLOCKED`). Bu, iframe/ürün FAIL'i değildir; summary'de `FAIL` satırı yoksa
A15 PASS, A16 BLOCKED olarak matrise yazılır.

## T8 — DB read-only kanıtı

Authority çalışırken salt-okunur okuma (yazma yok):

```powershell
$db = Join-Path $env:TEMP 'BEUN-Academy-package-a\BEUN Academy\dev\beun_academy_local.db'
node -e 'const {DatabaseSync}=require("node:sqlite");const db=new DatabaseSync(process.argv[1],{readOnly:true});const q=s=>db.prepare(s).get().c;for(const t of ["local_courses","local_modules","local_lessons","local_quizzes","local_questions","local_enrollments","local_lesson_progress","local_quiz_attempts"])console.log(t,q("SELECT COUNT(*) c FROM "+t));console.log("m1_attempts",db.prepare("SELECT COUNT(*) c FROM local_quiz_attempts WHERE quiz_id=?").get("quiz-beun-python-m1").c);db.close()' $db
```
Beklenen: 5/15/30/15/60; enrollment 1; progress ≥1; m1_attempts **1** (çift submit tek attempt).
DB kilitliyse authority'yi durdurup aynı komutu tekrar çalıştırın (yine read-only).

## T9 — Restart sonrası taze oturum (opsiyonel ikinci kanıt)

Authority yeniden başlatıldıktan ve T7 bittikten sonra:

```powershell
$env:QA_EMAIL='qa.package-a@example.test'
$env:QA_PASSWORD='<tek-kullanimlik-parola>'
node .argon/qa-local/package-a-check.cjs --phase=after-restart
```
Beklenen: UI login → Öğrenimim kartı → tamamlanmış ders. Çerez dosyası yazılmaz.

## T10 — Temizlik

```powershell
# Pencere B: Ctrl+C (Expo), Pencere A: Ctrl+C (authority)
Get-NetTCPConnection -LocalPort 18081,18782 -State Listen -ErrorAction SilentlyContinue
```
Kendi süreçleriniz dışındakileri öldürmeyin. Geçici DB'yi silmek zorunlu değil; kanıt sonrası
`$qaRoot` silinebilir. `screens/` ve `evidence/` korunur. Varsayılan dev DB'ye dokunulmaz.

## Riskler / fallback

| Risk | Etki | Fallback |
| --- | --- | --- |
| Worker'lar hâlâ yazıyor | Yarıda kalan test, yanlış sonuç | Freeze onayı olmadan çalıştırma; T0 tekrar |
| `tsc` kırmızı | A01 FAIL | Kabulü başlatma; hata sahibine |
| Port 18081/18782 dolu | Boot/proxy fail | Sahibini bul; keyfi port değiştirme (tüm env birlikte) |
| `tsx` ENOMEM | Authority açılmaz | README Node transpiler fallback, aynı env |
| Metro proxy quiz allowlist eksik | Quiz 404 | A18/A19 FAIL; proxy dosyası worker'a |
| Playwright `@playwright/test` yok | Spec runner yok | Runner npx cache `playwright` çözer; yoksa A-kabul BLOCKED, **kurulum yok** |
| Python Playwright tarayıcısı yok | webapp-testing çalışmaz | Node cached Chromium kullan; kurulum yok |
| `npx` cache temizlenmiş | Tarayıcı paketi yok | BLOCKED; kurulum yok |
| İnternet/CSP YouTube engeli | Video oynatılamaz | iframe varlığı PASS, oynatma BLOCKED; asla PASS deme |
| Eski DB'de yeni seed yok | Video/quiz eksik görünür | Taze `$qaRoot` ile başla; seed aynı kimlikte eski satırı korur |
| `expo-sqlite` web uyarıları | Konsol gürültüsü | Uyarıyı sınıflandır; local authority HTTP kanıtını ayır |
| Native WebView/gerekli paket | Doğrulanamaz | A17 BLOCKED; ayrı native kabul; bu turda bağımlılık eklenmez |
| Oturum çerezi reload'da kaybolur | My Learning guest görünür | A07/A13 FAIL; SameSite/Host (`localhost`) kontrolü |

## Kabul dışı

- Figma MCP / görsel referans ölçümü.
- Native APK, emülatör, iOS, Xcode.
- Supabase canlı, production migration/seed, ücretli hizmet.
- Yeni paket kurulumu (`npm install`, `npx playwright install` dahil).
- Ürün kodu, `package.json`, config düzenleme.