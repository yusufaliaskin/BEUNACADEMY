# Release

## Version

- Canonical product version: `0.1.2` (single source: `package.json`, `app.config.ts`, Android
  build config, About screen).
- Android `versionCode`: monotonically increasing integer, currently `9`.
- Git tag / GitHub release: `v0.1.2`, title `BEÜN Academy 0.1.2`.

## Distribution

GitHub Releases is the APK channel. Assets: `BEUN-Academy.apk`, `SHA256SUMS.txt`,
`update-manifest.json`. No readiness ZIPs or build logs in public releases.

## Pipeline (intended)

clean checkout → install → typecheck → lint → tests → native build → sign → manifest/signature
verification → SHA-256 → update manifest → draft release → manual approval → publish. Existing
`.github/workflows/release.yml` remains draft-by-default and requires signing secrets.

## Signing

Production release requires a user-approved keystore outside the repo. The release Gradle task
aborts without `BEUN_RELEASE_STORE_FILE` and related secrets. Debug-signed internal APKs must not
be published as production. Published assets are immutable; never replace an APK under an existing
tag.

## Current status

The existing `0.1.2` internal artifact uses the `.qa` package and represents its recorded source
checkpoint. The current source handoff keeps that artifact frozen. Production signing, push delivery,
device QA and public release remain open gates. See `docs/PROJECT_STATUS.md`.

## 2026-12-12 internal QA handoff

A debug-signed, non-debuggable QA APK was built from source commit `61bbfe9` and verified
locally; its QA identity and SHA-256 are recorded in `docs/PROJECT_STATUS.md`. The previous
APK is preserved in the desktop APK directory. Hosted rollout is held and required endpoints
are absent; no physical-device acceptance, production signing or publication has occurred.
