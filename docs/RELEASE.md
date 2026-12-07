# Release

## Version

- Canonical product version: `0.1.2` (single source: `package.json`, `app.config.ts`, Android
  build config, About screen).
- Android `versionCode`: monotonically increasing integer, currently `3`.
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

`0.1.2` internal test artifact may be built with the `.qa` package for in-place testing. Production
`dev.beun.academy` APK and public release are blocked on signing approval, Firebase push setup and
final device QA. See `docs/PROJECT_STATUS.md`.
