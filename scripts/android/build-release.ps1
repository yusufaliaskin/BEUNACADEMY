param(
    # Version-isolated destination. Empty derives artifacts/release/v<versionName> from package.json,
    # which is what keeps a new release from overwriting the published artifact's provenance (F-2).
    [string]$OutputDirectory = '',
    [string]$KeystorePath = 'C:\Users\yusuf\.beun-academy-signing\beun-academy-release.jks',
    [string]$KeyAlias = 'beun-academy-release',
    [string]$CertificatePin = 'c271cf36755b79842c7944681a9a8234c4b193185fb69f0bedd2f488467b9ce1',
    [string]$StorePasswordTarget = 'BEUN Academy:release-keystore-store-password',
    [string]$KeyPasswordTarget = 'BEUN Academy:release-keystore-key-password',
    # Evidence-only mode: resolve the signing secrets, prove keystore identity and the channel guards,
    # then stop before any Gradle work.
    [switch]$PreflightOnly,
    # Optional: also build and verify a signed Android App Bundle (AAB) for Play/distribution.
    [switch]$BuildAab
)

# Native tools (expo, gradle, keytool) legitimately write diagnostics to stderr. Under
# $ErrorActionPreference='Stop' PowerShell turns any stderr line into a terminating
# NativeCommandError, so every step is checked through $LASTEXITCODE instead.
$ErrorActionPreference = 'Continue'
# Resolve the script directory independently of the caller's working directory. $PSScriptRoot is set
# when invoked via -File, but stays empty when the script is dot-sourced, so fall back to the command
# path. Every repo-relative path below is rooted here instead of assuming a CWD.
$scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $PSCommandPath }
$repositoryRoot = Split-Path -Parent (Split-Path -Parent $scriptDir)
$gradlewPath = Join-Path $repositoryRoot 'android\gradlew.bat'
$initScriptPath = Join-Path $scriptDir 'windows-native-paths.init.gradle'
$startedAt = Get-Date

function Get-CredentialBlob([string]$Target) {
    # Reads a generic credential for the current Windows user through CredReadW. The secret stays an
    # in-process byte array only: it is never written to a file, the log or the console.
    if (-not ('Beun.WinCred' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace Beun {
  public static class WinCred {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct CREDENTIAL {
      public int Flags;
      public int Type;
      [MarshalAs(UnmanagedType.LPWStr)] public string TargetName;
      [MarshalAs(UnmanagedType.LPWStr)] public string Comment;
      public long LastWritten;
      public int CredentialBlobSize;
      public IntPtr CredentialBlob;
      public int Persist;
      public int AttributeCount;
      public IntPtr Attributes;
      [MarshalAs(UnmanagedType.LPWStr)] public string TargetAlias;
      [MarshalAs(UnmanagedType.LPWStr)] public string UserName;
    }
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CredReadW(string target, int type, int reservedFlag, out IntPtr credentialPtr);
    [DllImport("advapi32.dll")] private static extern void CredFree(IntPtr cred);
    public static byte[] ReadBlob(string target, out string userName) {
      IntPtr ptr;
      if (!CredReadW(target, 1, 0, out ptr)) {
        throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
      }
      try {
        CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(ptr, typeof(CREDENTIAL));
        userName = c.UserName;
        if (c.CredentialBlobSize == 0 || c.CredentialBlob == IntPtr.Zero) { return new byte[0]; }
        byte[] blob = new byte[c.CredentialBlobSize];
        Marshal.Copy(c.CredentialBlob, blob, 0, c.CredentialBlobSize);
        return blob;
      } finally { CredFree(ptr); }
    }
  }
}
'@
    }
    $owner = $null
    $bytes = [Beun.WinCred]::ReadBlob($target, [ref]$owner)
    if (-not $bytes -or $bytes.Length -eq 0) { throw "Credential '$target' resolved to an empty secret." }
    return [pscustomobject]@{ Bytes = $bytes; Owner = $owner }
}

function ConvertFrom-SecretBytes([byte[]]$Bytes, [string]$Encoding) {
    $decoder = switch ($Encoding) {
        'unicode' { [Text.Encoding]::Unicode }
        'utf8' { [Text.Encoding]::UTF8 }
        'ansi' { [Text.Encoding]::GetEncoding(1252) }
        default { throw "Unsupported secret encoding: $Encoding" }
    }
    return $decoder.GetString($Bytes).Trim([char]0)
}

function Resolve-StoreSecret([byte[]]$Bytes, [string]$Target) {
    # The Credential Manager blob carries no encoding marker, so the store password is identified by
    # the only unambiguous oracle available: which decoding actually opens the release keystore.
    # Nothing about the value is printed; only the encoding name and the entry count.
    $keytool = Join-Path $env:JAVA_HOME 'bin\keytool.exe'
    foreach ($encoding in @('unicode', 'utf8', 'ansi')) {
        $candidate = ConvertFrom-SecretBytes $Bytes $encoding
        if (-not $candidate -or $candidate -match '[\u0001-\u001F\uFFFD]') { continue }
        # keytool on JDK 17 has no -storepass:env support, so the secret is delivered on stdin: it
        # appears in neither argv (process list) nor the transcript, and only the entry summary is read.
        $listing = ($candidate | & $keytool '-J-Duser.language=en' -list -keystore $KeystorePath 2>&1 | Out-String)
        if ($LASTEXITCODE -eq 0 -and $listing -match 'contains \d+ entr') {
            Write-Output "store password: opens the keystore decoded as $encoding (blob $($Bytes.Length) bytes, target '$Target')"
            return @{ Encoding = $encoding; Value = $candidate }
        }
    }
    throw "STOP CONDITION: no decoding of '$Target' opens the release keystore."
}

Push-Location -LiteralPath $repositoryRoot
try {
    # ---------------------------------------------------------------- release identity
    $pkgVersion = node -p "require('./package.json').version"
    if ($LASTEXITCODE -ne 0 -or -not $pkgVersion) { throw 'Could not read package.json version.' }
    $configVersion = (Select-String -Path 'app.config.ts' -Pattern "^  version: '([0-9.]+)'" | Select-Object -First 1).Matches[0].Groups[1].Value
    $configVersionCode = [int](Select-String -Path 'app.config.ts' -Pattern 'versionCode: (\d+)' | Select-Object -First 1).Matches[0].Groups[1].Value
    if ($configVersion -ne $pkgVersion) { throw "app.config.ts version $configVersion disagrees with package.json $pkgVersion." }
    if ($OutputDirectory) { $releaseOut = $OutputDirectory } else { $releaseOut = "artifacts/release/v$pkgVersion" }
    $releaseOutFull = [IO.Path]::GetFullPath((Join-Path $repositoryRoot $releaseOut))
    $releaseRootFull = [IO.Path]::GetFullPath((Join-Path $repositoryRoot 'artifacts\release'))
    # Writing a new release straight into artifacts/release would destroy the published trio's
    # provenance, and writing into the published archive would falsify history.
    if ($releaseOutFull.Equals($releaseRootFull, [StringComparison]::OrdinalIgnoreCase) -or
        $releaseOutFull.Equals([IO.Path]::GetFullPath((Join-Path $releaseRootFull 'published')), [StringComparison]::OrdinalIgnoreCase)) {
        throw "REFUSE_SHARED_RELEASE_DIR: $releaseOut must be a version-isolated directory."
    }
    if (Test-Path -LiteralPath $releaseOutFull) { throw "Output directory already exists: $releaseOut (a release candidate needs a fresh directory)." }
    Write-Output "release identity: versionName $configVersion versionCode $configVersionCode -> $releaseOut"

    # ---------------------------------------------------------------- public build inputs
    $publicFile = Join-Path $repositoryRoot '.env.local'
    $publicValues = @{}
    if (Test-Path -LiteralPath $publicFile) {
        foreach ($line in Get-Content -LiteralPath $publicFile) {
            if ($line -match '^\s*(EXPO_PUBLIC_SUPABASE_URL|EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY)\s*=\s*(.*?)\s*$') {
                $publicValues[$Matches[1]] = $Matches[2].Trim('"', "'")
            }
        }
    }
    $endpoint = if ($env:EXPO_PUBLIC_SUPABASE_URL) { $env:EXPO_PUBLIC_SUPABASE_URL } else { $publicValues['EXPO_PUBLIC_SUPABASE_URL'] }
    $publishableKey = if ($env:EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY) { $env:EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY } else { $publicValues['EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'] }
    if ($endpoint -cnotmatch '^https://uyallpcykygkdcezpgym\.supabase\.co/?$' -or
        $publishableKey -cnotmatch '^sb_publishable_[A-Za-z0-9_-]+$') {
        throw 'A canonical hosted Supabase URL and publishable key are required (green-but-data-less APK guard).'
    }
    $turnstileSiteKey = if ($env:EXPO_PUBLIC_TURNSTILE_SITE_KEY) { $env:EXPO_PUBLIC_TURNSTILE_SITE_KEY } else { '' }
    if ($turnstileSiteKey -and $turnstileSiteKey -cnotmatch '^[A-Za-z0-9_-]{16,32}$') {
        throw 'EXPO_PUBLIC_TURNSTILE_SITE_KEY does not match the site-key shape.'
    }

    $jdk17Candidates = @(
        'C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot',
        'C:\Users\yusuf\AppData\Local\AXON-Tools\jdk-17'
    )
    $selectedJdk = $jdk17Candidates | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'bin\java.exe') } | Select-Object -First 1
    if (!$selectedJdk) { throw 'JDK 17 is required for Android release builds.' }
    $env:JAVA_HOME = $selectedJdk
    $env:PATH = "$(Join-Path $selectedJdk 'bin');$env:PATH"
    if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
    $env:CI = '1'
    $env:EXPO_OFFLINE = '1'
    $env:EXPO_NO_DOTENV = '1'
    $env:EXPO_PUBLIC_APP_ENV = 'production'
    $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL = 'github'
    $env:EXPO_PUBLIC_SUPABASE_URL = $endpoint
    $env:EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $publishableKey
    $env:EXPO_PUBLIC_SUPABASE_ANON_KEY = $null
    $env:EXPO_PUBLIC_UPDATE_PREVIEW = $null
    $env:EXPO_PUBLIC_BEUN_LOCAL_AUTHORITY_PROXY = $null
    $env:BEUN_LOCAL_AUTHORITY_PROXY = $null

    # ---------------------------------------------------------------- channel guard (F-1 proof)
    # app.config.ts throws at config load when a production build has no explicit release channel.
    # Prove the exact CI env block resolves instead of failing hours later inside prebuild.
    $probeScript = Join-Path $env:TEMP 'beun-channel-probe.cjs'
    @'
const fs = require('node:fs');
const ts = require(require('node:path').join(process.cwd(), 'node_modules', 'typescript'));
const source = fs.readFileSync(process.argv[2], 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
try {
  new Function('module', 'exports', 'require', 'process', js)(mod, mod.exports, require, process);
  const config = mod.exports.default({ config: {} });
  console.log(JSON.stringify({
    throws: false,
    version: config.version,
    versionCode: config.android.versionCode,
    package: config.android.package,
    scheme: config.scheme,
    installPermission: (config.android.permissions || []).includes('REQUEST_INSTALL_PACKAGES'),
    appEnv: config.extra.appEnv,
    distributionChannel: config.extra.distributionChannel,
  }));
} catch (error) {
  console.log(JSON.stringify({ throws: true, message: error.message }));
}
'@ | Set-Content -LiteralPath $probeScript -Encoding utf8
    $channelProbe = node $probeScript app.config.ts 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Production channel probe failed to run: $channelProbe" }
    Write-Output "channel probe (production env block): $channelProbe"
    if ($channelProbe -match '"throws":true') { throw "Production build config refuses to load: $channelProbe" }

    $envBackupAppEnv = $env:EXPO_PUBLIC_APP_ENV
    $envBackupChannel = $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL
    $env:EXPO_PUBLIC_APP_ENV = 'production'
    $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL = ''
    $negativeProbe = (node $probeScript app.config.ts 2>&1 | Out-String).Trim()
    $env:EXPO_PUBLIC_APP_ENV = $envBackupAppEnv
    $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL = $envBackupChannel
    Write-Output "channel probe without EXPO_PUBLIC_DISTRIBUTION_CHANNEL: $negativeProbe"
    if ($negativeProbe -notmatch '"throws":true') { throw 'The fail-closed channel guard did not fire; refusing to build.' }
    foreach ($badChannel in @('development', 'play-internal', 'Internal')) {
        $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL = $badChannel
        $probe = (node $probeScript app.config.ts 2>&1 | Out-String).Trim()
        Write-Output "channel probe EXPO_PUBLIC_DISTRIBUTION_CHANNEL=$badChannel : $probe"
        if ($probe -match '"throws":false') { throw "Unexpected acceptance for channel $badChannel." }
    }
    $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL = $envBackupChannel
    Remove-Item -LiteralPath $probeScript -Force -ErrorAction SilentlyContinue

    # ---------------------------------------------------------------- signing secrets
    if (-not (Test-Path -LiteralPath $KeystorePath)) { throw "Release keystore is missing: $KeystorePath" }
    $debugKeystore = Join-Path $repositoryRoot 'android/app/debug.keystore'
    if ((Test-Path -LiteralPath $debugKeystore) -and
        (Get-FileHash -LiteralPath $debugKeystore -Algorithm SHA256).Hash.ToLower() -eq
        (Get-FileHash -LiteralPath $KeystorePath -Algorithm SHA256).Hash.ToLower()) {
        throw 'The release keystore is byte-identical to the debug keystore.'
    }
    try {
        $storeBlob = Get-CredentialBlob $StorePasswordTarget
    } catch {
        throw "STOP CONDITION: could not read the keystore store password from Windows Credential Manager ($StorePasswordTarget): $($_.Exception.Message)"
    }
    $resolved = Resolve-StoreSecret $storeBlob.Bytes $StorePasswordTarget
    $env:BEUN_RELEASE_STORE_PASSWORD = $resolved.Value
    try {
        $keyBlob = Get-CredentialBlob $KeyPasswordTarget
    } catch {
        throw "STOP CONDITION: could not read the key password from Windows Credential Manager ($KeyPasswordTarget): $($_.Exception.Message)"
    }
    # The key password cannot be probed without a signing operation, so it is decoded with the encoding
    # the store password proved correct; :app:validateSigningRelease checks it before any compile work.
    $env:BEUN_RELEASE_KEY_PASSWORD = ConvertFrom-SecretBytes $keyBlob.Bytes $resolved.Encoding
    Write-Output 'signing secrets: resolved from Windows Credential Manager (values withheld)'
    $env:BEUN_RELEASE_STORE_FILE = $KeystorePath
    $env:BEUN_RELEASE_KEY_ALIAS = $KeyAlias
    $env:BEUN_RELEASE_CERT_SHA256 = $CertificatePin

    # Only fingerprints are printed; the store password is delivered on stdin, never in argv.
    $keytool = Join-Path $selectedJdk 'bin\keytool.exe'
    $keystoreListing = ($env:BEUN_RELEASE_STORE_PASSWORD | & $keytool '-J-Duser.language=en' -list -v `
        -keystore $KeystorePath -alias $KeyAlias 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0) {
        throw "STOP CONDITION: keytool could not read alias $KeyAlias from the release keystore (exit $LASTEXITCODE). Fingerprint identity is unverified, so no build was started."
    }
    $actualCert = ($keystoreListing | Select-String -Pattern 'SHA256:\s*([0-9a-fA-F:]+)' | Select-Object -First 1).Matches[0].Groups[1].Value -replace ':', ''
    $actualCert = $actualCert.ToLower()
    Write-Output "keystore certificate: $actualCert"
    Write-Output "approved certificate: $CertificatePin"
    if ($actualCert -ne $CertificatePin.ToLower()) {
        throw "STOP CONDITION: keystore certificate $actualCert does not match the approved pin; refusing to sign."
    }
    $aliasMatch = [bool]($keystoreListing | Select-String -Pattern "Alias Name:\s*$KeyAlias" -Quiet)
    if (-not $aliasMatch) { throw "STOP CONDITION: alias $KeyAlias is absent from the release keystore." }
    Write-Output "keystore identity: VERIFIED (alias $KeyAlias, pin match)"

    if ($PreflightOnly) {
        Write-Output 'PREFLIGHT_ONLY: signing secrets resolved and keystore identity verified; no build executed.'
        return
    }

    # ---------------------------------------------------------------- android project
    if ((Test-Path -LiteralPath 'android') -and !(Test-Path -LiteralPath 'android/app/build.gradle')) {
        throw 'The existing Android directory is incomplete. Preserve it before generating the Android project.'
    }
    $prebuildStarted = Get-Date
    & .\node_modules\.bin\expo.cmd prebuild --platform android --no-install --no-clean
    if ($LASTEXITCODE -ne 0) { throw "Expo prebuild failed (exit $LASTEXITCODE)." }
    $generatedGradle = Get-Content -LiteralPath 'android/app/build.gradle' -Raw
    $gradleVersionCode = [int]([regex]::Match($generatedGradle, '(?m)^ *versionCode (\d+)').Groups[1].Value)
    $gradleVersionName = [regex]::Match($generatedGradle, '(?m)^ *versionName "([^"]+)"').Groups[1].Value
    Write-Output "generated identity: versionName $gradleVersionName versionCode $gradleVersionCode (source $configVersion/$configVersionCode)"
    if ($gradleVersionCode -ne $configVersionCode -or $gradleVersionName -ne $configVersion) {
        throw 'prebuild did not apply the release identity; refusing to build a mislabelled APK.'
    }
    if ($generatedGradle -notmatch 'BEUN release signing guard') { throw 'The release signing guard is absent from the generated Gradle project.' }

    # AGP validates keystore file, store password, alias and key password in this task alone. Running it
    # first means a wrong key password costs seconds instead of a full native compile.
    & $gradlewPath -p android :app:validateSigningRelease --console=plain --no-daemon --max-workers=2 `
        -I $initScriptPath
    if ($LASTEXITCODE -ne 0) {
        throw "STOP CONDITION: :app:validateSigningRelease failed (exit $LASTEXITCODE) - keystore, alias or key password rejected. No signing operation was completed."
    }
    Write-Output 'validateSigningRelease: keystore, alias and key password accepted'

    # A stale embedded bundle is invisible in the APK hash (Gradle keeps the bundle task UP-TO-DATE),
    # so drop every generated release bundle output and prove the bundler reran afterwards.
    foreach ($staleDir in @(
        'android/app/build/generated/assets/react/release',
        'android/app/build/generated/assets/createBundleReleaseJsAndAssets',
        'android/app/build/generated/sourcemaps/react/release')) {
        $full = Join-Path $repositoryRoot $staleDir
        if (Test-Path -LiteralPath $full) { Remove-Item -Recurse -Force -LiteralPath $full }
    }
    $abiContractPath = Join-Path $repositoryRoot 'scripts/android/native-abi-contract.json'
    if (!(Test-Path -LiteralPath $abiContractPath)) { throw "ABI contract is missing: $abiContractPath" }
    $abiContract = Get-Content -LiteralPath $abiContractPath -Raw | ConvertFrom-Json
    $abis = @($abiContract.abis)
    if (!$abis.Count) { throw "ABI contract declares no ABIs: $abiContractPath" }
    if ($abiContract.packaging -ne 'universal') { throw "A single-APK release requires universal packaging; contract is '$($abiContract.packaging)'." }

    $gradleStartedAt = Get-Date
    & $gradlewPath -p android :app:assembleRelease --console=plain --no-daemon --max-workers=2 `
        -I $initScriptPath `
        "-PreactNativeArchitectures=$($abis -join ',')" `
        "-Pexpo.android.cmakeObjectPathMax=250" `
        "-Pandroid.cmakeVersion=3.31.6" `
        "-Pandroid.enableShrinkResourcesInReleaseBuilds=true"
    $gradleExit = $LASTEXITCODE
    if ($gradleExit -ne 0) { throw "Gradle assembleRelease failed (exit $gradleExit)." }

    if ($BuildAab) {
        & $gradlewPath -p android :app:bundleRelease --console=plain --no-daemon --max-workers=2 `
            -I $initScriptPath `
            "-PreactNativeArchitectures=$($abis -join ',')" `
            "-Pexpo.android.cmakeObjectPathMax=250" `
            "-Pandroid.cmakeVersion=3.31.6" `
            "-Pandroid.enableShrinkResourcesInReleaseBuilds=true"
        $aabExit = $LASTEXITCODE
        if ($aabExit -ne 0) { throw "Gradle bundleRelease failed (exit $aabExit)." }
        $aabSource = Join-Path $repositoryRoot 'android/app/build/outputs/bundle/release/app-release.aab'
        if (!(Test-Path -LiteralPath $aabSource)) { throw "Gradle reported success but AAB is missing: $aabSource" }
        $jarsigner = Join-Path $env:JAVA_HOME 'bin\jarsigner.exe'
        & $jarsigner -verify $aabSource | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "jarsigner verification failed for $aabSource" }
        New-Item -ItemType Directory -Force -Path $releaseOutFull | Out-Null
        $aabDest = Join-Path $releaseOutFull "BEUN-Academy-v$pkgVersion.aab"
        Copy-Item -LiteralPath $aabSource -Destination $aabDest -Force
        Write-Output "aab verified: $aabDest ($((Get-Item -LiteralPath $aabDest).Length) bytes)"
    }

    $bundleFile = Join-Path $repositoryRoot 'android/app/build/generated/assets/react/release/index.android.bundle'
    if (!(Test-Path -LiteralPath $bundleFile)) { throw 'Embedded JS bundle was not regenerated; refusing to publish a stale APK.' }
    $bundleItem = Get-Item -LiteralPath $bundleFile
    if ($bundleItem.LastWriteTime -lt $gradleStartedAt.AddSeconds(-2)) {
        throw 'Embedded JS bundle is older than this build run; refusing to publish a stale APK.'
    }
    $bundleBytes = [IO.File]::ReadAllBytes($bundleFile)
    $magic = ($bundleBytes[0..7] | ForEach-Object { $_.ToString('x2') }) -join ''
    if ($magic -ne 'c61fbc03c103191f') { throw "Embedded bundle is not Hermes bytecode (magic $magic)." }
    $bundleText = [Text.Encoding]::UTF8.GetString($bundleBytes)
    if (-not $bundleText.Contains($endpoint.TrimEnd('/'))) { throw 'Bundle does not embed the canonical hosted Supabase endpoint.' }
    if ($bundleText -notmatch 'sb_publishable_[A-Za-z0-9_-]{16,}') { throw 'Bundle does not embed a publishable key.' }
    if ($bundleText -match 'sb_secret_[A-Za-z0-9_-]{10,}') { throw 'Bundle embeds a privileged Supabase secret key.' }
    if ($bundleText -match 'eyJ[A-Za-z0-9_-]{10,}\.eyJ') { throw 'Bundle embeds a JWT-shaped token.' }
    Write-Output "bundle freshness: mtime $($bundleItem.LastWriteTime.ToString('o')) size $($bundleItem.Length) hermes $magic"

    # ---------------------------------------------------------------- manifest + verification
    New-Item -ItemType Directory -Force -Path $releaseOutFull | Out-Null
    $apkSource = Join-Path $repositoryRoot 'android/app/build/outputs/apk/release/app-release.apk'
    if (!(Test-Path -LiteralPath $apkSource)) { throw "Gradle reported success but the release APK is missing: $apkSource" }
    $apkSha = (Get-FileHash -LiteralPath $apkSource -Algorithm SHA256).Hash.ToLower()
    $notesFile = Join-Path $repositoryRoot 'docs/release-notes.md'
    & node scripts/release/generate-update-manifest.mjs --apk $apkSource --out $releaseOut `
        --channel stable --abi-contract $abiContractPath `
        --notes $(if (Test-Path -LiteralPath $notesFile) { $notesFile } else { 'none' })
    if ($LASTEXITCODE -ne 0) { throw "generate-update-manifest failed (exit $LASTEXITCODE)." }

    $verificationJson = Join-Path $releaseOutFull 'verify-apk.json'
    $verifyOutput = (& node scripts/release/verify-apk.cjs $apkSource --verify-only | Out-String)
    $verifyExit = $LASTEXITCODE
    [IO.File]::WriteAllText($verificationJson, $verifyOutput, (New-Object Text.UTF8Encoding $false))
    if ($verifyExit -ne 0) { throw "Canonical APK verification failed (exit $verifyExit); see $verificationJson" }
    $manifestJson = Join-Path $releaseOutFull 'update-manifest.json'
    $assertLog = Join-Path $releaseOutFull 'RELEASE-ASSERTIONS.txt'
    & node scripts/release/assert-release-artifact.cjs `
        --verification $verificationJson --manifest $manifestJson --apk (Join-Path $releaseOutFull "BEUN-Academy-v$pkgVersion.apk") `
        --expected-version $pkgVersion --expected-version-code $configVersionCode `
        --expected-channel stable --abi-contract $abiContractPath *>&1 | Tee-Object -FilePath $assertLog
    $assertExit = $LASTEXITCODE
    if ($assertExit -ne 0) { throw "Release artifact assertions failed (exit $assertExit); see $assertLog" }

    $evidence = [ordered]@{
        generatedAt = (Get-Date).ToString('o')
        repositoryRoot = $repositoryRoot
        head = (git rev-parse HEAD).Trim()
        startedAt = $startedAt.ToString('o')
        finishedAt = (Get-Date).ToString('o')
        versionName = $pkgVersion
        versionCode = $configVersionCode
        distributionChannel = 'github'
        appEnv = 'production'
        supabaseHost = ([Uri]$endpoint).Host
        publishableKeyKind = 'sb_publishable'
        turnstileSiteKeyProvided = [bool]$turnstileSiteKey
        keystorePath = $KeystorePath
        keystoreAlias = $KeyAlias
        keystoreCertSha256 = $actualCert
        approvedCertSha256 = $CertificatePin
        secretSource = 'Windows Credential Manager (generic credentials, values withheld)'
        prebuildCommand = 'expo prebuild --platform android --no-install --no-clean'
        prebuildStartedAt = $prebuildStarted.ToString('o')
        gradleCommand = "gradlew -p android :app:assembleRelease --no-daemon --max-workers=2 -PreactNativeArchitectures=$($abis -join ',')"
        gradleStartedAt = $gradleStartedAt.ToString('o')
        gradleExitCode = $gradleExit
        bundlePath = $bundleFile
        bundleMtime = $bundleItem.LastWriteTime.ToString('o')
        bundleBytes = [int64]$bundleItem.Length
        bundleHermesMagic = $magic
        apkSha256 = $apkSha
        verifyApkExitCode = $verifyExit
        assertExitCode = $assertExit
        outputDirectory = $releaseOut
    }
    $evidence | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $releaseOutFull 'RELEASE-BUILD.json') -Encoding utf8
    Write-Output "release candidate ready in $releaseOut (APK sha256 $apkSha)"
}
finally {
    $env:BEUN_RELEASE_STORE_PASSWORD = $null
    $env:BEUN_RELEASE_KEY_PASSWORD = $null
    Pop-Location
}
