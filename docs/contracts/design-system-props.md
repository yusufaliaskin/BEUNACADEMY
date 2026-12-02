# Beün Academy — Design System Props & Token Contract (`design-system-props.md`)

- **Paket ID:** `F1` / `W1-F1F2-V5`
- **Sahip:** `@design-system` (`design-motion-foundation`)
- **Durum:** `FROZEN_FOR_F2_F5_V5`
- **Tarih:** `2026-11-26`

Bu sözleşme F2 (`@native-motion`), F3 (`@discovery-course`), F4 (`@learning-assessment-ui`) ve F5 (`@personal-auth-ui`) paketlerinin tüketeceği dondurulmuş token, provider, lokalizasyon ve bileşen API'lerini tanımlar.

---

## 1. Dizin Sahipliği ve Devir Kuralları

| Alan | Sahip | Not |
|---|---|---|
| `src/design-system/tokens/**` | F1 (Kilitli) | F2–F5 yalnızca import eder; yeni renk/ölçü uydurmaz. |
| `src/design-system/primitives/**` | F1 (Kilitli) | Tüm ekranlar ortak primitive'leri kullanır. |
| `src/design-system/learning/**` | F1 (Kilitli) | F3 ve F4 bu bileşenleri doğrudan tüketir. |
| `src/design-system/navigation/**` | **F2'ye devredildi** | F2 native tabs, floating kapsül, `useBottomTabBarHeight` entegrasyonunu yazar. |
| `src/design-system/motion/**` | **F2'ye devredildi** | F2 Reanimated/Gesture motorunu kurar, `MOTION_DURATION` / `MOTION_EASING` / `MOTION_SPRING` tokenlarını tüketir. |
| `src/providers/{ThemeProvider,AuthGateContext,RootProviders}.tsx` | F1 (B1 auth bağlayıcısı `resolveSession` ile bağlanır) | `useTheme()` ve `useAuthGate()` tüm alt ekranlara açıktır. |
| `src/localization/**` | F1 | Kısa Türkçe sabitler `TR_STRINGS` ve `t(key)` üzerinden okunur. |

---

## 2. Token Sözleşmesi (`@/design-system/tokens`)

- **Marka Kaynakları (`BRAND_COLORS`):** `red.source: #E30A17`, `turquoise.source: #00AEC7`, `turquoise.svgStop: #00B1D8`, `navy.source: #0032A0`, `blue.source: #0047BB`, `white.source: #FFFFFF`. Mor/lavanta yasaktır.
- **Semantik Renkler (`useTheme().colors`):** `canvas`, `surface`, `surfaceElevated`, `surfaceMuted`, `text.{primary,secondary,muted,inverse}`, `accent.{primary,onPrimary,secondary,brandHighlight,subtle}`, `border.{subtle,strong}`, `divider`, `focus`, `disabled.{background,text,border}`, `success`, `warning`, `danger`, `info`, `glass.{tint,edge,fallback}`, `scrim`.
- **Ölçü & Ritim:**
  - `SPACING`: `xs(4)`, `sm(8)`, `md(12)`, `lg(16)`, `xl(20)`, `xxl(24)`, `xxxl(32)`
  - `getHorizontalPadding(viewportWidth)`: `< 360dp -> 16`, `>= 360dp -> 20`
  - `getScrollBottomPadding(tabBarHeight, safeBottomInset)`: `tabBarHeight + safeBottomInset + 24`
  - `MIN_TOUCH_TARGET`: `{ ios: 44, android: 48 }`, `getMinTouchTarget()`
  - `FIGMA_REFERENCE`: `baseWidth: 375`, `horizontalMargin: 20`, `controlBar: { width: 335, height: 52 }`, `continueCard: { width: 335, height: 150 }`, `railCourseCard: { width: 240, height: 230 }`
- **Motion & Z-Order:** `MOTION_DURATION` (10 V5 preset süresi: `press`, `select`, `contentReveal`, `accordion`, `screen`, `activeLens`, `sheet`, `reorderMatching`, `success`, `progress`), `MOTION_EASING` (`standard`, `decelerate`, `accelerate`, `inOut`, `sheet`), `MOTION_SPRING` (`gentle`, `snappy`, `reorder`), `Z_INDEX` (`base`, `sticky`, `floatingNav`, `banner`, `modal`, `sheet`, `toast`).
- **Adaptive Layout (`@/design-system/layout`):**
  - `useWindowSizeClass()` / `getAdaptiveLayoutMetrics(w, h, fontScale)`: 5 pencere sınıfı (`compact-narrow` 320–359, `compact` 360–599, `medium` 600–839, `expanded` 840–1199, `large` 1200+), `isShortLandscape` (`height < 480`), `supportsTwoPane`, `gutter`, `columns`, `navigationMode` (`bottom-tabs` | `rail` | `sidebar`), `readingMaxWidth` (`720`), `authFormMaxWidth` (`420`), `dialogMaxWidth` (`520`), `quizMaxWidth` (`720`), `contentMaxWidth`.
  - `AdaptiveSplitView`: `{ master, detail, activePane?, minBreakpoint?: 'medium'|'expanded', masterWidth? }` — Expanded/Large pencerede iki panel, Compact/yatay telefonda tek panel.

---

## 3. Provider & Lokalizasyon Sözleşmesi

- **`useTheme()`:** `{ themePreference, resolvedMode, highContrast, reduceMotion, reduceTransparency, isThemeReady, colors, setThemePreference, setHighContrast, setReduceMotion, setReduceTransparency }`
- **`useAuthGate()`:** `{ status: 'loading' | 'unauthenticated' | 'authenticated', session, isLoading, isAuthenticated, setSessionState, signOutLocal }`
  - `RootProviders` opsiyonel `resolveSession?: () => Promise<AuthSession | null>` prop'u ile B1 `AuthRepository`'ye bağlanır.
- **`TR_STRINGS` / `t(key)`:** `'Devam et'`, `'Tekrar dene'`, `'Kaydedildi'`, `'Cihazda saklandı'`, `'Senkronizasyon bekliyor'`, `'Cihazda saklandı · Senkronizasyon bekliyor'`, `'Çevrimdışı mod — cihazda saklanan içerikler gösteriliyor'`.

---

## 4. Primitive & Öğrenme Bileşen API Özeti (`@/design-system`)

### 4.1 Primitives
- `Screen`: `{ scroll?, edges?, horizontalPadding?, maxWidth?: 'content'|'reading'|'auth'|'quiz'|'none'|number, tabBarHeight?, safeBottomInset?, contentStyle?, style?, testID? }`
- `SafeKeyboardContainer`: `{ keyboardVerticalOffset?, style? }`
- `Header`: `{ title, subtitle?, showBack?, onBack?, leftSlot?, rightSlot?, centerTitle?, style?, testID? }` (`centerTitle` sol/sağ aksiyon genişliğinden bağımsız optik merkezleme sağlar)
- `BackButton`: `{ onPress?, accessibilityLabel?, testID? }`
- `Text`: `{ variant?: 'display'|'pageTitle'|'sectionTitle'|'cardTitle'|'body'|'label'|'caption', tone?, tabular?, align?, maxFontSizeMultiplier? }`
- `Icon`: `{ name, size?, tone?, color?, accessibilityLabel? }`
- `Button`: `{ label, onPress?, variant?: 'primary'|'secondary'|'ghost'|'danger', size?: 'md'|'lg', disabled?, loading?, fullWidth?, leadingIcon? }`
- `IconButton`: `{ name, accessibilityLabel, onPress?, size?, variant?: 'default'|'surface'|'accent', disabled?, selected? }`
- `TextField` / `PasswordField` / `SearchField`: `{ label?, helperText?, error?, leading?, trailing?, onClear?, ...TextInputProps }` (`SearchField` `minHeight: 52`)
- `Checkbox` / `Radio` / `Switch`: Erişilebilir `accessibilityRole` ve `accessibilityState` ile tam dokunma hedefi (`44pt/48dp`).
- `Chip` / `Segment`: `{ options, value, onChange }` (`tablist`/`tab` rolleri, min `44pt/48dp` boyut).
- `ListRow` / `Avatar` / `Card` / `Progress` / `Badge` (`tabular` sayısal otomatik destekli) / `Divider` / `Skeleton` (`animated` + `active` offscreen/reduceMotion durdurma destekli)
- `EmptyState` / `ErrorState` / `OfflineBanner` / `Snackbar` / `Dialog` (`dialogMaxWidth: 520`, yatay telefon kaydırmalı) / `BottomSheet` (yatay telefon kaydırmalı, `reduceMotion` uyumlu)
- `BrandLogo`: `{ variant?: 'crest' | 'wordmark', size? }` (doğrudan `assets/brand/` resmi PNG varlıklarını orantı koruyarak kullanır).

### 4.2 Öğrenme Bileşenleri
- `CourseCard`: `{ title, variant?: 'rail' | 'grid' | 'list', categoryName?, coverUrl?, lessonCount?, estimatedMinutes?, progressPercent?, bookmarked?, onPress?, onBookmarkPress? }`
  - `bookmark` butonu kart `onPress`'inden bağımsız `44pt/48dp` dokunma hedefidir. Kapak resmi `null` veya yükleme hatası (`onError`) verdiğinde otomatik kurumsal `MediaPlaceholder` gösterilir. Fiyat/yıldız/sahte sayaç desteklenmez.
- `CategoryCard`: `{ title, courseCount?, icon?, selected?, onPress? }`
- `ContinueCard`: `{ courseTitle, lessonTitle, categoryName?, progressPercent, ctaLabel?, onContinue }` (`minHeight: 150`)
- `ModuleHeader`: `{ index, title, lessonCount?, expanded, onToggle }`
- `LessonRow`: `{ index, title, type?, durationMinutes?, status?: 'default'|'active'|'completed'|'locked', onPress? }`
- `QuizOption`: `{ label, mode?: 'single'|'multiple', selected, state?: 'default'|'correct'|'incorrect', disabled?, onPress? }`
- `MediaPlaceholder`: `{ aspectRatio?, icon?, label?, radius? }`
