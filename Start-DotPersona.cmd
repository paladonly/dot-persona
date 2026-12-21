@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Dot Persona
if not defined LOCALAPPDATA goto failed
set "DOT_PERSONA_EDITION=1c"
if exist "%~dp0edition.txt" set /p "DOT_PERSONA_EDITION="<"%~dp0edition.txt"
set "DP_BOOK="
set "DP_NO_BOOK="
if not "%~3"=="" goto usage
if /i "%~1"=="test" goto playtest
if not "%~2"=="" goto usage
if "%~1"=="" goto launch
if /i "%~1"=="check" goto launch
if /i "%~1"=="--no-book" goto nobook
if /i "%~x1"==".rar" goto book
if /i "%~x1"==".pdf" goto book
if /i "%~x1"==".zip" goto book
goto usage
:playtest
if "%~2"=="" goto launch
if /i not "%~2"=="--no-book" goto usage
:nobook
set "DP_NO_BOOK=1"
goto launch
:usage
echo Use: Start-DotPersona.cmd "D:\Books\1C.rar"
echo Use: Start-DotPersona.cmd --no-book
echo Use: Start-DotPersona.cmd check
echo Use: Start-DotPersona.cmd test [--no-book]
echo Or run without arguments and select a book in the app.
exit /b 2
:book
set "DP_BOOK=%~f1"
if not "%DP_BOOK:~1,2%"==":\" goto usage
if exist "%DP_BOOK%" goto launch
echo The file was not found. Check the path or select the book in the app.
exit /b 2
:launch
set "DP_ROOT=%LOCALAPPDATA%\DotPersona\versions\0.14.0-windows"
set "DP_APP=%DP_ROOT%\Dot Persona"
if exist "%DP_APP%\Dot Persona.exe" goto ready
echo First launch: downloading Dot Persona for Windows x64 from GitHub (169 MB).
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$env:PSModulePath = $PSHOME + '\Modules'; Import-Module Microsoft.PowerShell.Utility;" ^
  "$url = 'https://github.com/paladonly/dot-persona/releases/download/v0.14.0-windows/Dot-Persona-0.14.0-win-x64.zip';" ^
  "$sha = '52b3a06b58a647134096c98dfe2a648db7d7d726a5d50a8fbd9f5ba6f37a32f1';" ^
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
if errorlevel 1 if not exist "%DP_APP%\Dot Persona.exe" goto failed
:ready
if not exist "%DP_APP%\resources\app\runtime\python\python.exe" goto failed
if /i "%~1"=="check" goto check
if /i "%~1"=="test" start "" "%DP_APP%\LIVE_TEST.html"
if defined DP_NO_BOOK goto skipbook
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
"runtime\python\python.exe" -I -B -c "import asyncio,os,sys;sys.path.insert(0,os.getcwd());from persona.voice import codex_client as c;from persona.edition import EDITION;print('Default:',EDITION.provider,'- Bank:',EDITION.bank or 'none');s=asyncio.run(c.inspect_login());print('Codex CLI',s.get('version',''),'-',s['state']);sys.exit(0 if s['state']=='ready' else 2)"
set "DP_RESULT=%ERRORLEVEL%"
popd
if not "%DP_RESULT%"=="0" echo Check 'codex login status' and sign in with ChatGPT using 'codex login'.
exit /b %DP_RESULT%

:failed
echo Dot Persona could not start. You can also download the full ZIP:
echo https://github.com/paladonly/dot-persona/releases/tag/v0.14.0-windows
pause
exit /b 1
