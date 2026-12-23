param(
  [string]$ServerUrl = ""
)

$ErrorActionPreference = 'Stop'
$project = $PSScriptRoot
$root = Split-Path -Parent (Split-Path -Parent $project)
$sdk = Join-Path $root 'tools\android-sdk'
$jdk = Join-Path $root 'tools\jdk'
$buildTools = Join-Path $sdk 'build-tools\35.0.0'
$androidJar = Join-Path $sdk 'platforms\android-35\android.jar'
$dist = Join-Path $root 'dist'
$build = Join-Path $project 'build'
$obj = Join-Path $build 'obj'
$dex = Join-Path $build 'dex'
$keystore = Join-Path $project 'lyra.keystore'

if (-not (Test-Path $androidJar)) { throw "Android SDK missing at $sdk. Install platforms;android-35 first." }
if (-not (Test-Path (Join-Path $jdk 'bin\javac.exe'))) { throw "JDK missing at $jdk" }

if (-not $ServerUrl) {
  $publicUrlFile = Join-Path $root 'data\public-url.txt'
  if (Test-Path $publicUrlFile) { $ServerUrl = (Get-Content $publicUrlFile -Raw).Trim() }
}
if (-not $ServerUrl) { $ServerUrl = 'https://bde059385950dcff-102-210-28-1.serveousercontent.com' }

$env:JAVA_HOME = $jdk
$env:PATH = (Join-Path $jdk 'bin') + ';' + $env:PATH

Remove-Item $build -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $obj, $dex, (Join-Path $project 'assets') | Out-Null
Set-Content -Path (Join-Path $project 'assets\default-server.txt') -Value $ServerUrl -NoNewline -Encoding ASCII

# ------------------------------------------------------------------- icons --
$iconSource = Join-Path $root 'clients\windows\build\lyra.png'
if (-not (Test-Path $iconSource)) { throw "Icon source missing: $iconSource (build the Windows client first)." }
Add-Type -AssemblyName System.Drawing
$icon = [System.Drawing.Image]::FromFile($iconSource)
$sizes = @{ 'mdpi' = 48; 'hdpi' = 72; 'xhdpi' = 96; 'xxhdpi' = 144; 'xxxhdpi' = 192 }
foreach ($density in $sizes.Keys) {
  $size = $sizes[$density]
  $dir = Join-Path $project "res\mipmap-$density"
  New-Item -ItemType Directory -Force $dir | Out-Null
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.DrawImage($icon, 0, 0, $size, $size)
  $bmp.Save((Join-Path $dir 'ic_launcher.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}
$icon.Dispose()

# ----------------------------------------------------------------- compile --
Write-Host "Compiling Java"
$javaFiles = (Get-ChildItem (Join-Path $project 'src') -Recurse -Filter *.java).FullName
& (Join-Path $jdk 'bin\javac.exe') -source 8 -target 8 -encoding UTF-8 -classpath $androidJar -d $obj $javaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

$classFiles = (Get-ChildItem $obj -Recurse -Filter *.class).FullName
& (Join-Path $buildTools 'd8.bat') --lib $androidJar --min-api 26 --output $dex $classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "Linking resources"
$compiled = Join-Path $build 'resources.zip'
& (Join-Path $buildTools 'aapt2.exe') compile --dir (Join-Path $project 'res') -o $compiled
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

$baseApk = Join-Path $build 'base.apk'
& (Join-Path $buildTools 'aapt2.exe') link -o $baseApk `
  -I $androidJar `
  --manifest (Join-Path $project 'AndroidManifest.xml') `
  -A (Join-Path $project 'assets') `
  --min-sdk-version 26 `
  --target-sdk-version 34 `
  --auto-add-overlay `
  $compiled
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "Adding classes.dex"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($baseApk, 'Update')
[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
  $zip, (Join-Path $dex 'classes.dex'), 'classes.dex',
  [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
$zip.Dispose()

$aligned = Join-Path $build 'aligned.apk'
& (Join-Path $buildTools 'zipalign.exe') -f -p 4 $baseApk $aligned
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

if (-not (Test-Path $keystore)) {
  Write-Host "Creating signing key"
  & (Join-Path $jdk 'bin\keytool.exe') -genkeypair -v `
    -keystore $keystore -alias lyra -keyalg RSA -keysize 2048 -validity 10000 `
    -storepass lyraclient -keypass lyraclient `
    -dname "CN=Lyra Client, OU=Lyra, O=Lyra, L=Internet, ST=Web, C=US" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

New-Item -ItemType Directory -Force $dist | Out-Null
$outApk = Join-Path $dist 'Lyra.apk'
if (Test-Path $outApk) { Remove-Item $outApk -Force }
Write-Host "Signing APK"
& (Join-Path $buildTools 'apksigner.bat') sign `
  --ks $keystore --ks-key-alias lyra `
  --ks-pass pass:lyraclient --key-pass pass:lyraclient `
  --out $outApk $aligned
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

& (Join-Path $buildTools 'apksigner.bat') verify --verbose --print-certs $outApk | Select-Object -First 12

$info = Get-Item $outApk
$hash = (Get-FileHash $outApk -Algorithm SHA256).Hash
Write-Host ("Built {0} ({1:N1} MB)" -f $info.FullName, ($info.Length / 1MB))
Write-Host "SHA-256 $hash"
