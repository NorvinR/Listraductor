@echo off
rem Listraductor launcher for Windows:
rem checks requirements, keeps dependencies up to date, builds the database if needed,
rem builds the app and starts the local server.
rem
rem   run.cmd                 full setup + production server (http://localhost:4321)
rem   run.cmd --sample        quick sample database (~120 MB download, ~1,500 entries)
rem   run.cmd --dev           development server with hot reload
rem   run.cmd --no-start      prepare everything but do not start the server
rem   run.cmd --rebuild-db    rebuild data\dict.db even if it already exists
rem   run.cmd --help          show this help

setlocal EnableExtensions
cd /d "%~dp0"

set "SAMPLE=0"
set "DEV=0"
set "NO_START=0"
set "REBUILD_DB=0"

:parse
if "%~1"=="" goto :parsed
if /I "%~1"=="--sample" (set "SAMPLE=1" & shift & goto :parse)
if /I "%~1"=="--dev" (set "DEV=1" & shift & goto :parse)
if /I "%~1"=="--no-start" (set "NO_START=1" & shift & goto :parse)
if /I "%~1"=="--rebuild-db" (set "REBUILD_DB=1" & shift & goto :parse)
if /I "%~1"=="--help" goto :usage
if /I "%~1"=="-h" goto :usage
echo Unknown option: %~1
echo.
goto :usage_error

:parsed
rem ---------------------------------------------------------------------------
rem 1. Requirements
rem ---------------------------------------------------------------------------
call :say Checking Node.js...
where node >nul 2>nul
if errorlevel 1 (
  set "ERR=Node.js was not found. Install Node.js 24 or newer from https://nodejs.org/ and run this script again."
  goto :fail
)
set "NODE_RAW="
for /f "tokens=*" %%v in ('node -v 2^>nul') do set "NODE_RAW=%%v"
if not defined NODE_RAW (
  set "ERR=Could not detect the Node.js version. Install Node.js 24 or newer from https://nodejs.org/."
  goto :fail
)
set "NODE_VER=%NODE_RAW:v=%"
set "NODE_MAJOR="
for /f "tokens=1 delims=." %%a in ("%NODE_VER%") do set "NODE_MAJOR=%%a"
echo %NODE_MAJOR%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 (
  set "ERR=Could not detect the Node.js version (got %NODE_RAW%). Install Node.js 24 or newer from https://nodejs.org/."
  goto :fail
)
if %NODE_MAJOR% LSS 24 (
  set "ERR=Node.js 24 or newer is required (found %NODE_RAW%). Install it from https://nodejs.org/ and run this script again."
  goto :fail
)
echo Node.js %NODE_RAW% OK
where npm >nul 2>nul
if errorlevel 1 (
  set "ERR=npm was not found. It normally ships with Node.js; reinstall Node.js 24 from https://nodejs.org/."
  goto :fail
)

rem ---------------------------------------------------------------------------
rem 2. Dependencies
rem ---------------------------------------------------------------------------
call :say Installing/updating dependencies ^(npm install^)...
call npm install --no-fund --no-audit
if errorlevel 1 (
  set "ERR=npm install failed. Check your internet connection and try again."
  goto :fail
)

rem ---------------------------------------------------------------------------
rem 3. Database
rem ---------------------------------------------------------------------------
set "DB=data\dict.db"

if "%REBUILD_DB%"=="1" (
  call :say Removing existing database ^(--rebuild-db^)...
  if exist "%DB%" del /q "%DB%"
  if exist "%DB%-wal" del /q "%DB%-wal"
  if exist "%DB%-shm" del /q "%DB%-shm"
  if exist "%DB%-journal" del /q "%DB%-journal"
)

if exist "%DB%" (
  echo Database already present: %DB% ^(skipping download/build^). Use --rebuild-db to rebuild it.
  goto :db_ready
)

if not exist "data\raw" mkdir "data\raw"
if "%SAMPLE%"=="1" goto :build_sample

if not exist "data\raw\kaikki-en.jsonl" if not exist "data\raw\raw-wiktextract-data.jsonl.gz" (
  call :say Downloading dictionary source ^(~3.4 GB^). This only happens once; the download is resumable.
  call node scripts\download.ts
  if errorlevel 1 (
    set "ERR=Download failed. Run this script again to resume."
    goto :fail
  )
)
call :say Building dictionary database ^(~4 min, ~815 MB^)...
call node scripts\build-db.ts
if errorlevel 1 (
  set "ERR=Database build failed."
  goto :fail
)
goto :db_ready

:build_sample
call :say Sample mode: preparing a small dataset ^(~120 MB^)...
if not exist "data\raw\sample.jsonl" (
  call node scripts\download.ts --limit-bytes 120000000 --out data\raw\sample.jsonl
  if errorlevel 1 (
    set "ERR=Sample download failed. Run the script again to resume."
    goto :fail
  )
)
call :say Building sample database...
call node scripts\build-db.ts --input data\raw\sample.jsonl --output "%DB%" --sample 1500
if errorlevel 1 (
  set "ERR=Sample database build failed."
  goto :fail
)

:db_ready
if not defined HOST set "HOST=127.0.0.1"
if not defined PORT set "PORT=4321"

if "%DEV%"=="1" goto :run_dev

rem ---------------------------------------------------------------------------
rem 4. Build and run
rem ---------------------------------------------------------------------------
call :say Building the web app ^(Astro + Tailwind^)...
call npm run build
if errorlevel 1 (
  set "ERR=Build failed."
  goto :fail
)

if "%NO_START%"=="1" (
  call :say All set: dependencies, database and build are up to date ^(--no-start^).
  exit /b 0
)

call :say Starting Listraductor...
echo Open http://localhost:%PORT%  ^(Ctrl+C to stop^)
call npm start
if errorlevel 1 (
  set "ERR=The server stopped with an error. Is port %PORT% already in use? Set PORT to another value and try again."
  goto :fail
)
exit /b 0

:run_dev
call :say Starting development server ^(Astro, hot reload^)...
echo Open http://localhost:%PORT%  ^(Ctrl+C to stop^)
call npm run dev
if errorlevel 1 (
  set "ERR=The development server stopped with an error. Is port %PORT% already in use? Set PORT to another value and try again."
  goto :fail
)
exit /b 0

rem ---------------------------------------------------------------------------
rem Helpers
rem ---------------------------------------------------------------------------
:say
echo.
echo [listraductor] %*
exit /b 0

:fail
echo.
echo ERROR: %ERR%
echo.
pause
exit /b 1

:usage
echo Usage: run.cmd [options]
echo.
echo   ^(no options^)     Install dependencies, build data\dict.db if missing, build the app and start it.
echo   --sample         Use a small sample dataset ^(~120 MB download, ~1,500 entries^) instead of the full ~3.4 GB source.
echo   --dev            Start the Astro development server ^(hot reload^) instead of the production build.
echo   --no-start       Prepare dependencies, database and build, but do not start the server.
echo   --rebuild-db     Delete and rebuild data\dict.db even if it already exists.
echo   --help           Show this help.
echo.
echo Environment variables:
echo   PORT             Port to listen on ^(default: 4321^)
echo   HOST             Address to bind ^(default: 127.0.0.1^)
echo   LISTRADUCTOR_DB  Path to an alternative database file ^(default: data\dict.db^)
echo.
echo Requirements: Node.js 24 or newer ^(with npm^), ~5 GB free disk for the full build, internet on first run.
exit /b 0

:usage_error
echo Usage: run.cmd [--sample] [--dev] [--no-start] [--rebuild-db] [--help]
exit /b 2
