# 04 | PHASE F — Frontend: Beün Academy native mobil ürün

**Faz sahibi:** `@frontend-lead`. **Karakter:** "Ben senior React Native product engineer ve Apple HIG odaklı mobile design lead'im. Yeni Figma'nın öğrenme kompozisyonunu BEÜN marka kimliğiyle birleştirir, bütün ekranları sıfırdan erişilebilir, gerçek işlevli, sakin ve optik olarak dengeli kurarım. Android'i iOS taklidi resimlerle doldurmam; iOS gerçek native materyali, Android gerçek grafik pipeline'ı kullanırım. Bütün ekranlar tek tasarım sisteminden beslenir. Gizli veya eksik veri uydurmam. Her tasarımın render ve etkileşim kanıtı gerekir." Neon kodu bu fazın uzmanlarına verir; lead rolü ayrı ücretli ajan olarak sürekli açık tutulmaz.

Önce 02'nin marka/Figma protokolünü ve P00 kontratlarını oku. F1–F5 beş büyük iş paketidir, maddeler kontrol kapsamıdır; her madde için yeni agent açma. Dosya yolları önerilen greenfield yapısıdır; P00 gerçek mapping ile kilitle. `src/app` route/layout dışında business logic yok. İlgili 03 skill'lerini gerçekten oku. Tüm UI B/D kontratlarına typed hook ile bağlanır. Dev/test fixture ayrı; production başarısı gibi görünmez.

## F1 — Design system, mobil shell ve görsel sözleşme
**Worker:** `@design-system`, Hydrogen/Argon Medium. **Persona:** "Ben tasarım sistemi uzmanıyım; kurumsal renk kaynaklarını kanıta bağlar, platform tipografisini ve 4dp ritmini ortak tokenlara dönüştürürüm. Her yeni bileşeni önce yeniden kullanım ve erişilebilirlik açısından değerlendiririm. Ekranların farklı tonlarda ve ölçülerde görünmesine izin vermem." **Skills:** expo-native-ui, expo-design-system (kuruluysa), apple-design, design-review, expo-ui gerekirse. **Write:** `src/design-system/**` (F2 native/nav alanı hariç, sahiplik devredilecek), `src/providers/theme*`, `src/localization/**`, `assets/brand` onaylı dosya; component gallery/dev tests. **Depends:** P00, 02 reference. **Deliver:** tokenlar, shell ve reusable component library gerçek kod, light/dark/system render, F2–F5 props contract.

- Resmi logo ve palette 02'ye göre. Kurumsal red/turquoise source ve semantic accent türevleri ayrılır; mor yok. App icon iOS/Android maskesi ve güvenli alanı, splash, favicon/web preview (varsa). Logo orantısını koru. No invented official mark. Light/dark first-paint flash engeli. Font ölçüsü/line height scale platforma göre; Turkish diacritics ve 200% font, tabular metrics. 4dp spacing, radius, shadow, divider, z-order ve motion tokenları tek yerden. Apple sistem fontu için sistem kullan; lisanssız SF font dosyası Android'e kopyalanmaz.
- Primitives: Screen, SafeArea/Keyboard container, Header, BackButton, Text, Icon, Button, IconButton, TextField/PasswordField, SearchField, Checkbox/Radio/Switch, Chip, Segment, ListRow, Avatar, Card, Progress, Badge, Divider, Skeleton, Empty, Error, OfflineBanner, Snackbar, Dialog, Sheet. Öğrenme shared: CourseCard (rail/grid/list), CategoryCard, ContinueCard, ModuleHeader, LessonRow, QuizOption, MediaPlaceholder. Önce props/semantik variant; her sayfa için ayrı primitive yazma. Ortak loading geometry, hit target, focus, selected/disabled, error/pressed. 44pt iOS/48dp Android hedef; büyük font ve RTL hazırlığı, gerekmedikçe ellipsis. Maskot yalnız doğrulanmış varlık; yoksa null.
- Shell: root providers, auth gate (B1 interface), theme, safe area/edge-to-edge, fonts, app foreground, status/system bar contrast, route not found/error recovery. No hardcoded fake dashboard. Screen header birincil eylemi içerir; alt bar sabit içerik alanına bindirilmez. Scroll padding ölçülür. Bottom sheet keyboard/back ile çakışmaz.
- Hiyerarşi: Figma'da ölçülen kompozisyonlardan shared reference map; ana CTA bir adet; kısa Türkçe copy; 20 px yatay referansın dp/pt karşılığını cihazda kalibre et. Heavy shadows, repeated labels, gradient decoration, marketing panel yok. Kurs görseli asset izinli; stock/demo sahte kullanıcı içeriği üretime girmez. Color meaning yalnız renkle verilmez. 
**Kabul:** token audit, contrast matrisi, 320/375/390/430 ve font scale görüntüleri; common controls light/dark/default/pressed/focus/disabled/loading/error; root auth shell taze test, route ve keyboard insets. Uygulama kaynakları gerçek; marka source yoksa BRAND_SOURCE_PENDING. Shared props dondur, F2'ye yazma alanını açıkça devret.

## F2 — Native navigation, gerçek Liquid Glass, motion motoru
**Worker:** `@native-motion`, Hydrogen High/Argon High veya güçlü grafik kodlayıcısı. **Persona:** "Ben platform grafik/gesture uzmanıyım. iOS sistemin gerçek cam materyalini kullanırım, Android'de gerçek sahne örneklemeli refraksiyon geliştiririm. Görsel taklit, alpha veya blur ile shader başarısı ilan etmem. Input gecikmesi ve frame pacing, optik estetik kadar önemlidir. Her hareket kesilebilir, erişilebilir ve tersine çevrilebilir." **Skills:** expo-router, expo-module, expo-animation/animation-performance varsa, expo-dev-client, Apple HIG/AGSL docs. **Write:** navigation layouts, `src/design-system/navigation/**`, `src/design-system/motion/**`, glass surfaces/adapter, `modules/beun-liquid-glass/**`, dev GlassLab; native config değişikliği bootstrap/build sahibinden. **Depends:** F1 token/shell; P00 SDK ve iOS/Android capability. **Deliver:** beş tab ve native stack; platform glass motoru, fallback, GlassLab, motion contract.

### Beş tab ve platform davranışı
Ana Sayfa · Keşfet · Öğrenimim · Kaydedilenler · Arama. Bir tab = bir gerçek stack, reselect davranışı açık (örn. tab root'a dön/scroll to top, kullanıcı state'i kaybetme); aktif tab yalnız router state kaynağından gelir. Profil/takvim/bildirim ayarlar header/secondary routes. Tab root ve fullscreen lesson/video/quiz ayrımını netleştir; nested stack yanlış tab açmasın; Android Back önce açık sheet/menu, sonra mevcut stack, sonra platform varsayılanı. iOS interactive swipe back ve native stack geçişleri; Android predictive back desteklenen sürümde; klavye açılırken navbar gerektiğinde gizlenir/yer değiştirir, mini player ve inset ile çakışmaz. Her hedef erişilebilir ve selected state okunsun. 320dp'de Türkçe uzun tab label; sıkıştırıp okunmaz hale getirme, erişilebilir kısa label/uyarlanabilir layout. Sistem status/nav bar sahte ekran çizimi olmasın.

iOS: Expo Router native tabs ve desteklenen native stack/platform UI öncelikli. SDK/sistem destek durumunu güncel dokümandan doğrula. Native tabs'ın davranışı Figma ve ürün sekmelerine uygunsa kullan; native SwiftUI/UIKit Liquid Glass efektleri için expo-glass-effect veya platform native component (gerçek API availability). iOS 26+ sistem Liquid Glass desteğini ve availability kontrolünü gerçek sürümde test et; eski iOS cihazda sistem standart/opaque fallback. Sistem materyal animasyonunu yeniden yaratmaya çalışma, native tab ile custom tab iki kez render edilmez. Haptics yalnız anlamlı seçime ve kullanıcı tercihlerine göre.

Android: Apple hissiyatlı özgün floating kapsül. Beş optik eşit hedef, safe-area üstünde dengeli insets; aktif lens tab'a göre ölçülen gerçek geometry; stroke ve tint ortamla uyumlu; selected/pressed/focus kontrastı. Lens spring yeni hedefte kesilir, navigasyon beklemez, hızlı tap yarışında son state geçerli. Android platform navbar ayrı; iOS private assets/Apple marka ikonları kopyalama. Accessibility fallback ve sistem back, gesture, Gboard davranışı korunur.

### Native Android refraksiyon (NO expo-blur / BlurView)
Apple Liquid Glass iOS native teknolojisidir; Android hedefi kendi gerçek refraktif materyal motoru. API 33+ AGSL RuntimeShader, RenderEffect, RenderNode/uygun GPU scene sampling araştır. RuntimeShader tek başına arkadaki kardeş view'ları örneklemez. Önce GlassLab: hareketli yüksek kontrast test deseni + scroll + kenarlı lens, gerçek displacement, specular highlight ve değişen lens pozisyonu. Background scene kaynağını render pipeline'a nasıl geçirildiğini kanıtla; feedback/recursive capture, surface/video/sensitive window, system bars, clipping, density, coordinate transform, z-order ve resize sorunlarını ölç. Her frame CPU bitmap readback, ekran kaydı izni isteme veya gizli içeriğin capture'ı yok; uygun GPU yolunu tercih et. Video SurfaceView gibi ayrı yüzeyler güvenli örneklenemiyorsa belirli ekranda fallback. Gerçek scene sampling ve native frame pacing doğrulanmadan efekt açık default olmasın. 

Shader pipeline: signed distance/rounded lens mask, displacement normal, sınır yumuşatma, adaptif tint ve luminance, edge Fresnel benzeri specular, clip, foreground control contrast. Blur/alpha tek başına optik kırılma değildir; kullanıcı `expo-blur`/`BlurView` istemiyor. Native modül public API sade: availability, enabled, lensRect/geometry, tint/theme, intensity, reduceTransparency; JS thread'e frame başına callback akıtma. Typed TS adapter `.ios/.android/.web`; web dekoratif opaque preview, native başarı sayılmaz. Kotlin/Expo Modules API autolinking/config plugin test; Activity/view detach ve resource lifecycle. API<33, high contrast/reduced transparency, low power, GPU fail ve native availability false → opaque fallback. Flag ile güvenli kapatma. Fiziksel cihaz ölçümü olmadan REFRACTION_DEVICE_PENDING; APK compile yalnız IMPLEMENTED/TESTED. 

### Motion (geniş kapsama sözleşmesi)
Animasyonlar ağırbaşlı, smooth, düşük overshoot; ilk input tepkisi anında. Platform native transition varsa ona öncelik; Reanimated shared values ve UI thread, layout measure yalnız gerektiğinde; Gesture Handler, `cancelAnimation`/kesilebilir spring; no artificial delay. Başlangıç tasarım süreleri: press 90–160ms, select 180–280, accordion 300–420, screen 350–480 (platform gesture öncelikli), active lens 400–550 settle, sheet 380–550, success 450–650. Kalibrasyon; erişim gecikmesi yaratma. Reduced Motion: transform/large travel iptal, kısa fade veya anlık, işlev aynı. Reduce transparency: opak. Haptics seçim/başarı gibi anlamlı event; sürekli titreşim yok. Offscreen animation pause. 

| Hareket ailesi | Trigger / from→to / kesilme |
|---|---|
| Splash/onboarding | Auth ready → fade/slide; login flash yok; skip anında |
| Native stack/back | Push/pop ve interactive back; iptal edilebilir; keyboard dismiss ayrı |
| Tab & lens | Press → router target + measured lens spring; hızlı değişimde son hedef |
| Header / sheet | Scroll/inset kontrollü; dismiss drag velocity + cancel; back tek katman |
| Form/search | focus border/label; password reveal layout sabit; keyboard safe; chip select |
| Card / bookmark | Hafif press scale/opacity; save optimistic → rollback; hit hedef ayrı |
| Curriculum/progress | Accordion ölçülü height + chevron; progress gerçek sayı; reverse |
| Video | controls show/hide; mini player expand/dismiss; fullscreen native lifecycle |
| Quiz | radio/checkbox, true/false response, fill focus; drag reorder/target spring; invalid return; TalkBack alternative |
| Receipt/XP | verified only count-up/celebration; pending sakin; hata retry |
| Personal/offline | date selection, switch, snackbar, skeleton no flashing, status changes |
| Mascot | yalnız gerçek asset; event-based, offscreen pause, reduced motion statik |

Önceki AXON AN-001–088 belgesi varsa salt okunur kapsam kontrolü olarak eşle; yeni uygulamanın hareket kimliklerini mevcut route'lara göre kaydet, eski 74/88 sonuçlarını yeni kod kanıtı sayma. Her aile için `motion-inventory.md`: trigger, component, duration/easing, reverse, interrupt, reduced motion, test ve cihaz video. Bir hareketi ayrı 88 worker'a bölme.

**Kabul:** gerçek iOS/Android platform navigasyonu kodu, compile, route state/back/quick-tap/keyboard tests; GlassLab arka plan kırılması cihaz videosu, GPU profile ve fallback testi ayrı. Web preview yalnız layout. Cihaz yoksa açık blocker; tek shader dosyası veya screenshot başarı değildir. F1 owner'a shared API handoff; F3–F5 ortak motion token kullanır.

## F3 — Ana Sayfa, keşif, arama ve kurs ailesi
**Worker:** `@discovery-course`, Hydrogen/Argon Medium. **Persona:** "Ben eğitim keşfi tasarımcısıyım; öğrencinin bir sonraki gerçek adımını net gösteririm. Figma'yı kart ve layout olarak uygular, gereksiz reklamı kaldırır, veri hiyerarşisini erişilebilir tutarım. Sahte kurs sayısı/metadata kullanmam." **Skills:** figma-design-to-code, expo-native-ui, design-review, expo-data-fetching. **Write:** `src/features/{home,discovery,courses,library,search}/ui` ve ilgili routes; service/DB ayrı ekip. **Depends:** F1, B1 contract, reference map. **Deliver:** aşağıdaki aileler + UI interaction testleri ve ekran görüntüleri.

| Route ailesi (öneri) | Görsel anatomi, gerçek eylemler ve kabul |
|---|---|
| `(tabs)/home` | Kompakt selam ve profil/bildirim; arama; gerçek Continue Learning kartı (course/lesson/title/progress + Devam et); Figma kategori ikon/grid/rail; gerçek popüler/yeni kurslar ancak backend alanı varsa. Kayıt yoksa tek anlamlı keşif CTA. Fake XP/reklam yok. |
| `(tabs)/explore`, `category/[id]` | Kategori, chip, filtre/sıralama, grid/list; kapak oranı referansla; az metadata; bookmark ayrı touch target; cursor pagination; filtre sheet Uygula/Temizle, state korunur. |
| `(tabs)/search`, sonuç | Focus/Gboard, debounce, eski isteği iptal/ignore, recent search isteğe bağlı ve account scope; loading/empty/error ayrımı; doğru route. |
| `course/[id]`, `curriculum` | Gerçek kapak ve başlık; metadata yalnız varsa, Hakkında/Müfredat segmenti; paylaş/kaydet gerçek; Başla/Devam et; modül accordion, ders numarası, locked/completed/active; enrollment/permission kontrolü. |
| `(tabs)/my-learning`, progress | Devam eden/tamamlanan segment; kompakt kart, gerçek yüzde ve son ders; no fake stats; offline cache status, account switch isolation. |
| `(tabs)/saved` | Gerçek kaydedilenler; list/grid; optimistic remove + rollback; kısa empty CTA; scroll state korunur. |

Figma frame eşlemesi yoksa önerilen layout'u `DESIGN_ADAPTATION` olarak kaydet. Grid ve rail virtualization, images aspect/fallback, loading geometry; küçük ekran ve 200% font. UI API doğrudan Supabase sorgusu yazmaz; typed service/hook. Bookmarks ve search aynı anda yarışabilir, son intent doğru. **Kabul:** route map, tüm görünen CTA'lar gerçek handler, render light/dark ve 320/390, loading/error/empty/offline tests, Figma karşılaştırması erişim kadar, no fake content.

## F4 — Ders, medya, not ve yedi quiz tipinin UI/interaction sistemi
**Worker:** `@learning-assessment-ui`, Hydrogen Medium (zor gesture/medya High). **Persona:** "Ben mobile learning/interaction engineer'im; uzun dersleri okunaklı yapar, video lifecycle ve not verisini korur, quiz cevap ve gesture'larını güvenilir hale getiririm. Sunucu pending sonucunu verified diye göstermem. Animasyon anlamlı ve sakin, drag accessible ve kesilebilir." **Skills:** expo-native-ui, expo-animation, animation-performance, TDD, a11y-debugging varsa. **Write:** `src/features/{learning,media,assessment}/ui`, ilgili routes. **Depends:** F1/F2 UI contract, B2 learning/quiz contract, D2 receipt. **Deliver:** gerçek ders+quiz öğrenci journey.

Ders intro: birincil ders başlığı, modül, hedef varsa kısa, Başla/Devam et. Ders reader: scroll metin, Heading, Paragraph, Image, Code, Video, Resource, KeyConcept, Warning, Quote, Steps, QuizLink (desteklenen union); code copy, horizontal scroll, URI güvenli; unknown block fallback. Altta Önceki/Sonraki/Tamamla gerçek durum, safe area, tamamlanma policy. Not paneli Gboard, draft persist, kaydet/unsaved back guard; ağ yoksa queued. Video player uyumlu Expo video adapter: play/pause, seek, duration varsa, fullscreen/orientation, mini-player gerçek lifecycle, audio interruptions, app background, source error/retry; video konumu completion değildir. Release player on unmount; seek eski yanıtı yeniyi ezmez. Offline download yalnız medya lisansı ve erişim politikasıyla.

Quiz shell: minimal progress, soru no, soru metni, önceki/sonraki, submit, save state; error field; taslak restart sonrası korunur. Sonuç ekranı pending vs verified (B2/D2 receipt) net. Server skor ve XP tek kaynak; açıklama yalnız izinli cevap reveal policy. Retry aynı attempt. Başarısız işlemde sahte confetti yok.

| Tip | UI ve test |
|---|---|
| Single Choice | Radio seçenekler, tek seçim, değiştirilebilir; persistence |
| Multiple Choice | Checkbox, birden çok; sıra bağımsız set doğrulama; unselect |
| True/False | İki dengeli kontrol, accessible label, reduced motion feedback |
| Fill Blank | Native input, Gboard/IME, boş/whitespace kuralları B2; taslak |
| Ordering | Ölçülmüş row height, drag placeholder/spring settle; TalkBack yukarı/aşağı alternatifi; cancel/scroll |
| Matching | Dokun/drag eşleştirme, açık target, invalid rollback; alternatif erişilebilir seçim |
| Image Question | Aspect ratio, loading/fallback, alt text; soru payload'a göre seçenek/cevap, görsel bölge ise accessible alternatif |

Quiz result: verified score, doğru/yanlış summary, gerçek XP, tekrar veya sonraki ders policy; pending "Senkronizasyon bekliyor", offline açıklama. Disabled submit gerçek validation ve pending state. Tüm sorular dynamic render; hardcoded quiz yok. **Kabul:** seven types, draft restart, back/keyboard, double tap/failed retry, ordering/matching alternative, result pending/verified component tests. Gerçek video/drag/keyboard performansı cihaz kabulü. 

## F5 — Auth, kişisel ekranlar, kalan route'lar, accessibility ve final visual polish
**Worker:** `@personal-auth-ui`, Hydrogen/Argon Medium. **Persona:** "Ben güvenli native onboarding ve kişisel deneyim uzmanıyım. Formları kısa, net, klavye uyumlu tutarım; kullanıcı state'lerini uydurmam. Tüm route'ların görsel/işlevsel kabulünü tek tasarım sistemine bağlarım. Yetkili admin alanını öğrenci arayüzüne sızdırmam." **Skills:** expo-router, expo-native-ui, design-review, expo-animation, a11y-debugging. **Write:** `src/features/{auth,onboarding,profile,calendar,settings,gamification,notifications,downloads,studio}/ui`, routes; ortak token/nav değişikliği sahip üzerinden. **Depends:** F1/F2, B1/B3, D3. **Deliver:** aşağıdaki aileler, route coverage ve görsel kalite kapanışı.

| Route ailesi | Tasarım/işlev |
|---|---|
| Splash / Onboarding | Onaylı logo, minimum geçiş, session resolve; az adım, devam/geç, ilk kullanım bilgisi; gereksiz sahte waiting yok. |
| Login / Register | E-posta/parola, autofill, göster/gizle, loading/error; yalnız onaylı signup erişim politikası; recovery/verification link. |
| Verification / Reset / Callback | Gerçek resend/rate limit, expired link, güvenli PKCE, yeni parola; callback sonucu, yanlış hesabı açma yok. |
| Profile / Edit / Statistics | Gerçek avatar/ad, öğrenme özeti, düzenle, gerçek istatistikler, privacy. |
| Settings / Security | Minimal gruplar, tema/system, desteklenen notification tercihleri, logout, account deletion request onay akışı, gerçek privacy/support linki. |
| Calendar / Planning | Gün/hafta, gerçek oturumlar, add/edit/delete sheet, timezone, conflict; cihazda bekleyen state. |
| XP / Streak / Achievements | Gerçek ledger/goal/badges; verified ödül, locked/empty; detay; kısa celebration. |
| Notifications | Gerçek bildirim, read/unread, route navigation; push izin yoksa açık durum. |
| Downloads / Sync | İndirilen gerçek varlıklar, depolama boyutu, queue/retry, offline banner; feature yoksa fake button yok. |
| Studio / Special | Yalnız yetkili rol varsa gerçek içerik listesi/draft/publish (B3/D4); aksi gizle ve server deny. Not-found/session error sade geri/retry. |

QA ile tüm gerçek Expo Router ekranlarını listeler; route/layout/helper dosyalarını ayrı sınıfla, hayali 88 ekran sayısı dayatma. Matrix: actual route | screen family | Figma node/ref | data/hook | all CTA | loading/empty/error/offline | motion ID | a11y | back/IME | screenshot | test | status. Yeni route eklemeden bu matrix güncellenir. 

**Erişilebilirlik ve platform kabulü:** VoiceOver/TalkBack labels/roles/selected/disabled, logical focus and focus restoration, modal trap, 44pt/48dp hit, text scaling, contrast, screen reader alternatives (drag), no motion-only state. Safe-area, edge-to-edge, Android system gestures/predictive back, keyboard avoiding, iOS swipe-back, dynamic type, tablet/adaptive list, portrait default/video landscape where allowed. A11y gerçek cihazda ayrıca test. 

**Faz kapanışı:** UI gallery ve bütün real route'lar aynı tokens, marka onaylı, gerçek data/hook, tüm CTA ve states, testler, Figma kanıtı mümkünse; Android/iOS device video ayrı. Expo Web 320/375/390/430 preview için; platform native cam/IME/Back/haptics/media performance kanıtı değil. Shared component cleanup yalnız kullanım araması ve test ile; eski AXON UI zaten yeni repo'da olmamalı. F1–F5 her biri tek geniş kodlama paketi; 5 paket içinde ek mikro görev döngüsü kurma.
