# Platform Technical References — Beün Academy

Resmî platform ve SDK dokümantasyonlarına dayalı uygulanabilir teknik referans rehberi. Bağımsız bir `SKILL.md` karşılığı bulunmayan veya web-odaklı harici skill'ler yerine doğrudan bu referanslar ve resmî dokümanlar kullanılır.

---

## 1. Apple Liquid Glass (`UIGlassEffect` / SwiftUI / `expo-glass-effect`)

- **Kaynaklar:**
  - Apple HIG Materials: https://developer.apple.com/design/human-interface-guidelines/materials
  - Apple HIG Color: https://developer.apple.com/design/human-interface-guidelines/color
  - Expo Glass Effect SDK: https://docs.expo.dev/versions/latest/sdk/glass-effect/
- **Kurallar:**
  - iOS 26+ üzerinde yalnızca gerçek sistem cam API'si (`UIGlassEffect` / SwiftUI `.glassEffect()` / `expo-glass-effect` içindeki `GlassView` ve `GlassContainer`) kullanılır.
  - `expo-blur` / `BlurView` ile sahte cam taklidi **yasaktır**.
  - Çalışma zamanında `isLiquidGlassAvailable()` ve `AccessibilityInfo.isReduceTransparencyEnabled()` kontrol edilir.
  - Desteklenmeyen iOS sürümlerinde veya **Reduce Transparency** açıkken temiz, yüksek kontrastlı opak/yarı-saydam fallback yüzeyine (`surfaceElevated` / `borderSubtle`) geçilir.
  - Cam yalnızca gezinme kromu (tab bar, floating toolbar, header pill) için kullanılır; içerik kartları white-first (`#FFFFFF` / `#F8FAFC`) kalır.

---

## 2. Android Kotlin + AGSL + `RuntimeShader` + `RenderEffect`

- **Kaynaklar:**
  - Android AGSL: https://developer.android.com/develop/ui/views/graphics/agsl/using-agsl
  - Android `RuntimeShader`: https://developer.android.com/reference/android/graphics/RuntimeShader
  - Android `RenderEffect`: https://developer.android.com/reference/android/graphics/RenderEffect
- **Kurallar:**
  - API 33+ (Android 13 / `Build.VERSION_CODES.TIRAMISU`) cihazlarda gerçek GPU sahne örneklemeli refraksiyon için `RuntimeShader` + `RenderEffect.createRuntimeShaderEffect(shader, "composable")` (veya Compose `Modifier.graphicsLayer { renderEffect = ... }`) kullanılır.
  - Donanım hızlandırmalı (hardware-accelerated) katman zorunludur; shader uniform güncellemeleri (boyut, köşe yarıçapı, refraksiyon şiddeti) UI thread alloc yapmadan güncellenir.
  - API < 33 cihazlarda veya software rendering / Reduce Transparency durumunda `expo-blur` taklidi yerine temiz opak fallback yüzeyi (`elevation` + `1px` border) uygulanır.
  - Web CSS `backdrop-filter` çıktısı Android/iOS native refraksiyon kanıtı sayılmaz.

---

## 3. React Native 60/120Hz Animasyon Performansı (Reanimated + Gesture Handler)

- **Kaynaklar:**
  - React Native Reanimated: https://docs.swmansion.com/react-native-reanimated/
  - React Native Gesture Handler: https://docs.swmansion.com/react-native-gesture-handler/
- **Kurallar:**
  - 120Hz (ProMotion / LTPO) ekranlarda kare bütçesi **8.33 ms**, 60Hz ekranlarda **16.67 ms**'dir.
  - Tüm sürekli/jest tabanlı animasyonlar (`useSharedValue`, `useAnimatedStyle`, `Gesture.Pan()`, `Gesture.Tap()`) Reanimated UI worklet üzerinde çalıştırılır; JS köprüsü üzerinden `Animated` veya `setState` ile kare bazlı güncelleme yapılmaz.
  - Yalnızca compositor özellikleri (`transform`, `opacity`) animasyonlanır; layout tetikleyen `width`, `height`, `top`, `left`, `margin`, `padding` animasyonlarından kaçınılır.
  - Fizik tabanlı yaylar (`withSpring`) ile tüm geçişler kesilebilir (interruptible) ve tersine çevrilebilir (reversible) olmalıdır; başlangıç hızı (`velocity`) jestten devralınır.
  - `useReducedMotion()` / `AccessibilityInfo.isReduceMotionEnabled()` her animasyonlu bileşende kontrol edilir; aktifken konum/ölçek sıçramaları yerine anlık veya kısa opaklık geçişi (`<= 150ms`) uygulanır.

---

## 4. Pencere Sınıfı Tabanlı Adaptive Layout (Telefon / Tablet / Foldable)

- **Kaynaklar:**
  - Material 3 Window Size Classes: https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes
  - Apple HIG Layout: https://developer.apple.com/design/human-interface-guidelines/layout
- **Kurallar:**
  - Sabit cihaz adı veya ekran piksel tahmini yerine `useWindowDimensions()` ile dinamik pencere sınıfları kullanılır:
    - **Compact** (`width < 600dp`): Tek sütun, alt tab bar, tam genişlik kartlar (`320px` dar telefonlarda taşma/kesilme yok).
    - **Medium** (`600dp <= width < 840dp`): 2 sütunlu kurs/kart ızgarası, genişletilmiş kenar boşlukları.
    - **Expanded** (`width >= 840dp`): Tablet landscape / foldable açık durum; iki panelli (master-detail) düzen veya yan navigation rail, okuma/quiz içeriği için `maxWidth: 720` ortalama.
  - Yatay telefon (`height < 480dp`, örn. `844×390`) modunda başlık, video oynatıcı ve form/sheet içerikleri dikey kaydırılabilir (`ScrollView` / `KeyboardAvoidingView`) olmalıdır.
  - Pencere boyutu değişimlerinde (`500×750 → 900×750 → 500×750`) state korunur, sabit genişlik (`fixed width`) yerine flex/grid oranları kullanılır.

---

## 5. Mobil Erişilebilirlik (WCAG 2.2 AA & React Native Accessibility)

- **Kaynaklar:**
  - React Native Accessibility: https://reactnative.dev/docs/accessibility
  - W3C WCAG 2.2: https://www.w3.org/TR/WCAG22/
- **Kurallar:**
  - **Dokunma Hedefleri:** Tüm etkileşimli öğeler en az **44×44pt** (iOS HIG) / **48×48dp** (Android Material) dokunma alanına sahip olmalıdır (`hitSlop` gerektiğinde kullanılabilir).
  - **Ekran Okuyucu (VoiceOver / TalkBack):** Her etkileşimli öğede anlamlı `accessibilityRole`, `accessibilityLabel` (Türkçe/arayüz diliyle uyumlu), gerektiğinde `accessibilityHint` ve dinamik `accessibilityState` (`selected`, `disabled`, `checked`, `busy`) tanımlanır.
  - **Dinamik Tipografi:** Metin bileşenleri sistem `fontScale` / Dynamic Type ile ölçeklenir; `allowFontScaling={false}` yasaktır (yalnızca tab bar ikonu/badge gibi taşma riski olan yerlerde kontrollü `maxFontSizeMultiplier` uygulanabilir).
  - **Kontrast:** Normal metin için minimum **4.5:1**, büyük metin (`>= 18pt` veya `14pt bold`) ve UI bileşen sınırları için minimum **3:1** kontrast sağlanır (white-first zeminde Beün kırmızı/turkuaz aksanların metin kontrastı doğrulanır).
  - **Klavye ve Odak:** Web ve harici klavye (iPad/Android) için mantıksal odak sırası, görünür odak halkası ve Escape/Back geri dönüşü sağlanır.
