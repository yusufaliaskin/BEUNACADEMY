# BEÜN Academy — K4 Motion Envanteri ve Denetimi (A3)

**Kart:** K4 Motion envanteri (ENVANTER + BULGU). `src/**` değiştirilmedi.
**Tarih / bağlam:** 2026-12-01 · Expo SDK 58 / RN 0.88.1 / Reanimated 4.7.1 / Gesture Handler 3.3.0
**Bağlayıcı kaynak:** `docs/master/00_MASTER_DIREKTIF_V10.md` §7.2, §3.2, §10; `docs/master/06_MOTION_NATIVE_ADAPTIVE.md` MOT-03…MOT-06 ve "Ayrıntılı motion uygulama matrisi".
**Yöntem:** `src/**` Glob/Grep/Read (tam kaynak envanteri) + Expo Web runtime ölçümü (Playwright `channel="chrome"`, viewport 390/320/768/1024, `prefers-reduced-motion` emülasyonu). Native ölçüm yapılmadı.

---

## 1. Özet sayılar

| Metrik | Değer |
|---|---|
| Animasyonlu yüzey (ürün kodu, kodla doğrulanmış) | **24** (+1 yalnız dev route) |
| Statik "animasyonsuz" etkileşim durumu (press/focus/selection) | **10** bileşen ailesi |
| Reanimated kullanan dosya | **19** (11'i `src/design-system/motion/`, 8'i tüketici) |
| RN `Animated` API / `LayoutAnimation` / `withDecay` kullanımı | **0** (hepsi Reanimated worklet; JS-driven animasyon yok) |
| Tanımlı preset | **10** (`MOTION_PRESETS`) |
| Preset'i gerçekten tüketen | **4** (press, tabLens, sheetDialog≈, nativeStack=platform) |
| Hiç kod yolu olmayan preset | **4** (focusSelect, contentReveal, accordion, success) |
| Ölü/kopya preset | **2** (reorderMatching: settle hedefi sabit 0; progress: hook yerine inline `withTiming`) |
| Kullanılmayan motion hook | **3** (`useContentRevealMotion`, `useAccordionMotion`, `useProgressMotion` – sıfır tüketici) |
| Reduced Motion açığı (animasyon süren yüzey) | **5** (Switch, onboarding dot width, splash FadeIn, DeleteAccountDialog fade, MMB reset penceresi) |
| Runtime ölçülen senaryo (web) | **10 PASS**, **5 NOT RUN**, native **BLOCKED** |
| P0 / P1 / P2 bulgu | **5 / 11 / 9** |

### Aile kapsaması (§7.2 zorunlu 17 aile)

| Aile | Durum | Kanıt |
|---|---|---|
| press | PARTIAL (2/8 yüzey animasyonlu) | `usePressMotion` yalnız `CourseCard`, `BooleanQuestion`; Button/IconButton/Checkbox/Radio/Segment/QuizOption/Chip statik opacity |
| focus | MISSING | `TextField.tsx:56-67` border `1→2` anlık (layout shift), animasyon yok |
| selection | MISSING | `QuizOption`, `Segment`, `Radio`, `Checkbox` anlık renk swap |
| toggle | PARTIAL | `Switch.tsx:27-35` spring var, Reduce Motion yok; Checkbox/Radio anlık |
| reveal | PARTIAL | onboarding kart (+), `useContentRevealMotion` ölü |
| dismiss | PARTIAL | sheet exit ✓; `Snackbar`, `AnimatedPresence` exit ✗ |
| route push/pop | PLATFORM-ONLY | `src/app/_layout.tsx:32-42` hiç `animation`/`animationDuration` yok |
| shared element | MISSING | kodda geçmiyor |
| sheet | IMPLEMENTED | `BottomSheet.tsx` (runtime ölçüldü) |
| modal | PARTIAL | `Dialog` native fade ✓, `DeleteAccountDialog` reduce gate yok |
| accordion | IMPLEMENTED (yanlış mekanizma) | `ModuleAccordion.tsx:54-73` `LinearTransition` + ölçülmemiş height, chevron rotasyonu yok |
| lens | PARTIAL | bottom tab ✓ (runtime), rail/sidebar'da lens ve motion yok |
| progress | IMPLEMENTED (width animasyonu) | `Progress.tsx:37-46` |
| success | **MISSING** | `QuizResultScreen`, `CourseCompletionScreen`, `AchievementsScreen` tamamen statik |
| error | **MISSING** | `ErrorState` / inline hata anlık beliriyor |
| theme | **MISSING** | tema renkleri anlık değişiyor + boot flash (`ThemePreferenceBridge.tsx:16-22`) |
| keyboard | PARTIAL | `FloatingCapsuleTabBar.tsx:90-92` klavyede `return null` (anlık yok olma) |

---

## 2. Envanter tablosu

> Değerler kaynaktan okundu; "RT-nn" işaretli satırlarda runtime ölçümü var (§3).
> Kesilebilir = ters hedef/iptal güvenli mi. RM = Reduced Motion davranışı.

| ID | Aile | Tetikleyici | Dosya:satır | Mekanizma + değer | Kesilebilir | RM | Çıkış / unmount | Risk |
|---|---|---|---|---|---|---|---|---|
| M01 | press | Kart/tile basılı tutma | `src/design-system/motion/usePressMotion.ts:34-63` | `withTiming` scale 1→0.97, opacity 1→0.88; giriş 120ms `decelerate`, çıkış 120ms `standard` (`createTimingConfig('press')` = `MOTION_DURATION.press.default`) | Evet – her iki fazda `cancelAnimation` | Scale 1'de sabit, opacity anlık 0.88 (süre yok) | Cleanup'ta `cancelAnimation` | Press-out giriş kadar uzun; RM'de opacity süresiz sıçrama |
| M02 | press | Button | `src/design-system/primitives/Button.tsx:75-89` | Stil-swap `opacity 0.86` | n/a | Yok sayılmaz (statik) | n/a | Preset dışı; basınca animasyon yok |
| M03 | press | IconButton (bookmark/close) | `src/design-system/primitives/IconButton.tsx:58-70` | Stil-swap `opacity 0.72` + focus `borderWidth 1→2` | n/a | n/a | n/a | Animasyonsuz; bookmark geri bildirimi yok (M-noted) |
| M04 | toggle | Checkbox | `src/design-system/primitives/Checkbox.tsx:34-37` | Stil-swap `0.78`, check ikonu mount | n/a | n/a | n/a | Check ikonu "pop", toggle preseti yok |
| M05 | selection | Radio | `src/design-system/primitives/Radio.tsx:33-36` | Stil-swap, iç nokta mount | n/a | n/a | n/a | Aynı |
| M06 | selection | Segment | `src/design-system/primitives/Segment.tsx:55-63` | Stil-swap `0.85` + seçili arka plan swap | n/a | n/a | n/a | Seçim göstergesi animasyonsuz (MOT: "segment motion") |
| M07 | selection | QuizOption (single/multiple) | `src/design-system/learning/QuizOption.tsx:33-61` | Renk/border swap, `state` doğru/yanlış anlık | n/a | n/a | n/a | MOT "tint/border/check spring" karşılanmıyor |
| M08 | focus | TextField focus | `src/design-system/primitives/TextField.tsx:56-67` | `borderWidth 1→2` + renk, anlık | n/a | n/a | n/a | 1px içerik zıplaması (layout shift), 160–260ms geçiş yok |
| M09 | onboarding | Onboarding kart carousel | `src/features/onboarding/ui/OnboardingScreen.tsx:68-74` (handler 136-140) | `interpolate(scrollX)`: opacity 0.35→1, scale 0.94→1, `Extrapolation.CLAMP`; `useAnimatedScrollHandler` (UI thread) | Scroll ile doğal | `reduceMotion ? undefined : animatedStyle` ✓ | n/a | RT-01 |
| M10 | onboarding | Sayfa noktaları | `src/features/onboarding/ui/OnboardingScreen.tsx:110-117` | `interpolate` **width** 8→24 (layout property) | Scroll ile | **YOK** (`animatedStyle` her zaman bağlı) | n/a | RT-02; layout animasyonu + RM açığı (P0-2) |
| M11 | lens | Bottom tab geçişi (X) | `src/design-system/navigation/FloatingCapsuleTabBar.tsx:73-83` | `useInterruptibleSpring('activeLens')` damping 26 / stiffness 290 / mass 0.95 → `translateX` | Evet (`cancelAnimation` + latest-target-wins) | Anlık atlama ✓ | Cleanup cancel | RT-03/04 |
| M12 | lens | Bottom tab geçişi (genişlik) | `src/design-system/navigation/FloatingCapsuleTabBar.tsx:76-83` | Aynı spring → **`width`** (layout property), `Math.max(44, …)` | Evet | Anlık | Cleanup | UI thread'de layout; ilk ölçüm fallback'i (P1-2) |
| M13 | navbar | Klavye açılması | `src/design-system/navigation/FloatingCapsuleTabBar.tsx:90-92` | `if (keyboardVisible) return null` | n/a | n/a | **Anlık unmount** | Sert kaybolma/belirme; AnimatedPresence yok (P2-2) |
| M14 | navbar/rail | Rail seçimi (600–839dp / sidebar ≥840) | `src/design-system/navigation/AdaptiveNavigationRail.tsx:65-102` | Statik `backgroundColor` swap (pressed `surfaceMuted`) | n/a | n/a | n/a | RT-07: tablette lens/motion yok (P1-3) |
| M15 | sheet | Açılış (scrim) | `src/design-system/primitives/BottomSheet.tsx:98-101` | `withTiming(1)` 280ms `Easing.out(quad)` | Evet (cancel + retarget) | Anlık (`fade.value = 1`) ✓ | — | RT-08 |
| M16 | sheet | Açılış (panel) | `src/design-system/primitives/BottomSheet.tsx:102`, sabit `OPEN_RISE=48` (`:31`) | `withSpring(0, SPRING_PRESETS.gentle)` 24/260/1 | Evet | Anlık ✓ | — | RT-08: 0.5px settle **402ms**, 0.1px **497ms**, overshoot **−1.45px** (sheet 300–500 ✓) |
| M17 | sheet/dismiss | Kapanış (scrim) | `src/design-system/primitives/BottomSheet.tsx:75-78` | `withTiming(0)` `MOTION_DURATION.press.max`=160ms `in(quad)` | Evet | Anlık ✓ | — | RT-09 |
| M18 | sheet/dismiss | Kapanış (panel) | `src/design-system/primitives/BottomSheet.tsx:79-84` | `withTiming(sheetHeight)` `MOTION_DURATION.select.max`=280ms `in(cubic)`; `runOnJS(finishClose)` | Evet (finished guard) | Anlık + anında `onClose` ✓ | **Animasyon bittikten sonra** unmount ✓ | RT-09: 0→403.7px, 12 ara kare, ~333ms; sheet ailesi min 300ms sınırında |
| M19 | sheet | Drag-to-dismiss | `src/design-system/primitives/BottomSheet.tsx:118-129` | `Gesture.Pan()`; `translationY` birebir; eşik 80px / 900px/s; altında `withSpring(0, gentle)` | Evet | `.enabled(!reduceMotion)` ✓ | `onFinalize` temizlik | Backdrop `interpolate` ile senkron (`:131-133`) |
| M20 | modal | Dialog | `src/design-system/primitives/Dialog.tsx:38-43` | `Modal animationType="fade"` (native) | Platform | `reduceMotion ? 'none' : 'fade'` ✓ | Native | Scale/spring yok (sheetDialog tanımıyla tutarsız) |
| M21 | modal | DeleteAccountDialog | `src/features/settings/ui/DeleteAccountDialog.tsx:44` | `animationType="fade"` sabit | Platform | **YOK** | Native | RM açığı (P1-6) |
| M22 | accordion | Modül aç/kapa | `src/features/courses/ui/ModuleAccordion.tsx:54-73` | `layout={LinearTransition.duration(320)}`, `entering FadeIn(240)`, `exiting FadeOut(160)` | Reanimated interrupt | `undefined` ✓ | `exiting` var | Ölçülmemiş height; chevron rotasyonu yok (P1-4) |
| M23 | accordion | Chevron | `src/design-system/learning/ModuleHeader.tsx:62` | İkon adı swap (`chevron-up/down`) | n/a | n/a | n/a | Rotasyon animasyonu yok |
| M24 | reveal | Quiz soru geçişi | `src/features/assessment/ui/QuizScreen.tsx:368-372` | `FadeInRight.duration(MOTION_DURATION.contentReveal.max)`=300ms, `key={question.id}` | Yeni soruda reset | `reduceMotion ? undefined` ✓ | **Exiting yok** | Yön algısı yok (prev de sağdan), yalnız giriş (P1-5); RT-11 NOT RUN |
| M25 | reorder | Ordering drag | `src/features/assessment/ui/questions/OrderingQuestion.tsx:40-70` | `Gesture.Pan()` `translationY` birebir; bitişte `step` hesaplanıp `dragOffset=0` **anında**; `useInterruptibleSpring(0,'snappy')` hedefi hiç değişmiyor | Kısmi | `.enabled(!disabled && !reduceMotion)` ✓ | `onFinalize` | **Settle/rollback animasyonu yok** (P0-3); placeholder/auto-scroll yok; RT-13 NOT RUN |
| M26 | progress | İlerleme çubuğu | `src/design-system/primitives/Progress.tsx:37-46` | `withTiming(clamped)` 260ms `out(cubic)` → **`width: %`** | Evet (cancel yok ama retarget) | Anlık ✓ | Cleanup yok | Layout property; `useProgressMotion` kullanılmıyor (P1-7) |
| M27 | toggle | Switch | `src/design-system/primitives/Switch.tsx:27-35` | `withSpring(value?1:0, {damping:18, stiffness:240, mass:0.7})`, thumb `translateX = progress*20` | Otomatik retarget | **YOK** | Cleanup yok | RM açığı + preset dışı gömülü spring (P0-2) |
| M28 | loading | Skeleton | `src/design-system/primitives/Skeleton.tsx:36-52` | Animasyon yok; `animated` prop yalnız opacity 0.82 | n/a | `isShimmerActive` false ✓ | n/a | "shimmer" vaadi karşılanmıyor (P2-4) |
| M29 | dismiss/toast | Snackbar | `src/design-system/primitives/Snackbar.tsx:28` | `if (!visible) return null` | n/a | n/a | Anlık | Giriş/çıkış animasyonu yok (P1-8) |
| M30 | splash/brand | BrandIntro | `src/components/BrandIntro.tsx:37-90` | Stagger: glow 360ms, logo `withDelay(140, withSpring(brand 18/120/0.9))`, başlık delay 420, aksan **width** 0→64 delay 560, overlay fade-out delay **1480** + 360ms `accelerate`; güvenlik timeout 2400 | Efekt yeniden çalışır (RM değişimi) | Tümü anlık + 500ms sonra 120ms fade ✓ | `runOnJS(setVisible)` | Cold start ~1.84s overlay (MOT: yapay bekleme yok) (P1-9) |
| M31 | splash | Entry (auth gate) | `src/app/index.tsx:60` | `FadeIn.duration(280)` | n/a | **YOK** | n/a | RM açığı (P2-5) |
| M32 | dismiss | Mini player | `src/features/media/ui/MiniVideoPlayer.tsx:42` | `AnimatedPresence family="sheet" slideOffset=16` | — | Model üzerinden | **Çalışmıyor** | `AnimatedPresence.tsx:74-76` `!visible → null`: exit hiç oynamaz, sonraki giriş de animasyonsuz (P0-1) |
| M33 | presence | AnimatedPresence (paylaşılan) | `src/design-system/motion/AnimatedPresence.tsx:36-37, 49-60, 74-76` | `withTiming` opacity/translate (family default `select`) | Evet (cancel) | opacity kısa fade, translate 0 ✓ | **Yok** | Primitive kendisi exit üretmiyor; shared value'lar 1'de kalıyor |
| M34 | dev | GlassLab desen döngüsü | `src/app/dev/glass-lab.tsx:67-75` | `withRepeat(withTiming(-48, 2400), -1, true)` | n/a | `reduceMotion` → durur ✓ | Cleanup | Sonsuz loop; `/dev/gallery` ve `/dev/glass-lab` ürün bundle'ında route olarak duruyor (P2-6) |

---

## 3. Runtime kanıtı (Expo Web :18081, Playwright chrome)

Yöntem: tıklama öncesi/sırasında `getComputedStyle` üzerinden matris/opacity/width örneklemesi (~16ms). Ham veri: `artifacts/motion/motion-runtime-metrics*.json`, scriptler `artifacts/motion/motion-probe*.py`.

| RT | Senaryo | Sonuç | Ölçüm |
|---|---|---|---|
| RT-01 | Onboarding kartı (step geçişi) | **PASS (web)** | opacity 1 → 0.35, 15 ayrı değer, 278ms'de durdu; `matrix` translate 0 (kart kendi ekseninde scale/opacity, kaydırma kapsayıcıda) (`metrics.json`) |
| RT-02 | Onboarding nokta genişliği | **PASS (web) / tasarım riski** | dot3 8→24 ~40 ayrı genişlik, 1076ms'de 24'e oturdu; dot2 24→8 aynı anda. **Width** animasyonu = layout |
| RT-03 | Tab lens tek geçişi | **PASS (web)** | tx 8→76, 28 ayrı değer, 0.5px settle ~402–666ms, overshoot **1.29px** |
| RT-04 | Lens hızlı tap (5 tap / 70ms) | **PASS (web)** | son hedef 8'e döndü, overshoot 0, yalnız 12 ayrı değer (çerçeve seyrekliği şüphesi); örnekleme sırasında lens node'u bir karede DOM dışı kaldı (`w: NaN`) |
| RT-05 | Lens 320dp | **PASS (web)** | tx 8→65 (hedef 64, overshoot ≈1.06px); etiketler kısa biçimde "Ana / Keşif / Öğren / Kayıt / Ara", taşma yok (`runtime-w320-tabbar.png`) |
| RT-06 | Lens + Reduce Motion | **PASS (web)** | `prefers-reduced-motion: reduce` → yalnız 2 farklı değer (8 → 76, anlık) |
| RT-07 | Tablet rail (768 / 1024) | **PASS (web, eksik motion)** | 768: rail var, bottom bar yok; rail seçimi 2 farklı `backgroundColor` (anlık). 1024: `lens_present=0` (`runtime-w768-rail.png`) |
| RT-08 | Bottom sheet açılış | **PASS (web)** | ty 48→0, overshoot **−1.45px**, 0.5px settle **402ms**, 0.1px **497ms** → sheet ailesi 300–500ms içinde |
| RT-09 | Bottom sheet kapanışı | **PASS (web)** | ty 0→**403.7px** (ölçülen sheet yüksekliği), 12 ara kare, ~333ms; DOM ancak animasyon bittikten sonra kalktı (`went_away=true`) |
| RT-10 | Sheet hızlı kapat→aç | **PASS (web)** | yeniden açılışta sheet mount=1, son kapanışta mount=0 (kapanış callback'i yeni açılışı öldürmüyor) |
| RT-11 | Quiz soru geçişi | **NOT RUN** | `/quiz/quiz-beun-python-m1` → 401; kullanılabilir QA oturumu yok (harness'taki `audit2.student@example.test` artık 401). Yeni hesap açmak veri mutasyonu olduğu için yapılmadı |
| RT-12 | Modül accordion (curriculum) | **NOT RUN** | Misafirde `curriculum-guest-state`; modül header DOM'da yok (auth gerekli) |
| RT-13 | Ordering drag / quiz içi | **NOT RUN** | RT-11 ile aynı 401 engeli |
| RT-14 | Tema geçişi | **NOT RUN** | `/settings` misafirde switch içermiyor (`settings_switch_count=0`) |
| RT-15 | Switch toggle | **NOT RUN** | `/dev/gallery` DOM'unda `role` yalnız `button`; RNW Switch ölçülemedi (native'de doğrulanmalı) |
| RT-16 | Native (iOS 27 / Android) tüm satırlar | **BLOCKED** | Cihaz/simülatör ölçümü yapılmadı; frame time, jank, HIG hissiyatı kanıtlanmadı |

Ekran görüntüleri: `artifacts/motion/runtime-onboarding-settled.png`, `runtime-sheet-open{,-2}.png`, `runtime-lens-settled.png`, `runtime-w320-tabbar.png`, `runtime-w320-explore.png`, `runtime-w768-rail.png`, `runtime-settings-theme.png`.

---

## 4. Bulgular

### P0 (yayın engeli / yanlış beyan riski)

**P0-1 · `AnimatedPresence` exit (ve sonraki giriş) hiç oynamıyor**
`src/design-system/motion/AnimatedPresence.tsx:74-76` `if (!visible) return null`; exit `withTiming` (`:58-59`) ancak `visible=false` render'ından sonra kuruluyor ama ağaç zaten kaldırılmış. Ayrıca shared value'lar hide sırasında 1'de kaldığı için tekrar `visible=true` olduğunda giriş de animasyonsuz. Tek tüketici `MiniVideoPlayer.tsx:42`.
**Öneri:** `renderExit`/`exiting` deseni — unmount'u `finished` callback'i ile ertele (BottomSheet M18'deki desen), ya da Reanimated `exiting=` kullan; RM'de süre 0.

**P0-2 · Reduce Motion toggle/onboarding/splash'ta uygulanmıyor**
- `Switch.tsx:27-35` spring, `reduceMotion` okumuyor (Ayarlar > Erişilebilirlik'te RM açıkken bile hareket eder).
- `OnboardingScreen.tsx:110-117` dot **width** interpolasyonu RM'de kapanmıyor (yalnız kart kapanıyor).
- `app/index.tsx:60` `FadeIn(280)`. · `DeleteAccountDialog.tsx:44` `animationType="fade"`.
Apple HIG/§7.2 "Reduce Motion ile large transform/zoom iptal, kısa fade veya anlık" ihlali.
**Öneri:** Switch'i `useMotionConfig().durations.select` + RM'de anlık; dot'larda RM'de statik genişlik; splash fade'i RM'de `undefined`.

**P0-3 · Ordering drag'de settle/rollback animasyonu yok (ölü `settleY`)**
`OrderingQuestion.tsx:41` `useInterruptibleSpring(0, {preset:'snappy'})` hedefi hiç değişmiyor → `settleY` daima 0; `:55` `dragOffset.set(0)` bırakışta anında. MOT "gesture anında; settle 180–320ms, snap/rollback" karşılanmıyor, quiz sıralaması bırakışta ışınlanıyor.
**Öneri:** hedefi geçici snap offset'e sür (spring geri 0), placeholder + ölçülen satır yüksekliği, RM'de Pan kapalı (zaten var) + Up/Down düğmeleri korunur.

**P0-4 · Tema geçişinde boot flash**
`ThemePreferenceBridge.tsx:16-22`: hesap değişiminde önce `setThemePreference('light')`, sonra async `savedPreference` uygulanıyor → koyu tema kullanıcısı beyaz→koyu sıçrama görüyor. MOT route matrisi "theme transition without flash" (Ayarlar satırı) açıkça yasaklıyor. Ayrıca `ThemeProvider.tsx:85-91` renkleri anlık çözüyor: tema geçişi için hiçbir animasyon/crossfade yok.
**Öneri:** ilk boyamayı `isThemeReady` arkasında tut (şu an `true` başlıyor), kayıtlı tercihi splash öncesi oku; tema swap'ı için tek, kısa (≤200ms) opacity crossfade veya animasyonsuz "atomic" geçiş + RM'de anlık.

**P0-5 · Reduce Motion tercihi hesap değişiminde sıfırlanıyor**
`MotionPreferenceBridge.tsx:16-22`: `setReduceMotion(false)` → sonra kayıtlı değer. Bu pencerede RM kullanıcısına animasyon gösterilir (erişilebilirlik ihlali + test edilemez yarış).
**Öneri:** tercih yüklenene kadar son bilinen değeri koru (veya `unknown` durumunda sistem RM'ini kullan), reset'i kaldır.

### P1

**P1-1 · Press ailesi sistematik değil** — `Button.tsx:75-89`, `IconButton.tsx:58-70`, `Checkbox.tsx:34-37`, `Radio.tsx:33-36`, `Segment.tsx:55-63`, `QuizOption.tsx:33-61` animasyonsuz; opacity değerleri (0.72/0.78/0.85/0.86) keyfî. `usePressMotion` yalnız 2 yerde. **Öneri:** `PressableScale` primitive'i + tek preset; tüm dokunulabilir yüzeyler onu kullansın.

**P1-2 · Lens ve progress `width` animasyonu (layout property) + ilk ölçüm jitter'ı** — `FloatingCapsuleTabBar.tsx:76-83` (lens width), `Progress.tsx:46` (`width: %`), `OnboardingScreen.tsx:112` (dot width). UI thread'de layout tetikler; 320dp'de ilk ölçümde genişlik 56→55.98 yeniden oturdu (RT-05). **Öneri:** lens için sabit genişlik + `scaleX`/`translateX`; progress için `scaleX` + `transformOrigin`; dot için `scaleX`.

**P1-3 · Tablet rail/sidebar'da seçim motion'u yok** — `AdaptiveNavigationRail.tsx:65-102` statik renk swap; 1024dp'de lens hiç yok (RT-07). **Öneri:** rail için de paylaşılan lens (dikey `translateY` + yükseklik) veya en az 160–260ms tint/indicator geçişi.

**P1-4 · Accordion yanlış mekanizma** — `ModuleAccordion.tsx:54-73` `LinearTransition` (ölçülmemiş height) + `exiting FadeOut(160)`; `useAccordionMotion` (240–380ms, ölçülebilir progress) hiç kullanılmıyor; chevron rotasyonu yok (`ModuleHeader.tsx:62` ikon swap). **Öneri:** içerik yüksekliğini `onLayout` ile ölç → `height` yerine `clip + translateY`/`scaleY` veya `useAccordionMotion.progress`; chevron `rotate` aynı progress'ten.

**P1-5 · Quiz soru geçişi tek yönlü ve sadece giriş** — `QuizScreen.tsx:368-372` her zaman `FadeInRight`, exiting yok, süre 300ms (contentReveal **max**; default 240). Geri gitmede de sağdan gelir; MOT "yönlü soru değişimi" ihlali. **Öneri:** ileri/geri yönüne göre `FadeInRight/FadeInLeft` + `FadeOutLeft/FadeOutRight`, 240ms default, `key` ile eşleşen exit.

**P1-6 · Dialog/DeleteAccountDialog tutarsız** — `Dialog.tsx:41` RM'e saygılı ama animasyon yalnız native fade (scale/spring yok); `DeleteAccountDialog.tsx:44` RM'i yok sayıyor. **Öneri:** yıkıcı onay için daha yavaş (sheetDialog 300–500) fade+scale; RM'de `none`.

**P1-7 · `success` / `error` / `theme` aileleri hiç yok** — `QuizResultScreen.tsx`, `CourseCompletionScreen.tsx`, `AchievementsScreen.tsx` tamamen statik; `MOTION_PRESETS.success` tanımlı ama tüketicisi yok; hata mesajları anlık beliriyor. MOT "success: kısa feedback, verified receipt sonrası, RM statik" bekliyor. **Öneri:** onaylı sonuç (receipt VERIFIED) sonrası tek 350–600ms ölçek/fade + RM statik; hata için 180ms fade-in (shake yok).

**P1-8 · Sheet/dismiss dışındaki geçici yüzeyler animasyonsuz** — `Snackbar.tsx:28` anlık mount/unmount; `MiniVideoPlayer` P0-1'e bağlı. **Öneri:** ortak `Toast`/`Banner` presence bileşeni (enter 180ms, exit 160ms, RM fade-only).

**P1-9 · BrandIntro cold-start süresi** — `BrandIntro.tsx:68-73` overlay fade-out 1480ms gecikme + 360ms = **~1.84s**; güvenlik timeout 2400ms. MOT: "yapay bekleme yok, ilk frame'e yakın tepki". **Öneri:** toplamı ≤900ms'e indir (delay 900 → fade 300), RM'de mevcut 500+120 korunur; `hasShownThisProcess` flag'i test/QA'da kapatılabilir yap.

**P1-10 · Route push/pop ve shared element** — `src/app/_layout.tsx:32-42` `screenOptions` içinde `animation` yok; platform default dışında hiçbir geçiş tanımı, hiçbir shared element yok; web'de geçiş anlık. §7.2 zorunlu iki aile eksik. **Öneri:** Stack'e iOS native default + Android `fade_from_bottom`/`slide_from_right` (platform), kurs kartı→ders için `sharedTransitionTag` (yalnız desteklenen platformlarda, RM'de kapalı).

**P1-11 · `sheetDialog` preset değerleri kodda kullanılmıyor** — `BottomSheet` kapanışı 280ms (`MOTION_DURATION.select.max`) ve 160ms fade; preset 300–500ms diyor (RT-09 ~333ms sınırda). `presets.ts:73-83` sadece dokümantasyon. **Öneri:** tek `sheet` presetinden süre/spring oku; kapanış ≥300ms.

### P2

**P2-1 · Kullanılmayan motion hook'ları** — `usePresetMotions.ts:22-81` (`useContentRevealMotion`), `:92-125` (`useAccordionMotion`), `:136-165` (`useProgressMotion`) sıfır tüketici; `presets.ts`'te `focusSelect`, `contentReveal`, `accordion`, `success` kod yolu yok. Ölü API yanıltıcı "preset var" izlenimi veriyor. **Öneri:** K5'te ya tüketici ekle ya da sil; CI'da "tanımlı ama kullanılmayan preset" kontrolü.

**P2-2 · Klavyede tab bar anlık yok oluyor** — `FloatingCapsuleTabBar.tsx:90-92`. **Öneri:** 120–160ms fade + translate, `AnimatedPresence` (düzeltilmiş) ya da `pointerEvents` ile gizle.

**P2-3 · Press-out süresi press-in'e eşit** — `usePressMotion.ts:60` `standard` 120ms; HIG hissi için çıkış ~80–100ms. Ayrıca RM yolunda opacity süresiz zıplıyor (`:39-42`).

**P2-4 · `Skeleton` shimmer yok** — `Skeleton.tsx:36-52` yalnız statik opacity 0.82; prop adı/JSIni yanıltıcı. **Öneri:** integral "pulse" (RM ve offscreen'de duran) veya prop'u kaldır.

**P2-5 · Focus/selection geçişleri** — `TextField.tsx:56-67`, `Button`/`IconButton` focus border. Border 1→2 = 1px layout shift. **Öneri:** border kalınlığı sabit + iç gölge/ring rengi 160–260ms geçiş; `select` presetini kullan.

**P2-6 · Dev route'ları ürün bundle'ında** — `src/app/dev/gallery.tsx`, `src/app/dev/glass-lab.tsx` (sonsuz `withRepeat` `:71`) üretim navigasyonundan erişilebilir. **Öneri:** `__DEV__` guard veya `EXPO_PUBLIC_` bayrağı.

**P2-7 · GlassSurface lensRect animasyonsuz** — `FloatingCapsuleTabBar.tsx:142-148` `lensRect` animasyonlu lens değil `targetLensX/Width` (statik hedef) kullanıyor; iOS native refraksiyon lens'i anlık zıplarken tint'li lens spring'li → iki lens ayrışır. **Öneri:** native lens rect'i aynı shared value'dan besle veya animasyonu kapat.

**P2-8 · AnimatedPresence varsayılan `family='select'`** — tek tüketici `family="sheet"` verdiği için `select` süreleri hiç kullanılmıyor; `focusSelect` preset'iyle birlikte ölü.

**P2-9 · Haptics yok** — `expo-haptics` bağımlılığı yok; MOT "haptics yalnız anlamlı seçim/başarı, OS ayarına saygı" hazırlığı yapılmamış. **Öneri:** preset'lere opsiyonel `haptic` alanı + web no-op; K5'te en az quiz submit/success ve bookmark.

---

## 5. Denetim sorularına cevaplar

1. **Sert başlangıç/bitiş, overshoot, gereksiz bounce?** Overshoot ölçülen yerlerde düşük (lens ≈1.0–1.3px, sheet −1.45px) — HIG ile uyumlu, bounce yok. Sert bitişler: `OrderingQuestion` (P0-3), `Switch` (spring ama RM'siz), `AnimatedPresence` (P0-1), `Snackbar`, `DeleteAccountDialog`.
2. **Kapanış bitmeden unmount?** Sheet **doğru** (M18, `finished` guard, RT-09). `AnimatedPresence` **yanlış** (P0-1). `ModuleAccordion` exiting var ama layout aynı anda çöküyor (RT-12 NOT RUN).
3. **Rapid tap / reversal / gesture interruption?** Lens: latest-target-wins, `cancelAnimation` ile ✓ (RT-04). Sheet: `closingRef` + `finished` guard ✓ (RT-10). Ordering: Pan bırakışı anlık state'e düşüyor, settle yok (P0-3).
4. **JS-driven animasyon?** Yok — RN `Animated`, `LayoutAnimation`, `setInterval` tabanlı animasyon bulunmadı. Ancak lens hedefi `onLayout` state'i ile geliyor (`FloatingCapsuleTabBar.tsx:106-122`) → ilk karede fallback geometri, sonra düzeltme (P1-2) ve tab bar render'ı JS'te.
5. **Reduced Motion tüm presetlerde mi?** Hayır: Switch, onboarding dot, splash FadeIn, DeleteAccountDialog + MotionPreferenceBridge reset penceresi (P0-2, P0-5). Lens, sheet, BrandIntro, Progress, Onboarding kartı, quiz FadeIn, accordion doğru.
6. **Layout shift (width/height animate)?** Var: lens width, progress width, onboarding dot width, BrandIntro aksan width, accordion layout transition (P1-2, P1-4). Ayrıca focus border 1→2 (P2-5).
7. **320dp ve tablet rail?** 320dp: kısa etiketler taşmıyor, lens doğru tab'a oturuyor (RT-05). Tablet: rail'de lens/motion yok (RT-07, P1-3); 1024'te bottom bar hiç yok.
8. **Theme geçişinde flash?** Var (P0-4) — boot'ta beyaz→koyu sıçrama; geçiş animasyonu yok. Runtime NOT RUN (misafir erişimi yok), kanıt kod düzeyinde.
9. **17 referans/Apple HIG ile çelişki?** Referans panelleri statik raster olduğu için motion karşılaştırması yapılamaz (dokümanda da "raster kanıt" deniyor). HIG ile çelişenler: P0-1 (anlık yok olma), P0-2 (RM), P1-9 (1.84s açılış), P1-5 (yönsüz geçiş), success/error ailelerinin yokluğu.

---

## 6. K3/K5 için önerilen düzeltme sırası (ayrı kart)

1. P0-2 + P0-5 + P0-4 (erişilebilirlik/tema: `useMotionConfig` üzerinden Switch, dot, splash, tema boot sırası).
2. P0-1 (AnimatedPresence exit) → `MiniVideoPlayer`, toast/banner için temel.
3. P0-3 (ordering settle + placeholder) → quiz kabul testi.
4. P1-2/P1-4 (width → transform: lens, progress, dot, accordion).
5. P1-7 (success/error ailesi, verified receipt sonrası) · P1-5 (yönlü quiz geçişi) · P1-10 (route/shared element).
6. P2 temizliği: ölü hook/preset, dev route guard, haptics altyapısı.

## 7. Sınırlar

- Native (iOS 27 / Android) ölçümü yapılmadı: tüm native satırlar **BLOCKED**. Web PASS, native PASS değildir (§10 kuralı).
- Quiz, accordion, ordering, tema, Switch runtime satırları **NOT RUN** (401 / misafir erişimi). Tahmini PASS verilmedi.
- Bu kart `src/**`, `__tests__/**`, `package.json` dosyalarına yazmadı; yalnız `artifacts/motion/` altına envanter + probe scriptleri + JSON metrikleri + ekran görüntüleri eklendi.

## 8. V10.1 uygulanan düzeltmeler (2026-12-01)

- **M12 tab lens** — `FloatingCapsuleTabBar`: `width` animasyonu kaldırıldı; sabit `lensBaseWidth` + `transformOrigin: 'left'` + `scaleX/translateX`. Layout animasyonu yok. f2 18/18 PASS.
- **M26 progress** — `Progress`: `width: %` yerine `width: 100%` + `transformOrigin: 'left'` + `scaleX`. primitives testleri PASS.
- **M24 quiz geçişi** — `QuizScreen`: ileri/geri yönüne göre `FadeInRight/FadeInLeft` (contentReveal.default) + `FadeOutLeft/FadeOutRight` (press.max); Reduced Motion kapalı. f4 + final 28/28 PASS.
- Kalan P1: accordion ölçülü motion + chevron, Snackbar presence, success/error aileleri, press primitive, tablet rail, route/shared element.
- **M22 accordion** — `ModuleAccordion` + `ModuleHeader`: `useAccordionMotion(expanded)` chevron rotation (0→180°, interruptible, RM'de anlık); içerik giriş/çıkışı korunur. f3 25/25 PASS.
- **M29 Snackbar** — `AnimatedPresence family="sheet"` (enter/exit 12 dp slide + fade, RM'de kısa fade); anlık mount/unmount kaldırıldı. primitives + xp/completion suites PASS.
- Kalan P1: success/error aileleri, ortak press primitive, tablet rail motion, route/shared-element geçişleri.
- **P1-7 success/error** — `CourseCompletionScreen` hero uses `FadeInDown` (success.default, RM'de kapalı); `ErrorState` fades in 180 ms (RM'de kapalı). Completion/primitives suites PASS.
- **P1-1 press** — `Button` + `IconButton` now use the shared `usePressMotion` (0.97 scale + 0.88 opacity, RM'de yalnız opacity). 16 motion-affected suites / 156 tests PASS.
- **P1-3 rail** — selected rail tint crossfades via `FadeIn/FadeOut` overlay (RM'de anlık); static color swap kaldırıldı.
- **P1-10 route** — root `Stack` uses platform animation (`default` iOS, `slide_from_right` Android, `fade` web).
- **P1-9 BrandIntro** — total ~0.96 s (logo 100, title 300, accent 420, overlay fade 700+260; fallback 1400); accent animates `scaleX` (fixed 64 dp, left origin), RM path unchanged (500+120).
- **Shared element** — **BLOCKED**: Reanimated 4 still types `sharedTransitionTag`, but `@react-navigation/native-stack`/`react-native-screens` sources expose no shared element integration and there is no physical device to verify. Route transitions implemented instead; do not claim shared-element PASS.
