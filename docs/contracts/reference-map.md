# Beün Academy — Figma Tasarım Referans Haritası ve Mobil Kompozisyon Sözleşmesi (`reference-map.md`)

- **Paket ID:** `P00-Reference`
- **Sahip:** `@reference`
- **Durum:** `LOCKED_WITH_VISUAL_REFERENCE_PENDING` (Gerçek Figma metadata node ve ölçüleri doğrulandı; canlı MCP screenshot/design-context çağrıları worker sandbox kısıtı ve Starter kota sınırı nedeniyle `VISUAL_REFERENCE_PENDING` olarak işaretlendi)
- **Tarih:** `2026-11-26`
- **Figma Dosya Anahtarı (File Key):** `7XPNcKUMqDzvQZZnXMZoCs`
- **Figma Kaynak URL:** `https://www.figma.com/design/7XPNcKUMqDzvQZZnXMZoCs/Online-Course-Mobile-Design-App--Community-?m=auto&is-community-duplicate=1&fuid=1474794405704217816`

---

## 1. Araç, Skill ve MCP Erişim Kanıtı (Provenance & Tool Audit)

### 1.1 Okunan Kurulu Skill ve Şemalar
| Kaynak Türü | Dosya / Konum | Durum | Uygulama Notu |
|---|---|---|---|
| Figma Skill | `C:\Users\yusuf\.gemini\config\plugins\figma\skills\figma-design-to-code\SKILL.md` | **DOĞRULANDI (Okundu)** | `get_design_context` çağrılarında `skillNames="figma-design-to-code"` zorunluluğu, sparse yanıt yönetimi, statik varlık indirme ve native layout adaptasyon kuralları incelendi. |
| Figma Skill | `C:\Users\yusuf\.gemini\config\plugins\figma\skills\figma-use\SKILL.md` | **DOĞRULANDI (Okundu)** | Salt okunur araştırma kuralları, sayfa bağlamı (`setCurrentPageAsync`) ve geniş okumalarda yalnızca `id, name, type` döndürme disiplini incelendi. |
| Figma Referans | `C:\Users\yusuf\.gemini\config\plugins\figma\skills\figma-use\references\working-with-design-systems\wwds.md` | **DOĞRULANDI (Okundu)** | Temsili Figma katmanları (flatten vector / group) ile üretim kodundaki erişilebilir, semantik bileşenler arasındaki çeviri katmanı kuralları uygulandı. |
| MCP Şemaları | `C:\Users\yusuf\.gemini\antigravity\mcp\figma_figma\{instructions.md,get_metadata.json,get_design_context.json,get_screenshot.json,get_variable_defs.json}` | **DOĞRULANDI (Okundu)** | `figma_figma` (`https://mcp.figma.com/mcp`, `figma_prod@2_2_208`) şema parametreleri denetlendi. |
| Opsiyonel Skill'ler | `design-review`, `apple-design`, `skill-source-audit` | **KURULU DEĞİL** | `C:\Users\yusuf\.gemini` ve `C:\Users\yusuf\.agents` taramasında bu isimlerde yerel `SKILL.md` bulunmadı; `03_SKILL_KATALOGU.md` uyarınca resmi Apple HIG ve React Native Accessibility ilkeleri esas alındı. |

### 1.2 Canlı Figma MCP Çağrı Durumu ve `VISUAL_REFERENCE_PENDING` Kaydı
- **Gerçekleşen Durum:** Swarm worker çalışma zamanında `figma_figma` MCP sunucusu doğrudan araç listesinde (`mcp_figma_figma_*`) açık değildir ve `list_resources(ServerName="figma_figma")` çağrısı `Encountered error in tool execution: server figma_figma is not allowed in this context` yanıtını döndürmüştür. Ayrıca `02_URUN_MARKA_FIGMA.md` içinde kayıtlı önceki oturumda `get_screenshot` çağrısı Figma Starter plan kota sınırına takılmıştır.
- **Dürüstlük İlkesi:** Tekrar döngüsüne girilmemiş, erişim dışı hiçbir node ID, metin katmanı veya piksel rengi uydurulmamıştır. Doğrulanmış gerçek metadata node'ları kesin (`VERIFIED_METADATA`), vektör/grup kutu geometrisinden çıkarılan yerleşim oranları yaklaşık (`approximate`), görsel screenshot bekleyen detaylar ise `VISUAL_REFERENCE_PENDING` olarak işaretlenmiştir.
- **Yasaklı Eski Referanslar:** Önceki AXON mor/lavanta paleti ve eski Sideskills Figma node haritası **kesinlikle kullanılmamıştır ve tüm F1–F5 paketlerinde yasaktır**.

---

## 2. Doğrulanmış Figma Dosya Yapısı ve Gerçek Node Haritası (`7XPNcKUMqDzvQZZnXMZoCs`)

### 2.1 Top-Level Sayfalar (Pages) ve Ana Çerçeveler
| Node ID | Katman Adı | Figma Türü | Boyut (W × H px) | Kanıt Durumu | Rolü ve İçerik Özeti |
|---|---|---|---|---|---|
| `1:2` | `Thumbnail` | `PAGE` | — | `VERIFIED_METADATA` | Community kapak sayfası. **Kural:** Thumbnail/cover görüntüsü tüm ekranların kabul kriteri değildir. |
| `5157:7` | `Rules` | `PAGE` | — | `VERIFIED_METADATA` | Dosya kullanım kuralları ve şablon açıklamaları sayfası. |
| `1:3` | `Design Area` | `PAGE` | — | `VERIFIED_METADATA` | Tüm mobil ekran kompozisyonlarını barındıran ana tasarım sayfası. |
| `5157:36` | `Design` | `FRAME` (Canvas Container) | `5050 × 8734` | `VERIFIED_METADATA` | `1:3 Design Area` içindeki ana tasarım çalışma alanı; mobil kompozisyonları ve flatten vektör gruplarını içerir. |
| `0:1` | `Style Guide` | `PAGE` | — | `VERIFIED_METADATA` | İkon varyant grupları ve stil referanslarını barındıran sayfa. |

### 2.2 Doğrulanmış Mobil Kompozisyonlar ve Alt Öğe Ölçüleri (`5157:36` İçinde)
| Node ID | Katman Adı | Figma Türü | Boyut (W × H px) | Lokal X / Konum | Kanıt Durumu | Mimari Yorum ve F1–F5 Eşlemesi |
|---|---|---|---|---|---|---|
| `5157:190` | `Clip path group` | Mobil Kompozisyon | `375 × 1008` | İlk kompozisyon | `VERIFIED_METADATA` | **Uzun Kaydırılabilir Mobil Ekran (Home / Discovery Feed referansı):** `375 pt` genişlik tabanı, standart `812 pt` görünüm alanını aşan `1008 px` dikey akış (scroll feed). |
| `5157:291` | `Clip path group` | Mobil Kompozisyon | `375 × 812` | İkinci kompozisyon | `VERIFIED_METADATA` | **Standart Sabit Viewport Mobil Ekran (`375 × 812` iPhone X/11/12/13 Mini sınıfı):** Tam ekran görünüm (Onboarding / Course Detail / Learning veya Tab root referansı). |
| `5157:165` | `Vector` | İç Öğe (Header / Search / Control Bar) | `335 × 52` | `x = 20` | `VERIFIED_METADATA` (`approximate` semantik) | `375 px` ekran içinde sol ve sağdan **`20 px` yatay sayfa boşluğu** (`375 - 335 = 40 px` → `20 px` sol + `20 px` sağ). `52 px` yükseklik: arama çubuğu (`SearchField`), üst başlık barı veya birincil CTA/segment yüksekliği. |
| `5157:148` | `Group` | İç Öğe (Hero / Continue Learning / Banner Card) | `335 × 150` | `x = 20` | `VERIFIED_METADATA` (`approximate` semantik) | Tam genişlikli (`335 px`, `x = 20`) yatay ana kart. Beün Academy'de **Continue Learning (`ContinueCard`)** veya öne çıkan kategori/kurs özet kartı için temel geometri (`335 × 150`, oran ~`2.23:1`). |
| `5157:59` | `Group` | İç Öğe (Rail Course Card) | `240 × 230` | `x = 20` | `VERIFIED_METADATA` (`approximate` semantik) | Yatay kaydırılabilir kurs şeridi (**Horizontal Course Rail `CourseCard`**) öğesi. `240 px` genişlik sayesinde `375 px` ekranda (`x = 20` başlangıçla) ilk kart tam görünürken ikinci kartın ~`95–103 px` kısmı sağdan görünerek ("peek" etkisi) yatay kaydırma ipucu verir. |

> **Önemli Flatten Vektör Uyarısı:** `5157:36` (`Design`) içindeki birçok öğe `Clip path group`, `Group` ve flatten `Vector` olarak yapılandırılmıştır. Bu katmanlar Figma'da düzenlenebilir metin (`TEXT`) veya Auto-Layout `COMPONENT` olarak değil, düzleştirilmiş vektör yolları olarak yer aldığından; F1–F5 ajanları bu öğeleri SVG/resim olarak kopyalamayacak, yukarıdaki **gerçek kutu ölçülerini (`375` taban, `20dp` yatay margin, `335×52` kontrol barı, `335×150` geniş kart, `240×230` rail kartı)** gerçek erişilebilir React Native bileşenlerine dönüştürecektir.

---

## 3. Bilgi Mimarisi (IA) Karşılaştırması: Yeni Figma vs. Beün Academy 5 Sekme Kararı

Topluluk Figma şablonu (`Online Course Mobile Design App - Community`) ticari bir online kurs pazaryeri kurgusuna sahipken, **Beün Academy** Zonguldak Bülent Ecevit Üniversitesi öğrencilerine yönelik **tamamen ücretsiz, reklamsız, doğrulanmış ilerleme (verified receipt/XP) odaklı akademik bir öğrenme ürünüdür**.

### 3.1 Navigasyon Sekme Yapısı Fark Analizi
| Boyut | Figma Şablonu (Community Referansı) | Beün Academy Üretim Kararı (Kilitli 5 Sekme) | Uyarlama Kuralı (`DESIGN_ADAPTATION`) |
|---|---|---|---|
| **Alt Bar Sekme Sayısı** | Tipik 4 sekme (Home, Explore/Search birleşik, My Courses, Profile/Account) | **5 Sekme:** `Ana Sayfa` · `Keşfet` · `Öğrenimim` · `Kaydedilenler` · `Arama` | Alt navigasyon 5 optik eşit hedefe bölünür. `Arama` ve `Kaydedilenler` birinci sınıf sekmedir. |
| **Profil / Hesap Konumu** | Alt barda ayrı sekme olarak yer alabilir | **Üst Header / İkincil Route (`profile`, `settings`)** | `Ana Sayfa` ve ilgili ekranların sağ/sol üst header alanında Avatar/Profil ve Bildirim aksiyonu olarak açılır; alt bar sekmesi işgal etmez. |
| **Ücret / Satın Alma / Checkout** | Kurs kartlarında fiyat etiketi (`$`), sepet, ödeme/checkout, indirim kuponu veya promosyon banner'ı bulunabilir | **TAMAMEN HARİÇ (Ücretsiz Akademik Ürün)** | Hiçbir kartta fiyat, indirim, "Satın Al", sepet veya ödeme akışı yer almaz. Yerine **Modül/Ders sayısı, Süre, Zorluk seviyesi veya İlerleme yüzdesi (`%`)** gösterilir. |
| **Yorum / Puan / Fake İstatistik** | Sabit yıldız puanı (`4.8 ★`), sahte öğrenci sayısı (`12k students`), yorum listesi | **TAMAMEN HARİÇ (No Fake Reviews / Stats)** | Backend'de gerçek doğrulanmış veri alanı yoksa yıldız/yorum/öğrenci sayısı **gösterilmez**. |
| **Kayıt ve Başlama Eylemi** | "Buy Now" / "Enroll ($)" | **"Kursa Kaydol" / "Başla" / "Devam Et"** | Tek birincil CTA (`accent.primary`), kayıtlıysa doğrudan son kalınan derse yönlendirir. |

### 3.2 Beün Academy 5 Sekme (Tab) ve İkincil Route Eşleme Tablosu
| Sıra | Sekme Adı (TR) | Kısa Etiket (320dp) | Route Ailesi | Figma Kompozisyon Referansı | Birincil İçerik ve Aksiyon |
|---|---|---|---|---|---|
| 1 | **Ana Sayfa** | `Ana Sayfa` | `(tabs)/home` | `5157:190` (`375×1008`), `5157:165` (`335×52`), `5157:148` (`335×150`), `5157:59` (`240×230`) | Kompakt selamlama + Profil/Bildirim ikonu, arama tetikleyici (`335×52`), gerçek `ContinueCard` (`335×150`), kategori chip/grid ve kurs şeridi (`240×230`). |
| 2 | **Keşfet** | `Keşfet` | `(tabs)/explore`, `category/[id]` | `5157:190` / `5157:291` (`DESIGN_ADAPTATION`) | Kategori kartları, yatay filtre chip'leri, Sırala/Filtrele bottom sheet, 2 sütun grid veya tam genişlik (`335dp`) liste görünümü. |
| 3 | **Öğrenimim** | `Öğrenimim` | `(tabs)/my-learning` | `5157:291` (`375×812`) + `5157:148` (`335×150`) | `Devam Eden` / `Tamamlanan` segment kontrolü, gerçek ders ilerleme yüzdesi, çevrimdışı senkron durumu (`Senkronizasyon bekliyor`). |
| 4 | **Kaydedilenler** | `Kayıtlı` / `Kaydedilenler` | `(tabs)/saved` | `5157:291` (`DESIGN_ADAPTATION`) | Kullanıcının yer imine eklediği kurs/dersler; iyimser kaldırma (optimistic remove + rollback) ve boş durum (`Empty`) keşif yönlendirmesi. |
| 5 | **Arama** | `Arama` | `(tabs)/search` | `5157:165` (`335×52` arama barı) + `5157:291` | Otomatik odaklanabilir `SearchField` (`52dp` yükseklik), debounce, kategori/etiket önerileri ve gerçek arama sonuç listesi. |

---

## 4. Kalibre Edilmiş Ölçü, Grid, Tipografi ve Bileşen Anatomisi Sözleşmesi (F1–F5 İçin)

Figma'daki `375 × 812` / `375 × 1008` referans çerçeveleri ve iç öğe ölçüleri (`x = 20`, `w = 335`, `w = 240`), Apple HIG ve Android Material/AGSL ergonomisiyle aşağıdaki şekilde kilitlenmiştir:

### 4.1 Ekran Boyutları, Insets ve Sayfa Ritim Kuralları
- **Referans Tasarım Genişliği:** `375 pt / dp` (Desteklenecek dar/geniş görünüm sınıfları: `320dp`, `360dp`, `375dp`, `390dp`, `430dp` ve tablet `adaptive` max-width konteyner).
- **Yatay SayfaKenar Boşluğu (Page Horizontal Padding):**
  - Standart (`≥ 360dp` ekranlar): **`20 dp/pt`** (Figma `5157:165`, `5157:148`, `5157:59` içindeki `x = 20`, `375 - 335 = 40` kanıtıyla birebir).
  - Kompakt (`320dp` küçük ekranlar): **`16 dp/pt`** (İçerik sıkışmasını ve Türkçe metin taşmasını önlemek için).
- **Temel Ritim (Spacing Grid):** `4 dp/pt` katları (`4, 8, 12, 16, 20, 24, 32`).
  - Kart içi padding: `16 dp` (kompakt kartlarda `12 dp`).
  - Kartlar arası boşluk (Rail / List gap): `12 dp` – `16 dp`.
  - Bölümler arası dikey boşluk (Section gap): `24 dp` (kompakt `20 dp`, geniş `32 dp`).
- **Dokunma Alanı (Hit Target):** Minimum `44 × 44 pt` (iOS) / `48 × 48 dp` (Android). Kart üzerindeki `Kaydet` (Bookmark) butonu, kartın ana tıklama alanından bağımsız `44×44` / `48×48` dokunma hedefine sahip olmalıdır.
- **Alt Navigasyon ve Scroll Inset:** Alt floating/native tab bar sabit içerik üstüne bindiğinde, tüm `ScrollView` / `FlatList` / `FlashList` bileşenlerinin `contentContainerStyle.paddingBottom` değeri `tabBarHeight + safeAreaInsets.bottom + 24dp` olarak hesaplanır.

### 4.2 Kart ve Kontrol Anatomisi (Figma Node Ölçülerinden Türetilmiş)
1. **Üst Arama / Kontrol Çubuğu (`SearchField` / `HeaderBar` — Ref: `5157:165`):**
   - **Boyut:** Genişlik `100%` (`375dp` ekranda `335dp`), Yükseklik **`52 dp`** (minimum dokunma alanı `48dp` üstünde).
   - **Köşe Yarıçapı (Radius):** `14 dp` – `16 dp` (veya kapsül varyantında `9999`).
   - **İçerik:** Sol arama ikonu (`20dp`), tek satır input (`16sp` body), sağda temizle (`X`) veya filtre tetikleyici (`44×44` hit target).
2. **Geniş Özet / Devam Et Kartı (`ContinueCard` — Ref: `5157:148`):**
   - **Boyut:** Genişlik `100%` (`375dp` ekranda `335dp`), Minimum Yükseklik **`148–156 dp`** (Figma `335 × 150` ölçüsü; `%200` font ölçeğinde `minHeight: 150`, dikeyde `HUG` / esnek).
   - **Köşe Yarıçapı:** `20 dp`.
   - **Hiyerarşi:** Üstte kategori/modül rozeti (`Badge`, `12sp`), ortada kurs ve son ders başlığı (`18sp` SemiBold, max 2 satır), altta doğrulanmış ilerleme çubuğu (`Progress`, gerçek `%`) ve `"Devam et"` birincil aksiyonu.
3. **Yatay Şerit Kurs Kartı (`CourseCard` Rail Varyantı — Ref: `5157:59`):**
   - **Boyut:** Genişlik **`240 dp`**, Minimum Yükseklik **`230 dp`** (`%200` font ölçeğinde dikeyde esnek).
   - **Köşe Yarıçapı:** `18 dp` – `20 dp`.
   - **Anatomi:**
     - Üst kapak alanı (`16:9` veya `240 × 124 dp`, `12–16dp` iç/üst radius), gerçek kapak yoksa kurumsal semantik `MediaPlaceholder` (sahte stok fotoğraf bundle'a gömülmez), sağ üstte bağımsız `Bookmark` (`IconButton`).
     - Alt bilgi alanı (`12–16dp` padding): Kategori etiketi (`12sp`, `accent.primary`), Kurs Başlığı (`16–18sp` SemiBold, 2 satır), alt satırda yalnızca gerçek veri varsa ders sayısı veya süre (`12–14sp`, `text.secondary`). Fiyat/yıldız/sahte sayaç **yok**.
4. **Tam Genişlik Kurs / Ders Satırı (`CourseCard` List Varyantı & `LessonRow`):**
   - **Boyut:** Genişlik `100%` (`335dp` @ `375dp` ekran), minimum yükseklik `72 dp` (`LessonRow` için `64–72 dp`).
   - **Köşe Yarıçapı:** `16 dp`.
   - **Durumlar:** `default`, `pressed`, `focused`, `active/current`, `completed` (doğrulanmış ikon + renk), `locked` (açık kilit ikonu + erişilebilir açıklama), `disabled`.

### 4.3 Tipografi Ölçeği (Apple HIG + BEÜN Kurumsal Uyumlu)
| Token Adı | Boyut (`sp/pt`) | Satır Yüksekliği (`lh`) | Ağırlık (Weight) | Kullanım Yeri |
|---|---|---|---|---|
| `display` | `32–34` | `40` | `700` (Bold) | Onboarding / Ana vurgu başlığı |
| `pageTitle` | `26–28` | `34` | `700` (Bold) | Ekran ana başlığı (Header large) |
| `sectionTitle` | `20–22` | `28` | `600` (SemiBold) | Bölüm başlığı ("Devam Edenler", "Kategoriler") |
| `cardTitle` | `17–18` | `24` | `600` (SemiBold) | `CourseCard`, `ContinueCard`, `ModuleHeader` başlığı |
| `body` | `16` | `24` | `400` / `500` | Ders metni, form girdisi, ana açıklamalar |
| `label` | `14` | `20` | `500` / `600` | Buton metni, sekme/segment etiketi, ders satırı |
| `caption` | `12` | `16` | `500` | Rozet (`Badge`), ilerleme yüzdesi, yardımcı meta veri |

- **Türkçe Karakter ve Ölçekleme Zorunluluğu:** Tüm tipografi katmanları `İ, ı, Ş, ş, Ğ, ğ, Ü, ü, Ö, ö, Ç, ç` karakterlerini eksiksiz desteklemeli, sayısal ilerleme/süre/XP alanlarında `tabular-nums` (`fontVariant: ['tabular-nums']`) kullanmalı ve `%200` sistem font büyütmesinde (`maxFontSizeMultiplier` ile kontrollü veya sarmalanabilir layout) metin kesilmesi yaratmamalıdır.

### 4.4 Ekran Durumları (Component & Screen States)
Her ekran ve veri bağlı bileşen aşağıdaki 5 durumu birbirinden görsel ve metinsel olarak ayırmak zorundadır:
1. **`loading`:** Gerçek kart geometrisine (`335×150`, `240×230`, `335×52`) uyumlu sakin `Skeleton` (titreme/flashing yok).
2. **`empty`:** Veri gerçekten boş olduğunda kısa Türkçe açıklama + tek anlamlı eylem (örn. `"Henüz kayıtlı kursunuz yok"` → `"Kursları Keşfet"`).
3. **`offline`:** Cihaz çevrimdışıyken üstte/içerikte `OfflineBanner` (`"Çevrimdışı mod — cihazda saklanan içerikler gösteriliyor"`).
4. **`pending`:** Çevrimdışı/outbox kuyruğundaki quiz veya ilerleme için `"Cihazda saklandı · Senkronizasyon bekliyor"` (`VERIFIED` gibi kutlama/XP animasyonu **yapılmaz**).
5. **`error`:** Gerçek hata mesajı ve `"Tekrar dene"` (`Retry`) aksiyonu.

---

## 5. Varlık Lisansı ve Görsel Kanıt Politikası
- **Demo / Stok Görseller:** Figma Community dosyasındaki raster insan fotoğrafları, kurs kapak resimleri veya flatten vektör illüstrasyonları uygulama paketine (`assets/`) **kopyalanmaz**.
- **İkonografi:** Figma `0:1 Style Guide` sayfasındaki ikon varyantları referans alınarak, uygulamada tutarlı tek bir vektör ikon ailesi (örn. `@expo/vector-icons` / Lucide / SF Symbols eşdeğeri temiz stroke ikonlar, `1.75–2px` çizgi kalınlığı) kullanılır; Apple özel/telifli sistem ikon dosyaları Android'e kopyalanmaz.
- **Takip Kuralı:** İlerleyen fazlarda kullanıcı Figma masaüstü/tarayıcı oturumundan ekran görüntüsü veya `.fig` dışa aktarımı sağlarsa, yalnızca bu dosyadaki `VISUAL_REFERENCE_PENDING` satırları güncellenir; F1–F5 geliştiricileri aynı Figma dosyasını tekrar taramaz.
