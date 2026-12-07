# V16 Continuation State

Updated: 2026-12-07

## Completed in this pass

- P0 identity: display name `BEÜN Academy` in Expo config, Android strings and internal manifest
  override; versionCode 2 / versionName 1.1.0 / internal suffix `-qa.v16`; package unchanged.
- P0 launcher: adaptive foreground within the safe zone, legacy + round icons for all densities,
  Android 13 monochrome layer, notification icon, splash unchanged in size/branding.
- P0 auth: proactive refresh, offline identity snapshot (no tokens), revocation-only logout,
  foreground revalidation; 10 new unit cases.
- P0 splash/overlay: bounded BrandIntro unmount (JS timer + AppState), native splash watchdog,
  index slow-restore recovery.
- P0 navbar: Android tab bar is never unmounted on keyboard events.
- Permissions: central manager, 8-state model, settings screen, JIT prompts.
- Push: channels, foreground handler, validated tap routing, silent registration pipeline,
  logout revocation, `push_devices` migration prepared (not applied).
- Widgets: four real AppWidgets + local Expo module + event-driven snapshot sync + pin UI.
- Shortcuts: four launcher shortcuts (scheme-qualified per variant).
- Gates: tsc 0; ESLint 0 errors / 10 pre-existing warnings; Jest 77 suites / 465 tests PASS.
- Internal QA APK build started with `EXPO_PUBLIC_APP_ENV=staging`,
  `EXPO_PUBLIC_DISTRIBUTION_CHANNEL=internal`.

## Open next

1. Verify APK (label, package, version, signature, bundle, receivers, permissions, SHA-256).
2. Produce `artifacts/v16` report, manifest, checklist and readiness ZIP from real evidence.
3. Device-only gates: session lifecycle, splash transition, navbar/insets, permissions,
   widgets, shortcuts, push delivery (blocked without Firebase credentials).
4. Hosted `push_devices` migration requires explicit approval before apply.
