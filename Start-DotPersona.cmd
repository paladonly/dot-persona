@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Dot Persona - Codex CLI
if not defined LOCALAPPDATA goto failed
set "DP_BOOK="
if "%~1"=="" goto launch
if /i "%~1"=="check" goto launch
if /i "%~1"=="test" goto launch
if not "%~2"=="" goto usage
if /i "%~1"=="--no-book" goto launch
if /i "%~x1"==".rar" goto book
if /i "%~x1"==".pdf" goto book
if /i "%~x1"==".zip" goto book
:usage
echo Use: Start-DotPersona.cmd "D:\Books\1C.rar"
echo Use: Start-DotPersona.cmd --no-book
echo Or run without arguments and select a book in the app.
exit /b 2
:book
set "DP_BOOK=%~f1"
if not "%DP_BOOK:~1,2%"==":\" goto usage
if exist "%DP_BOOK%" goto launch
echo The file was not found. Check the path or select the book in the app.
exit /b 2
:launch
set "DP_ROOT=%LOCALAPPDATA%\DotPersona\versions\0.13.1-windows"
set "DP_APP=%DP_ROOT%\Dot Persona"
if exist "%DP_APP%\Dot Persona.exe" goto ready
echo First launch: downloading Dot Persona for Windows x64 from GitHub (166 MB).
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$env:PSModulePath = $PSHOME + '\Modules'; Import-Module Microsoft.PowerShell.Utility;" ^
  "$url = 'https://github.com/paladonly/dot-persona/releases/download/v0.13.1-windows/Dot-Persona-0.13.1-win-x64.zip';" ^
  "$sha = '8aa16c946db60dff458f35903cd49fe390a0d24fac9ec106517780ab109e12f8';" ^
  "$parent = [IO.Directory]::CreateDirectory((Split-Path -Parent $env:DP_ROOT)).FullName;" ^
  "$stage = Join-Path $parent ([guid]::NewGuid().ToString('N'));" ^
  "$zip = [IO.Path]::GetTempFileName();" ^
  "try {" ^
  "  $curl = Join-Path $env:SystemRoot 'System32\curl.exe';" ^
  "  & $curl -q -fL --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 20 --max-time 900 --progress-bar -o $zip $url;" ^
  "  if ($LASTEXITCODE -ne 0) { throw 'Download failed.' }" ^
  "  if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $sha) { throw 'SHA-256 mismatch. Stopped.' }" ^
  "  Write-Host 'SHA-256 OK. Unpacking...';" ^
  "  Add-Type -AssemblyName System.IO.Compression.FileSystem;" ^
  "  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage);" ^
  "  if (![IO.File]::Exists((Join-Path $stage 'Dot Persona\Dot Persona.exe'))) { throw 'Incomplete archive.' }" ^
  "  if ([IO.Directory]::GetParent($stage).FullName -ne $parent -or [IO.Directory]::GetParent($env:DP_ROOT).FullName -ne $parent) { throw 'Invalid location.' }" ^
  "  [IO.Directory]::Move($stage, $env:DP_ROOT);" ^
  "} finally { Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue }"
if errorlevel 1 goto failed
:ready
if not exist "%DP_APP%\resources\app\runtime\python\python.exe" goto failed
if /i "%~1"=="check" goto check
if /i "%~1"=="test" start "" "%DP_APP%\LIVE_TEST.html"
if /i "%~1"=="--no-book" goto skipbook
if defined DP_BOOK goto withbook
start "" /D "%DP_APP%" "%DP_APP%\Dot Persona.exe"
if errorlevel 1 goto failed
exit /b 0

:withbook
start "" /D "%DP_APP%" "%DP_APP%\Dot Persona.exe" --book "%DP_BOOK%"
if errorlevel 1 goto failed
exit /b 0

:skipbook
start "" /D "%DP_APP%" "%DP_APP%\Dot Persona.exe" --no-book
if errorlevel 1 goto failed
exit /b 0

:check
pushd "%DP_APP%\resources\app" || exit /b 1
"runtime\python\python.exe" -I -B -c "import asyncio,os,sys;sys.path.insert(0,os.getcwd());import codex_client as c;s=asyncio.run(c.inspect_login());print('Codex CLI',s.get('version',''),'-',s['state']);sys.exit(0 if s['state']=='ready' else 2)"
set "DP_RESULT=%ERRORLEVEL%"
popd
if not "%DP_RESULT%"=="0" echo Check 'codex login status' and sign in with ChatGPT using 'codex login'.
exit /b %DP_RESULT%

:failed
echo Dot Persona could not start. You can also download the full ZIP:
echo https://github.com/paladonly/dot-persona/releases/tag/v0.13.1-windows
pause
exit /b 1
