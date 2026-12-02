# Beün Academy — YouTube ve gerçek eğitim kataloğu

**Faz / sorumluluk:** 15_FAZLAR.md içindeki ilgili paket; Terra lead ve atanmış Luna owner.

## YT-01 — Video mimarisi

Video dosyası Supabase'e yüklenmez; download, stream extraction, rehost, proxy veya scraper yok. Expo Web resmî IFrame Player API, Android/iOS güvenli WebView. İzinli navigation, origin/referrer/app identity, resmî minimum player boyutu, marka/kaynak/reklam/kontrol korunur. Özel overlay yok. Belgeler: https://developers.google.com/youtube/iframe_api_reference ; https://developers.google.com/youtube/terms/required-minimum-functionality ; https://developers.google.com/youtube/terms/developer-policies-guide .

## YT-02 — Kaynak yönetimi

İzinli watch?v=, youtu.be ve /embed/ URL'lerini doğrulanmış video ID'ye normalize et; hostname/ID doğrula, rastgele HTML çalıştırma. Ders kimliği, kanonik URL, editör metadata'sı, kaynak revizyonu, önizleme sonucu ve doğrulama tarihi. Tek video birden fazla derse bağlanabilir. İlk sürüm editör bilgileri + resmî player önizlemesi; Data API ancak kota, izin ve saklama koşulları doğrulandığında. Sahte metadata yok.

## YT-03 — Eğitim kataloğu

Python Programlamaya Giriş, Web Geliştirmeye Giriş, SQL ve Veritabanı Temelleri, Siber Güvenlik ve Dijital Güvenlik, Yapay Zekâya Giriş. 5 kurs, 15 modül, 30 ders, 30 ilgili YouTube kaynak eşleşmesi, 15 modül quizi, ≥60 özgün soru, 7 soru tipi, özgün anlatım ve örnekler. Mevcut içerik korunur. Tercihen Türkçe, doğru seviye ve anlatım, konu uyumu, kanal atfı, embed erişimi ve oynatma doğrulaması. Uydurma ID yok, eksik kaynak açık kaydedilir.

## YT-04 — Player lifecycle ve eğitim ilerlemesi

Resmî player'ın desteklediği play/pause/seek/ses/hız/kalite/altyazı/fullscreen; buffering, offline, özel/silinmiş, embed/bölge engeli, yapılandırma hatası ve uygun YouTube'da Aç. Eski callback ve kaynak revizyonu izolasyonu. İzinliyse kişisel oynatma konumu hesap+ders+kaynak sürümüne bağlı; izleme veya YouTube etkileşimine ödül yok. XP ve eğitim başarısı özgün quiz/etkinlik ve yerel SQLite receipt ile (gelecekte sunucu receipt) belirlenir; video sonuna sarmak tamamlama değildir. Yetkisiz transcript scraping veya türetilmiş YouTube analitiği yok.

## Eğitim müfredatı ve içerik kalitesi

| Sabit slug | Kurs | Modül 1 | Modül 2 | Modül 3 | Örnek final uygulaması |
|---|---|---|---|---|---|
| python-temelleri | Python Programlamaya Giriş | Kurulum ve çalışma mantığı | Değişkenler, koşullar ve döngüler | Fonksiyonlar ve koleksiyonlar | Basit not/harcama hesaplayıcısı |
| web-gelistirme | Web Geliştirmeye Giriş | HTML ve semantik yapı | CSS, responsive ve erişilebilirlik | JavaScript olayları ve DOM | Responsive kişisel sayfa |
| sql-veritabani | SQL ve Veritabanı Temelleri | Tablolar, anahtarlar ve SELECT | Filtreleme, JOIN, aggregate | Transaction ve güvenli veri işlemleri | Küçük kütüphane sorguları |
| siber-guvenlik | Siber Güvenlik ve Dijital Güvenlik | Kimlik, parola, MFA | Phishing, ağ güvenliği ve güvenli davranış | Gizlilik, güncelleme, yedek | Savunma odaklı güvenlik kontrol listesi |
| yapay-zeka-temelleri | Yapay Zekâya Giriş | AI/ML temel kavramlar | Veri, model, değerlendirme | Üretken AI, doğrulama, etik | Kaynak doğrulamalı öğrenme uygulaması |

Mevcut onaylı içeriği koru; tablo örnek müfredat önerisi, resmî üniversite onayı değil. 5 kurs/15 modül/30 ders/15 quiz/en az 60 soru hedefi; 30 ders için gerçek YouTube kaynak eşleşmesi. Ders başına ölçülebilir hedef, özgün 3–6 dakikalık okunabilir anlatım (tahmini süre etiketiyle), çalışır kod/örnek, pratik, özet ve kaynak. Türkçe öncelik; konuya uygun lisanslı/izinli materyal, kaynak kanal atfı, gerçek embed önizlemesi. Siber güvenlik savunma odaklı. AI doğruluk, kaynak kontrolü, etik. Yedi quiz tipi desteklenir, uygun olan seçilir; özgün açıklama, geçerli seçenek ve görsel alt metin. Uydurma eğitmen/rating/sertifika/süre yok. Eksik video kaynakları PENDING; gerçek yazılı ders kullanılabilir ama 30 video hedefi tamamlandı sayılmaz.

## Player ayrıntıları
İzinli HTTPS hostname exact allowlist, video ID formatı; query parsing, suffix spoofing, yanlış path, credential/port ve arbitrary HTML reject. Canonical URL + stable source revision, tek kaynak birden çok ders. Native WebView safe origin/navigation/messages, gerekli referrer/app identity, Expo Web iframe origin; resmî minimum 200×200 player ve kontrol alanı, gerçek SDK/API doğrula. Reklam/marka/YouTube link/controls engellenmez; özel navbar/glass overlay yok. YouTube dışı stream extraction/download/rehost/proxy, background audio, yetkisiz captions scraping yok. Kişisel resume yalnız politika ve izin dahilinde; video etkileşimiyle XP veya başarı yok. Eski source callback, unmount, hesabın değişmesi, fullscreen/rotation, unavailable/error/online-offline retry test. Metadata ilk aşamada editör bilgisi + resmî preview, otomatik API sonuçları uydurma; Data API ancak kota/anahtar/retention ve izin doğrulaması. Envanter: course/module/lesson ID, video ID/URL, channel, konu uyumu, dil, kaynak atfı, editör bilgisi, embed/device test, tarih, revizyon, eksik/engelli. `VIDEO_SOURCE_INVENTORY.md` teslimi. Eski MP4 kayıtları korunur, yeni içerik akışı yalnız YouTube.
