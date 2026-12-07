# V16 Navigation, Splash and Transition

## Splash ownership

1. Android 12+ system splash (`Theme.App.SplashScreen`, navy `#0B1530`, 160 dp logo).
2. `SplashScreen.preventAutoHideAsync()` at root module load.
3. Hide when the theme is ready, plus an unconditional 3 s watchdog.
4. `BrandIntro` continues the same navy/logo, then fades.
5. `BrandIntro` unmount is bounded by JS timers and AppState `active`, independent of the
   Reanimated completion callback. A paused animation can no longer leave the navy layer.
6. `IndexScreen` resolves onboarding/session and routes once. If restore stays `loading` for
   8 s, it offers retry, login and session-expired actions instead of staying navy forever.

## Tab bar contract

- The custom floating capsule tab bar is architecturally persistent on Android.
- It is no longer unmounted on `keyboardDidShow`; `windowSoftInputMode=adjustResize` keeps it
  above the keyboard. A missed `keyboardDidHide` cannot remove navigation for the session.
- Bottom padding uses real safe-area insets (`insets.bottom + spacing`), so edge-to-edge gesture
  and 3-button navigation clear the system bar.
- Auth/onboarding/immersive screens remain outside the tabs group; the bar reappears on return.

## Evidence

- `__tests__/frontend/f2-nav-glass-motion.test.tsx` updated to the persistent-bar contract.
- Device: navbar/back gesture/3-button/rotation NOT_RUN_DEVICE.
