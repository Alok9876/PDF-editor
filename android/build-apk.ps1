$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppMain = Join-Path $Root "app\src\main"
$BuildDir = Join-Path $Root "build"
$ResCompiled = Join-Path $BuildDir "res-compiled"
$GenDir = Join-Path $BuildDir "gen"
$ClassesDir = Join-Path $BuildDir "classes"
$DexDir = Join-Path $BuildDir "dex"
$OutApkDir = Join-Path $Root "out"

$SdkRoot = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }
$AndroidJar = Join-Path $SdkRoot "platforms\android-37.0\android.jar"
$BuildTools = Join-Path $SdkRoot "build-tools\36.0.0"
$Aapt2 = Join-Path $BuildTools "aapt2.exe"
$D8 = Join-Path $BuildTools "d8.bat"
$ZipAlign = Join-Path $BuildTools "zipalign.exe"
$ApkSigner = Join-Path $BuildTools "apksigner.bat"

$JbrHome = "C:\Program Files\Android\Android Studio\jbr"
$JbrBin = Join-Path $JbrHome "bin"
$env:JAVA_HOME = $JbrHome
$env:PATH = "$JbrBin;$env:PATH"
$Javac = Join-Path $JbrBin "javac.exe"
$Keytool = Join-Path $JbrBin "keytool.exe"
$JarExe = Join-Path $JbrBin "jar.exe"

if (Test-Path $BuildDir) { Remove-Item -Recurse -Force $BuildDir }
New-Item -ItemType Directory -Force -Path $ResCompiled, $GenDir, $ClassesDir, $DexDir, $OutApkDir | Out-Null

Write-Host "[1/6] Compiling resources with aapt2..."
& $Aapt2 compile --dir (Join-Path $AppMain "res") -o (Join-Path $BuildDir "resources.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "[2/6] Linking resources and manifest..."
$BaseApk = Join-Path $BuildDir "base.apk"
& $Aapt2 link `
    -o $BaseApk `
    -I $AndroidJar `
    --manifest (Join-Path $AppMain "AndroidManifest.xml") `
    --java $GenDir `
    --auto-add-overlay `
    (Join-Path $BuildDir "resources.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "[3/6] Compiling Java sources..."
$JavaFiles = @(
    Get-ChildItem -Path (Join-Path $AppMain "java") -Recurse -Filter "*.java" | ForEach-Object { $_.FullName }
    Get-ChildItem -Path $GenDir -Recurse -Filter "*.java" | ForEach-Object { $_.FullName }
)
$CoreLambdaStubs = Join-Path $BuildTools "core-lambda-stubs.jar"
& $Javac -source 8 -target 8 -bootclasspath "$AndroidJar;$CoreLambdaStubs" -d $ClassesDir $JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "[4/6] Converting bytecode to DEX with d8..."
$ClassFiles = Get-ChildItem -Path $ClassesDir -Recurse -Filter "*.class" | ForEach-Object { $_.FullName }
& $D8 --lib $AndroidJar --min-api 24 --output $DexDir $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "[5/6] Packaging assets and classes.dex into APK with forward-slash paths and aligning..."
$UnalignedApk = Join-Path $BuildDir "unaligned.apk"
Copy-Item $BaseApk $UnalignedApk -Force
$AssetsDir = Join-Path $AppMain "assets"
python -c @"
import os, zipfile
apk_path = r'$UnalignedApk'
assets_dir = r'$AssetsDir'
dex_path = r'$DexDir\classes.dex'
with zipfile.ZipFile(apk_path, 'a', compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, 'classes.dex')
    for root, _, files in os.walk(assets_dir):
        for fn in files:
            full = os.path.join(root, fn)
            rel = os.path.relpath(full, assets_dir).replace('\\', '/')
            zf.write(full, 'assets/' + rel)
"@
if ($LASTEXITCODE -ne 0) { throw "APK packaging failed" }

$AlignedApk = Join-Path $BuildDir "aligned.apk"
& $ZipAlign -f -p 4 $UnalignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

Write-Host "[6/6] Signing APK with debug keystore..."
$Keystore = Join-Path $Root "debug.keystore"
if (-not (Test-Path $Keystore)) {
    & $Keytool -genkey -v `
        -keystore $Keystore `
        -storepass android `
        -alias androiddebugkey `
        -keypass android `
        -keyalg RSA `
        -keysize 2048 `
        -validity 10000 `
        -dname "CN=Android Debug,O=Android,C=US"
    if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

$FinalApk = Join-Path $OutApkDir "PDFCraft-debug.apk"
& $ApkSigner sign `
    --ks $Keystore `
    --ks-pass pass:android `
    --ks-key-alias androiddebugkey `
    --key-pass pass:android `
    --out $FinalApk `
    $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

& $ApkSigner verify --print-certs $FinalApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

Write-Host "APK built successfully: $FinalApk"
Get-Item $FinalApk | Select-Object FullName, Length
