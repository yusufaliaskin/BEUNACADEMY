# Beün Academy — F2 Native Navigation & Liquid Glass Contract (`f2-native-glass-contract.md`)

- **Paket ID:** `F2`
- **Sahip:** `@native-motion`
- **Tarih:** `2026-11-26`
- **Durum:** `CODE_IMPLEMENTED` | `REFRACTION_DEVICE_PENDING` | `IOS_BUILD_PENDING`

---

## 1. Dürüstlük ve Doğrulama Statüsü

| Bileşen / Yetenek | Durum | Kanıt / Açık Engel |
|---|---|---|
| 5 Sekmeli Expo Router Yapısı (`src/app/(tabs)/`) | `CODE_IMPLEMENTED` | TypeScript + ESLint + Jest (`__tests__/frontend/f2-nav-glass-motion.test.tsx`) PASS |
| Reanimated 4 + Gesture Handler Motion Motoru (`src/design-system/motion/`) | `CODE_IMPLEMENTED` | `useInterruptibleSpring`, `usePressMotion`, `useMotionConfig`, `AnimatedPresence` Jest testleri PASS |
| `modules/beun-liquid-glass` Android AGSL `RuntimeShader` + `RenderEffect` + `RenderNode` | `CODE_IMPLEMENTED` / `REFRACTION_DEVICE_PENDING` | Kotlin/AGSL kaynakları yazıldı ve `expo-blur`/`BlurView` sıfır olarak doğrulandı; **fiziksel Android API 33+ cihazda APK derleme, GPU frame pacing ve sahne kırılma videosu henüz alınmadı (`REFRACTION_DEVICE_PENDING`)**. Bu nedenle Android üretim tab bar varsayılanı güvenli opak fallback (`glassEnabled=false`) olarak kilitlidir. |
| `modules/beun-liquid-glass` iOS Swift `UIGlassEffect` (`#available(iOS 26.0, *)`) + `NativeTabs` | `CODE_IMPLEMENTED` / `IOS_BUILD_PENDING` | Swift/Podspec ve `expo-router/native-tabs` dallanması yazıldı; Windows host nedeniyle **macOS/Xcode iOS 26+ cihaz derlemesi ve doğrulaması yapılmadı (`IOS_BUILD_PENDING`)**. |
| `src/app/dev/glass-lab.tsx` (`__DEV__` GlassLab) | `CODE_IMPLEMENTED` | Jest render ve fallback toggle testleri PASS; fiziksel cihaz kaydı bekleniyor. |

---

## 2. Kilitli 5 Sekme Sözleşmesi (`src/design-system/navigation/tabsConfig.ts`)

| Sıra | Route Adı | Tam Etiket | 320dp Kısa Etiket | İkon (Android/Web) | SF Symbol (iOS) |
|---|---|---|---|---|---|
| 1 | `home` | `Ana Sayfa` | `Ana Sayfa` | `home-outline` / `home` | `house` / `house.fill` |
| 2 | `explore` | `Keşfet` | `Keşfet` | `compass-outline` / `compass` | `safari` / `safari.fill` |
| 3 | `my-learning` | `Öğrenimim` | `Öğrenimim` | `book-outline` / `book` | `book` / `book.fill` |
| 4 | `saved` | `Kaydedilenler` | `Kayıtlı` | `bookmark-outline` / `bookmark` | `bookmark` / `bookmark.fill` |
| 5 | `search` | `Arama` | `Arama` | `search-outline` / `search` | `magnifyingglass` |

- **Tek Kaynak & Resize Koruması (V5):** Aktif sekme yalnızca Expo Router state'inden (`state.index` / `usePathname`) okunur; `BeunTabBar.ios.tsx` `null` döner ve `(tabs)/_layout.tsx` iOS'ta doğrudan `NativeTabs` render eder (çift tab bar oluşmaz). Android/Web'de `<Tabs>` aynı `adaptive-tabs-shell` ağacı içinde sabit bağlı kalır; `500×750 → 900×750 → 500×750` pencere geçişinde `AdaptiveNavigationRail` ve `FloatingCapsuleTabBar` arasında router/ekran state'ini kaybetmeden geçiş yapılır.
- **Yatay Telefon (`height < 480dp`, örn. `844×390`):** `FloatingCapsuleTabBar` kompakt yükseklik (`52dp`) kullanır; `AdaptiveNavigationRail` geniş `228dp` sidebar yerine `84dp` kaydırılabilir ray modunda kalarak içeriği sıkıştırmaz.
- **Klavye Davranışı:** Android/Web floating kapsülü (`FloatingCapsuleTabBar`) klavye açıldığında (`keyboardDidShow` / `keyboardWillShow`) gizlenir, kapanınca geri gelir.
- **Scroll Inset Kuralı (F3–F5 İçin Zorunlu):** Tüm tab içi kaydırılabilir ekranlar `useTabBarInset()` hook'undan `{ tabBarHeight, safeBottomInset, scrollBottomPadding }` değerini alır (`>= 600dp` Android/Web rail modunda `tabBarHeight: 0`).
- **Web Paket Güvenliği:** `modules/beun-liquid-glass/src/nativeBridge.web.ts` ve `BeunLiquidGlassView.web.tsx` native Expo modül yöneticilerini import etmez; `isNativeGlassAvailable()` Web'de her zaman `false` döner.

---

## 3. `BeunLiquidGlass` Yerel Modül API'si (`modules/beun-liquid-glass/`)

- **`isNativeGlassAvailable(): boolean`**: Web'de her zaman `false`; iOS'ta `#available(iOS 26.0, *)` + `UIGlassEffect` runtime kontrolü + `!UIDesignRequiresCompatibility`; Android'de `Build.VERSION.SDK_INT >= 33` + `!isPowerSaveMode` + `RuntimeShader` derleme kontrolü.
- **`BeunLiquidGlassView` Props**:
  - `enabled?: boolean` (iOS varsayılan `true`, Android varsayılan `false`)
  - `lensRect?: { x: number; y: number; width: number; height: number; cornerRadius?: number }`
  - `cornerRadius?: number`
  - `tintColor?: string`
  - `edgeColor?: string`
  - `intensity?: number` (`0..1`)
  - `theme?: 'light' | 'dark'`
  - `reduceTransparency?: boolean`
  - `fallbackColor?: string`
  - `forceFallback?: boolean`
- **Güvenlik & Gizlilik Korumaları (Android `BeunLiquidGlassView.kt`)**:
  - `RenderNode` kaydı sırasında `isCapturingBackdrop` ile recursive self-capture engellenir.
  - `PixelCopy` / CPU bitmap readback, `MediaProjection` ve JS thread frame callback kesinlikle yoktur.
  - `SurfaceView` kesişimi, `WindowManager.LayoutParams.FLAG_SECURE`, `PowerManager.isPowerSaveMode`, `API < 33`, `reduceTransparency`, `forceFallback` veya GPU shader hatası anında temiz opak fallback'e düşer.
  - Repo genelinde `expo-blur`, `BlurView` ve `@react-native-community/blur` kullanımı sıfırdır.
