# Beün Academy — Apple motion, native materyal ve adaptive layout

**Faz / sorumluluk:** 15_FAZLAR.md içindeki ilgili paket; Terra lead ve atanmış Luna owner.

## MOT-01 — Native platform

React Native+Expo; Android Kotlin/AGSL/RuntimeShader, edge-to-edge, insets, predictive back, Android Back, Gboard, haptics, TalkBack. iOS Swift/SwiftUI/UIKit, native navigation, interactive swipe back, safe area, Dynamic Type, VoiceOver, Reduce Motion/Transparency. Ortak premium tasarım ama doğal platform davranışları.

## MOT-02 — Liquid Glass ve refraksiyon

`modules/beun-liquid-glass` korunur ve incelenir. Desteklenen iOS sürümünde gerçek sistem Liquid Glass, Android'de Kotlin/AGSL ve desteklenen native scene sampling/refraksiyon. Expo Blur/BlurView yok; basit transparan/blur gerçek refraksiyon sayılmaz. Floating navbar lens, uygun toolbar/navigation yüzeyleri; her yüzeye glass uygulama, okunabilirlik/GPU maliyeti. Desteklenmeyende kaliteli opak fallback, ayrı raporla. YouTube üstüne overlay yok.

## MOT-03 — Navbar

Beş sekme, floating safe-area yerleşimi, akıcı lens seçili durum, optik ikon hizası, içerik kapatmama, klavye davranışı, uygun tab stack ve scroll state koruma. Hızlı geçişte lens doğru hedefte kalır. Misafir ve öğrenci tutarlılığı.

## MOT-04 — Motion tokens

Başlangıç hedefleri: press 90–140ms, focus 160–260ms, içerik 180–300ms, özel geçiş 280–420ms, sheet 300–500ms, accordion 240–380ms, lens 350–550ms, drag settle 180–320ms, başarı 350–600ms, progress 200–350ms. Bunlar öneri; gerçek native transition ve mevcut preset öncelikli. Ortak duration/easing/spring/gesture token; keyfi gecikme yok. Apple HIG motion ilkelerini ve gerçek API'leri doğrula.

## MOT-05 — Motion kapsamı

Native splash/logo, onboarding swipe/indikator, login/kayıt, misafir giriş/öğrenci geçişi/auth sheet, push/pop, interactive swipe back/predictive back, tab/lens/header, kart/favori, input/klavye, arama/filtre, accordion/modül/ders, modal/sheet, quiz soru/cevap/drag/eşleştirme, XP/başarım/progress, indirme/loading/skeleton/empty/error/retry/toast/banner, Studio navigasyon/blok editörü/sıralama/YouTube doğrulama/autosave/yayınlama. Her hareket için tetik, başlangıç/hedef, timing/spring/easing, gesture, interruption, thread, Reduce Motion ve kabul kanıtı. Doğal, kesilebilir, hızlı etkileşim, gereksiz gösteriş yok.

## MOT-06 — Akıcılık

Reanimated ve Gesture Handler, uygun UI thread hareketi, platform native transitions; gereksiz render ve layout sıçraması yok, liste virtualization, çift navigation ve flicker önleme. 60Hz (~16,7ms) ve desteklenen 120Hz (~8,3ms) frame bütçesi, gerçek cihaz frame time/jank/JS-UI thread/GPU/memory/CPU/scroll/startup ölçümü. Video lifecycle, ağ ve cache maliyeti. Reduce Motion/a11y korunur. Ölçülmemiş akıcılık veya kusursuzluk iddiası yok.

## MOT-07 — Adaptive layout

320–359 küçük telefon, 360–599 telefon, 600–839 kompakt tablet, 840–1199 tablet, 1200+ geniş. Tek kolon, uygun çift panel, sidebar/detail; iPad/foldable/portrait/landscape. Portre kilidini değerlendir; resize/rotasyon sırasında form/ders/player/navigation state korunur. Safe area, klavye, büyük font ve okunabilirlik.

### Beş tab ve platform davranışı
Ana Sayfa · Keşfet · Öğrenimim · Kaydedilenler · Arama. Bir tab = bir gerçek stack, reselect davranışı açık (örn. tab root'a dön/scroll to top, kullanıcı state'i kaybetme); aktif tab yalnız router state kaynağından gelir. Profil/takvim/bildirim ayarlar header/secondary routes. Tab root ve fullscreen lesson/video/quiz ayrımını netleştir; nested stack yanlış tab açmasın; Android Back önce açık sheet/menu, sonra mevcut stack, sonra platform varsayılanı. iOS interactive swipe back ve native stack geçişleri; Android predictive back desteklenen sürümde; klavye açılırken navbar gerektiğinde gizlenir/yer değiştirir, oynatıcı ve inset ile çakışmaz. Her hedef erişilebilir ve selected state okunsun. 320dp'de Türkçe uzun tab label; sıkıştırıp okunmaz hale getirme, erişilebilir kısa label/uyarlanabilir layout. Sistem status/nav bar sahte ekran çizimi olmasın.

iOS: Expo Router native tabs ve desteklenen native stack/platform UI öncelikli. SDK/sistem destek durumunu güncel dokümandan doğrula. Native tabs'ın davranışı Figma ve ürün sekmelerine uygunsa kullan; native SwiftUI/UIKit Liquid Glass efektleri için expo-glass-effect veya platform native component (gerçek API availability). iOS 26+ sistem Liquid Glass desteğini ve availability kontrolünü gerçek sürümde test et; eski iOS cihazda sistem standart/opaque fallback. Sistem materyal animasyonunu yeniden yaratmaya çalışma, native tab ile custom tab iki kez render edilmez. Haptics yalnız anlamlı seçime ve kullanıcı tercihlerine göre.

Android: Apple hissiyatlı özgün floating kapsül. Beş optik eşit hedef, safe-area üstünde dengeli insets; aktif lens tab'a göre ölçülen gerçek geometry; stroke ve tint ortamla uyumlu; selected/pressed/focus kontrastı. Lens spring yeni hedefte kesilir, navigasyon beklemez, hızlı tap yarışında son state geçerli. Android platform navbar ayrı; iOS private assets/Apple marka ikonları kopyalama. Accessibility fallback ve sistem back, gesture, Gboard davranışı korunur.

### Native Android refraksiyon (NO expo-blur / BlurView)
Apple Liquid Glass iOS native teknolojisidir; Android hedefi kendi gerçek refraktif materyal motoru. API 33+ AGSL RuntimeShader, RenderEffect, RenderNode/uygun GPU scene sampling araştır. RuntimeShader tek başına arkadaki kardeş view'ları örneklemez. Önce GlassLab: hareketli yüksek kontrast test deseni + scroll + kenarlı lens, gerçek displacement, specular highlight ve değişen lens pozisyonu. Background scene kaynağını render pipeline'a nasıl geçirildiğini kanıtla; feedback/recursive capture, surface/video/sensitive window, system bars, clipping, density, coordinate transform, z-order ve resize sorunlarını ölç. Her frame CPU bitmap readback, ekran kaydı izni isteme veya gizli içeriğin capture'ı yok; uygun GPU yolunu tercih et. Video SurfaceView gibi ayrı yüzeyler güvenli örneklenemiyorsa belirli ekranda fallback. Gerçek scene sampling ve native frame pacing doğrulanmadan efekt açık default olmasın. 

Shader pipeline: signed distance/rounded lens mask, displacement normal, sınır yumuşatma, adaptif tint ve luminance, edge Fresnel benzeri specular, clip, foreground control contrast. Blur/alpha tek başına optik kırılma değildir; kullanıcı `expo-blur`/`BlurView` istemiyor. Native modül public API sade: availability, enabled, lensRect/geometry, tint/theme, intensity, reduceTransparency; JS thread'e frame başına callback akıtma. Typed TS adapter `.ios/.android/.web`; web dekoratif opaque preview, native başarı sayılmaz. Kotlin/Expo Modules API autolinking/config plugin test; Activity/view detach ve resource lifecycle. API<33, high contrast/reduced transparency, low power, GPU fail ve native availability false → opaque fallback. Flag ile güvenli kapatma. Fiziksel cihaz ölçümü olmadan REFRACTION_DEVICE_PENDING; APK compile yalnız IMPLEMENTED/TESTED.

## Ayrıntılı motion uygulama matrisi

`src/design-system/motion/` içinde tek kaynak: tokens, presets, reduceMotion policy, reusable hooks/pressables, navigation transition config, motion inventory. Ajan teknoloji seçimini `expo-animation` SKILL.md ve resmi Reanimated/Gesture Handler dokümanına bağlar. Animasyon native/UI thread üzerinde çalışmalı; frame başı React state setState/bridge/network çağrısı yok. Transform ve opacity önce; layout animation gerektiğinde, ölçüm/keyboard/inset kaynakları gerçek. Motion engine keyframe sayısı için değil, continuity için var. Native iOS transition destekleniyorsa sistem süresi ve curve'ü override etme. Android custom transition platform gesture ile uyumlu. iOS 27 hissi ağırbaşlı, yumuşak, kesilebilir; tepki ilk frame'e yakın, navigasyon settle sonunu beklemez. Ağ isteğini animasyon bitimine bağlama; layout shift'i gerçek skeleton geometrisiyle önle.

| Preset | İlk tasarım aralığı (kalibre et) | Davranış |
|---|---|---|
| press | 90–140ms | 1→0.98 scale veya tint; dokunuş bırakınca doğal settle; cancel rollback |
| focus/select | 160–260ms | border/tint/icon/label; text focus gecikmesiz |
| content reveal | 180–300ms | fade + 4–10dp translate; tek sefer, tekrar mount'ta gereksiz yok |
| native stack | sistem; custom 280–420ms | push/pop ters yön, back progress ve cancel; gesture gerçek zamanlı |
| sheet/dialog | 300–500ms | scrim + spring/scale, swipe/keyboard, exit tersine |
| accordion | 240–380ms | ölçülen content height, chevron, hızlı toggle kesilebilir |
| tab lens | 350–550ms settle | ölçülen geometry'ye yönlenir; hızlı taps son hedef, no duplicate state |
| reorder/matching | gesture anında; settle 180–320ms | parmak takibi, snap/rollback, auto-scroll kontrollü |
| success | 350–600ms | kısa feedback, gerçek yerel commit/receipt (uzakta server result) sonrası; reduced motion statik |
| progress | 200–350ms | gerçek değer → yeni gerçek değer, retry/pending ayrı |

Süreler zorunlu Apple ölçüsü değil; platform davranışını ve kullanıcı hissini kalibre et. Damping yüksek, overshoot az veya sıfır; büyük bounce yok. Gesture sırasında animation interruption/cancel; unmount/resource cleanup. `Reduce Motion` ile large transform/zoom/parallax/stagger iptal, kısa fade veya anlık, kontrol işlevi aynı. `Reduce Transparency` ile cam opak; Android erişilebilirlik ayarları ve güç/performance fallback. Haptics sadece meaningful selection/success; OS setting'e saygı, web no-op. Infinite shimmer/loop ekran dışı ve reduced motion'da durur. Animasyonun görsel kalitesi motion capture ve cihaz ölçümüyle değerlendirilir, yalnız jest mock ile değil.

### Route/motion matrisi — bütün ekran aileleri

Her route ID'si gerçek `src/app` envanterinde bir satıra eşlensin. Açılış, kapanış, iç etkileşim, kesilme ve reduced-motion durumları aynı kullanıcı akışı içinde test edilir. Her satır ayrı görev değildir; ilgili ekran owner ortak preset kullanır. Ekranlar gerçek veriye bağlı, boş durum farklı. Aşağıdaki düzen, Figma görseli erişilebildiğinde ölçüyle kalibre edilir.

| Ekran | White-first kompozisyon / davranış | Açılış–kapanış ve etkileşim |
|---|---|---|
| Splash | Beyaz merkez logo, native launch screen | Native launch→hazır UI fade; auth flash yok; yapay bekleme yok |
| Onboarding | Büyük görsel, kısa başlık, 1 CTA, sayfa göstergesi | Swipe/next ilerleme, skip anında, ters swipe, dots settle; reduced motion sade |
| Login | Ortalı logo, kısa başlık, inputlar, ana CTA | Native push veya auth swap; focus border, keyboard follow, reveal, loading stable |
| Register | Aynı form ritmi, minimum alan | Push/pop, keyboard/focus, inline validation fade, çift tap engel |
| Verification | Durum simgesi, tek resend | Auth route swap, resend timer gerçek, başarı fade; countdown tekrar animasyon yok |
| Recovery | Email/new password, sade hata | Native push/pop, keyboard, success swap; eski link ve cancel |
| Home | Kompakt header, devam kartı, kategori, 5 kurs gerçek veri | Tab native/preset, content reveal bir kez, course press→detail, scroll tab lens, refresh |
| Keşfet | Arama/filtre, gerçek kategori ve grid/list | Tab, chip select, grid reflow, scroll, refresh; tablet resize state korunur |
| Kategori | Kategori başlığı ve ilgili kurs | Push/pop, list reveal, filter/selection, empty→result fade |
| Kurs filtre | Grup seçenekleri, uygula/temizle | Sheet open/drag/dismiss, scrim, chip, back/cancel, keyboard |
| Arama | Focusable input, kısa geçmiş, gerçek sonuç | Tab/push, focus/IME, debounce result crossfade, clear; stale response yok |
| Kurs detay | Kapak, başlık, kısa metadata, about/curriculum, CTA | Native push/pop, image reveal, segmented indicator, bookmark feedback, enroll progress |
| Müfredat | Modül/lesson satırları, locked/active/done | Push/pop veya tablet panel, accordion height/chevron, progress; hızlı toggle |
| Öğrenimim | Devam/tamamlanan, gerçek ilerleme kartları | Tab, segment move, progress update, list insertion/removal stabil |
| Kaydedilenler | Kompakt course card ve bookmark | Tab, undo/removal layout animation, rollback eski konumu korur |
| Ders intro | Kısa hedefler, süre gerçekten biliniyorsa, başla | Push/pop, CTA press, ders transition; yapay bekleme yok |
| Ders | Okunur metin, içerik, önceki/sonraki, tamamla | Native push/pop, content transition, scroll restore, completion verified feedback |
| Video | Resmî YouTube oynatıcısı, dışarıda ders araçları | Resmî oynatıcı kendi kontrolleri; uygulama fullscreen/orientation lifecycle ve ders geçişi; overlay yok |
| Kod/kaynak | Okunur code, copy, resource | Copy feedback, horizontal scroll, link open/return; gereksiz page motion yok |
| Not | Kısa header, büyük editor, save state | Sheet/panel, keyboard track, autosave status, dismiss guard, draft preserve |
| Quiz shell | Soru no, progress, içerik, next/prev | Native open/close, yönlü soru değişimi, submit progress, pending state |
| Single choice | Seçenekler, net tek selected | Tint/border/check spring, answer persists; değişim kesilebilir |
| Multiple choice | Çoklu check, tutarlı seçenekler | Independent toggle, no layout jump; deselect ters hareket |
| True/False | İki simetrik hedef | Press/select, doğrulama sonrası feedback; aşırı shake yok |
| Fill blank | Input ve soru | Focus/IME, validation fade, draft restore, navigation cancel |
| Ordering | Ölçülen satırlar, drag handle, erişilebilir alternatif | Gesture follows finger, placeholder, autoscroll, settle/rollback, cancel/reduced motion |
| Matching | Eşleşen öğeler, clear state, tap alternatifi | Target highlight, connection settle, invalid rollback, scroll conflict çözümü |
| Image question | Gerçek görsel, oran, alt text, seçenek | Image reveal/zoom yalnız gerekiyorsa, selection, error placeholder; reduced motion |
| Quiz sonuç | Verified skor, XP, açıklama, devam | Result reveal, verified count update, kısa success; pending asla kutlama yok |
| Takvim | Gün/hafta seçimi, gerçek plan | Push/panel, date selection, month switch, edit sheet, delete undo uygunsa |
| Profil | Avatar, gerçek ad, özet, group list | Push/pop, edit sheet, avatar update, save feedback; account switch eski veri göstermez |
| Ayarlar | Native grouped controls, tema/güvenlik | Push/pop, switches native, theme transition without flash, confirmation dialog |
| Başarılar/XP | Gerçek progress ve badge, kısa metin | Push/panel, badge reveal yalnız kazanıldığında, detail transition |
| Bildirimler | Gerçek list, okunmuş durum | Push/pop, read state fade, detail navigation, retry |
| İndirilenler/offline | Gerçek dosya/durum, yönetim | Push/panel, progress, cancel/retry, status transition; pending dürüst |
| Studio (zorunlu, yalnız yetkili) | Gerçek minimal form/editör | Native form push/sheet, focus/IME, save state, discard confirmation |
| Error/404/session expired | Kısa hata + tek aksiyon | Safe route reset, retry feedback, session swap; eski özel içerik flash yok |

Misafir login, auth sheet, misafirden öğrenciye geçiş; Studio video URL doğrulama, blok ekleme/sıralama, autosave ve publish receipt hareketleri ayrıca envantere eklenir. Her route/component için gerçek ID, trigger, from/to, spring/easing/duration, interrupt/cancel/reverse, reduce motion, haptic, thread ve test. Animasyon gerçek kullanıcı eylemine hemen yanıt verir; ağ isteği animasyon bitimine bağlanmaz. Offscreen loop durur. Video player kontrollerine müdahale edilmez.

## Adaptive ayrıntı ve erişilebilirlik
useWindowDimensions ve safe-area, gerçek fontScale; statik ekran genişliği veya cihaz adıyla layout seçme. Telefon tek kolon; kompakt tablet master/detail uygun; tablet sidebar, iki panel; 1200+ içerik maksimum genişliği ve hizalama. Reader yaklaşık 680–760 birim, form yaklaşık 360–440 birim başlangıç hedefi; Figma ve cihazda kalibre et. Foldable hinge/occlusion yalnız gerçek API varsa; aksi halde güvenli pencere düzeni. Rotasyon/reflow form, quiz, scroll, player ve tab state kaybettirmez. 320 dar ekran, 200% font, landscape kısa yükseklik; Android 48dp/iOS 44pt hedef. VoiceOver/TalkBack, odak sırası, labels, klavye, contrast, Reduce Motion/Transparency, drag alternatifi. Haptics yalnız anlamlı seçim/başarı, kullanıcı tercihiyle. Native iOS destek sürümü ve SDK gerçek availability; Android API 33+ AGSL yalnız cihazda doğrulanmışsa. Destek dışı cihazda opak fallback, web yalnız dekoratif fallback. Düşük güç/ısı/GPU hata/erişilebilirlik durumunda güvenli kapatma.

## Ölçüm ve kabul
Gerçek cihazda release-like build; cold/warm startup, long scroll, JS/UI frame time, GPU/shader on-off, memory, CPU, thermal, power, repeated navigation, WebView lifecycle. 60Hz ve desteklenen 120Hz ayrı; 16.7/8.3ms frame budget hedefi, p95/jank ve cihaz/OS/refresh/ölçüm aracı kaydı. Hızlı tap, reverse, cancel, back, IME, resize, reduced-motion ve refraction GlassLab hareketli desen kanıtı. Figma, web ve native cihaz kabulü ayrı. Resmî kaynak: https://developer.apple.com/design/human-interface-guidelines/motion ; https://developer.apple.com/design/human-interface-guidelines/materials ; https://developer.apple.com/documentation/TechnologyOverviews/adopting-liquid-glass ; https://developer.android.com/develop/ui/views/graphics/agsl/using-agsl ; https://developer.android.com/develop/adaptive-apps/guides/use-window-size-classes .
