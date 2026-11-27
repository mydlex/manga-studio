@echo off
cd /d "%~dp0"
echo Starting Manga Studio...
if not exist "dist\index.html" (
  echo Building production bundle first...
  call npm run build
)
start "Manga Studio Server" /min cmd /c "node server/index.mjs"
timeout /t 2 /nobreak >nul

where msedge >nul 2>nul
if %errorlevel%==0 (
  start "" msedge --app=http://localhost:3001
  goto :eof
)
where chrome >nul 2>nul
if %errorlevel%==0 (
  start "" chrome --app=http://localhost:3001
  goto :eof
)
start "" http://localhost:3001
