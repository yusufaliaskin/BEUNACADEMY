# V16 Android Widgets

Real AppWidgets, not in-app cards. Local Expo module `modules/beun-widgets`
(autolinked, verified by `expo-modules-autolinking search --platform android`).

## Widgets

1. **Öğrenmeye Devam Et** — latest course, latest lesson, real percent, tap opens the lesson
   (or course preview when no lesson is recorded).
2. **Öğrenme İstatistikleri** — active courses and completed lessons derived from the account's
   cached learner courses.
3. **Günlük Öğrenme** — real daily goal and today's minutes from `getStudyProgress`; when no goal
   exists it says so and links to learning preferences.
4. **Hızlı Erişim** — explore, my learning, continue, saved.

## Data and security

- JS writes a minimal, non-secret JSON snapshot into app-private SharedPreferences.
- No session tokens, emails or identifiers are exposed to the widget.
- Updates are event-driven: account query-cache changes (debounced), account switch, app
  foreground. There is no polling and no `updatePeriodMillis`.
- Logout clears the widget snapshot.
- Taps use `beunacademy://` deep links; auth guard and route allowlist still apply.
- Settings → Ana Ekran Widget'ları offers real pin requests (`requestPinAppWidget`) with a
  manual-launcher fallback message.

## Status

Source and resources complete. Launcher add/resize/click/update: NOT_RUN_DEVICE.
