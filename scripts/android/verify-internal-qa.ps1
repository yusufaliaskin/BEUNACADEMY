param(
    [string]$OutputDirectory = 'artifacts/v15/android-qa'
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$apk = Join-Path $repositoryRoot 'android/app/build/outputs/apk/internal/app-internal.apk'
if (!(Test-Path -LiteralPath $apk)) { throw 'The internal APK is missing.' }

$sdk = $env:ANDROID_HOME
if (!$sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (!$sdk) { throw 'Set ANDROID_HOME or ANDROID_SDK_ROOT to the Android SDK.' }
$toolDirectory = Get-ChildItem -LiteralPath (Join-Path $sdk 'build-tools') -Directory |
    Where-Object {
        $_.Name -match '^\d+\.\d+\.\d+$' -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'aapt.exe')) -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'apksigner.bat'))
    } |
    Sort-Object { [version]$_.Name } -Descending |
    Select-Object -First 1
if (!$toolDirectory) { throw 'Android SDK build-tools with aapt and apksigner are required.' }

$aapt = Join-Path $toolDirectory.FullName 'aapt.exe'
$badging = (& $aapt dump badging $apk) -join "`n"
if ($LASTEXITCODE -ne 0) { throw "aapt badging failed (exit $LASTEXITCODE)." }
if ($badging -notmatch "package: name='dev\.beun\.academy\.qa' versionCode='(\d+)' versionName='([^']+)'") {
    throw 'APK did not declare the isolated QA package and version.'
}
$versionCode = [int]$Matches[1]
$versionName = $Matches[2]
if ($badging -notmatch "sdkVersion:'(\d+)'") { throw 'APK min SDK is missing.' }
$minSdk = [int]$Matches[1]
if ($badging -notmatch "targetSdkVersion:'(\d+)'") { throw 'APK target SDK is missing.' }
$targetSdk = [int]$Matches[1]
if ($badging -notmatch "(?m)^native-code: 'arm64-v8a'\s*$" -or
    $badging -match 'application-debuggable|android\.permission\.(REQUEST_INSTALL_PACKAGES|RECORD_AUDIO|SYSTEM_ALERT_WINDOW)' -or
    $badging -notmatch 'launchable-activity:' -or $badging -notmatch "application-label:'[^']*Academy'") {
    throw 'APK ABI, launcher, debuggability, or permissions failed the QA contract.'
}

$xmlTree = (& $aapt dump xmltree $apk AndroidManifest.xml) -join "`n"
if ($LASTEXITCODE -ne 0) { throw "aapt manifest inspection failed (exit $LASTEXITCODE)." }
if ($xmlTree -notmatch 'android:scheme[^\r\n]*"beunacademy-qa"' -or
    $xmlTree -match 'android:scheme[^\r\n]*"(beunacademy|beunacademy-dev|exp\+beun-academy|expo-dev-launcher)"') {
    throw 'APK deep links are not isolated to the QA scheme.'
}

$signer = Join-Path $toolDirectory.FullName 'apksigner.bat'
$signature = (& $signer verify --verbose --print-certs $apk) -join "`n"
if ($LASTEXITCODE -ne 0) { throw "apksigner failed (exit $LASTEXITCODE)." }
if ($signature -notmatch 'Verified using v2 scheme[^\r\n]*true' -or
    $signature -notmatch '(?:Signer #1|V\d+ Signer:) certificate SHA-256 digest:\s*([a-f0-9]{64})') {
    throw 'APK v2 signature or certificate fingerprint is missing.'
}
$signerSha256 = $Matches[1].ToLowerInvariant()
$keytool = Join-Path $env:JAVA_HOME 'bin/keytool.exe'
$debugKeystore = Join-Path $repositoryRoot 'android/app/debug.keystore'
$debugCertificate = (& $keytool '-J-Duser.language=en' -list -v -keystore $debugKeystore -storepass android -alias androiddebugkey) -join "`n"
if ($LASTEXITCODE -ne 0) { throw "Debug certificate inspection failed (exit $LASTEXITCODE)." }
if ($debugCertificate -notmatch 'SHA256:\s*([A-Fa-f0-9:]+)' -or
    ($Matches[1] -replace ':').ToLowerInvariant() -ne $signerSha256) {
    throw 'APK signer does not match the Android development certificate.'
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::OpenRead($apk)
try {
    $bundle = $archive.GetEntry('assets/index.android.bundle')
    if (!$bundle -or $bundle.Length -lt 8) { throw 'Embedded Android bundle is missing.' }
    $bundleStream = $bundle.Open()
    $bundleBytes = [System.IO.MemoryStream]::new()
    try {
        $bundleStream.CopyTo($bundleBytes)
        $bytecode = $bundleBytes.ToArray()
        if ([BitConverter]::ToString($bytecode, 0, 8) -ne 'C6-1F-BC-03-C1-03-19-1F') {
            throw 'The embedded Android bundle did not contain Hermes bytecode.'
        }
        $embeddedText = [System.Text.Encoding]::ASCII.GetString($bytecode)
        if (!$embeddedText.Contains('https://uyallpcykygkdcezpgym.supabase.co') -or
            $embeddedText -notmatch 'sb_publishable_[A-Za-z0-9_-]{16,}' -or
            $embeddedText -match 'sb_secret_[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}') {
            throw 'Embedded hosted connection or credential inspection failed.'
        }
    } finally {
        $bundleStream.Dispose()
        $bundleBytes.Dispose()
    }
    $bundleSize = $bundle.Length
} finally {
    $archive.Dispose()
}

$outputPath = if ([IO.Path]::IsPathRooted($OutputDirectory)) { $OutputDirectory } else { Join-Path $repositoryRoot $OutputDirectory }
$output = New-Item -ItemType Directory -Force -Path $outputPath
$apkName = 'BEUN-Academy-QA.apk'
$destination = Join-Path $output.FullName $apkName
Copy-Item -LiteralPath $apk -Destination $destination -Force
$sha256 = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
$metadata = [ordered]@{
    apkFile = $apkName
    packageName = 'dev.beun.academy.qa'
    scheme = 'beunacademy-qa'
    channel = 'internal'
    versionName = $versionName
    versionCode = $versionCode
    minSdk = $minSdk
    targetSdk = $targetSdk
    supportedAbis = @('arm64-v8a')
    sizeBytes = (Get-Item -LiteralPath $destination).Length
    embeddedHermesBytes = $bundleSize
    sha256 = $sha256
    signingCertSha256 = $signerSha256
    signingConfig = 'Android Debug'
    signatureV2Verified = $true
}
$metadata | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $output.FullName 'APK-QA.json') -Encoding ASCII
"$sha256 *$apkName" | Set-Content -LiteralPath (Join-Path $output.FullName 'SHA256SUMS.txt') -Encoding ASCII
$metadata | ConvertTo-Json
