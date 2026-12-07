# V16 Permissions

Central manager: `src/services/device/permissions.ts`.

States: UNKNOWN, NOT_DETERMINED, GRANTED, DENIED, BLOCKED, RESTRICTED, NOT_SUPPORTED,
PARTIALLY_GRANTED. Mapping uses real Expo status plus `canAskAgain`.

Permissions exposed:

- Notifications — requested only when the user opens the capability UI or enables reminders.
- Photos — system picker; library permission surfaced, never a broad storage permission.
- Biometrics — hardware/enrolment state; used only for the optional local app lock.

Rules enforced:

- No permission prompt at startup; no batch prompt.
- A denied-without-ask-again state is shown as BLOCKED and offers `Linking.openSettings()`.
- The rest of the app works when a permission is denied.
- Foreground return refreshes the real state (AppState listener).
- Unused permissions are not requested: no location, contacts, SMS, call log, microphone,
  camera or broad storage.

UI: Settings → İzinler ve Cihaz (`/settings/permissions`), real status pills and actions.

Device grant/deny/revoke verification: NOT_RUN_DEVICE.
