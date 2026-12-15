param(
    [string]$OutputDirectory = 'artifacts/v15/android-qa',
    [switch]$Offline,
    [switch]$AlternateCentral
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
# A QA build is debug-signed and internal-test only. Fail closed if any caller points the
# isolated QA output at the production release directory (or anything inside it).
$releaseRoot = [IO.Path]::GetFullPath((Join-Path $repositoryRoot 'artifacts\release'))
$requestedOutput = if ([IO.Path]::IsPathRooted($OutputDirectory)) {
    [IO.Path]::GetFullPath($OutputDirectory)
} else {
    [IO.Path]::GetFullPath((Join-Path $repositoryRoot $OutputDirectory))
}
$releasePrefix = $releaseRoot.TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
if ($requestedOutput.Equals($releaseRoot, [StringComparison]::OrdinalIgnoreCase) -or
    $requestedOutput.StartsWith($releasePrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'REFUSE_QA_TO_RELEASE_DIR: QA builds cannot write into artifacts/release.'
}
Push-Location -LiteralPath $repositoryRoot
try {
    # Fail before prebuild when a caller requests isolated evidence destinations that exist.
    $isolatedOutputs = @($env:BEUN_RELEASE_OUTPUT_DIR, $env:BEUN_VERIFICATION_OUTPUT_DIR)
    if ($env:BEUN_RELEASE_OUTPUT_DIR -or $env:BEUN_VERIFICATION_OUTPUT_DIR) {
        $isolatedOutputs += $OutputDirectory
    }
    $resolvedOutputs = @()
    foreach ($outputPath in $isolatedOutputs) {
        if (!$outputPath) { continue }
        $fullPath = if ([IO.Path]::IsPathRooted($outputPath)) {
            [IO.Path]::GetFullPath($outputPath)
        } else {
            [IO.Path]::GetFullPath((Join-Path $repositoryRoot $outputPath))
        }
        if (Test-Path -LiteralPath $fullPath) {
            throw "Isolated output directory already exists: $outputPath"
        }
        foreach ($other in $resolvedOutputs) {
            $a = $fullPath.TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)
            $b = $other.TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)
            if ($a.Equals($b, [StringComparison]::OrdinalIgnoreCase) -or
                $a.StartsWith($b + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or
                $b.StartsWith($a + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
                throw 'Isolated output directories must not overlap.'
            }
        }
        $resolvedOutputs += $fullPath
    }
    $publicFile = Join-Path $repositoryRoot '.env.local'
    $publicValues = @{}
    if (Test-Path -LiteralPath $publicFile) {
        foreach ($line in Get-Content -LiteralPath $publicFile) {
            if ($line -match '^\s*(EXPO_PUBLIC_SUPABASE_URL|EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY)\s*=\s*(.*?)\s*$') {
                $publicValues[$Matches[1]] = $Matches[2].Trim('"', "'")
            }
        }
    }
    $endpoint = $env:EXPO_PUBLIC_SUPABASE_URL
    if (!$endpoint) { $endpoint = $publicValues['EXPO_PUBLIC_SUPABASE_URL'] }
    $publishableKey = $env:EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    if (!$publishableKey) { $publishableKey = $publicValues['EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'] }
    if ($endpoint -cnotmatch '^https://uyallpcykygkdcezpgym\.supabase\.co/?$' -or
        $publishableKey -cnotmatch '^sb_publishable_[A-Za-z0-9_-]+$') {
        throw 'A canonical hosted Supabase URL and publishable key are required.'
    }

    $jdk17Candidates = @(
        'C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot',
        'C:\Users\yusuf\AppData\Local\AXON-Tools\jdk-17'
    )
    $selectedJdk = $jdk17Candidates | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'bin\java.exe') } | Select-Object -First 1
    if (!$selectedJdk) { throw 'JDK 17 is required for Android QA builds.' }
    $env:JAVA_HOME = $selectedJdk
    $env:PATH = "$(Join-Path $selectedJdk 'bin');$env:PATH"

    $env:CI = '1'
    $env:EXPO_OFFLINE = '1'
    $env:EXPO_NO_DOTENV = '1'
    $env:EXPO_PUBLIC_SUPABASE_URL = $endpoint
    $env:EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $publishableKey
    $env:EXPO_PUBLIC_SUPABASE_ANON_KEY = $null
    $env:EXPO_PUBLIC_UPDATE_PREVIEW = $null
    $env:EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY = $null
    $env:BEUN_LOCAL_AUTHORITY_PROXY = $null
    $env:BEUN_RELEASE_STORE_FILE = $null
    $env:BEUN_RELEASE_STORE_PASSWORD = $null
    $env:BEUN_RELEASE_KEY_ALIAS = $null
    $env:BEUN_RELEASE_KEY_PASSWORD = $null
    $env:EXPO_PUBLIC_APP_ENV = 'development'
    $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL = 'development'
    if ((Test-Path -LiteralPath 'android') -and !(Test-Path -LiteralPath 'android/app/build.gradle')) {
        throw 'The existing Android directory is incomplete. Preserve it before generating the Android project.'
    }
    & .\node_modules\.bin\expo.cmd prebuild --platform android --no-install --no-clean
    if ($LASTEXITCODE -ne 0) { throw "Expo prebuild failed (exit $LASTEXITCODE)." }

    $env:EXPO_PUBLIC_APP_ENV = 'staging'
    $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL = 'internal'
    # A stale embedded JS bundle is indistinguishable from a fresh one by APK hash
    # alone (Gradle keeps the bundle task UP-TO-DATE). Always drop every generated
    # bundle output so this build provably embeds the current sources.
    $bundleDir = Join-Path $repositoryRoot 'android/app/build/generated/assets/react/internal'
    $legacyBundleDir = Join-Path $repositoryRoot 'android/app/build/generated/assets/createBundleInternalJsAndAssets'
    $sourcemapDir = Join-Path $repositoryRoot 'android/app/build/generated/sourcemaps/react/internal'
    foreach ($staleDir in @($bundleDir, $legacyBundleDir, $sourcemapDir)) {
        if (Test-Path -LiteralPath $staleDir) { Remove-Item -Recurse -Force -LiteralPath $staleDir }
    }
    # The ABI contract is the single source of truth shared with the verifier: a universal
    # (single-APK, all-ABI) artifact, because the update manifest carries one APK URL and
    # one SHA-256 and the update flow has no per-ABI selection.
    $abiContractPath = Join-Path $repositoryRoot 'scripts/android/native-abi-contract.json'
    if (!(Test-Path -LiteralPath $abiContractPath)) { throw "ABI contract is missing: $abiContractPath" }
    $abiContract = Get-Content -LiteralPath $abiContractPath -Raw | ConvertFrom-Json
    $abis = @($abiContract.abis)
    if (!$abis.Count) { throw "ABI contract declares no ABIs: $abiContractPath" }
    if ($abiContract.packaging -ne 'universal') {
        throw "This build produces a single universal APK; contract packaging is '$($abiContract.packaging)'."
    }
    $gradleStartedAt = Get-Date
    $gradleArgs = @(
        '-p', 'android', ':app:assembleInternal', '--console=plain',
        '--no-daemon', '--max-workers=2',
        '-I', (Join-Path $PSScriptRoot 'windows-native-paths.init.gradle'),
        "-PreactNativeArchitectures=$($abis -join ',')",
        '-Pexpo.android.cmakeObjectPathMax=250',
        '-Pandroid.cmakeVersion=3.31.6',
        '-Pandroid.enableShrinkResourcesInReleaseBuilds=true'
    )
    if ($Offline) { $gradleArgs += '--offline' }
    if ($AlternateCentral) {
        $gradleArgs += @('-I', (Join-Path $PSScriptRoot 'maven-central.init.gradle'))
    }
    & .\android\gradlew.bat @gradleArgs
    if ($LASTEXITCODE -ne 0) { throw "Gradle assembleInternal failed (exit $LASTEXITCODE)." }

    # Fail closed if the bundler did not actually rerun after the forced clean.
    $bundleFile = Join-Path $bundleDir 'index.android.bundle'
    if (!(Test-Path -LiteralPath $bundleFile)) {
        throw 'Embedded JS bundle was not regenerated; refusing to publish a stale APK.'
    }
    if ((Get-Item -LiteralPath $bundleFile).LastWriteTime -lt $gradleStartedAt.AddSeconds(-2)) {
        throw 'Embedded JS bundle is older than this build run; refusing to publish a stale APK.'
    }

    $apkPath = Join-Path $repositoryRoot 'android/app/build/outputs/apk/internal/app-internal.apk'
    $env:BEUN_ABI_CONTRACT = $abiContractPath
    try {
        & node (Join-Path $repositoryRoot 'scripts/release/verify-apk.cjs') $apkPath --verify-only
        if ($LASTEXITCODE -ne 0) { throw "Canonical APK verification failed (exit $LASTEXITCODE)." }
        if ($OutputDirectory) {
            & (Join-Path $PSScriptRoot 'verify-internal-qa.ps1') -OutputDirectory $OutputDirectory `
                -AbiContract $abiContractPath
            if ($LASTEXITCODE -ne 0) { throw "Internal QA verification failed (exit $LASTEXITCODE)." }
        }
    } finally {
        $env:BEUN_ABI_CONTRACT = $null
    }
} finally {
    Pop-Location
}
