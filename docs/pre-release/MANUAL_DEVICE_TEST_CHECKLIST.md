# Android cihaz kabul listesi

V15 için `artifacts/v15/android-qa/BEUN-Academy-V15-QA.apk` dosyasını ve aynı klasördeki `SHA256SUMS.txt` ile `APK-QA.json` kayıtlarını kullanın. Yerel üretim komutu `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\android\build-internal-qa.ps1`. Android SDK ve CMake 3.31.6 gerekli. Gradle bağımlılıkları önbellekteyse `-Offline`, Maven Central ana adresi erişilemiyorsa `-AlternateCentral` kullanılabilir.

QA paketi `dev.beun.academy.qa`, bağlantı şeması `beunacademy-qa` ve imzası Android Debug sertifikasıdır. Paket Metro kapalıyken açılır ve ARM64 Android cihaza kurulur. `APK-QA.json` asgari Android SDK seviyesini gösterir. Aşağıdaki kurulum komutunu USB hata ayıklaması açık bir test cihazıyla kullanın.

```powershell
adb devices -l
Get-FileHash artifacts/v15/android-qa/BEUN-Academy-V15-QA.apk -Algorithm SHA256
adb install -r artifacts/v15/android-qa/BEUN-Academy-V15-QA.apk
```

Mevcut QA kurulumunun imzası farklıysa test verisini koruyun ve cihaz sahibinin kararıyla ilerleyin. Sürümde üretim GitHub güncelleyicisi ve APK yükleme izni kapalıdır. Hosted yönlendirme listesi değişmeden, bağlantı tabanlı OAuth ve parola kurtarma QA şeması için açık kabul maddeleridir. E-posta/parola oturumu ve sunulan kod tabanlı doğrulama akışları yetkili QA hesabıyla denenebilir.

## Auth / theme
- [ ] Cold start shows splash → Login (or Home with restored session); no white flash.
- [ ] Login with QA student; Home opens with the same resolved theme.
- [ ] Register → Login link visible at 320–430dp and with large font.
- [ ] Keyboard open: email/password/CTA reachable; Next/Done work; autofill/password manager work.
- [ ] Logout → Login; login as admin; admin theme and Studio access; theme isolated per account.
- [ ] System theme change while app is open; no reload/splash.

## Learning
- [ ] Course detail → enroll (fresh account) → first lesson.
- [ ] Start / Continue / Next / Previous act on the real lesson; completion prerequisite and quiz/final boundary.
- [ ] Slow network and double tap: no duplicate route, no duplicate attempt.
- [ ] Active My Learning tab with 0% and in-progress courses; completed tab separate.
- [ ] Offline: warm Home + My Learning, disconnect, both tabs still show cached cards; no full-screen error; reconnect refreshes.
- [ ] Like/unlike in catalog; count updates; most-liked sort; no nested double tap on the card.

## Reader / assessments
- [ ] Lesson reader light/dark/sepia: text, cards, objective box, toolbar readable; no mix of light surface and dark cards.
- [ ] Aa sheet drag, backdrop tap, Android back, keyboard; reduced motion setting.
- [ ] Quiz/final with all question types; answers survive question changes; double submit blocked; result/history correct.

## Profile / settings / support
- [ ] Avatar pick/upload/remove; failed upload keeps old avatar; 2 MB/type rejection message.
- [ ] Settings subpages persist after restart; theme, language, notifications, accessibility.
- [ ] Support request (≤5/hour), notification read state, legal/consent display; no fake acceptance.
- [ ] Admin: publish/draft, manage students (masked evidence), announcements, support response.

## Native-only
- [ ] Metro kapalıyken ve USB çekiliyken soğuk başlatma; misafir katalog, yetkili öğrenci ve yönetici oturumu; başlatıcıda QA etiketi.
- [ ] Üretim ve geliştirme paketleriyle yan yana kurulum; QA bağlantı şeması yalnız QA uygulamasına açılır.
- [ ] API 33+ cihazda Liquid Glass tam, azaltılmış ve düz modları; sekme merceği, arka plan kırılması ve koyu tema. Eski API veya azaltılmış saydamlıkta okunabilir yedek görünüm.
- [ ] Cihaz destekliyorsa 60/120 Hz ekran modunda sekme, liste ve açılır panel geçişlerini çalıştırın. Ölçülen kare süreleri, kaçırılan kareler ve etkin saydamlık/hareket ayarını kaydedin.
- [ ] Haptics, biometric/app lock, notifications/reminders (only if capability present).
- [ ] Background/foreground, screen lock/resume: study time stops in background; skeleton loop stops.
- [ ] QA sürümünde otomatik GitHub sorgusu ve APK yükleme eylemi bulunmuyor. İmzalı sürüm güncelleme akışı ayrı yayın kabulünde denenecek.
- [ ] Backup/restore: SecureStore tokens excluded; app remains functional.
- [ ] TalkBack, %200 yazı boyutu, 320/390/430 dp telefon ve 768 dp üzeri tablet. Güvenli alanlar, sekme çubuğu ve kaydırmalı/üç düğmeli sistem gezinmesi.

Her adım için cihaz modeli, Android sürümü, uygulama sürümü ve versionCode, tarih, test eden kişi, sonuç ve varsa ekran/ölçüm kaydını yazın. Çalıştırılamayan cihaz adımlarını `NOT_RUN_DEVICE` olarak işaretleyin.
