# V16 Device Test Matrix

Environment: Windows host, no ADB device or emulator attached during this pass
(`NOT_RUN_DEVICE`). No native result below is claimed as PASS.

| Area | Scenario | Status |
|---|---|---|
| Install | Fresh install | NOT_RUN_DEVICE |
| Install | Update over previous QA APK | NOT_RUN_DEVICE (same package/signing prepared) |
| Auth | Login, close, reopen | NOT_RUN_DEVICE |
| Auth | Recent-apps close / process death / reboot | NOT_RUN_DEVICE |
| Auth | Offline launch, network recovery | NOT_RUN_DEVICE |
| Auth | Token expiry, refresh rotation, logout, account switch | NOT_RUN_DEVICE |
| Auth | APK update keeps session | NOT_RUN_DEVICE |
| Splash | Login transition cleanup, no navy layer | NOT_RUN_DEVICE |
| Nav | All tabs, back gesture, 3-button nav, rotation | NOT_RUN_DEVICE |
| UI | Light/dark, keyboard, font scaling | NOT_RUN_DEVICE |
| Learning | Enrollment, reader, video, quiz, final | NOT_RUN_DEVICE |
| Admin | Studio screens | NOT_RUN_DEVICE |
| Permissions | Grant, deny, revoke, blocked → settings | NOT_RUN_DEVICE |
| Push | Foreground/background/terminated/tap | BLOCKED_EXTERNAL (credentials) |
| Widgets | Add, resize, click, update, logout clear | NOT_RUN_DEVICE |
| Shortcuts | Launcher long-press → route | NOT_RUN_DEVICE |
