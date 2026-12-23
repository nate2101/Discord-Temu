param(
  [string]$ServerUrl = ""
)

$ErrorActionPreference = 'Stop'
$project = $PSScriptRoot
$root = Split-Path -Parent (Split-Path -Parent $project)
$nuget = Join-Path $project 'webview2'
$out = Join-Path $root 'dist\Lyra-Windows'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path $csc)) { throw "csc.exe not found at $csc" }
if (-not (Test-Path (Join-Path $nuget 'lib\net462\Microsoft.Web.WebView2.Core.dll'))) {
  throw "WebView2 package missing. Extract the NuGet package into $nuget."
}

if (-not $ServerUrl) {
  $publicUrlFile = Join-Path $root 'data\public-url.txt'
  if (Test-Path $publicUrlFile) { $ServerUrl = (Get-Content $publicUrlFile -Raw).Trim() }
}
if (-not $ServerUrl) { $ServerUrl = 'https://bde059385950dcff-102-210-28-1.serveousercontent.com' }

New-Item -ItemType Directory -Force $out | Out-Null
New-Item -ItemType Directory -Force (Join-Path $project 'build') | Out-Null

# ---------------------------------------------------------------- app icon --
$iconPath = Join-Path $project 'build\lyra.ico'
if (-not (Test-Path $iconPath)) {
  Add-Type -AssemblyName System.Drawing
  $size = 256
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $rect = New-Object System.Drawing.Rectangle 8, 8, 240, 240
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = 58
  $path.AddArc($rect.X, $rect.Y, $r, $r, 180, 90)
  $path.AddArc($rect.Right - $r, $rect.Y, $r, $r, 270, 90)
  $path.AddArc($rect.Right - $r, $rect.Bottom - $r, $r, $r, 0, 90)
  $path.AddArc($rect.X, $rect.Bottom - $r, $r, $r, 90, 90)
  $path.CloseFigure()

  $c1 = [System.Drawing.Color]::FromArgb(255, 139, 108, 255)
  $c2 = [System.Drawing.Color]::FromArgb(255, 72, 214, 255)
  $grad = [System.Drawing.Drawing2D.LinearGradientBrush]::new($rect, $c1, $c2, 42.0)
  $g.FillPath($grad, $path)

  $white = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
  $star = @(
    [System.Drawing.PointF]::new(128, 50),
    [System.Drawing.PointF]::new(150, 106),
    [System.Drawing.PointF]::new(206, 128),
    [System.Drawing.PointF]::new(150, 150),
    [System.Drawing.PointF]::new(128, 206),
    [System.Drawing.PointF]::new(106, 150),
    [System.Drawing.PointF]::new(50, 128),
    [System.Drawing.PointF]::new(106, 106)
  )
  $g.FillPolygon($white, $star)

  $small = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(210, 255, 255, 255))
  $g.FillEllipse($small, 176, 56, 22, 22)
  $g.FillEllipse($small, 60, 178, 14, 14)

  $pngPath = Join-Path $project 'build\lyra.png'
  $bmp.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)

  $png = [System.IO.File]::ReadAllBytes($pngPath)
  $fs = [System.IO.File]::Create($iconPath)
  $bw = New-Object System.IO.BinaryWriter $fs
  $bw.Write([UInt16]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]1)
  $bw.Write([Byte]0)
  $bw.Write([Byte]0)
  $bw.Write([Byte]0)
  $bw.Write([Byte]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]32)
  $bw.Write([UInt32]$png.Length)
  $bw.Write([UInt32]22)
  $bw.Write($png)
  $bw.Flush()
  $bw.Close()
  $g.Dispose()
  $bmp.Dispose()
}

# --------------------------------------------------------------- resources --
$core = Join-Path $nuget 'lib\net462\Microsoft.Web.WebView2.Core.dll'
$winforms = Join-Path $nuget 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $nuget 'runtimes\win-x64\native\WebView2Loader.dll'
$exe = Join-Path $out 'Lyra.exe'

Write-Host "Compiling $exe"
& $csc /nologo /target:winexe /platform:x64 /optimize+ /debug- `
  /win32icon:$iconPath `
  /win32manifest:$(Join-Path $project 'src\app.manifest') `
  /out:$exe `
  /reference:$core `
  /reference:$winforms `
  /reference:System.dll `
  /reference:System.Core.dll `
  /reference:System.Drawing.dll `
  /reference:System.Windows.Forms.dll `
  /reference:System.Net.Http.dll `
  (Join-Path $project 'src\Program.cs')
if ($LASTEXITCODE -ne 0) { throw "csc failed with exit code $LASTEXITCODE" }

Copy-Item $core $out -Force
Copy-Item $winforms $out -Force
Copy-Item $loader $out -Force
Set-Content -Path (Join-Path $out 'default-server.txt') -Value $ServerUrl -NoNewline -Encoding ASCII

$readme = @"
Lyra for Windows
================

1. Double-click Lyra.exe.
2. Keep the server address as-is, or paste your own Lyra server URL.
3. Sign in, or create an account and join with an invite code.

Shortcuts
  Ctrl+Shift+U   change server
  F5             reload
  F11            fullscreen
  Ctrl +/-/0     zoom

Requires the Microsoft Edge WebView2 Runtime (installed on current Windows).
The default server is stored in default-server.txt next to the exe.
"@
Set-Content -Path (Join-Path $out 'README.txt') -Value $readme -Encoding UTF8

$zip = Join-Path $root 'dist\Lyra-Windows-x64.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $out '*') -DestinationPath $zip -CompressionLevel Optimal
Write-Host "Built $exe"
Write-Host "Packaged $zip"
