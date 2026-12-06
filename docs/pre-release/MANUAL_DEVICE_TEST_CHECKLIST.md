# Manual Android Test Checklist (no ADB in this session)

Use the existing Expo Development Client at `http://<LAN-IP>:18081` or a later approved signed RC. Do not install over a differently signed build without backing up/confirming data.

## Auth / theme
- [ ] Cold start shows splash → Login (or Home with restored session); no white flash.
- [ ] Login with QA student; Home opens with the same resolved theme.
- [ ] Register → Login link visible at 320–430dp and with large font.
- [ ] Keyboard open: email/password/CTA reachable; Next/Done work; autofill/password manager work.
- [ ] Logout → Login; login as admin; admin theme and Studio access; theme isolated per account.
- [ ] System theme change while app is open; no reload/splash.

## Learning
- [ ] Course detail → enroll (fresh account) → first lesson.
- [ ] Start / Continue / Next / Previous act on the real lesson; completion prerequisite and quiz/final boundary.
- [ ] Slow network and double tap: no duplicate route, no duplicate attempt.
- [ ] Active My Learning tab with 0% and in-progress courses; completed tab separate.
- [ ] Offline: warm Home + My Learning, disconnect, both tabs still show cached cards; no full-screen error; reconnect refreshes.
- [ ] Like/unlike in catalog; count updates; most-liked sort; no nested double tap on the card.

## Reader / assessments
- [ ] Lesson reader light/dark/sepia: text, cards, objective box, toolbar readable; no mix of light surface and dark cards.
- [ ] Aa sheet drag, backdrop tap, Android back, keyboard; reduced motion setting.
- [ ] Quiz/final with all question types; answers survive question changes; double submit blocked; result/history correct.

## Profile / settings / support
- [ ] Avatar pick/upload/remove; failed upload keeps old avatar; 2 MB/type rejection message.
- [ ] Settings subpages persist after restart; theme, language, notifications, accessibility.
- [ ] Support request (≤5/hour), notification read state, legal/consent display; no fake acceptance.
- [ ] Admin: publish/draft, manage students (masked evidence), announcements, support response.

## Native-only
- [ ] Liquid Glass full/reduced/flat; active lens; dark mode fallback.
- [ ] Haptics, biometric/app lock, notifications/reminders (only if capability present).
- [ ] Background/foreground, screen lock/resume: study time stops in background; skeleton loop stops.
- [ ] Update flow on two signed builds with increasing versionCode: available popup → download → verify → install; wrong hash/signer/ABI/version rejected; cancel/retry.
- [ ] Backup/restore: SecureStore tokens excluded; app remains functional.
- [ ] TalkBack, 200% font, 320/390/430dp, portrait; safe areas and tab bar.

Record device model, Android version, build/versionCode, tester, date, and pass/fail for each item. Expo Web results are not native PASS.
