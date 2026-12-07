# V16 Native Device Checklist

Run on a physical Android phone. Every item starts as `NOT_RUN_DEVICE`.

## Install and identity

- [ ] `adb install -r artifacts/v16/apk/BEUN-Academy-V16-QA.apk` succeeds over the previous QA APK.
- [ ] Launcher name reads `BEÜN Academy` (no QA/Demo/Test).
- [ ] Launcher icon is not cropped on circle, squircle and rounded-square masks.
- [ ] Themed/monochrome icon renders where the launcher supports it.
- [ ] Long-press shortcuts open explore, home, my-learning and saved.

## Session (P0)

- [ ] Log in, press Home, reopen: still authenticated.
- [ ] Swipe app from recents, reopen: still authenticated.
- [ ] Force stop, reopen: still authenticated.
- [ ] Reboot phone, open: still authenticated.
- [ ] Turn off network, reopen: app opens with the last identity and cached content.
- [ ] Restore network: session revalidates without logout.
- [ ] Wait past access-token expiry, reopen: refresh rotates silently.
- [ ] Logout: login screen, cached identity and widget data cleared.
- [ ] Switch account: no previous account data in screens, widget or notification state.

## Splash and transition

- [ ] Cold start shows system splash → same navy intro → app; no white frame.
- [ ] After login there is no stuck navy layer; screen is tappable.
- [ ] Background during the intro and return: overlay is gone.
- [ ] Reduced-motion setting: transition still completes.

## Navigation and system UI

- [ ] Tab bar visible on all five tabs.
- [ ] Keyboard opens in search and forms: tab bar remains reachable; closes cleanly.
- [ ] Gesture navigation and 3-button navigation: bar clears system insets.
- [ ] Back gesture returns correctly from course, lesson, quiz and settings.
- [ ] Status bar icons readable in light and dark.

## Permissions

- [ ] First run does not prompt.
- [ ] Enabling reminders requests notification permission.
- [ ] Deny: feature explains, rest of app works.
- [ ] Block: `Ayarları aç` opens system settings; returning refreshes the status.

## Push (after Firebase/Expo configuration)

- [ ] Token registers for the signed-in account.
- [ ] Foreground notification shows banner.
- [ ] Background notification arrives.
- [ ] Tap opens only allowlisted routes after auth.
- [ ] Logout stops delivery to the device.

## Widgets

- [ ] Add each widget from the launcher; pin request works where supported.
- [ ] Continue widget shows the real last course/lesson and percent.
- [ ] Stats widget shows real counts.
- [ ] Daily widget shows real goal/minutes or its empty state.
- [ ] Quick actions open the right screens.
- [ ] Resize small/large: no clipping.
- [ ] Logout clears widget content.

## Core product regression

- [ ] Home, explore, search, my learning, saved.
- [ ] Course detail, enroll, lesson reader, completion.
- [ ] Video playback/resume, quiz, final, practice.
- [ ] Profile, settings, light/dark, font scaling.
- [ ] Admin Studio: courses, lessons, quiz editor, support, announcements.
