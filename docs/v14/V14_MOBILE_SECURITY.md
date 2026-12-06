# V14F Mobile Security Review

Date: 2026-12-06 · Source-reviewed, no built binary in this session.

## Android configuration (source)

| Area | Finding | Status |
|------|---------|--------|
| Permissions | INTERNET, VIBRATE, READ/WRITE_EXTERNAL_STORAGE (maxSdk 32), SYSTEM_ALERT_WINDOW (dev), REQUEST_INSTALL_PACKAGES (dev/GitHub only) | SOURCE_REVIEWED |
| Play separation | `app.config.ts` omits the installer permission and adds it to `blockedPermissions` for Play; `UpdateProvider`, GitHub repository, APK download/install service and update screen all refuse on Play | SOURCE_REVIEWED · merged manifest PENDING_NATIVE_BUILD |
| Exported components | Only `.MainActivity` is exported (launcher + deep-link filters); no exported services/receivers/providers | SOURCE_REVIEWED |
| Deep links | `beunacademy` (prod) / `beunacademy-dev` (dev) schemes; auth callback validates PKCE state and rejects unsafe internal paths | SOURCE_REVIEWED · real provider callback BLOCKED_EXTERNAL |
| Cleartext | `usesCleartextTraffic` only in `debug`/`debugOptimized` manifests; release main manifest has no cleartext setting (Android 9+ blocks it) | SOURCE_REVIEWED |
| Backup | `allowBackup=true` with SecureStore exclusion rules; missing XML resources were added (`res/xml/secure_store_backup_rules.xml`, `secure_store_data_extraction_rules.xml`) | SOURCE_ADDED · device backup NOT_RUN |
| Token storage | Native session in Expo SecureStore; web session in browser storage; service-role key never bundled | SOURCE_REVIEWED |
| Debug routes | `/dev/gallery` and `/dev/glass-lab` redirect to Home when `__DEV__` is false | SOURCE_IMPLEMENTED |
| Logging | `logSafeError` emits correlation id, code, messageKey, causeCode only; no tokens/emails/payloads | SOURCE_REVIEWED |
| Error messages | User-facing `safeMessage`; raw SQL/stack traces are not shown | SOURCE_REVIEWED |
| Cache isolation | Private React Query keys are account-scoped; account transition clears private cache | SOURCE_REVIEWED + unit tests |

## Not verified here

- MASVS certification, binary hardening, exported-component enumeration from a merged release manifest, real backup/restore, real deep-link/provider callbacks, and device keyboard/autofill. All are `NOT_RUN_DEVICE` or `PENDING_NATIVE_BUILD`.
- No anti-debug/root-detection was added; it is not required for this product and would be unverifiable without a binary.
