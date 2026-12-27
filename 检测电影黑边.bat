@echo off
rem Detect baked-in black bars for movie sources and update movie\videos.js.
rem Keep this file ASCII-only: cmd mangles non-ASCII inside UTF-8 .bat files.
chcp 65001 >nul
cd /d "%~dp0"
setlocal

where node >nul 2>nul
if errorlevel 1 goto no_node

if not "%~1"=="" goto run_args

echo.
echo ==== Movie crop detect ====
echo.
node tools\detect-movie-crop.js --help
echo.
set "TARGET="
set /p "TARGET=Type movie name(s) or --all (empty = --all): "
if not defined TARGET set "TARGET=--all"
echo.
node tools\detect-movie-crop.js %TARGET%
set "RESULT=%ERRORLEVEL%"
goto result

:run_args
node tools\detect-movie-crop.js %*
set "RESULT=%ERRORLEVEL%"
goto result

:result
echo.
if not "%RESULT%"=="0" (
  echo [X] Failed - see the messages above.
) else (
  echo [OK] Done. Check movie\videos.js for crop.
)
echo.
echo Press any key to close this window . . .
pause >nul
exit /b %RESULT%

:no_node
echo.
echo [X] Node.js not found. Install it from https://nodejs.org/ then reopen this window.
echo.
pause >nul
exit /b 1
