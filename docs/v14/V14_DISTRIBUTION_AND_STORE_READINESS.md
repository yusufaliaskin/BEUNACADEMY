# V14 Distribution and Store Readiness

No APK/AAB/Gradle/EAS build, signing, push or store submission was performed.

## Distribution channels

| Channel | Build env | In-app APK update | REQUEST_INSTALL_PACKAGES |
|---------|-----------|-------------------|--------------------------|
| Development | `EXPO_PUBLIC_DISTRIBUTION_CHANNEL=development` (dev build only) | Yes (dev preview only) | Yes |
| GitHub standalone | `EXPO_PUBLIC_APP_ENV=production` + channel `github` | Yes (signed release, SHA-256, package/version checks) | Yes |
| Google Play | `EXPO_PUBLIC_APP_ENV=production` + channel `play` | No — store owns updates | No: omitted from `permissions` **and** listed in `blockedPermissions` |

Resolution fails closed: production requires an explicit `github` or `play`; `development`/unknown/missing values throw at config and runtime. Update preview fixtures require a development build on a development/GitHub channel. GitHub checks, APK download, APK installer and the update settings UI all reject Play independently of the provider boolean.

Implementation:
- `src/config/distribution.ts` resolves the channel at build time.
- `UpdateProvider` disables GitHub release checks, download and installation for `play`, even if called manually.
- `app.config.ts` omits `REQUEST_INSTALL_PACKAGES` for `play` and records `extra.distributionChannel`.
- The checked-in `android/app/src/main/AndroidManifest.xml` still targets the standalone/dev channel. A Play build must be produced from the conditional Expo config (prebuild/config plugin), not from that manifest as-is. The merged Play manifest is **PENDING_NATIVE_BUILD** and is not claimed as verified.
- SecureStore backup exclusion XML resources were added under `android/app/src/main/res/xml/`; device backup/restore remains `NOT_RUN`.

## Account deletion readiness

- In-app path: Settings → Hesap Silme Talebi → authenticated dialog (password/reauth where applicable).
- Request contract: `privacy_requests` row + authenticated admin processing; no real account was deleted during QA.
- Store requirement: a web-accessible deletion request route still needs an approved public URL and institutional approval. **BLOCKED_EXTERNAL.**
- Deletion policy to publish: auth account, profile, enrollments, progress, attempts, notes/highlights, likes/bookmarks, support/privacy requests, avatar storage object; legal retention exceptions must be approved by the institution.

## Data Safety inventory (actual processing)

| Data | Collected | Purpose | Shared |
|------|-----------|---------|--------|
| Email | Yes | Account, auth, support | Supabase (processor) |
| Display name, username | Yes | Profile | Supabase |
| Avatar image | Optional | Profile | Supabase Storage (public-read) |
| Enrollment/progress/lesson completion | Yes | Learning features | Supabase |
| Quiz/final attempts and scores | Yes | Assessment | Supabase |
| Notes, highlights, bookmarks, search history | Yes | Personal learning | Supabase |
| Study sessions/plan | Yes | Statistics, calendar | Supabase |
| Notification preferences, read state | Yes | Notifications | Supabase |
| Support and privacy requests | Yes | Support/legal | Supabase |
| Crash/analytics SDK data | No third-party analytics SDK is bundled | — | — |

Not collected: precise location, contacts, microphone, advertising ID, payment data.

## Release checklist (before publishing)

- [ ] Institutional approval for BEÜN name/logo/legal text and public privacy URL.
- [ ] Google Play account, app entry, Data Safety form, content rating, app access instructions.
- [ ] Play App Signing enrolment; keep the existing fail-closed release signing guard.
- [ ] Target API / 16 KB page-size verification against the built artifact.
- [ ] Real-device QA (auth, theme, offline, lesson flow) — currently `NOT_RUN_DEVICE`.
- [ ] SMTP/email delivery and OAuth credentials (Google/Apple) configured outside the repo.
- [ ] Privacy policy + account deletion web endpoint published.
- [ ] Store screenshots from real builds; no fixture or Expo Web capture presented as store art.
