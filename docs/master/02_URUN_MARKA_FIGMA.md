# 02 | Beün Academy ürün, kurumsal marka ve Figma araştırma sözleşmesi

## Ürün kapsamı ve sınırları
Beün Academy, Android/iOS üzerinde öğrencilerin gerçek kursları keşfettiği, modül ve dersleri takip ettiği, metin/video/kod/görsellerden öğrendiği, quiz çözdüğü, doğrulanmış ilerleme ve ödüller aldığı mobil eğitim uygulamasıdır. Türkçe varsayılan; İngilizce eklenebilir. Başlangıç alanları yazılım, bilişim, bilgisayar bilimleri, AI, siber güvenlik ve dijital beceriler; kategori yapısı veriyle genişler. Önceki AXON ürün kararları öğrenme kapsamına referanstır, eski kod değildir. Beün AI web/RAG/Ollama ürünü ve OpenAtlas ayrı; bunlara dokunma. Eğitimlerin ücretsiz olduğu eski ürün tercihidir; satış, ücretli abonelik, fake reviews ve checkout ekleme. Üniversite hesabına özel erişim veya açık kayıt kararı doğrulanmadığı için staging'de izole test kullanıcısı; production erişim politikası açık onay. Kurum SSO'su, OBS entegrasyonu ve resmi sertifika yetkisi varmış gibi davranma. 

**Ana yolculuk:** splash/session restore → onboarding/auth → Ana Sayfa → kategori/arama → kurs detayı → kayıt/müfredat → ders → quiz → verified receipt/XP → Öğrenimim'den devam. İkincil yollar: kaydet, not, takvim, hedef, bildirim, ayarlar. Studio/yönetim ancak yetkili içerik rolü varsa; öğrenci ana nav'ında değil. Her kontrol gerçek işlev; olmayan özellik gizlenir veya açıklanır, fake CTA yok. Empty, loading, offline, pending ve error birbirinden farklıdır. Hesap ve tüm private data doğru kullanıcıyla ilişkilendirilir.

## Yeni Figma (tek ana layout referansı)
https://www.figma.com/design/7XPNcKUMqDzvQZZnXMZoCs/Online-Course-Mobile-Design-App--Community-?m=auto&is-community-duplicate=1&fuid=1474794405704217816

**File key**: `7XPNcKUMqDzvQZZnXMZoCs`. Önceki Sideskills/AXON node haritasını kullanma. Bu yeni dosyada önceki görüşmede gerçek Figma metadata çağrısı şu page ve frame'leri döndürdü:

| Node | Ad | Kanıt |
|---|---|---|
| 1:2 | Thumbnail | Top-level page |
| 5157:7 | Rules | Top-level page |
| 1:3 | Design Area | Top-level page |
| 5157:36 | Design | 5050 × 8734 geniş tasarım alanı |
| 0:1 | Style Guide | Top-level page, ikon variant grupları görüldü |
| 5157:190 | Clip path group | 375 × 1008 mobil kompozisyon |
| 5157:291 | Clip path group | 375 × 812 mobil kompozisyon |
| 5157:165 | Vector | 335 × 52 öğe; x=20 (ilk kompozisyon lokal x) |
| 5157:148 | Group | 335 × 150 öğe; x=20 |
| 5157:59 | Group | 240 × 230 öğe; x=20 |

Bunlar gerçek metadata ölçüleridir, öğelerin semantik adı/piksel görünümü doğrulanmadı. Design frame birçok flatten/vector grubu içeriyor; font ve renk isimlerini text layer'dan bulamayabilirsin. Screenshot çağrısı Starter kota sınırına takıldı. Bu yüzden referansın bütün ekranlarını gördüğünü iddia etme. Figma içeriğini olduğu gibi değiştirme; araştırma salt okunur. Kullanıcının yerel .fig export'u veya ekran görüntüleri varsa lisans/erişimle kullan. `VISUAL_REFERENCE_PENDING` gerçek görsel kanıt bekler.

### @reference karakter promptu ve geniş teslim
"Sen bir mobile design researcher ve Figma design systems analyst'sin. Önce Rules, Design Area ve Style Guide'ı keşfedersin; flatten vektörleri editable text veya anlamlı component sanmazsın. Her mobil kompozisyonu görsel kanıtla tanımlar, gerçek node ID ve ölçü ile eşlersin. Erişim dışı ayrıntı uydurmazsın. BEÜN markası ile içerik tasarımı ve Apple materyal davranışını ayrı tutarsın. Tek bir tekrar kullanılabilir referans haritası üretirsin, her worker'ın aynı dosyayı yeniden taramasını engellersin."

Figma MCP'de önce top-level metadata, sonra Rules ve Design Area alt frame özetleri; Style Guide'da gerçekten kullanılan alt bileşenler. Büyük XML dump'ını her ajana verme: ilk seviye frame listesi çıkar; node başına bir küçük screenshot/ölçü paketi. `get_design_context` kullanmadan önce kurulu figma-design-to-code SKILL.md oku; tool destekliyorsa gerçek node. Yalnız ihtiyacı karşılayan ölçüde çağrı. Raster veya vektör kaynaklı belirsizliklerde açıkça approximate. Thumbnail veya cover tüm ekran kabulü değildir. Her ekranın adı, frame ID, boyut, insets, page padding, tipografi, renk, kart anatomisi, hiyerarşi, icons, interactions, component states, Figma flow/prototype varsa bağlantısı; görsel kanıt linki ve kaynak tarihini `reference-map.md`'ye yaz. Kaynak görsel/ikon lisansını denetle; demo fotoğraf ve ticari varlıkları otomatik bundle'a koyma. Uygulama Figma'yı screenshot olarak render etmeyecek; gerçek accessible componentler kuracak.

**Tasarım kaynak sırası:** (1) Bu Figma = içerik düzeni ve öğrenme kompozisyonu. (2) Üniversitenin kimliği = logo/renk. (3) Apple HIG = materyal/optik hizalama/navigasyon/hareket. (4) Android/iOS platform gereksinimi = davranış, erişilebilirlik, lifecycle. Çelişkide erişilebilirlik ve gerçek ürün fonksiyonu öncelikli; Figma'daki 4 tab veya ücretli kart gibi olası öğeleri ürün kapsamını değiştirmeden uyarla. 

## Kurumsal logo ve renk paleti
Doğrulanmış kaynaklar:
- https://beun.edu.tr/tr/page/kurumsal-logolar
- https://w3.beun.edu.tr/hakkimizda/kurumsal-logolar.html
- https://ydyo.beun.edu.tr/genel-bilgiler/kurumsal-kimlik.html (Türkçe/İngilizce SVG, PNG ve kılavuz bağlantıları)
- https://kurumsalkimlik.beun.edu.tr/ (kurumsal kimlik kılavuzu; erişim ayrıca doğrulanacak)
- https://cdn3.beun.edu.tr/w3/6454742ec1f7bec87be94ec417a7c213/kurumsallogo.svg (kurum sayfasındaki TR SVG bağlantısı; bu plan hazırlanırken dosya içeriğine erişilemedi)

Üniversitenin resmi açıklamasında güncel logonun dış halkası kırmızı, Uzun Mehmet Anıtı turkuaz; kitap eğitim sembolü. Kurumun kuruluş yılı olarak 1924 kullanılır. Önceden paylaşılan kullanıcı logosunun gerçek dosyası bu planda bulunamadı. Logo tasarlama veya geometri/renk uydurma. Kullanıcının sağladığı yetkili orijinal dosyayı, resmi SVG/PNG ile kıyasla. Üniversite markası için izin doğrulanmadan resmi ürün olduğunu iddia etme, mağaza yayını yapma.

### Semantik palet kuralı
Kırmızı ve turkuaz gerçek kurumsal renk kaynaklarıdır. **Kesin kurumsal RGB/HEX doğrulanmamış; bu belgede rastgele HEX resmi diye verilmez.** F1 ajanı kılavuzdaki ekran renk değerlerini (sRGB) veya resmi SVG fill değerlerini okuyup source path/hash/tarih ile `brand-source.md`'ye kaydeder. Logo içindeki antialias pikseli renk sanma; SVG ve kılavuz öncelikli. Kurum kılavuzu ile dosya farklıysa ikisini kaydet, onaylı varyantı kullan. RGB/CMYK/Pantone farklı kullanım ortamlarıdır; otomatik dönüşümü kesin kurum rengi gibi sunma. 

| Token ailesi | Tasarım kullanımı |
|---|---|
| `brand.red.source` | Resmi logonun kırmızısı; kurumsal vurgu, seçilmiş kurumsal aksan |
| `brand.turquoise.source` | Resmi turkuaz; ana CTA/aktif tab için kontrastı yeterliyse ana aksan |
| `accent.primary`, `accent.onPrimary` | Resmi turkuazdan türetilmiş, okunabilir interaktif renkler; gerektiğinde koyulaştırılmış türev |
| `accent.secondary`, `accent.subtle` | Kırmızıdan veya turkuazdan ölçülü vurgu; red ve danger ayrı semantik |
| `canvas`, `surface`, `surfaceElevated`, `surfaceMuted` | Light: sıcak/soğuk nötr beyaz; dark: nötr koyu yüzey, doğrudan invert yok |
| `text.primary`, `.secondary`, `.muted`, `.onAccent` | İçerik ve kontrol hiyerarşisi, gerçek kontrast |
| `border.subtle`, `divider`, `focus`, `disabled` | Hafif separator, belirgin focus, okunaklı durum |
| `success`, `warning`, `danger`, `info` | Marka renginden bağımsız anlam; ikon/metin ile de göster |
| `glass.tint`, `.edge`, `.fallback` | Platform materyalinde minimal tint; arka plan kontrastına uyum |

Geçici UI geliştirme gerekiyorsa `BRAND_SOURCE_PENDING` adıyla yalnız dev tokenları, ayrı işaretli ve değiştirilebilir; eski AXON moru kullanılmaz. Resmi source renklerini değiştirmeden tut, etkileşim türevlerini ayrı isimlendir. Kontrast hedefi normal metin 4.5:1, büyük metin 3:1, anlamlı UI sınırı/focus 3:1; görsel renk tek anlam taşımaz. Light/dark/system, high contrast/reduce transparency. Font: Apple hissi için iOS system type veya kurumsal kılavuza uygun lisanslı font; Android'de uyumlu system/tek lisanslı aile, Türkçe İ/ı/ş/ğ/ü/ö/ç. Eski Manrope ancak marka onayı ve yeni Figma tipografi uyumuyla seçilir; SF Pro font dosyasını Android'e kopyalama.

### Tasarım başlangıç hedefleri (Figma ölçüsü değil, kalibrasyon)
375 pt/dp sınıfı referans; 320/360/390/430 ve tablet adaptive. 4 birim ritim; page 16–20; bölüm 20–32; kart 12–16; kontrol 44pt iOS, 48dp Android dokunma alanı. Tipografi örnek scale 12 caption, 14 label, 16 body, 18 card title, 22 section, 28 page, 34 display; erişilebilir sistem ölçeği, line height ve platform font metrikleriyle doğrula. Radius control 12–16, card 16–24, sheet 24–32, capsule full; bunlar öneri, Figma/Apple platform geometrisini ölç. Ağır gölge ve kutu içinde kutu yok; cam navigasyon/controls katmanında, içerik opak. Native list ve normal metin editoryal sadelik. Gerçek kurs kapağı yoksa temiz placeholder, sahte kurs değil. Kısa TR copy: 'Devam et', 'Tekrar dene', 'Kaydedildi', 'Cihazda saklandı', 'Senkronizasyon bekliyor'. 

## Ürün dışı veya ayrıca karar gerektiren özellikler
Chatbot/RAG, sosyal ağ ve mesajlaşma, ücretli kurs, resmi diploma/sertifika, kurum SSO/OBS, herkese açık kayıt, öğretim üyesi yayını, push notification sağlayıcıları, offline video DRM ve telif, çok dilli içerik. Sadece işlev ve izin gerçekten tanımlanırsa kapsamına al. Figma'da görüntü olması yeterli değil. Temel mobil uygulama bu ekler olmadan tamamlanabilir. Kullanıcı tarafından paylaşılan önceki özgün maskot bulunursa lisans ve marka uyumunu kontrol et; Beün için yeni maskotu otomatik üretme, eski AXON maskotunu taşımayı varsayma. MASCOT_REFERENCE_PENDING durumunda bile ürün çalışır.
