# BEÜN ACADEMY — Kanonik ekran referansları ve uygulama rehberi

Kullanıcının ekran görüntüleri bu pakette `referanslar/` altında, orijinalleri bilgisayarında `C:\Users\yusuf\Desktop\tasarımlar`. Dosyaları her paneli ayrı olacak şekilde incele. Figma: https://www.figma.com/design/IBYpmUm8p1VmhgPjAzp5J6/Online-Course-Mobile-Design-App--Community-?node-id=1-3&p=f&t=VGPW0DIvw5qGIjTq-0 . Yetkili Chrome, Figma MCP yok. Bu görseller raster kanıtıdır, kesin Figma ölçüsü değildir. 17 dosyanın ikisi aynı bildirim görselidir; yeni ekran diye sayma. Tasarım görüntüleri runtime asset değildir, kullanıcı/marka/fotoğraf/ikon hakları doğrulanmadan uygulamaya gömme veya dağıtma.

## Referans eşlemesi (dosya sonundaki saat ile)
| PNG | Görülen ekran/panel | Uygulama |
|---|---|---|
| 202721 | Beyaz splash, yeşil daire ve Coursze wordmark | Gerçek BEÜN crest + Beün Academy, ortalı, sade; native splash |
| 202801 | Onboarding 1, büyük eğitim fotoğrafı, renkli üst yüzey, beyaz rounded alt panel | BEÜN accent ve izinli eğitim görseli, Türkçe metin, ileri/atla |
| 202838 | Onboarding 2–3, kitap fotoğrafları, üç nokta, iki aksiyon | Üç ekran swipe; gerçek eğitim, quiz ve offline yazılı içerik |
| 202916 | Login boş, focus/IME, dolu/aktif | E-posta, parola, focus border, disable/enable, misafir; sosyal giriş yalnız gerçek entegrasyon |
| 202935 | Register boş/dolu, verification code | Ad/e-posta/parola/onay; OTP tasarımı future capability, sahte e-posta yok |
| 202954 | Başarı sheet, forgot form, OTP/IME | Real commit sheet, recovery future; local parola değişikliği gerçek |
| 203010 | Yeni parola boş/dolu, başarı sheet | Yerel doğrulanmış parola değişimi; remote reset ayrı |
| 203037 | Ana sayfa | Header/avatar/bildirim, arama, devam kartı, kategoriler, yatay önerilen kurslar; mentor/fiyat yok |
| 203054 / 203055 | Bildirim listesi (aynı görünüm) | Gerçek eğitim bildirimleri, okunma ve güvenli route; satış ve chat yok |
| 203147 | Mentor sheet ve video/next course | Sheet profil kompozisyonu; fake mentor yok; official YouTube player üstte, numaralı ders kartları altında |
| 203216 | Görsel quiz, sonuç | Görsel soru ve oval seçenekler; gerçek puan/süre/XP, cevap önceden açıklanmaz |
| 203303 | Search, iki kolon sonuç, filter sheet | Son arama, kategori chip, gerçek grid, seviye/dil/süre/offline filtre; fiyat/rating yok |
| 203319 | İstatistik, ongoing/completed segment | Gerçek öğrenme grafik ve kurs kartları, segment motion |
| 203346 | Profil ve favoriler | Avatar, XP, 3 gerçek metric, menü ve kayıtlı kartlar; ücretli premium yok |
| 203403 | Downloads, Settings, Edit Profile | İzinli offline materyal, grouped list, gerçek theme ve profil formu |
| 203419 | Change Password ve Language | Yerel parola değişimi ve desteklenen locale seçimleri; görünmeyen veya desteklenmeyen seçenek yok |

## Görsel sistem — ölçüler aday, Figma gerçek ölçüsü değil
Beyaz canvas ve hafif nötr yüzey; turkuaz birincil accent (erişilebilir koyu türev), kırmızı marka ve semantik durum ayrı. Tipografi 05_FRONTEND.md; 4 birim grid, telefon 16–24 gutter, card 16–24 radius, form/button capsule (uygun 44pt/48dp min hit), sheet 24–32 üst radius, avatar daire. Ölçüleri gerçek Figma ve metin ölçeğine kalibre et. Hafif hairline ve elevation; referansın düşük kontrastlı grilerini iyileştir. Sistem status bar/home indicator çizilmiş resim olarak eklenmez. Türkçe uzun metin ve 200% font taşmaz. White-first; koyu tema gösteriliyorsa gerçek semantic token ve persist. SF font dosyası Android'e kopyalanmaz. Figma'nın statik status ve keyboard görselleri native sistem davranışına dönüşür.

## Her ekranın ayrıntılı uygulama kararı
- Splash: merkez crest + wordmark; native ile JS arasında beyaz/siyah flicker yok. Logo opacity/scale hafif, hydration bitince yönlendir; yapay gecikme yok.
- Onboarding: üstte izinli fotoğraf veya özgün görsel, sade geometrik arka plan; alt beyaz panel, başlık, kısa TR açıklama, 3 nokta, capsule CTA/secondary; swipe parmağı izler, iptal ve skip persist. Üç sayfa: keşfet, öğren, quiz/offline yazılı ders.
- Login/register: üst başlık ve açıklama, etiketli oval input, password eye; focus ince accent, disabled nötr, real loading; bottom CTA safe area, IME scroll/focus, guest seçeneği belirgin. Kayıt ad/e-posta/parola/doğrula/onay; hata alanıyla bağlı. Social, SMS/OTP ve remote mail yalnız gerçekten entegre olursa etkin. Başarı sheet yalnız gerçek commit. Yerel parola değişimi mevcut parola doğrulaması ile.
- Success/auth/filter sheet: arka kontrollü dim, beyaz üst radius, drag handle, doğal spring/gesture, cancel/back, focus restore; tek net CTA. Guest sheet giriş/kayıt/keşfe dön. Filter kategori, seviye, dil, doğrulanmış süre, offline materyal, yeni/popüler yalnız gerçek veriyse; uygula ve sıfırla. Satış filtreleri yok.
- Home: gerçek karşılama/avatar/bildirim, geniş search+filter, devam kartı (cover/başlık/modül/gerçek ring/CTA), kategori ikon sırası, yatay course cards cover+bookmark+metadata, ücretsiz. Guest keşfet kartı, fake profile/mentor yok. Header + tab arası safe-area, scroll konumu korunur.
- Explore/category/search: liste veya iki sütun kart, dar ekranda tek kolon; tablet grid, eşit akslar. Kategori chip/son arama/temizle, debounced/cancelled results, loading/empty/error/offline. Kurs cover crop ratio tutarlı, title iki satır veya erişilebilir reflow, fiyat yok.
- Course detail: kapak, geri/save, başlık/açıklama/level/language/count/duration/goals/prereq, modül accordion, sticky enrollment/continue CTA. Guest sadece metadata ve başlık; okunabilir kilit. Ders numarası, süre, type/status, offline material; accordion ölçülen height, reverse kesilebilir. Tablet list-detail.
- Lesson: official YouTube player, en az gerekli player alanı, controls/ad/attribution korunur; custom Figma player overlay kullanılmaz. Dışarıda başlık, kanal, hedefler, özgün anlatım, note/save/material/download written/next/prev/quiz. Next lesson kartlarında numara ve durum. Fullscreen/rotation/provider errors/old callback. Written reader max 680–760, typed blocks, accessible code/table/math, izinli materyal. Notes sheet ve ayrı notlar listesi gerçek CRUD.
- Quiz: üst başlık/back/menu (gerçek seçenek), progress, prompt ve varsa görsel; oval radio/checkbox; 7 type component, keyboard/drag alternatifleri; bottom next/submit. Seçim ve doğruluk farklı, doğru cevap submit öncesi yok. Result: avatar/success icon, üç metric (accuracy, count, time), XP, feedback, review/retry/next; local receipt. Pending ve error farklı. Review açıklamalar ve yanlış cevaplar yalnız değerlendirmeden sonra.
- Learning/statistics: segment capsule, gerçek haftalık/aylık grafik, erişilebilir metin özeti, devam/tamamlandı kartları, öğrenme hedefleri; guest locked CTA. Saved: arama, kurs/ders segmenti, count ve yatay kart; remove/rollback. Achievements: earned/locked, gerçek XP; calendar/timezone; notifications grouped list (ikon/title/body/time/unread, no sales).
- Profile: header ve settings, centered avatar/name/XP, üç metrik, grouped menu. Edit: avatar ve oval field, kaydet, unsaved guard. Settings: hesap/güvenlik/theme/dil/erişilebilirlik/bildirim/indirme/gizlilik/yasal/hakkında/yardım/çıkış/silme. Password: current/new/confirm, gerçek validation; language: yalnız çalışan locale. Privacy/help/terms public erişilebilir; resmi olmayan metinleri onaylıymış gibi gösterme.
- Downloads: gerçek yazılı package/material, thumbnail, boyut ve status, queue/pause/cancel/retry, storage breakdown, cache clear ve confirm. Offline YouTube unavailable açıklaması. Paket/data ayrı yaşam döngüsü.
- Admin: Figma form/list/card/sheet dilini devam ettir; mobile form, bounded tablet master-detail, dashboard, all CRUD/editors/preview/revisions/publish/audit. Yeni ekranlar 11_ADMIN_STUDIO.md. Her form action gerçek service; autosave conflict, dirty Back, submit receipt. Kaba desktop dashboard yok.
- Navbar: örnekte dört sekme, biz beş (Ana Sayfa, Keşfet, Öğrenimim, Kaydedilenler, Arama). Native floating lens, iOS supported glass, Android actual AGSL refraction/fallback; profil avatar ile. Tab stacks/scroll/IME/back preserved. Genişte uygun rail.

## Görsel kabul iş akışı
Her route için screenshot reference(s) panel crop coordinates veya file+panel, gerçek route/file, ölçü/tahmin ayrımı, current screenshot, target design description, token values, changed components, CTA/service, states, responsive, motion ID, actual after PNG, review difference. 320/390/430/768/1024/1366 proof; full viewport QA 13. Side-by-side contact sheet, actual render not mock. Terra every route and state reviews, Sol final gate. Figma ölçü erişimi yoksa raster karşılaştırması kabul edilebilir tasarım kanıtı; exact node/variant/prototype doğrulaması ayrı UNVERIFIED. İşin kalanını engelleme. Ekran tasarımları BEÜN ve Apple motion ile tutarlı olmalı, template'i salt renk değiştirerek geçme.
