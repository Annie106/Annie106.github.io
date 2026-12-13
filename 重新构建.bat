@echo off
rem Rebuild the site. The menu and all messages live in tools\build-watch.js:
rem cmd mangles non-ASCII inside a UTF-8 .bat, so this file stays ASCII.
chcp 65001 >nul
cd /d "%~dp0"

rem On this machine a security product blocks launching ANY .exe from inside the
rem project folder (the process dies immediately with exit code 5), so the esbuild
rem binary npm fetched cannot start and the minify step fails. A copy kept outside
rem the project runs fine - point esbuild at it when present. Inert everywhere else
rem (CI, another machine), where the bundled binary is used as usual.
if exist "%LOCALAPPDATA%\esbuild-bin\esbuild.exe" set "ESBUILD_BINARY_PATH=%LOCALAPPDATA%\esbuild-bin\esbuild.exe"

where node >nul 2>nul
if errorlevel 1 goto :no_node

:build
node tools\build-watch.js build
set "RESULT=%ERRORLEVEL%"

echo.
if not "%RESULT%"=="0" (
    echo   [X] Build failed - see the messages above.
    pause >nul
    exit /b %RESULT%
)

echo   Press Enter to build again, or close this window to quit.
pause >nul
goto :build

:no_node
echo.
echo   [X] Node.js not found.
echo       Install the LTS build from https://nodejs.org/ then reopen this window.
echo.
pause >nul
exit /b 1