param(
    [string]$OutputDirectory = 'artifacts/v15/android-qa',
    # Canonical ABI contract; the build script and this verifier must read the same file.
    [string]$AbiContract = 'scripts/android/native-abi-contract.json',
    # Optional explicit narrowing of the contract (for re-verifying a single-ABI artifact).
    [string[]]$ExpectedAbis,
    [ValidateSet('contract', 'universal', 'split')]
    [string]$Packaging = 'contract',
    # Optional explicit APK (for re-verifying a preserved artifact); defaults to the QA build output.
    [string]$ApkPath
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$apk = if ($ApkPath) {
    if ([IO.Path]::IsPathRooted($ApkPath)) { $ApkPath } else { Join-Path $repositoryRoot $ApkPath }
} else {
    Join-Path $repositoryRoot 'android/app/build/outputs/apk/internal/app-internal.apk'
}

$contractPath = if ([IO.Path]::IsPathRooted($AbiContract)) { $AbiContract } else { Join-Path $repositoryRoot $AbiContract }
if (!(Test-Path -LiteralPath $contractPath)) { throw "ABI contract is missing: $contractPath" }
$contract = Get-Content -LiteralPath $contractPath -Raw | ConvertFrom-Json
$contractAbis = @($contract.abis)
if (!$contractAbis.Count) { throw "ABI contract declares no ABIs: $contractPath" }
if ($contract.packaging -notin @('universal', 'split')) {
    throw "ABI contract has unsupported packaging: $($contract.packaging)"
}
if ($Packaging -eq 'contract') { $Packaging = [string]$contract.packaging }
$knownAbis = @('armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64')
foreach ($abi in $contractAbis) {
    if ($knownAbis -notcontains $abi) { throw "ABI contract declares unsupported ABI: $abi" }
}
# Accept both a PowerShell array and a comma-separated string (powershell.exe -File binding).
if ($ExpectedAbis) {
    $ExpectedAbis = @($ExpectedAbis | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    foreach ($abi in $ExpectedAbis) {
        if ($contractAbis -notcontains $abi) { throw "Expected ABI $abi is not declared by the contract." }
    }
} else {
    $ExpectedAbis = $contractAbis
}
if (!$ExpectedAbis.Count) { throw 'At least one expected ABI is required.' }
if ($Packaging -eq 'split' -and $ExpectedAbis.Count -gt 1) {
    throw 'Split packaging verifies one ABI per archive; pass a single -ExpectedAbis value per APK.'
}
if (!(Test-Path -LiteralPath $apk)) { throw "The internal APK is missing: $apk" }

$outputPath = if ([IO.Path]::IsPathRooted($OutputDirectory)) { $OutputDirectory } else { Join-Path $repositoryRoot $OutputDirectory }
$output = New-Item -ItemType Directory -Force -Path $outputPath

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
if ($badging -match 'application-debuggable|android\.permission\.(REQUEST_INSTALL_PACKAGES|RECORD_AUDIO|SYSTEM_ALERT_WINDOW)' -or
    $badging -notmatch 'launchable-activity:' -or $badging -notmatch "application-label:'[^']*Academy'") {
    throw 'APK launcher, debuggability, or permissions failed the QA contract.'
}
$nativeLine = [regex]::Match($badging, '(?m)^native-code:(.*)$')
if (!$nativeLine.Success) { throw 'APK does not declare native-code ABIs.' }
$actualAbis = @([regex]::Matches($nativeLine.Groups[1].Value, "'([^']+)'") | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
if (!$actualAbis.Count) { throw 'APK native-code ABI list is empty.' }
$missingAbis = @($ExpectedAbis | Where-Object { $actualAbis -notcontains $_ })
$unexpectedAbis = @($actualAbis | Where-Object { $ExpectedAbis -notcontains $_ })
$abiContractFailures = [System.Collections.Generic.List[string]]::new()
if ($Packaging -eq 'universal') {
    if ($missingAbis.Count) { $abiContractFailures.Add("missing ABI: $($missingAbis -join ', ')") }
    if ($unexpectedAbis.Count) { $abiContractFailures.Add("unexpected ABI: $($unexpectedAbis -join ', ')") }
} elseif ($actualAbis.Count -ne 1 -or $missingAbis.Count) {
    $abiContractFailures.Add('split packaging requires exactly one expected ABI in this archive')
}

# Run the ELF/ZIP pass before deciding so a rejected artifact still leaves structured evidence.
$nativeReport = Join-Path $output.FullName 'native-abi-report.json'
& python (Join-Path $repositoryRoot 'scripts/release/apk_native_compat.py') $apk `
    --contract $contractPath --require-abis ($ExpectedAbis -join ',') --packaging $Packaging --json $nativeReport
$nativeExit = $LASTEXITCODE
$abiStatus = [ordered]@{}
$abiLibraryCounts = [ordered]@{}
$nativeErrors = @()
if (Test-Path -LiteralPath $nativeReport) {
    $nativeJson = Get-Content -LiteralPath $nativeReport -Raw | ConvertFrom-Json
    foreach ($abi in $ExpectedAbis) {
        $entry = $nativeJson.perAbi.$abi
        if ($entry -and $entry.present) {
            $abiLibraryCounts[$abi] = @($entry.libraries.PSObject.Properties.Name).Count
        } else {
            $abiLibraryCounts[$abi] = 0
        }
        if (!$entry -or !$entry.present) { $abiStatus[$abi] = 'MISSING' }
        elseif (@($entry.errors).Count) { $abiStatus[$abi] = 'FAIL' }
        else { $abiStatus[$abi] = 'PASS' }
    }
    $nativeErrors = @($nativeJson.errors)
} else {
    foreach ($abi in $ExpectedAbis) { $abiStatus[$abi] = 'NOT_RUN'; $abiLibraryCounts[$abi] = 0 }
    $abiContractFailures.Add("native ELF/ZIP inspection produced no report (python exit $nativeExit)")
}
if ($nativeExit -ne 0) { $abiContractFailures.Add("native ELF 16 KiB / per-ABI verification failed (exit $nativeExit)") }

$abiVerdict = [ordered]@{
    apk = (Split-Path -Leaf $apk)
    abiContract = (Split-Path -Leaf $contractPath)
    packaging = $Packaging
    expectedAbis = @($ExpectedAbis)
    actualAbis = @($actualAbis)
    perAbi = $abiStatus
    libraryCounts = $abiLibraryCounts
    missingAbis = @($missingAbis)
    unexpectedAbis = @($unexpectedAbis)
    nativeInspectorExit = $nativeExit
    failures = @($abiContractFailures)
    nativeErrorCount = @($nativeErrors).Count
    nativeErrors = @($nativeErrors | Select-Object -First 40)
    verdict = if (@($abiContractFailures).Count) { 'FAIL' } else { 'PASS' }
}
$abiVerdict | ConvertTo-Json -Depth 6 |
    Set-Content -LiteralPath (Join-Path $output.FullName 'ABI-VERDICT.json') -Encoding ASCII
$statusText = ($abiStatus.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ' '
if (@($abiContractFailures).Count) {
    throw ("APK ABI contract failed: $($abiContractFailures -join '; ') | " +
        "expected [$($ExpectedAbis -join ', ')] actual [$($actualAbis -join ', ')] status [$statusText] " +
        "evidence: $(Join-Path $output.FullName 'ABI-VERDICT.json')")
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

$apkName = 'BEUN-Academy-QA.apk'
$destination = Join-Path $output.FullName $apkName
Copy-Item -LiteralPath $apk -Destination $destination -Force
$sha256 = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
$metadata = [ordered]@{
    apkFile = $apkName
    packageName = 'dev.beun.academy.qa'
    scheme = 'beunacademy-qa'
    channel = 'internal'
    packaging = $Packaging
    abiContract = (Split-Path -Leaf $contractPath)
    versionName = $versionName
    versionCode = $versionCode
    minSdk = $minSdk
    targetSdk = $targetSdk
    supportedAbis = @($actualAbis)
    expectedAbis = @($ExpectedAbis)
    abiVerification = $abiStatus
    abiLibraryCounts = $abiLibraryCounts
    sizeBytes = (Get-Item -LiteralPath $destination).Length
    embeddedHermesBytes = $bundleSize
    sha256 = $sha256
    signingCertSha256 = $signerSha256
    signingConfig = 'Android Debug'
    signatureV2Verified = $true
}
$metadata | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $output.FullName 'APK-QA.json') -Encoding ASCII
"$sha256 *$apkName" | Set-Content -LiteralPath (Join-Path $output.FullName 'SHA256SUMS.txt') -Encoding ASCII
$metadata | ConvertTo-Json -Depth 5
