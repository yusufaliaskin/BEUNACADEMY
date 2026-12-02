# Beün Academy — Frontend — ekran ekran tasarım

**Faz / sorumluluk:** 15_FAZLAR.md içindeki ilgili paket; Terra lead ve atanmış Luna owner.

## UI-01 — Design tokens

Önerilen başlık 30–34, sayfa 24–28, bölüm 20–22, kart 16–18, gövde 15–16, yardımcı 13–14, metadata 12–13. Spacing 4/8/12/16/20/24/32/40, telefon dış boşluk 16–24 mantıksal birim. Figma, mevcut token ve erişilebilirliğe göre ayarla. Ortak radius, border, elevation, ikon stroke, touch target; Dynamic Type ve Android font scale. Rastgele ekran bazlı ölçüler yok.

## UI-02 — Component envanteri

Primary/secondary/text/icon button, input/password/search/textarea, checkbox, radio, switch, slider, progress, kurs/ders kartı, avatar, ikon, navbar, header, toolbar, chip/filtre, accordion, modal, sheet, toast, banner, skeleton, empty/error, kilit, quiz bileşeni, Studio form/editör. Normal, basılı, seçili, focus, disabled, loading, success, error durumları; ortak token, a11y, hareket ve platform davranışı.

## UI-03 — Splash

Beyaz, gerçek logo optik merkezde; native splash–React Native geçişi, hafif opacity/scale, gerçek auth ve cache hazırlığı; yapay bekleme, siyah flash, çift splash, flicker yok. Cold/warm start testleri.

## UI-04 — Onboarding

Üç tema: eğitimleri keşfet; video ve quiz; offline yazılı ders ve izinli materyal. Sade özgün görsel üstte, başlık/açıklama/indikator/ileri-atla altta. Akıcı swipe ve metin/görsel geçişi, tercih kalıcı, tekrar tekrar gösterme.

## UI-05 — Kayıt ve parola

Kayıt: gerekli profil alanları, e-posta, parola/doğrulama, gizlilik ve kullanım şartları; gerçek validation. E-posta doğrulama: ikon, açıklama, adres, yeniden gönderme/rate limit. Parola kurtarma/yeni parola: güvenli gönderim, deep link ve expired token yönetimi. Yerel Auth gerçek SQLite; e-posta/OTP/reset gönderimi yalnız gelecekte gerçek Supabase hizmeti, yerelde açıkça kullanılamaz. Klavye ve hata durumları.

## UI-06 — Öğrenci Ana Sayfa

Gerçek isim/avatar/bildirim; Öğrenmeye Devam Et kartında kurs kapağı, son ders, modül, gerçek ilerleme ve devam CTA. Kategoriler, yeni/öne çıkan kurslar, öğrenme hedefi, Öğrenimim özeti, başarımlar. Kayıt yoksa keşif CTA. Sahte veri yok. Yumuşak basış ve mevcut içeriği silmeyen refresh.

## UI-07 — Keşfet, kategori, arama, filtre

Keşfet: başlık, arama, kategori, kurs kartı (kapak, isim, seviye, modül/ders sayısı, doğrulanmış süre, favori, kayıt durumu). Kategori: açıklama, gerçek sayı, ilgili liste/grid, empty. Arama: son arama ve kategori önerisi, debounce/pagination/cancellation, eski cevap izolasyonu. Filtre sheet: kategori, seviye, dil, süre, offline materyal, sıralama, Temizle/Uygula. Telefon dar genişlikte liste/tek kolon; referans arama sonucunda uygun genişlikte iki kolon; tablet uygun grid.

## UI-08 — Kurs detayı ve müfredat

Kapak, geri/favori, açıklama, seviye, öğrenme hedefi, ön koşul, ders/modül/süre, müfredat, materyal ve quiz bilgileri; uygun güvenli altta Öğrenmeye Başla/Kursa Katıl/Devam Et. Accordion modüller, ders satırı ikon/başlık/süre/ilerleme/offline materyal veya kilit. Misafir yalnız metadata. Gerçek kurallar yoksa yapay kilit yok; geçişler doğal.

## UI-09 — YouTube ders ekranı

Resmî player üstte, dışında ders başlığı/modül/kanal/açıklama/hedefler; Not Al, Kaydet, Materyaller, Ders İçeriğini İndir (yalnız izinli içerik), özgün anlatım, müfredat, önceki/sonraki, etkinlik/quiz. Tablet çift panel ve landscape. Glass/navbar/özel overlay player alanını kapatmaz.

## UI-10 — Yazılı ders

Okunabilir makale: başlık, paragraf, liste, kod/syntax/kopyalama, görsel, tablo, matematik, bilgi/uyarı/alıntı ve güvenli bağlantı. Uzun metin performansı, geniş ekranda okuma genişliği. Studio önizleme ve öğrenci aynı renderer.

## UI-11 — Materyal ve not

Materyal: ikon/ad/tür/gerçek boyut/aç/izinli indir, erişim ve bozuk dosya hatası. Not: sade kişisel defter, ders, tarih, kullanıcı eklediği zaman damgası, oluştur/düzenle/sil/ara; offline atomik kayıt; kaydediliyor/cihazda kayıt/senkron bekliyor/sunucuda kayıt/hata ayrımı.

## UI-12 — Quiz ekranları

Başlangıç: modül, soru sayısı, geçme ve deneme koşulları, başla/devam et. Soru: numara/progress, soru ve cevap alanı, önceki/sonraki/gönder. Yedi tür: tek seçim kartları, çoklu checkbox, doğru/yanlış, boşluk input, sürüklenebilir sıralama, eşleştirme, görsel tabanlı soru. Erişilebilir drag alternatifi; geçişler, klavye ve quizden güvenli çıkış. Gizli cevaplar gönderimden önce açılmaz; offline taslak sonuç değildir.

## UI-13 — Quiz sonuç ve inceleme

Gerçek puan/doğru-yanlış/başarı/receipt doğrulamalı XP. Cevap incele, izin varsa tekrar çöz, derse/sonraki modüle dön. Kısa doğal başarı hareketi, suçlayıcı dil yok. İnceleme yalnız değerlendirmeden sonra öğrenci cevabı, doğru cevap, özgün açıklama ve ilgili konu; eski sonuç quiz revizyonuyla değişmez.

## UI-14 — Öğrenimim ve Kaydedilenler

Devam eden/tamamlanan/tüm kayıtlar; kapak, gerçek ilerleme, son ders, devam. Kaydedilen kurs/ders, favoriden çıkar, optimistic hata geri alma. Kaydetme ve indirme ayrı. Misafir için auth CTA, sekme state ve scroll koruması.

## UI-15 — XP, başarımlar, takvim, bildirim

Özgün öğrenme etkinliklerinden gerçek XP, kazanılmış/kilitli başarımlar, ikon/açıklama/tarih; gerçek haftalık/aylık istatistik ve quiz verisi. Takvim etkinlik günleri ve detay, saat dilimi. Bildirim okunmuş/okunmamış, güvenli route, silinmiş içerik hatası. Sahte grafik veya YouTube etkileşimi ödülü yok.

## UI-16 — Profil ve ayarlar

Avatar/gerçek kullanıcı bilgisi/öğrenme özeti/başarımlar, profil düzenleme ve güvenli yerel dosya avatarı (gelecekte Storage), kaydedilmemiş değişiklik uyarısı. Hesap, güvenlik, bildirim, indirme, depolama, erişilebilirlik, gizlilik, yardım, hakkında, logout ve hesap silme. Hassas işlem yeniden doğrulama ve açık onay. Yetkili admin için Studio erişimi.

## UI-17 — Offline ve depolama ekranları

İndirilen kurs/modül/ders/materyal/.beun; gerçek boyut ve sürüm. Kuyruk: sırada, indiriliyor, duraklatıldı, doğrulanıyor, kuruluyor, hazır, başarısız, güncelleme. Wi-Fi, disk kontrolü, progress, pause/resume/cancel/retry desteklenen ölçüde. Cache ve kalıcı paket ayrı temizlenir, not/outbox korunur. YouTube offline gösterilmez.

## UI-18 — Bütün ekranlar ve componentler

Splash'ten misafir/auth/öğrenci, kurs, müfredat, ders, quiz, profil, ayar, indirme, Studio ve tüm alt sayfa/modal/sheet/loading/empty/error dahil her gerçek route ve component ortak premium iOS 27 estetik hedefiyle ayrı tasarlanır. Her route için açılış/kapanış ve her önemli etkileşim motion planı. iOS 27 bir tasarım hedefi; gerçek API/OS desteğini resmi belgelerle doğrula.

## UI-19 — UI durumları

Her uygun route: normal, loading, skeleton, empty, error, offline, buffering, retry, modal, sheet, klavye, seçili, success, failure, giriş gerekiyor, yetkisiz, expired session, indirme, sync pending. Gerçek servis durumları, profesyonel tasarım; teknik stack trace, boş sayfa, sahte başarı veya işlevsiz placeholder yok. Erişilebilir kontrast, odak, etiket, VoiceOver/TalkBack, klavye ve gesture alternatifi.

## Uygulama ayrıntıları ve ekran bazlı kabul
Mevcut route dosyalarını gerçek envanterden eşle; `src/app` yalnız layout/route, business logic feature/service katmanında. Her ekran aynı DS primitives kullanır. Tek ana CTA, doğru loading geometry, header/CTA aynı eksen, keyboard/safe-area, erişilebilir geri hareketi. Mevcut auth/misafir gereksinimleri 07_AUTH_MISAFIR.md, Studio ekranları 11_ADMIN_STUDIO.md. Her alt ekran için bağımsız tasarım ve motion kabul kaydı.

| Ekran ailesi | Yerleşim ve etkileşim detayı |
|---|---|
| Splash | Beyaz, gerçek logo optik merkez; native launch ve auth hazır state arasında fade, yapay süre yok. |
| Onboarding | Üç sayfa, üstte eğitim görseli, altta kısa başlık/metin, dots, İleri/Atla. |
| Auth | Ortalı marka, kısa başlık, düzenli input, büyük CTA, misafir görünür. Klavye ile form scroll. |
| Ana Sayfa | Selam/marka, avatar/bildirim yalnız öğrenci; hero devam/keşif; kategori rail/grid, yeni ve öne çıkan kurslar. |
| Keşfet/kategori | Büyük başlık, arama, seçilebilir chip, kart listesi/grid; gerçek kapak oranı, ayrı bookmark hedefi. |
| Arama | Odak, geçmiş, öneri, debounced sonuç, clear; no results ile network error ayrı. |
| Filtre | Native sheet, grup seçenekleri, Uygula/Temizle; iptal uygulanmamış seçimi değiştirmez. |
| Kurs | Kapak, başlık/metadata, Hakkında/Müfredat segmenti, bottom CTA safe area. Misafir başlıkları okuyabilir. |
| Müfredat | Modül başlığı/ilerleme/chevron, ders numarası ve ikon; accordion ölçülen height; kilit/aktif/tamamlandı. |
| Ders | Resmî player veya reader, özgün hedef/anlatım, kaynak ve not araçları, sonraki/önceki. Fullscreen ayrı lifecycle. |
| Materyal | Dosya listesi ve önizleme; bozuk/izinsiz/eksik dosya görünür. |
| Not | Defter hissi, editor ve kaydetme durumu; arama, silme onayı, offline pending, keyboard. |
| Quiz başlangıç | Soru sayısı, modül, geçme koşulu, Başla/Devam; gerçek attempt version. |
| Quiz shell | Üst soru no/progress, içerik ve seçenekler, sabit güvenli next/prev/submit. |
| Tek/çoklu/doğru-yanlış | Büyük seçim kartı, renk+ikon/semantik; tekrar basma ve disabled durum. |
| Boşluk | Input focus ve IME, taslak restore, soru metni taşmaz. |
| Sıralama | Drag handle, parmak takibi, placeholder, auto-scroll, erişilebilir yukarı/aşağı aksiyon. |
| Eşleştirme | Net pair feedback ve tap alternatifi; küçük ekranda iki kolon zorunlu değil. |
| Görsel soru | İzinli görsel, alt metin, gerektiğinde zoom, bozuk görsel state. |
| Sonuç/inceleme | Verified skor/XP; pending ayrı; açıklama, tekrar ve sonraki modül. |
| Öğrenimim | Devam/Tamamlandı/Tümü segmenti, gerçek progress ve son ders; misafir auth CTA. |
| Kaydedilenler | Kurs/ders ayrımı, optimistic desired-state ve rollback; misafir auth CTA. |
| XP/başarım | Gerçek metrik ve ikon, kazanılmış/kilitli, ölçülü animasyon. |
| Takvim | Ay/gün, gerçek etkinlik/plan, time zone, edit sheet. |
| Bildirimler | Okunmuş/okunmamış, route validation, gerçek boş durum. |
| Profil/düzenle | Avatar, gerçek özet, grouped actions, form/save/discard. |
| Ayarlar | Native grouped list, tema/güvenlik/erişilebilirlik/bildirim/indirme/gizlilik/hakkında, onaylı logout/silme. |
| İndirilenler | Kurs/modül/ders ve izinli materyaller, gerçek boyut/version. |
| İndirme yöneticisi | Gerçek progress/state, pause/resume/cancel/retry yalnız desteklenen işlemlerde. |
| Depolama | Cache ve kalıcı dosyalar ayrı, gerçek boyut, destructive confirmation. |
| Hata/404/expired | Kısa anlaşılır mesaj, retry/güvenli dönüş, private veri flash yok. |

Componentler: Screen, SafeArea/Keyboard, Header, BackButton, Text/Icon, Button/IconButton, TextField/PasswordField/TextArea, SearchField, Checkbox/Radio/Switch/Slider, Chip/Segment, Avatar/Card/ListRow/Badge/Divider, Progress/Skeleton/Empty/Error/OfflineBanner/Snackbar/Dialog/Sheet, CourseCard/CategoryCard/ContinueCard/ModuleHeader/LessonRow/QuizOption/MediaPlaceholder. Normal, pressed, focus, selected, disabled, loading, success, error. Shared props ve semantic variants. 200% font, TR karakter, doğru hit target, no layout jump. Figma ölçüsü erişilemiyorsa öneri olarak kalibre et; gerçek referansla karşılaştır.

## UI-20 — Kanonik görseller
17_TASARIM_REFERANSLARI.md her ekran için somut Figma kompozisyonunu verir. Figma ve mevcut UI karşılaştırmasını önce yap, sonra gerçek componentlerle uygula. Öğrenci, misafir ve Studio tüm route ve alt durumları bu sistemle tasarlanır.
