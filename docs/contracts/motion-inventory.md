# Beün Academy — Motion Inventory & Calibration Contract (`motion-inventory.md`)

- **Paket ID:** `F2`
- **Sahip:** `@native-motion`
- **Tarih:** `2026-11-26`
- **Durum:** `CODE_IMPLEMENTED` (Bileşen/hook testleri PASS; fiziksel cihaz 60/120Hz frame pacing videosu `REFRACTION_DEVICE_PENDING` / `IOS_BUILD_PENDING`)

---

## 1. Kalibrasyon Süreleri ve İlkeler (`src/design-system/motion/`)

Tüm F3–F5 ekranları `src/design-system/tokens/motion.ts` token'larını `src/design-system/motion/` üzerinden tüketir:
- **UI Thread:** Reanimated 4 `SharedValue` + Gesture Handler; JS thread'e frame başına callback akıtılmaz.
- **Kesilebilirlik:** `useInterruptibleSpring` her yeni hedefte önce `cancelAnimation(sv)` çağırır; hızlı ardışık dokunuşlarda son hedef kazanır, navigasyon beklemez.
- **Reduced Motion:** `useMotionConfig()` hem `ThemeProvider.reduceMotion` hem `useReducedMotion()` dinler; aktifken büyük yer değiştirme/scale travel iptal edilir (`press` 0ms, diğer aileler ≤120ms sade opacity veya anlık geçiş).
- **Offscreen Pause:** `active={false}` iken çalışan animasyonlar `cancelAnimation` ile durdurulur.

| Preset (`MOTION_PRESETS`) | Token / Aile | Başlangıç Süresi (ms) | Hedef Preset / Curve | Reduced Motion |
|---|---|---|---|---|
| `press` | `press` | 90 – 140 (varsayılan `120`) | `withTiming` (`decelerate`), scale `0.97`, opacity `0.88` | `0ms`, scale `1`, yalnız opacity `0.88` |
| `focusSelect` | `select` | 160 – 260 (varsayılan `220`) | `withTiming` (`standard`) | `≤ 120ms` opacity fade, slide `0` |
| `contentReveal` | `contentReveal` | 180 – 300 (varsayılan `240`) | `useContentRevealMotion` (fade + `6dp` translate, tek sefer) | `≤ 120ms` fade, translate `0` |
| `nativeStack` | `screen` | sistem / 280 – 420 (`360`) | Platform native stack / interactive swipe back öncelikli | Sistem/anlık geçiş |
| `sheetDialog` | `sheet` | 300 – 500 (varsayılan `400`) | Gesture velocity + `SPRING_PRESETS.gentle` / `sheet` curve | `≤ 120ms` fade / `none` |
| `accordion` | `accordion` | 240 – 380 (varsayılan `320`) | `useAccordionMotion` (`standard`), kesilebilir chevron/height | Anlık aç/kapa |
| `tabLens` | `activeLens` | 350 – 550 (varsayılan `460` settle) | `SPRING_PRESETS.activeLens` (`damping: 26, stiffness: 290, mass: 0.95`) | Anlık lens yerleşimi (`sharedValue = target`) |
| `reorderMatching` | `reorderMatching` | 180 – 320 (varsayılan `240` settle) | `SPRING_PRESETS.reorder` (`damping: 24, stiffness: 360, mass: 0.85`) | Anlık yerleşim / erişilebilir alternatif |
| `success` | `success` | 350 – 600 (varsayılan `500`) | Verified receipt/XP only (pending'de kutlama yok) | Statik rozet / kısa fade |
| `progress` | `progress` | 200 – 350 (varsayılan `260`) | `useProgressMotion` (`standard`), gerçek sayısal geçiş | Anlık değer güncellemesi |

---

## 2. Hareket Aileleri Envanteri (F2 – F5 Sözleşmesi)

| Hareket Ailesi | Route / Bileşen | Trigger (from → to) | Süre / Easing | Reverse & Interrupt | Reduced Motion | Test & Cihaz Kanıtı |
|---|---|---|---|---|---|---|
| **Splash / Onboarding** | `src/app/_layout.tsx`, `index.tsx` | Auth `loading` → `authenticated` / `unauthenticated` | `screen` (`400ms`), login flash yok | Skip anında (`0ms`) | Anlık geçiş | `__tests__/design-system/shell.test.tsx` (PASS) |
| **Native Stack / Back** | `src/app/_layout.tsx` | Push / Pop / interactive swipe-back / predictive back | Platform native transition | Gesture iptalinde geri dönüş; keyboard dismiss ayrı | Sistem azaltılmış hareket | Cihaz kanıtı bekliyor (`IOS_BUILD_PENDING` / `REFRACTION_DEVICE_PENDING`) |
| **Tab & Active Lens** | `src/app/(tabs)/_layout.tsx`, `FloatingCapsuleTabBar` | Tab press → router target + ölçülen lens kapsülü | `activeLens` (`damping: 26, stiffness: 290`) | `cancelAnimation` ile anında kesilir, son tap kazanır | Lens anlık konuma geçer | `__tests__/frontend/f2-nav-glass-motion.test.tsx` (PASS) |
| **Header / Sheet** | `Header`, `BottomSheet` | Scroll/inset + drag velocity dismiss | `sheet` (`420ms` / `gentle`) | Drag yarıda bırakılırsa geri yaylanır; back tek katman | Kısa fade | F1 shell + F3/F5 sheet tüketimi |
| **Form / Search** | `TextField`, `PasswordField`, `SearchField`, `Chip` | Focus border, password reveal, keyboard hide tab bar | `press` / `select` (`120–220ms`) | Focus kaybında geri döner; layout sıçramaz | Anlık border/opacity | F2 keyboard hide testi (PASS) |
| **Card / Bookmark** | `CourseCard`, `ContinueCard`, `usePressMotion` | `onPressIn` → `onPressOut` + optimistic bookmark | `press` (`120ms`), scale `0.97` | `onPressOut` / scroll iptalinde `cancelAnimation` | Scale `1`, yalnız opacity | `__tests__/frontend/f2-nav-glass-motion.test.tsx` (PASS) |
| **Curriculum / Progress** | `ModuleHeader`, `LessonRow`, `Progress` | Accordion toggle + gerçek yüzde | `accordion` (`340ms`) | Toggle ile kesilebilir ters yön | Anlık aç/kapa | F4 tüketiminde test edilecek |
| **Video Player** | `expo-video` adapter (F4) | Controls show/hide, mini-player expand/dismiss | `select` / `sheet` | Orientation / audio interruption uyumlu | Fade only | F4 tüketiminde test edilecek |
| **Quiz Interactions** | `QuizOption`, Ordering/Matching (F4) | Seçim, sürükle-bırak satır yüksekliği + rollback | `select` / `snappy` spring | Invalid hedef geri yaylanır; TalkBack yukarı/aşağı | Sürükleme yerine statik sıra değişimi | F4 tüketiminde test edilecek |
| **Receipt / XP** | Verification / Gamification (F4/F5) | `verified` ledger sonucu → count-up | `success` (`520ms`) | `pending` durumunda animasyonsuz sakin rozet | Statik metin + kısa fade | F5 tüketiminde test edilecek |
| **Personal / Offline** | `Switch`, `Snackbar`, `OfflineBanner`, `Skeleton` | Çevrimdışı / sync durumu değişimi | `select` (`220ms`), flashing yok | State değişiminde kesilir | Anlık durum rozeti | F5 tüketiminde test edilecek |
| **GlassLab Drag Lens** | `src/app/dev/glass-lab.tsx` (`__DEV__`) | `Gesture.Pan()` sürükleme + arka plan desen akışı | UI thread pan + `2400ms` döngü | `reduceMotion` veya unmount'ta `cancelAnimation` | Desen sabitlenir (`0`) | `__tests__/frontend/f2-nav-glass-motion.test.tsx` (PASS) |
