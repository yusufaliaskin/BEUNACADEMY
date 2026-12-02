# Beün Academy — V5 Figma Referans Haritası ve Mobil Kompozisyon Sözleşmesi (`reference-map.md`)

- **Paket ID:** `P00-Reference-V5`
- **Sahip:** `@reference`
- **Durum:** `VISUAL_REFERENCE_PENDING` (V5 kanonik Figma kopyası `IBYpmUm8p1VmhgPjAzp5J6` Starter plan kota engeli ve worker MCP kısıtı nedeniyle henüz görsel/metadata olarak okunamamıştır; BEÜN marka varlıkları ve 32 gerçek Expo Router rotası sözleşmeye bağlanmıştır)
- **Tarih:** `2026-11-26`
- **V5 Kanonik Figma Dosya Anahtarı:** `IBYpmUm8p1VmhgPjAzp5J6`
- **V5 Uygulama Dosyası URL:** `https://www.figma.com/design/IBYpmUm8p1VmhgPjAzp5J6/Online-Course-Mobile-Design-App--Community-?m=auto&is-community-duplicate=1&fuid=1474794405704217816`
- **Community Kaynak URL:** `https://www.figma.com/community/file/1494034173995050916/online-course-mobile-design-app?q_id=c3e1d93f-feab-4ed7-b9c7-b16d8c2563ee`

---

## 1. Araç, Skill ve Figma Erişim Kanıtı (Dürüstlük ve İzolasyon Kuralı)

### 1.1 Okunan Kurulu Skill ve Sözleşmeler
| Kaynak Türü | Dosya Yolu | Durum | Uygulama Notu |
|---|---|---|---|
| **Figma Skill** | `C:\Users\yusuf\.gemini\config\plugins\figma\skills\figma-design-to-code\SKILL.md` | **DOĞRULANDI (Okundu)** | `get_design_context` + `get_screenshot` gereksinimi, sparse yanıt yönetimi, statik varlık indirme ve native layout adaptasyon kuralları uygulandı. |
| **Expo DS Skill** | `c:\Users\yusuf\Desktop\BEUN Academy\.agents\skills\expo-design-system\SKILL.md` | **DOĞRULANDI (Okundu)** | Mevcut `src/design-system/` sistemini benimseme ("Adopt Before You Build"), tek token kaynağı ve `Native Slop` anti-pattern kuralları uygulandı. |
| **Platform Referansları** | `c:\Users\yusuf\Desktop\BEUN Academy\docs\contracts\platform-technical-references.md` (§1, §4, §5) | **DOĞRULANDI (Okundu)** | iOS Liquid Glass (`expo-glass-effect`), Window Size Classes (`600/840dp`) ve WCAG 2.2 AA erişilebilirlik sınırları kilitlendi. |

### 1.2 V5 Figma Erişim Durumu (`IBYpmUm8p1VmhgPjAzp5J6`)
- **Gerçek Durum:** `02_URUN_MARKA_FIGMA.md` içinde belgelendiği üzere `IBYpmUm8p1VmhgPjAzp5J6` dosyası `26.11.2026` tarihinde Figma Starter plan API kota sınırına takılmış ve `1494034173995050916` Community sayfasından doğrudan veri alınamamıştır. Swarm worker çalışma zamanında `figma_figma` MCP aracı da kapalıdır.
- **Kesin Yasak (Eski Kopya İzolasyonu):** Önceki `7XPNcKUMqDzvQZZnXMZoCs` kopyasından gelen hiçbir node ID (`5157:*`, `1:2`, `1:3`, `0:1` vb.) bu V5 belgesinde `IBYpmUm8p1VmhgPjAzp5J6` dosyasına ait doğrulanmış kanıt gibi **gösterilmemiştir**.
- **Tarihsel İpucu Ayrımı:** Önceki aynı adlı kopyada gözlemlenen `375 pt` tasarım tabanı ve `20 dp` yatay kenar boşluğu yalnızca **kalibrasyon/tarihsel ipucu** (`CALIBRATION_HINT`) olarak ele alınır; yeni dosyanın kesin ölçüsü değildir. Kullanıcı `.fig` dosyası veya frame ekran görüntüleri sağladığında yalnızca ilgili satırların `VISUAL_REFERENCE_PENDING` statüsü güncellenir.

---

## 2. Bilgi Mimarisi Uyarlamaları ve Sapma Kodları

Topluluk Figma şablonu ticari bir online kurs pazaryeri kurgusu taşır; **Beün Academy** ise BEÜN öğrencilerine yönelik **tamamen ücretsiz, 5 gerçek kurslu, sunucu doğrulamalı ilerleme (verified receipt/XP) sunan** akademik mobil uygulamadır.

### 2.1 Standart Sapma Kodları
F1–F5 ve QA/Verifier ajanları Figma ile üretim UI arasındaki her kontrollü farkı yalnızca şu 5 koddan biriyle etiketler:
- **`BRAND`:** BEÜN kurumsal logosu (`assets/brand/`), resmi kırmızı (`#E30A17`), turkuaz (`#00AEC7` -> AA `#007A8C`) ve lacivert (`#0032A0`), white-first (`#FFFFFF`) canvas, kurumsal Türkçe copy.
- **`PLATFORM`:** iOS 27/iPadOS HIG (`NativeTabs`, sistem `UIGlassEffect`, edge swipe, Dynamic Type), Android (AGSL `RuntimeShader` API 33+, `48dp` dokunma alanı, predictive back, IME insets), tablet/foldable adaptive rail & `List-Detail`.
- **`A11Y`:** WCAG 2.2 AA kontrast (`≥ 4.5:1` metin, `≥ 3:1` UI), `44pt`/`48dp` dokunma hedefi, `Reduce Motion`, `Reduce Transparency`, `%200` font ölçekleme.
- **`REAL_DATA`:** Ücretsiz **5 gerçek kurs** (`python-temelleri`, `web-gelistirme`, `sql-veritabani`, `siber-guvenlik`, `yapay-zeka-temelleri`), gerçek modül/ders/quiz verisi, `loading`/`empty`/`offline`/`pending`/`error` durumlarının ayrımı.
- **`OUT_OF_SCOPE`:** Şablondaki fiyat etiketi (`$`), sepet/checkout, abonelik, sahte yıldız puanı (`4.8 ★`), sahte öğrenci sayısı, uydurma eğitmen adı, sahte sertifika veya sosyal mesajlaşma özelliklerinin çıkarılması.

### 2.2 Kilitli 5 Sekme ve 5 Gerçek Kurs Kuralı
- **Alt Navigasyon (5 Sekme):** `Ana Sayfa` (`(tabs)/home`) · `Keşfet` (`(tabs)/explore`) · `Öğrenimim` (`(tabs)/my-learning`) · `Kaydedilenler` (`(tabs)/saved`) · `Arama` (`(tabs)/search`). Figma kiti 4 sekme içeriyorsa `DESIGN_ADAPTATION` + `PLATFORM` ile 5 sekmeye uyarlanır; Profil/Ayarlar alt sekme değil header aksiyonudur.
- **Ücretsiz 5 Gerçek Kurs:** Katalogda sahte kurs veya fiyat bulunmaz; tüm keşif, kayıt, müfredat, ders ve quiz akışları `five-courses-contract.md` içindeki 5 gerçek kurs (`3 modül × 2 ders = 6 ders/kurs`, toplam 30 ders, 15 quiz) üzerinden çalışır.

---

## 3. V5 Rota Ailesi Referans Haritası (32 Gerçek Expo Router Dosyası)

> **Sınıflandırma:** `DESIGN_ADAPTATION` = Kit akışının Beün kapsamına (5 sekme, ücretsiz 5 kurs, white-first) uyarlanması. `DERIVED_FROM_KIT` = Kitte birebir karşılığı olmayıp aynı design-system anatomisinden (`design-system.md`) türetilen Beün ekranı.

| # | Gerçek Rota (`src/app/`) | Ekran Ailesi | Figma Kaynak / Sınıf | Referans Boyut & Yerleşim | Anatomi & Bileşen Tokenları | Sapma Kodları | Zorunlu Durumlar | Motion Sözleşmesi | Kanıt Durumu |
|---|---|---|---|---|---|---|---|---|---|
| 01 | `_layout.tsx` | Root Layout | `DERIVED_FROM_KIT` | Fullscreen Stack | `ThemeProvider`, `RootProviders`, StatusBar | `PLATFORM` | `loading` (theme init) | `screen` | `VISUAL_REFERENCE_PENDING` |
| 02 | `index.tsx` | Splash / Gate | `DESIGN_ADAPTATION` | `375×812` sınıfı merkez | Beyaz `#FFFFFF` canvas, `BrandLogo`, durum metni | `BRAND`, `REAL_DATA` | `loading` | `screen` (yapay bekleme yok) | `VISUAL_REFERENCE_PENDING` |
| 03 | `+not-found.tsx` | Error / 404 | `DERIVED_FROM_KIT` | Merkez kart (`maxW: 440dp`) | İkon, kısa hata mesajı, tek `"Ana Sayfaya Dön"` CTA | `BRAND`, `A11Y` | `error` | `screen` | `VISUAL_REFERENCE_PENDING` |
| 04 | `(auth)/_layout.tsx` | Auth Stack | `DERIVED_FROM_KIT` | Native Stack | Headersız auth konteyneri | `PLATFORM` | — | `native stack` | `VISUAL_REFERENCE_PENDING` |
| 05 | `(auth)/login.tsx` | Auth Login | `DESIGN_ADAPTATION` | `375×812` / form `360–440dp` | Ortalı `BrandLogo`, kısa başlık, `TextField`, `PasswordField`, `Button` | `BRAND`, `A11Y`, `PLATFORM` | `default`, `loading`, `error`, `offline` | `press`, `focus/select` | `VISUAL_REFERENCE_PENDING` |
| 06 | `(auth)/register.tsx` | Auth Register | `DESIGN_ADAPTATION` | `375×812` / form `360–440dp` | Minimum alan, inline doğrulama, `Checkbox`, `Button` | `BRAND`, `A11Y` | `default`, `loading`, `error` | `press`, `focus/select` | `VISUAL_REFERENCE_PENDING` |
| 07 | `(auth)/reset-password.tsx` | Recovery | `DERIVED_FROM_KIT` | Form `360–440dp` | E-posta girişi, tek gönderim CTA, sonuç banner | `BRAND`, `A11Y` | `default`, `loading`, `success`, `error` | `press`, `native stack` | `VISUAL_REFERENCE_PENDING` |
| 08 | `(auth)/onboarding.tsx` | Onboarding | `DESIGN_ADAPTATION` | `375×812` / max `600dp` | Sade illüstrasyon/ikon, kısa başlık, 1 CTA, sayfa noktaları | `BRAND`, `OUT_OF_SCOPE` | `default` | `content reveal`, `press` | `VISUAL_REFERENCE_PENDING` |
| 09 | `(auth)/callback.tsx` | Auth PKCE | `DERIVED_FROM_KIT` | Merkez durum | Yükleme göstergesi, PKCE doğrulama mesajı | `PLATFORM`, `REAL_DATA` | `loading`, `error` | `screen` | `VISUAL_REFERENCE_PENDING` |
| 10 | `(tabs)/_layout.tsx` | 5-Tab Shell | `DESIGN_ADAPTATION` | Compact: Alt bar / ≥600: Rail | 5 sekme (`NativeTabs` iOS / `FloatingCapsuleTabBar` Android-Web / `AdaptiveNavigationRail`) | `PLATFORM`, `BRAND`, `A11Y` | `default`, `Reduce Transparency` | `tab lens` (350–550ms) | `VISUAL_REFERENCE_PENDING` |
| 11 | `(tabs)/home.tsx` | Ana Sayfa | `DESIGN_ADAPTATION` | `20dp` kenar (≥360dp), 1–4 kolon | Kompakt header (Profil/Bildirim), `SearchField`, `ContinueCard`, kategori, 5 kurs şeridi | `BRAND`, `REAL_DATA`, `OUT_OF_SCOPE` | `loading`, `empty`, `offline`, `error` | `content reveal`, `press` | `VISUAL_REFERENCE_PENDING` |
| 12 | `(tabs)/explore.tsx` | Keşfet | `DESIGN_ADAPTATION` | Responsive 1–4 kolon grid | `Chip` filtreler, kategori kartları, ücretsiz 5 kurs listesi/grid | `REAL_DATA`, `OUT_OF_SCOPE`, `PLATFORM` | `loading`, `empty`, `offline`, `error` | `focus/select`, `press` | `VISUAL_REFERENCE_PENDING` |
| 13 | `(tabs)/my-learning.tsx` | Öğrenimim | `DESIGN_ADAPTATION` | 1–2 kolon liste | `Segment` (`Devam Eden`/`Tamamlanan`), gerçek `%` ilerleme, sync etiketi | `REAL_DATA`, `A11Y` | `loading`, `empty`, `pending`, `offline` | `focus/select`, `progress` | `VISUAL_REFERENCE_PENDING` |
| 14 | `(tabs)/saved.tsx` | Kaydedilenler | `DESIGN_ADAPTATION` | 1–3 kolon liste/grid | Kaydedilmiş kurs/ders kartları, tek dokunuş bookmark kaldırma | `REAL_DATA`, `A11Y` | `loading`, `empty`, `offline` | `press`, rollback | `VISUAL_REFERENCE_PENDING` |
| 15 | `(tabs)/search.tsx` | Arama | `DESIGN_ADAPTATION` | `52dp` `SearchField` + sonuçlar | Odaklanabilir arama barı, kısa geçmiş, canlı katalog sonucu | `REAL_DATA`, `PLATFORM` | `loading`, `empty`, `error` | `focus/select`, crossfade | `VISUAL_REFERENCE_PENDING` |
| 16 | `category/[id].tsx` | Kategori | `DESIGN_ADAPTATION` | 1–3 kolon | Kategori başlığı, sıralama, ilgili kurslar | `REAL_DATA`, `PLATFORM` | `loading`, `empty`, `error` | `native stack`, `press` | `VISUAL_REFERENCE_PENDING` |
| 17 | `course/[id]/index.tsx` | Kurs Detay | `DESIGN_ADAPTATION` | `List-Detail` (≥840dp) | Kapak/`MediaPlaceholder`, başlık, metadata (ücretsiz/süre/modül), `Kursa Kaydol`/`Devam Et` | `REAL_DATA`, `OUT_OF_SCOPE`, `BRAND` | `loading`, `offline`, `error` | `native stack`, `press`, `progress` | `VISUAL_REFERENCE_PENDING` |
| 18 | `course/[id]/curriculum.tsx` | Müfredat | `DESIGN_ADAPTATION` | Okuma `maxW: 760dp` | `ModuleHeader` accordion, `LessonRow` (locked/active/done), modül quiz satırı | `REAL_DATA`, `A11Y` | `loading`, `offline`, `error` | `accordion` (240–380ms) | `VISUAL_REFERENCE_PENDING` |
| 19 | `lesson/[id].tsx` | Ders & Video/Kod/Not | `DERIVED_FROM_KIT` | Okuma `maxW: 760dp` / Video aspect-fit | `expo-video`, okunur metin/kod bloğu, `Not` `BottomSheet`, önceki/sonraki, tamamlama CTA | `PLATFORM`, `REAL_DATA`, `A11Y` | `loading`, `offline`, `pending`, `error` | `sheet/dialog`, `success` | `VISUAL_REFERENCE_PENDING` |
| 20 | `quiz/[id].tsx` | Quiz Kabuğu (7 Tip) | `DERIVED_FROM_KIT` | Kontrollü genişlik (`maxW: 720dp`) | İlerleme barı, `single/multiple/boolean/fill/ordering/matching/image` render, gönder CTA | `REAL_DATA`, `A11Y`, `PLATFORM` | `loading`, `pending`, `error` | `focus/select`, `reorder/matching` | `VISUAL_REFERENCE_PENDING` |
| 21 | `quiz/[id]/result.tsx` | Quiz Sonuç | `DERIVED_FROM_KIT` | Merkez kart (`maxW: 680dp`) | Verified skor/XP, doğru-yanlış pedagojik açıklama, `pending` uyarısı | `REAL_DATA`, `A11Y` | `loading`, `pending`, `error` | `success` (yalnız verified) | `VISUAL_REFERENCE_PENDING` |
| 22 | `achievements/index.tsx` | Başarılar & XP | `DERIVED_FROM_KIT` | Grid 2–4 kolon | Rozetler, gerçek XP geçmişi, görev listesi | `REAL_DATA`, `OUT_OF_SCOPE` | `loading`, `empty`, `error` | `content reveal`, `press` | `VISUAL_REFERENCE_PENDING` |
| 23 | `calendar/index.tsx` | Çalışma Takvimi | `DERIVED_FROM_KIT` | Tek panel / 2 panel (≥840dp) | Gün/hafta seçici, çalışma planı ekleme `BottomSheet` | `REAL_DATA`, `PLATFORM` | `loading`, `empty`, `pending` | `sheet/dialog`, `focus/select` | `VISUAL_REFERENCE_PENDING` |
| 24 | `downloads/index.tsx` | İndirilenler / Offline | `DERIVED_FROM_KIT` | Liste (`maxW: 760dp`) | Cihazda saklanan dersler, depolama göstergesi, silme onayı | `REAL_DATA`, `PLATFORM` | `loading`, `empty`, `pending` | `press`, `progress` | `VISUAL_REFERENCE_PENDING` |
| 25 | `notifications/index.tsx` | Bildirimler | `DERIVED_FROM_KIT` | Liste (`maxW: 760dp`) | Okunmuş/okunmamış liste, tümünü okundu işaretle | `REAL_DATA`, `A11Y` | `loading`, `empty`, `error` | `press`, `focus/select` | `VISUAL_REFERENCE_PENDING` |
| 26 | `profile/index.tsx` | Profil | `DESIGN_ADAPTATION` | `List-Detail` (≥840dp) | Avatar, gerçek ad, özet, istatistik/ayar/çıkış gruplu liste | `BRAND`, `REAL_DATA`, `A11Y` | `loading`, `error` | `press`, `native stack` | `VISUAL_REFERENCE_PENDING` |
| 27 | `profile/edit.tsx` | Profil Düzenle | `DERIVED_FROM_KIT` | Form `360–440dp` | Avatar seçici, ad/biyografi alanları, kaydet CTA | `PLATFORM`, `A11Y` | `default`, `loading`, `error` | `press`, `focus/select` | `VISUAL_REFERENCE_PENDING` |
| 28 | `profile/statistics.tsx` | İstatistikler | `DERIVED_FROM_KIT` | `maxW: 760dp` | Haftalık çalışma süresi, tamamlanan ders/kurs, seri (streak) | `REAL_DATA`, `A11Y` | `loading`, `empty`, `error` | `progress`, `content reveal` | `VISUAL_REFERENCE_PENDING` |
| 29 | `settings/index.tsx` | Ayarlar | `DERIVED_FROM_KIT` | Gruplu liste (`maxW: 720dp`) | Tema (`Light` varsayılan / `Dark` / `System`), Reduce Motion, gizlilik | `PLATFORM`, `A11Y`, `BRAND` | `default`, `loading` | `focus/select`, no theme flash | `VISUAL_REFERENCE_PENDING` |
| 30 | `studio/index.tsx` | İçerik Stüdyosu (Yetkili) | `DERIVED_FROM_KIT` | Form / Liste (`maxW: 760dp`) | Yalnız yetkili içerik rolü için kurs taslak/yayın yönetimi | `OUT_OF_SCOPE`, `REAL_DATA` | `empty` (yetkisiz gizli/kapalı), `loading` | `sheet/dialog`, `press` | `VISUAL_REFERENCE_PENDING` |
| 31 | `dev/gallery.tsx` | DS Galeri (`__DEV__`) | `DERIVED_FROM_KIT` | Showcase | Tüm atomik bileşenler ve durum vitrini | `PLATFORM` | `default` | `press`, `accordion` | `NOT_APPLICABLE` |
| 32 | `dev/glass-lab.tsx` | Glass Lab (`__DEV__`) | `DERIVED_FROM_KIT` | Playground | iOS `UIGlassEffect` / Android AGSL `RuntimeShader` / Fallback testi | `PLATFORM` | `default`, `Reduce Transparency` | `tab lens`, `pan` | `NOT_APPLICABLE` |

---

## 4. V5 Kanıt Güncelleme Protokolü
1. Kullanıcı `IBYpmUm8p1VmhgPjAzp5J6` dosyası için `.fig` dışa aktarımı veya frame ekran görüntüleri paylaştığında, yalnızca `@reference` bu tablodaki `VISUAL_REFERENCE_PENDING` satırlarını gerçek node ID ve ekran görüntüsü yollarıyla günceller.
2. F1–F5 uygulayıcıları, görsel onay bekleyen ekranlarda `design-system.md` içindeki white-first, optik simetri ve `320–1200+` pencere sınıfı kurallarını esas alır; sahte Figma node ID'si üretmez.

---

## 5. R1-Product-Research-UX Çapraz Referans (Wave R2 UX Kabul Bağlantıları)

`docs/contracts/research.md` (§4 ve §5) kapsamında 15 eğitim platformu analizinden türetilen uygulanabilir UX kuralları, yukarıdaki 32 rota tablosunu değiştirmeden aşağıdaki rota gruplarına bağlanır:

| UX Kural Grubu (`research.md` §5) | Bağlı Rota Satırları (`reference-map.md` §3) | Sorumlu Wave R2 Ekibi |
|---|---|---|
| **§5.1 Mobil Kod Bloğu Okunabilirliği** | `#19` (`lesson/[id].tsx`), `#20` (`quiz/[id].tsx`) | `@frontend-screens` |
| **§5.2 `.beun` İndirme, Güncelleme & Depolama Kartı** | `#14` (`(tabs)/saved.tsx`), `#17` (`course/[id]/index.tsx`), `#24` (`downloads/index.tsx`), `#26` (`profile/index.tsx`), `#29` (`settings/index.tsx`) | `@offline-storage-engineer` & `@frontend-screens` |
| **§5.3 Dikkat Dağıtmayan Quiz Adım Geri Bildirimi** | `#20` (`quiz/[id].tsx`), `#21` (`quiz/[id]/result.tsx`) | `@frontend-screens` |
| **§5.4 Ders Özeti, Sonraki Ders & `ContinueCard`** | `#11` (`(tabs)/home.tsx`), `#13` (`(tabs)/my-learning.tsx`), `#18` (`course/[id]/curriculum.tsx`), `#19` (`lesson/[id].tsx`) | `@frontend-screens` |
| **§5.5 Beyaz Flaşsız Stale-While-Revalidate Cache** | `#01` (`_layout.tsx`), `#11–#15` (`(tabs)/*`), `#17–#29` (tüm veri ekranları) | `@offline-storage-engineer` & `@frontend-screens` |
| **§5.6 Etik Öğrenme (Streak-Shaming Reddi)** | `#22` (`achievements/index.tsx`), `#23` (`calendar/index.tsx`), `#25` (`notifications/index.tsx`), `#28` (`profile/statistics.tsx`) | `@frontend-screens` |
