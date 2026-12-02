# Beün Academy — BEÜN Kurumsal Marka, Logo ve Renk Kaynak Sözleşmesi (`brand-source.md`)

- **Paket ID:** `P00-Reference-V5`
- **Sahip:** `@reference`
- **Durum:** `VERIFIED` (Resmi BEÜN SVG/PNG logoları, Kurumsal Kimlik Kılavuzu © 2024 renk/tipografi sayfaları ve Adobe Swatch Exchange `.ase` RGB paleti resmi `beun.edu.tr` sunucularından doğrulandı; V5 white-first `#FFFFFF` token uyumu güncellendi ve `assets/brand/` altına SHA256 kanıtıyla kaydedildi)
- **Tarih:** `2026-11-26`

---

## 1. Doğrulanmış Resmi Kurumsal Kaynaklar (Provenance)

`02_URUN_MARKA_FIGMA.md` içinde belirtilen tüm resmi Zonguldak Bülent Ecevit Üniversitesi (`beun.edu.tr`) kaynakları `2026-11-26` tarihinde gerçek HTTP istekleri ve yerel dosya karşılaştırmasıyla denetlenmiştir:

| Kaynak URL / Yerel Yol | HTTP / Erişim Durumu | İçerik Türü | Doğrulama Özeti |
|---|---|---|---|
| `https://beun.edu.tr/tr/page/kurumsal-logolar` | `HTTP 200 OK` (`273,366` bayt) | Resmi Web Sayfası | Üniversite ana kurumsal logolar sayfası ve `kurumsalkimlik.beun.edu.tr` yönlendirmesi doğrulandı. |
| `https://w3.beun.edu.tr/hakkimizda/kurumsal-logolar.html` | `HTTP 200 OK` (`273,366` bayt) | Resmi Web Sayfası | `logo2024.png` ve kurumsal kimlik portalı bağlantıları doğrulandı. |
| `https://ydyo.beun.edu.tr/genel-bilgiler/kurumsal-kimlik.html` | `HTTP 200 OK` (`182,412` bayt) | Resmi Web Sayfası | Türkçe ve İngilizce resmi `.svg`, `.png`, `.pdf`, `.ai`, `.eps` logo paketleri ve `beunkurumsalkimlik17.09.2024.pdf` bağlantıları doğrulandı. |
| `https://kurumsalkimlik.beun.edu.tr/` | `HTTP 200 OK` (`677,599` bayt) | Resmi Kurumsal Kimlik Portalı | Bölüm `#1 Logo`, `#2 Sözel İşaret`, `#3 Renk` (`icerik/4.1.png`–`4.5.png`, `BEUN_renkler_rgb.ase`), `#4 Tipografi` (`icerik/5.1.png`–`5.2.png`) doğrulandı. |
| `https://cdn3.beun.edu.tr/w3/6454742ec1f7bec87be94ec417a7c213/kurumsallogo.svg` | `HTTP 200 OK` (`17,948` bayt) | Resmi TR Ana Logo (`SVG`) | Vektör katmanları, `<style>` sınıfları (`.cls-1`..`.cls-6`) ve Uzun Mehmet Anıtı `linearGradient` (`anit1`, `anit2`, `anit3`) renk durakları doğrudan XML'den okundu. |
| `C:\Users\yusuf\Downloads\kurumsallogo.png` | Yerel Dosya (`624,742` bayt, `25.11.2026 17:06:56`) | Kullanıcının İndirdiği Resmi PNG | SHA256 hash değeri (`8B6DC5EEAF391E639ACED4B834569006773232E8E8CBF0898113FFAB60D362C7`) resmi `cdn3.beun.edu.tr/.../kurumsallogo.png` ile **bayt bayt (%100) aynı** çıktı. |

---

## 2. `assets/brand/` Altına Kaydedilen Resmi Varlıklar ve SHA256 Kanıt Tablosu

Yalnızca resmi `beun.edu.tr` sunucularından indirilen ve doğrulanan orijinal kurumsal logo dosyaları `c:\Users\yusuf\Desktop\BEUN Academy\assets\brand\` dizinine kaydedilmiştir. Hiçbir yapay/üretilmiş logo oluşturulmamıştır.

| Yerel Dosya Yolu (`assets/brand/`) | Resmi Kaynak URL | Boyut (Bayt) | SHA256 Hash | Açıklama |
|---|---|---|---|---|
| `assets/brand/kurumsallogo-tr.svg` | `https://cdn3.beun.edu.tr/w3/6454742ec1f7bec87be94ec417a7c213/kurumsallogo.svg` (`kurumsalkimlik.beun.edu.tr/kurumsal_logo.svg` ile aynı) | `17,948` | `02B02B5949A23188B80440E8D372E8E5605E14DA0B380EE7AEC8824218BEA139` | Resmi Türkçe Dairesel Ana Logo (`viewBox="0 0 1200 1200"`): Kırmızı dış halka, beyaz "ZONGULDAK BÜLENT ECEVİT ÜNİVERSİTESİ 1924" yazısı, turkuaz-mavi Uzun Mehmet Anıtı ve lacivert kitap sembolü. |
| `assets/brand/kurumsallogo-tr.png` | `https://cdn3.beun.edu.tr/w3/6454742ec1f7bec87be94ec417a7c213/kurumsallogo.png` (ve yerel `C:\Users\yusuf\Downloads\kurumsallogo.png`) | `624,742` | `8B6DC5EEAF391E639ACED4B834569006773232E8E8CBF0898113FFAB60D362C7` | Resmi Türkçe Dairesel Ana Logo yüksek çözünürlüklü şeffaf PNG (Kılavuz notu: raster render gereken yerlerde resmi PNG tercih edilir). |
| `assets/brand/kurumsallogo-en.svg` | `https://cdn3.beun.edu.tr/w3/6454742ec1f7bec87be94ec417a7c213/kurumsallogoen.svg` | `16,370` | `1F2219BDD7572E071DEE5E59414EA815A9C7C06705C9AF0F034F087739F8CEED` | Resmi İngilizce Dairesel Ana Logo ("ZONGULDAK BÜLENT ECEVİT UNIVERSITY 1924"). |
| `assets/brand/kurumsallogo-en.png` | `https://cdn3.beun.edu.tr/w3/6454742ec1f7bec87be94ec417a7c213/kurumsallogoen.png` | `594,440` | `283A0BA95636984B5BE5ABE67AAF807D39CFDE00F229BF5585874096615F79F6` | Resmi İngilizce Dairesel Ana Logo yüksek çözünürlüklü şeffaf PNG. |
| `assets/brand/beun-wordmark-tr.svg` | `https://kurumsalkimlik.beun.edu.tr/indirilenler/logolar/beun/standart_kullanim/lacivert_kirmizi/tr/beun_lacivert_kirmizi.svg` | `10,446` | `3D13354CFB9810BCE7F2F36F34CE741C8879A9144D511BE3C10B29A06DF52AE9` | Resmi Yatay Sözel İşaret (Wordmark `viewBox="0 0 239 76"`): Lacivert (`#0032A0`) ve Kırmızı (`#E30A17`) "BEÜN — ZONGULDAK BÜLENT ECEVİT ÜNİVERSİTESİ". Kompakt mobil header kullanımına uygundur. |
| `assets/brand/beun-wordmark-tr.png` | `https://kurumsalkimlik.beun.edu.tr/indirilenler/logolar/beun/standart_kullanim/lacivert_kirmizi/tr/beun_lacivert_kirmizi.png` | `16,464` | `1A0052867B809796A6060632AA9F167455976B07B2A17043331497CC8C2DA66F` | Resmi Yatay Sözel İşaret (Wordmark) şeffaf PNG. |

---

## 3. Resmi Kurumsal Renk Paleti (SVG + Kılavuz s. 60–62 + `BEUN_renkler_rgb.ase`)

`02_URUN_MARKA_FIGMA.md` kuralı gereği ("Kurum kılavuzu ile dosya farklıysa ikisini kaydet, onaylı varyantı kullan"), hem resmi SVG dosyalarındaki (`kurumsallogo-tr.svg`, `beun-wordmark-tr.svg`) tam `fill` / `stop-color` değerleri hem de Kurumsal Kimlik Kılavuzu (s. 60–62, `icerik/4.1.png`–`4.3.png`) ve resmi `BEUN_renkler_rgb.ase` renk paleti aşağıda eksiksiz kayıt altına alınmıştır.

### 3.1 Kurumsal Ana Renkler (Primary Corporate Colors — Kılavuz Bölüm 4.1 & Resmi SVG)
| Kurumsal Renk Adı | Kılavuz & `.ase` HEX (sRGB) | Resmi SVG (`kurumsallogo-tr.svg`) Değeri | Kılavuz CMYK / Pantone | SVG Katmanı / Kullanım Yeri | Karşılaştırma ve Onaylı Kaynak Notu |
|---|---|---|---|---|---|
| **BEUN Kırmızı** | **`#E30A17`** (`RGB: 227, 10, 23` in `.ase`) | **`#E30A17`** (`.cls-1 { fill: #e30a17; }` ve wordmark `fill="#E30A17"`) | `CMYK: 6 94 96 1` (Kılavuz metninde baskı karşılığı `RGB: 218 41 28` yazsa da Kılavuz HEX satırı, `.ase` ve tüm SVG'ler `#E30A17` kullanır) | Dış Dairesel Halka (`cx=600, cy=600, r=588.8`) ve `BEÜN` Ü noktaları | **Tam Mutabakat (`#E30A17`)**: Dijital sRGB ana kırmızı kaynağı `#E30A17` olarak kilitlenmiştir. |
| **Kurumsal Lacivert (PANTONE 286 C)** | **`#0032A0`** (`RGB: 0, 50, 160` in `.ase` & Kılavuz) | **`#0032A0`** (`.cls-2 { fill: #0032a0; }`, gradient `stop offset="1"`, wordmark `fill="#0032A0"`) | `PANTONE 286 C` · `CMYK: 100 83 2 0` | Kitap sembolü (`SPLINE-6,7,8`), Uzun Mehmet Anıtı gölge konturları (`SPLINE,3,5`) ve `BEÜN` ana harfleri | **Tam Mutabakat (`#0032A0`)**: Tüm resmi kaynaklarda birebir aynıdır. |
| **Kurumsal Turkuaz — Ana (PANTONE 3125 C)** | **`#00AEC7`** (`RGB: 0, 174, 199` in `.ase` & Kılavuz s. 60) | **`#00B1D8`** (`RGB: 0, 177, 216` — `anit1/2/3` gradient `stop offset="0.5"`) | `PANTONE 3125 C` · `CMYK: 74 5 21 0` | Uzun Mehmet Anıtı üç kulesinin (`SPLINE-9,2,4`) ana gövde turkuazı | Kılavuz/ASE düz renk standardı **`#00AEC7`**, SVG gradyan orta durağı **`#00B1D8`**'dir. İkisi de kayıtlıdır; düz UI yüzey/ikon kaynağında kılavuz standardı `#00AEC7`, anıt gradyanında `#00B1D8` kullanılır. |
| **BEUN Turkuaz — Açık Vurgu (Aqua)** | **`#00FFFF`** (`RGB: 0, 255, 255` in `.ase` & Kılavuz s. 60) | **`aqua` (`#00FFFF`)** (`anit1/2/3` gradient `stop offset="0.2"`) | `CMYK: 57 0 15 0` | Uzun Mehmet Anıtı sol ışık yansıması (`stop 0.2`) | **Tam Mutabakat (`#00FFFF`)**: Yalnızca anıt gradyanında veya koyu zeminde parlak vurgu durağı olarak kullanılır; açık zeminde tek başına metin/buton rengi yapılmaz (kontrast nedeniyle). |
| **Kurumsal Mavi (PANTONE 2728 C)** | **`#0047BB`** (`RGB: 0, 71, 187` in `.ase` & Kılavuz s. 60) | **`#0043D7`** (`RGB: 0, 67, 215` — `anit1/2/3` gradient `stop offset="0.8"`) | `PANTONE 2728 C` · `CMYK: 94 72 0 0` | Uzun Mehmet Anıtı turkuazdan laciverte geçiş durağı | Kılavuz/ASE düz renk standardı **`#0047BB`**, SVG gradyan durağı **`#0043D7`**'dir. |
| **Kurumsal Beyaz** | **`#FFFFFF`** (`RGB: 255, 255, 255`) | **`#FFFFFF`** (`.cls-3 { fill: #fff; }`) | — | İç daire (`r=405.4`) ve halka üzerindeki üniversite adı + `1924` kuruluş yılı | **Tam Mutabakat (`#FFFFFF`)**. |

### 3.2 Kurumsal Yardımcı ve Nötr Renkler (Secondary Colors — Kılavuz Bölüm 4.2 & 4.3, s. 61–62 & `.ase`)
| Pantone / Kılavuz Adı | Doğrulanmış HEX | sRGB (`R, G, B`) | CMYK | Tasarım Sistemi Önerilen Rolü |
|---|---|---|---|---|
| `PANTONE 8602 C` (Koyu Antrasit) | `#3D3A3E` | `61, 58, 62` | `68 61 52 58` | Nötr koyu metin / başlık yardımcı tonu |
| `PANTONE Cool Gray 11 C` | `#53565A` | `83, 86, 90` | `63 51 46 40` | İkincil metin (`text.secondary`) / inaktif ikon referansı |
| `PANTONE Silver 10077 C` | `#A6A9AA` | `166, 169, 170` | `38 27 28 6` | Soluk metin (`text.muted`) / kenarlık referansı |
| `PANTONE 10102 C` (Açık Gri) | `#C3C5C4` | `195, 197, 196` | `27 18 21 2` | Ayırıcı (`divider`) / pasif kontrol sınırı |
| `PANTONE 555 C` (Kurumsal Yeşil) | `#28724F` | `40, 114, 79` | `83 31 76 20` | Semantik `success` (Doğrulanmış ders/quiz başarısı) için kurumsal uyumlu baz |
| `PANTONE Orange 021 C` | `#FE5000` | `254, 80, 0` | `0 78 94 0` | Semantik `warning` / dikkat vurgusu için kurumsal baz |
| `PANTONE Yellow C` | `#FEDD00` | `254, 221, 0` | `3 9 92 0` | Rozet / streak / ödül vurgusu (koyu metin ile) |
| `PANTONE 10123 C` (Altın) | `#C99403` | `201, 148, 3` | `19 40 100 8` | Başarım / XP madalya vurgusu |
| `PANTONE 8965 C` (Bronz) | `#A96D2F` | `169, 109, 47` | `26 56 86 19` | Başlangıç seviye rozet / yardımcı metalik ton |

---

## 4. F1 Tasarım Sistemi İçin Semantik Token Eşleme Sözleşmesi (WCAG 2.2 AA Kontrast Uyumlu)

`02_URUN_MARKA_FIGMA.md` uyarınca: **Resmi source renkleri (`brand.*.source`) hiç değiştirilmeden sabit tutulur; kullanıcı arayüzündeki okunabilir ve erişilebilir (WCAG 2.2 AA: normal metin `≥ 4.5:1`, büyük metin ve anlamlı UI sınırı/focus `≥ 3:1`) etkileşim renkleri ayrı semantik token adlarıyla türetilir.** Eski AXON mor/lavanta rengi kesinlikle kullanılmaz.

| Semantik Token Ailesi | Light Mod Değeri | Dark Mod Değeri | Kaynak & Kontrast Gerekçesi |
|---|---|---|---|
| `brand.red.source` | `#E30A17` | `#E30A17` | Resmi BEÜN Kırmızısı (değiştirilemez kaynak). Beyaz (`#FFFFFF`) üzerinde kontrast oranı **`4.84:1`** (`≥ 4.5:1` AA geçer). |
| `brand.turquoise.source` | `#00AEC7` | `#00AEC7` | Resmi BEÜN Kılavuz Turkuazı (`PANTONE 3125 C`, değiştirilemez kaynak). |
| `brand.turquoise.svgStop` | `#00B1D8` | `#00B1D8` | Resmi SVG Uzun Mehmet Anıtı `0.5` gradyan durağı. |
| `brand.navy.source` | `#0032A0` | `#0032A0` | Resmi BEÜN Laciverti (`PANTONE 286 C`, değiştirilemez kaynak). Beyaz üzerinde kontrast oranı **`9.85:1`** (AAA geçer). |
| `brand.blue.source` | `#0047BB` | `#0047BB` | Resmi BEÜN Mavisi (`PANTONE 2728 C`). Beyaz üzerinde kontrast oranı **`7.52:1`** (AAA geçer). |
| `accent.primary` | `#007A8C` (veya koyu mavi-turkuaz `#006B7D`) | `#00C4E0` (veya `#22D3EE`) | `brand.turquoise.source` (`#00AEC7`) beyaz metinle yalnızca `2.67:1` kontrast verir. Bu nedenle Light modda beyaz metin (`accent.onPrimary: #FFFFFF`) ile **`≥ 4.8:1` AA kontrast** sağlayan koyulaştırılmış resmi turkuaz türevi (`#007A8C`, kontrast **`4.96:1`**) veya `brand.navy.source` (`#0032A0`) kullanılır. Dark modda koyu yüzey (`#0B111E`) üzerinde `#00C4E0` **`9.4:1`** kontrast sağlar. |
| `accent.onPrimary` | `#FFFFFF` | `#06131A` | `accent.primary` üzerindeki metin/ikon rengi (`≥ 4.5:1` garanti). |
| `accent.secondary` | `#0032A0` | `#5B8DEF` | Kurumsal lacivert (`brand.navy.source`) bazlı ikincil aksan. |
| `accent.brandHighlight` | `#E30A17` | `#FF4D58` | Kurumsal kırmızı (`brand.red.source`) bazlı seçilmiş kurumsal vurgu. **Kural:** Semantik `danger` (hata/silme) durumundan ikon ve bağlamla ayrılır. |
| `accent.subtle` | `#E6F7FA` | `#0D2A33` | Seçili chip, aktif ders satırı veya bilgi kutusu için hafif turkuaz arka plan tonu. |
| `canvas` | `#FFFFFF` | `#0B0F17` | Sayfa ana arka planı (V5 White-first: saf beyaz `#FFFFFF` ana canvas; Dark: doğrudan invert edilmemiş derin nötr koyu yüzey). |
| `surface` | `#FFFFFF` | `#131A26` | Kart (`CourseCard`, `ContinueCard`), liste satırı ve ana içerik yüzeyi. |
| `surfaceElevated` | `#FFFFFF` | `#1C2536` | Bottom sheet, dialog ve yükseltilmiş menü yüzeyi. |
| `surfaceMuted` | `#F6F7F8` | `#172030` | İkincil nötr yüzey, input arka planı (`SearchField`), skeleton ve pasif chip yüzeyi (`09_MOTION_ADAPTIVE_UI.md` & `src/design-system/tokens/colors.ts` uyumlu). |
| `text.primary` | `#171A1C` | `#F3F6FA` | Birincil başlık ve gövde metni (`canvas`/`surface` üzerinde `> 16:1` kontrast). |
| `text.secondary` | `#4B5563` (`#53565A` Cool Gray 11 C uyumlu) | `#A3B1C6` | Yardımcı açıklama, modül/süre bilgisi (`≥ 5.5:1` kontrast). |
| `text.muted` | `#596270` | `#7A899F` | İkincil ipucu ve zaman damgası (`≥ 4.5:1` kontrast). |
| `border.subtle` / `divider` | `#E5E7EA` | `#232F42` | İnce kart sınırı ve liste ayırıcı çizgi (`1dp`). |
| `focus` | `#007A8C` (`2dp` ring) | `#00E5FF` (`2dp` ring) | Klavye / erişilebilirlik odak halkası (`≥ 3:1` yüzey kontrastı). |
| `success` | `#1E7E48` (`#28724F` Pantone 555 C bazlı) | `#34D399` | Doğrulanmış (`VERIFIED`) ders/quiz/XP durumu. |
| `warning` | `#C84B00` (`#FE5000` Orange 021 C türevi) | `#FBBF24` | `PENDING` ("Senkronizasyon bekliyor") ve dikkat uyarıları. |
| `danger` | `#C81E1E` | `#F87171` | Form doğrulama hatası, ağ hatası ve yıkıcı eylem (`brand.red.source` kurumsal logosundan bağımsız semantik hata). |
| `info` | `#0047BB` (`Pantone 2728 C`) | `#60A5FA` | Bilgilendirme banner ve ipucu durumu. |
| `glass.tint` / `glass.edge` / `glass.fallback` | `rgba(255,255,255,0.72)` / `rgba(0,174,199,0.22)` / `#FFFFFF` | `rgba(19,26,38,0.78)` / `rgba(0,196,224,0.24)` / `#131A26` | F2 navigasyon kapsülü: minimal kurumsal turkuaz/nötr tint, belirgin kenar (`edge`) ve Reduce Transparency açıkken tam opak `fallback`. |

---

## 5. Kurumsal Tipografi ve Mobil Platform Font Stratejisi

Kurumsal Kimlik Kılavuzu Bölüm 5 (`icerik/5.1.png` ve `5.2.png`, s. 67–68/258) iki resmi yazı tipi ailesi tanımlamaktadır:
1. **Kurumsal Yazı Tipi 1 — `Hurme Geometric Sans No1` (s. 67):** Kurumsal dairesel logoda ve üniversite web başlıklarında kullanılan geometrik sans-serif fonttur. Ticari lisans gerektirdiği için **lisans doğrulaması olmadan mobil uygulama paketine (`.ttf`/`.otf`) gömülmez**.
2. **Kurumsal Yazı Tipi 2 — `Montserrat` (s. 68):** Kılavuzda *"kurumsal ana logonun alternatif versiyonunda, birim isimleri ile kullanımında, sözel işarette, dijital ve basılı medyada"* resmi ikinci kurumsal font olarak seçilmiştir. Açık kaynaklı (SIL Open Font License - OFL) olup tüm Türkçe karakterleri (`Ğğ, İı, Öö, Şş, Üü, Çç`) destekler.
3. **Mobil Uygulama (`F1`) Uygulama Kararı:**
   - **Okunabilirlik ve Apple HIG Doğallığı İçin Gövde / UI Metinleri:** iOS'ta doğrudan işletim sisteminin yerel fontu (`System` / `SF Pro` — **Apple SF Pro font dosyaları Android'e kesinlikle kopyalanmaz**), Android'de yerel sistem fontu (`Roboto` / `System`).
   - **Kurumsal Başlık / Vurgu Uyumu:** İstenirse F1 tasarım sistemi `Montserrat` (OFL lisanslı) fontunu yalnızca ekran/kart başlıklarında (`display`, `pageTitle`, `sectionTitle`) veya tamamında sistem fontunu (`System`) kullanabilir; her iki seçenekte de Türkçe diakritik, `tabular-nums` ve `%200` erişilebilirlik ölçeklemesi zorunludur.

---

## 6. Marka Kullanım İzni ve Yasal Uyarı Sözleşmesi
- **Kurumsal Onay Kapısı:** Zonguldak Bülent Ecevit Üniversitesi (`BEÜN`) adı, dairesel arması (`1924`), Uzun Mehmet Anıtı amblemi ve `BEÜN` sözel işareti üniversitenin resmi kurumsal varlıklarıdır.
- **Geliştirme vs. Mağaza Yayını:** Bu depodaki (`assets/brand/`) resmi logolar yalnızca **Beün Academy** projesinin geliştirme, kurum içi sunum ve doğrulama süreçleri için resmi `beun.edu.tr` kaynaklarından alınmıştır. Üniversite yönetiminden / Kurumsal İletişim Koordinatörlüğünden **resmi yazılı yayın ve marka kullanım onayı alınmadan** uygulama Google Play Store, Apple App Store veya açık web üzerinde "Resmi Üniversite Uygulaması" iddiasıyla yayınlanamaz.
