# Beün Academy — V5 Tasarım Sistemi Sözleşmesi (`design-system.md`)

- **Paket ID:** `P00-Reference-V5`
- **Sahip:** `@reference`
- **Tarih:** `2026-11-26`
- **Bağlayıcı Kaynaklar:** `docs/master/02_URUN_MARKA_FIGMA.md`, `09_MOTION_ADAPTIVE_UI.md`, `docs/contracts/brand-source.md`, `docs/contracts/platform-technical-references.md`, `.agents/skills/expo-design-system/SKILL.md`
- **Mevcut Kod Kaynağı ("Adopt Before You Build"):** `src/design-system/` (`tokens/`, `primitives/`, `learning/`, `navigation/`, `motion/`, `layout/`)

---

## 1. White-First Ana Tema ve BEÜN Semantik Renk Kuralları

- **Varsayılan İlk Açılış Teması:** **`LIGHT`** (`ThemeProvider` ilk çizimde `#FFFFFF` ile başlar; koyu tema flaşı / first-paint flash yasaktır). Kullanıcı `Ayarlar` üzerinden `Dark` veya `System` seçebilir.
- **Resmi Kaynak vs. Etkileşim Türevleri:** BEÜN resmi logo renkleri (`#E30A17`, `#00AEC7`, `#0032A0`, `#0047BB`) değiştirilmeden `BRAND_COLORS` altında saklanır (`src/design-system/tokens/colors.ts`). Etkileşim bileşenleri WCAG 2.2 AA (`≥ 4.5:1` normal metin, `≥ 3:1` büyük metin ve UI sınırı) garantili semantik tokenları kullanır. Eski AXON moru/lavantası **kesinlikle yasaktır**.

| Token | Light (V5 White-First) | Dark | Kullanım ve Kontrast Kuralı |
|---|---|---|---|
| `canvas` | `#FFFFFF` | `#0B0F17` | Ana ekran arka planı (saf beyaz). |
| `surface` | `#FFFFFF` | `#131A26` | Kurs kartı, liste satırı, okuma ve quiz yüzeyi (daima opak). |
| `surfaceElevated` | `#FFFFFF` | `#1C2536` | Bottom sheet, dialog ve açılır menü yüzeyi. |
| `surfaceMuted` | `#F6F7F8` | `#172030` | Input (`SearchField`), pasif chip, ikincil nötr bant ve skeleton yüzeyi. |
| `text.primary` | `#171A1C` | `#F3F6FA` | Ana başlık ve gövde metni (`#FFFFFF` üzerinde `> 16:1` kontrast). |
| `text.secondary` | `#4B5563` | `#A3B1C6` | Yardımcı açıklama, modül/süre meta verisi (`≥ 5.5:1`). |
| `text.muted` | `#596270` | `#7A899F` | İkincil ipucu, zaman damgası (`≥ 4.5:1`). |
| `border.subtle` / `divider` | `#E5E7EA` | `#232F42` | `1dp` ince ayırıcı ve kart kenarlığı (ağır gölge yerine hairline). |
| `accent.primary` | `#007A8C` | `#00C4E0` | Resmi turkuazdan (`#00AEC7`) türetilmiş birincil CTA ve aktif durum (`#FFFFFF` metinle `4.96:1` AA). |
| `accent.secondary` | `#0032A0` | `#5B8DEF` | Resmi BEÜN laciverti bazlı ikincil vurgu (`9.85:1` AAA). |
| `accent.brandHighlight` | `#E30A17` | `#FF4D58` | Resmi BEÜN kırmızısı (`brand.red.source`); yalnız kurumsal vurgu/rozet için, `danger` ile karıştırılmaz. |
| `accent.subtle` | `#E6F7FA` | `#0D2A33` | Seçili chip, aktif ders satırı veya bilgi kutusu arka planı. |
| `success` / `warning` / `danger` / `info` | `#1E7E48` / `#C84B00` / `#C81E1E` / `#0047BB` | `#34D399` / `#FBBF24` / `#F87171` / `#60A5FA` | Renk tek anlam taşımaz; her durumda ikon ve kısa Türkçe metin eşlik eder. |

---

## 2. Optik Simetri, Boşluk Ritmi ve Dokunma Alanları

1. **4dp/pt Temel Ritim:** Tüm boşluklar `4` katlarıdır (`4, 8, 12, 16, 20, 24, 32`).
2. **Hizalama ve Optik Simetri:**
   - Header, kart kenarları, grid sütunları, navigasyon ve birincil CTA aynı dikey eksene oturur.
   - Eşit grid sütunlarında `1px/dp` yuvarlama farkı kenarlara dağıtılır; kart içi elemanlar baseline hizalıdır.
   - Ortalanan logo veya ekran başlığı iki yandaki aksiyon butonlarının genişliğinden etkilenip sağa/sola kaymaz (simetrik slot veya mutlak merkezleme).
   - Gövde metinleri ve listeler **sol hizalıdır**; simetri adına uzun metinler ortalanmaz.
3. **Dokunma Hedefleri:** iOS'ta minimum **`44 × 44 pt`**, Android'de minimum **`48 × 48 dp`**. Küçük ikon butonlarında (`Bookmark`, `Back`, `Clear`) görsel ikon `20–24dp` kalsa bile `hitSlop` veya konteyner ile `44pt/48dp` hedefi sağlanır.
4. **Kart ve Yüzey Disiplini:** Beyaz zeminde ağır drop-shadow, neon, dekoratif gradyan ve "kutu içinde kutu" yasaktır; hiyerarşi `border.subtle` (`1dp`), `surfaceMuted` (`#F6F7F8`) ve tipografi ile kurulur.

---

## 3. Tipografi Ölçeği ve Türkçe/Platform Font Kuralları

| Token | Boyut (`sp/pt`) | Satır Yüksekliği | Ağırlık | Kullanım Alanı |
|---|---|---|---|---|
| `display` | `32–34` | `40` | `700` | Onboarding / büyük karşılama başlığı |
| `pageTitle` | `26–28` | `34` | `700` | Ekran ana başlığı |
| `sectionTitle` | `20–22` | `28` | `600` | Bölüm başlıkları (`Devam Edenler`, `Kurslar`) |
| `cardTitle` | `17–18` | `24` | `600` | `CourseCard`, `ContinueCard`, `ModuleHeader` |
| `body` | `16–17` | `24` | `400` / `500` | Ders metni, form girişi, açıklamalar |
| `label` | `13–14` | `20` | `500` / `600` | Buton, chip, segment, ders satırı |
| `caption` | `12` | `16` | `500` | Rozet, ilerleme `%`, kısa metadata |

- **Platform Fontları:** iOS'ta sistem fontu (`SF Pro` / `System`), Android'de sistem fontu (`Roboto` / `System`) veya kurumsal OFL lisanslı `Montserrat` (yalnız başlıklar için opsiyonel). **Apple SF Pro font dosyaları Android paketine kesinlikle kopyalanmaz.**
- **Türkçe ve Erişilebilirlik:** `İ, ı, Ş, ş, Ğ, ğ, Ü, ü, Ö, ö, Ç, ç` karakterleri tam desteklenir. Süre, ilerleme `%`, XP ve soru sayacında `fontVariant: ['tabular-nums']` kullanılır. `allowFontScaling={false}` uygulama genelinde **yasaktır**; `%200` sistem font ölçeğinde satırlar esnek büyür (`minHeight` + wrapping).

---

## 4. Pencere Boyutu Sınıfları ve Adaptive Layout (`useWindowDimensions`)

Layout seçimi cihaz model adına değil, `useWindowDimensions()` ve safe area verisine göre (`src/design-system/layout/useWindowSizeClass.ts`) dinamik olarak yapılır:

| Pencere Genişliği (`dp/pt` / CSS px) | Sınıf | Kenar Boşluğu (Gutter) | İçerik Kolonları & Düzen | Navigasyon |
|---|---|---|---|---|
| **`320 – 359`** | Dar Compact | `12–16 dp` | 1 kolon; 2 kolon yalnız kart min genişliği taşmıyorsa; kısa erişilebilir tab etiketleri | Alt 5 sekme (iOS `NativeTabs` / Android `FloatingCapsuleTabBar`) |
| **`360 – 599`** | Normal Compact | `16–20 dp` | 1 kolon liste veya uygun 2 kolon grid; tam genişlik kartlar (`%100`) | Alt 5 sekme; detay/ders/quiz native stack |
| **`600 – 839`** | Medium | `24 dp` | 2–3 kurs kolonu; uygun ekranlarda liste-detay veya yardımcı panel | `AdaptiveNavigationRail` / iPad uyumlu sidebar-tab |
| **`840 – 1199`** | Expanded | `24–32 dp` | 3–4 kart kolonu; iki panel (`Müfredat + Ders`, `Arama + Detay`, `Profil + Detay`) | `AdaptiveNavigationRail` / iPadOS native sidebar; detail stack korunur |
| **`1200+`** | Geniş Tablet | `32 dp` | Dengeli iki panel + `maxContentWidth`; telefon UI'ının dev büyütülmüş kopyası yok | Aynı 5 hedef (`Ana Sayfa`, `Keşfet`, `Öğrenimim`, `Kaydedilenler`, `Arama`) |

### Okuma, Form ve Medya Maksimum Genişlik Sınırları
- **Ders Okuma Sütunu (`lesson/[id]`):** `maxWidth: 680–760 dp` (geniş ekranda ortalanır).
- **Auth Formları (`login`, `register`, `reset-password`, `profile/edit`):** `maxWidth: 360–440 dp`.
- **Dialog / Onay Kutusu:** `maxWidth: 420–560 dp`.
- **Quiz Kabuğu (`quiz/[id]`):** Kontrollü `maxWidth: 720 dp`; seçenekler aşırı genişlemez.
- **Video Oynatıcı:** Aspect-fit; yatay telefon (`height < 480dp`) modunda kaydırılabilir veya tam ekran destekli.
- **State Koruma:** Pencere yeniden boyutlandırma (`500×750 → 900×750 → 500×750`), split-screen veya döndürme sırasında aktif rota, sekme, scroll pozisyonu, arama metni, quiz taslağı, video zamanı ve input odağı korunur.

---

## 5. Platform Materyal (Glassmorphism) ve Motion Engine Sözleşmesi

### 5.1 Cam Yüzey Sınırı (`GlassSurface`)
- **Yalnızca Krom Katmanında:** Alt tab bar, floating toolbar ve uygun header/sheet kontrol alanı. Okuma alanı, kurs kartı (`CourseCard`, `ContinueCard`), ders metni ve quiz seçenekleri **daima opak** kalır.
- **Platform Gerçekliği:**
  - **iOS 26+/27:** `expo-glass-effect` (`UIGlassEffect` / `GlassView`) + `isLiquidGlassAvailable()` ve `isReduceTransparencyEnabled()` kontrolü.
  - **Android API 33+:** `modules/beun-liquid-glass` üzerinden AGSL `RuntimeShader` + `RenderEffect`. API < 33 veya `Reduce Transparency` açıkken temiz opak fallback (`#FFFFFF` + `border.subtle`).
  - **Web:** Opak veya hafif CSS tint; native refraksiyon kanıtı sayılmaz.
  - **`expo-blur` / `BlurView` ile sahte cam taklidi yasaktır.**

### 5.2 Motion Engine (`src/design-system/motion/`)
- Tüm sürekli/jest animasyonları Reanimated UI worklet üzerinde yalnız `transform` ve `opacity` ile çalışır (60Hz: `16.67ms`, 120Hz: `8.33ms` bütçe); frame başı JS `setState` yasak.
- **10 Temel Preset (`09_MOTION_ADAPTIVE_UI.md`):** `press` (90–140ms), `focus/select` (160–260ms), `content reveal` (180–300ms), `native stack` (sistem / 280–420ms), `sheet/dialog` (300–500ms), `accordion` (240–380ms), `tab lens` (350–550ms settle), `reorder/matching` (gesture anında, 180–320ms settle), `success` (350–600ms, yalnız verified), `progress` (200–350ms).
- **Erişilebilirlik:** `useReducedMotion()` aktifken büyük `translate`/ölçek/parallax iptal edilir, yerine anlık geçiş veya `≤ 150ms` kısa fade konur.

### 5.3 Zorunlu 5 Ekran/Bileşen Durumu
1. **`loading`:** Kart geometrisine uygun sakin `Skeleton` (ekran dışı/reduced motion'da shimmer durur).
2. **`empty`:** Kısa Türkçe açıklama + tek anlamlı eylem.
3. **`offline`:** `OfflineBanner` (`"Çevrimdışı mod — cihazda saklanan içerikler gösteriliyor"`).
4. **`pending`:** `"Cihazda saklandı · Senkronizasyon bekliyor"` (kutlama/XP animasyonu yapılmaz).
5. **`error`:** Gerçek hata mesajı + `"Tekrar dene"` butonu.
