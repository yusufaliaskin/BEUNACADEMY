param(
    [string]$Version = '0.1.3',
    [string]$WebDistDir = 'artifacts\release\v0.1.3-final\web-dist',
    [string]$OutDir = 'artifacts\release\v0.1.3-final',
    [switch]$SkipWebExport
)

$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$webDistFull = Join-Path $repoRoot $WebDistDir
$outFull = Join-Path $repoRoot $OutDir
$desktopDir = Join-Path $repoRoot 'desktop\windows'
$installerDir = Join-Path $repoRoot 'desktop\windows-installer'
$resourcesDir = Join-Path $desktopDir 'Resources'

if (-not $SkipWebExport) {
    $env:EXPO_PUBLIC_APP_ENV = 'production'
    $env:EXPO_PUBLIC_DISTRIBUTION_CHANNEL = 'github'
    if (Test-Path $webDistFull) { Remove-Item $webDistFull -Recurse -Force }
    Push-Location $repoRoot
    try {
        & npx expo export --platform web --output-dir $WebDistDir
        if ($LASTEXITCODE -ne 0) { throw "Expo web export failed ($LASTEXITCODE)" }
    } finally {
        Pop-Location
    }
    Write-Host "WEB_EXPORT_OK=$webDistFull (EXPO_PUBLIC_APP_ENV=production, EXPO_PUBLIC_DISTRIBUTION_CHANNEL=github)"
}

if (-not (Test-Path (Join-Path $webDistFull 'index.html'))) {
    throw "web-dist index.html not found at $webDistFull. Run npx expo export --platform web first."
}

New-Item -ItemType Directory -Force -Path $outFull | Out-Null
New-Item -ItemType Directory -Force -Path $resourcesDir | Out-Null

# 1. Generate desktop/windows/beun-academy.ico from the official BEUN app icon
$iconPng = Join-Path $repoRoot 'assets\brand\app-icon.png'
$iconOut = Join-Path $desktopDir 'beun-academy.ico'
Add-Type -AssemblyName System.Drawing
$srcBmp = [System.Drawing.Bitmap]::FromFile($iconPng)
try {
    $sizes = @(16, 32, 48, 256)
    $pngBlobs = @()
    foreach ($sz in $sizes) {
        $resized = New-Object System.Drawing.Bitmap $sz, $sz
        $g = [System.Drawing.Graphics]::FromImage($resized)
        try {
            $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
            $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $g.DrawImage($srcBmp, 0, 0, $sz, $sz)
        } finally {
            $g.Dispose()
        }
        $ms = New-Object System.IO.MemoryStream
        $resized.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $pngBlobs += ,($sz, $ms.ToArray())
        $ms.Dispose()
        $resized.Dispose()
    }

    $fs = [System.IO.File]::Create($iconOut)
    $bw = New-Object System.IO.BinaryWriter $fs
    try {
        $bw.Write([uint16]0)
        $bw.Write([uint16]1)
        $bw.Write([uint16]$pngBlobs.Count)
        $offset = 6 + (16 * $pngBlobs.Count)
        foreach ($entry in $pngBlobs) {
            $sz = [int]$entry[0]
            $bytes = [byte[]]$entry[1]
            $dim = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
            $bw.Write($dim)
            $bw.Write($dim)
            $bw.Write([byte]0)
            $bw.Write([byte]0)
            $bw.Write([uint16]1)
            $bw.Write([uint16]32)
            $bw.Write([uint32]$bytes.Length)
            $bw.Write([uint32]$offset)
            $offset += $bytes.Length
        }
        foreach ($entry in $pngBlobs) {
            $bw.Write([byte[]]$entry[1])
        }
    } finally {
        $bw.Dispose()
        $fs.Dispose()
    }
} finally {
    $srcBmp.Dispose()
}
Write-Host "ICON_OK=$iconOut"

# 2. Pack web-dist.zip for embedding inside the native desktop shell
$embeddedZip = Join-Path $resourcesDir 'web-dist.zip'
if (Test-Path $embeddedZip) { Remove-Item $embeddedZip -Force }
Compress-Archive -Path (Join-Path $webDistFull '*') -DestinationPath $embeddedZip -Force
Write-Host "EMBEDDED_ZIP_OK=$((Get-Item $embeddedZip).Length) bytes"

# 3. Publish Portable Single-File Windows x64 EXE
$portableStage = Join-Path $desktopDir 'bin\publish-win-x64'
if (Test-Path $portableStage) { Remove-Item $portableStage -Recurse -Force }
& dotnet publish (Join-Path $desktopDir 'BeunAcademy.Desktop.csproj') `
    -c Release -r win-x64 --self-contained true `
    -p:PublishSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true `
    -p:EnableCompressionInSingleFile=true `
    -o $portableStage
if ($LASTEXITCODE -ne 0) { throw "Portable dotnet publish failed ($LASTEXITCODE)" }

$portableExeOut = Join-Path $outFull "BEUN-Academy-v$Version-windows-x64-portable.exe"
Copy-Item (Join-Path $portableStage 'BEUN-Academy.exe') $portableExeOut -Force
Write-Host "PORTABLE_EXE_OK=$portableExeOut ($((Get-Item $portableExeOut).Length) bytes)"

# 4. Publish User-Scope Setup Installer EXE
$payloadPath = Join-Path $installerDir 'payload.exe'
Copy-Item $portableExeOut $payloadPath -Force
$installerStage = Join-Path $installerDir 'bin\publish-win-x64'
if (Test-Path $installerStage) { Remove-Item $installerStage -Recurse -Force }
& dotnet publish (Join-Path $installerDir 'BeunAcademy.Installer.csproj') `
    -c Release -r win-x64 --self-contained false `
    -p:PublishSingleFile=true `
    -o $installerStage
if ($LASTEXITCODE -ne 0) { throw "Installer dotnet publish failed ($LASTEXITCODE)" }

$setupExeOut = Join-Path $outFull "BEUN-Academy-v$Version-windows-x64-setup.exe"
Copy-Item (Join-Path $installerStage 'BEUN-Academy-Setup.exe') $setupExeOut -Force
Write-Host "SETUP_EXE_OK=$setupExeOut ($((Get-Item $setupExeOut).Length) bytes)"
