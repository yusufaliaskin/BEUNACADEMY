# Beün Academy — Expo Web, görsel kabul, QA ve dağıtım

**Faz / sorumluluk:** 15_FAZLAR.md içindeki ilgili paket; Terra lead ve atanmış Luna owner.

## QA-01 — Mevcut önizleme ve canlı geliştirme
Son raporda `http://localhost:8081` auth ekranları gösterildi; mevcut çalışma durumu doğrulanır. Kanıt geçerli ve kullanıcı görmüşse tekrar ayrı onay kapısı açma. Onaylı /goal başlayınca güvenli local profil, `npm run web -- --localhost` (script gerçekten mevcutsa), gerçek terminal URL ve tarayıcı yükleme kanıtı. EXPO_NO_DOTENV=1, inherited EXPO_PUBLIC_* temizliği, config ve network'te uzak Supabase hedefi yok; yerel SQLite adapter hazır olunca tüm route'lar aynı gerçek uygulamadan çalışır. Auth bypass ve sahte JSON yok. Sunucuyu mümkün olduğunca açık tut.

## QA-02 — Anlık Expo Web

Tek geliştirme onayından sonra gerçek mobil Expo Web uygulaması geliştirme boyunca uygun şekilde açık; Fast Refresh, değişen route'u açıp incele. Sunucu kapanırsa gerçek durumu bildir. Ayrı public web projesi veya HTML prototip yok. Native kabulün yerine geçmez.

## QA-03 — Tam Expo Web matrisi

Tüm misafir, öğrenci ve admin route'ları gerçek yerel backend ile: 320, 360, 375, 390, 393, 430, 600, 768, 820, 1024, 1180, 1366 px; portrait/landscape, 500→900→500 state. Optik denge, hizalama, typography, padding, margin, ikon, kart, form, buton, navbar, motion, backend, erişim, UI durumları. Tarayıcı güvenliğini aşma; yalnız auth ekranlarıyla tüm kabul verme.

## QA-04 — PNG teslimi

Her gerçek route ve önemli UI durumu; 320/390/430/768/1024/1366 kanıt genişliği, uzun ekran gerektiğinde üst/orta/alt. `deliverables/screenshots/` ekran aileleri (auth/home/discover/search/course/learning/lessons/quizzes/saved/achievements/calendar/notifications/profile/settings/downloads/storage/studio/ui-states/responsive/native/youtube-player). `SCREENSHOT_INDEX.md`, `CONTACT_SHEET.png`, `BEUN_SCREENSHOTS.zip`; route/platform/width/state/erişim/kabul metadata'sı. Gerçek uygulama, mockup veya HTML değil. Sol her PNG'yi inceler, düzeltme sonrası yeniden çekilir.

## QA-05 — Motion teslimi

Gerçek splash/onboarding/login/misafir/auth sheet/route/lens/accordion/quiz/XP/indirme/Studio/drag/autosave/yayın/native refraksiyon kayıtları MP4/GIF. `deliverables/motion/`, `BEUN_MOTION.zip`. YouTube videolarını yeniden dağıtmak için kayıt alma; izinli test yüzeyi veya player dışı uygulama hareketleri. Sol gerçek hareketi inceleyip hataları geri gönderir.

## QA-06 — Fiziksel Android ve iOS sınırı

Expo Web sonrası fiziksel Android. Uygun özelliklerde Expo Go; özel Kotlin için Dev Client, uygun ortamda `npx expo run:android --device`, `npx expo start --dev-client --lan`, QR/bağlantı talimatı. Tüm üç erişim alanı, splash/auth, YouTube/fullscreen/rotasyon, native materyal/lens, klavye/back/gesture, cache/offline/sync. Gerçek Android PNG ve motion, web görüntüsünü Android diye sunma. Cihaz yoksa PENDING. Mac/Xcode veya onaylı build ortamı ve cihaz kanıtı yoksa iOS kabulü PENDING.

## QA-07 — Misafir kabul senaryosu

Temiz açılış→onboarding→login→misafir→home→keşfet→arama/filtre→kurs→müfredat→korumalı video isteği→auth sheet→favori ve Öğrenimim kısıtları→giriş→ilgili güvenli hedef→öğrenci izinleri→logout→misafir. Eski hesap verisi görünmez, doğrudan API/deep link korumayı aşamaz, öğrenci Studio'ya erişemez. Anon katalogda özel sütun ve taslak sızıntısı yok.

## QA-08 — Öğrenci kabul senaryosu

Gerçek yerel hesap: kayıt/giriş/keşfet/kursa kayıt/müfredat/gerçek YouTube oynatma/yazılı ders/materyal/not/favori/özgün etkinlik/quiz/LOCAL_EVALUATED receipt XP/.beun indirme/offline yazılı eğitim/not/quiz taslağı/restart/reconnect/sync/dedupe/cache temizliği/paket koruma/ikinci hesap izolasyonu. YouTube offline engeli görünür; sahte başarı yok.

## QA-09 — Admin kabul senaryosu

Yerel yetkili hesap normal login→Studio→kurs/kategori/kapak/modül/ders→YouTube bağlantısı ve gerçek önizleme→özgün anlatım/izinli PDF→yedi quiz tipi→taslak/autosave→öğrenci önizleme→atomik yayın→öğrencide yeni kurs ve playback→kaynak değişimi/revizyon/yerel invalidation (uzakta Realtime)→yetkisiz öğrenci işlemi reddi→audit. Rol iptali, eşzamanlı yayın ve retry senaryoları.

## QA-10 — Bağımsız regresyon

Güncel TypeScript/ESLint/Jest/PGlite/Expo Doctor, frontend/backend/misafir/auth/hesap/admin/URL validation/player lifecycle/quiz/XP/RLS/RPC/Storage/Realtime/cache/.beun/offline/responsive/a11y/native/performance/security. TDD ve odaklı test geliştirme sırasında; başlangıç ve kapanışta gerekli tam regresyon. Test silme/zayıflatma yok. Kritik/yüksek bulgular düzeltilip tekrar doğrulanır. Tarihsel 210/33/20 sonuçları güncel kanıt değildir.

## QA-11 — Teslim dosyaları

`deliverables/`: BEUN_SCREENSHOTS.zip, CONTACT_SHEET.png, SCREENSHOT_INDEX.md, BEUN_MOTION.zip, FRONTEND_REPORT.md, BACKEND_REPORT.md, SQLITE_REPORT.md, REQUIREMENT_GAP_MATRIX.md, DESIGN_SYSTEM_REPORT.md, GUEST_ACCESS_REPORT.md, AUTH_SECURITY_REPORT.md, ADMIN_STUDIO_REPORT.md, YOUTUBE_ENGINE_REPORT.md, VIDEO_SOURCE_INVENTORY.md, OFFLINE_STORAGE_REPORT.md, RESPONSIVE_REPORT.md, NATIVE_DEVICE_REPORT.md, MOTION_REPORT.md, SECURITY_REPORT.md, PERFORMANCE_REPORT.md, QA_REPORT.md, PRODUCTION_READINESS.md. FIGMA_COMPARISON_REPORT.md de teslim kapsamındadır. Sonraki release: imzalı APK, SHA256SUMS.txt, SUPABASE_REPORT.md, RELEASE_NOTES.md, INSTALLATION_GUIDE.md, GITHUB_RELEASE_GUIDE.md. Gerçek kanıt ve açık engel; oluşturulmamış dosyayı teslim gösterme. Plan aşamasında çıktıların kabulünü tanımla, release üretme.

## QA-12 — Standalone APK

Canlı kabul ve tüm gerekli SHIP_GATE sonrası imzalı release APK, embedded JS ve native modüller. Metro/Expo Go/Node/PC gerektirmez; gerçek Supabase, misafir/öğrenci/admin, YouTube ve offline yazılı ders. Debug nihai değil. Package ID, versionCode/versionName, min Android, ABI, boyut, imza, SHA-256; Metro kapalı fiziksel cihaz. Signing sürekliliği ve sonraki sürümde migration.

## QA-13 — GitHub Releases

APK dağıtımı, Supabase bizim kontrolümüzde, videolar YouTube'da. İçerik güncellemeleri APK gerektirmez. Kaynak private kalabilir, ayrı public release repo değerlendirilebilir. Public yayın ancak ayrı onay ve marka/içerik hakları doğrulaması. Stable package/signing.

## QA-14 — Secret ve release güvenliği

Service role, DB parolası, yönetim/MCP/GitHub token, private signing key, keystore parolası, gizli env, gerçek kişisel veri, hassas log veya private dump APK/GitHub'a girmez. Git ve APK secret scan. Publishable key güvenli RLS ile kullanılır. Ücretli altyapı veya kapasite artırımı açık onaysız yok.

## QA-15 — Sol nihai review

Her ekranın PNG'si, componentleri, aç/kapa/mikro hareketi, native davranışı, backend sözleşmesi, gerçek YouTube kaynağı, Studio, misafir/auth, cache/offline, güvenlik ve test/motion kanıtını incele. Worker beyanı otomatik kabul değildir. Bulguyu ilgili Luna'ya geri gönder, yeni kanıtla tekrar değerlendir. PENDING/BLOCKED kabul edilmemiştir.

## QA ek matrisi ve SHIP_GATE
F00 tarihsel sonuçları güncel kanıt değil; kullanıcı onaylı yürütmede baseline ve kapanış full regression, geliştirmede hedefli fail/pass testler. Test komutları package.json'dan gerçek isimlerle. TypeScript/lint/Jest/Expo Doctor, gerçek SQL/SQLite testleri, gerçek SQLite auth/dosya/commit invalidation; gelecekte Supabase Auth/Storage/Realtime, test kullanıcıları izole. Native compile, Figma, Expo Web, gerçek cihaz ve release farklı kanıtlar. Warnings açıklanır; test zayıflatma yok. Cihaz/OS/ABI/minSDK gerçekten doğrula, iOS için Mac/Xcode veya onaylı build/device yoksa PENDING. Native 60/120Hz ölçümü, cold/warm startup, UI/JS/GPU profiling, shader on/off; fake ölçüm yok. 200% font, contrast, TalkBack/VoiceOver, klavye, back, gesture alternatifi, reduce motion/transparency. Test ekranı için sadece izinli dev fixture; production mock veya auth bypass yok.

SHIP_GATE kontrolü: sabit source snapshot, tüm gerekli phase kanıtları, security/RLS negatif test, gerçek 30 video source inventory, gerçek Figma görsel kabul veya açık engel, tüm route PNG/motion, local ve daha sonra production entegrasyon kabulü, fiziksel Android, release signing ve Metro-off. Gerekli kritik/yüksek açık hata varsa OPEN. Canlı Supabase beklerken yalnız doğrulanmış LOCAL_ACCEPTANCE teslimi yapılabilir; final APK hazır denemez. Release candidate/dev client test için ayrı; debug APK dağıtım ürünü değil. Public GitHub ayrıca açık kullanıcı onayı, marka ve içerik hakları. Kurulu olmayan tool veya yerleşik ship komutu uydurma. SHIP_GATE gerçek kontrol listesi, otomatik komut değil.

## QA-16 — Yerel bitiş ile release ayrımı
LOCAL_ACCEPTANCE: gerçek SQLite persistence, guest/student/admin, 30 YouTube kaynağı, UI/motion, bütün gerekli otomatik ve Expo Web testleri, fiziksel Android mümkünse ayrı kanıt. Yerel test profili güvenli geliştirme ortamında; production auth/remote sync, Supabase ve APK release kapsam dışı. Yerel GOAL'i uzak işlem beklediği için sonsuz açık tutma; eksik zorunlu cihaz veya Figma kanıtı varsa BLOCKED/partial, tamamlandı deme. Uzak SHIP_GATE ayrı onay ve ayrı Goal; yeni proje/ücret/public yayına kendiliğinden geçme.
