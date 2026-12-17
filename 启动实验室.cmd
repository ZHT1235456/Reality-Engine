@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
 echo Node.js 24 or newer is required.
 pause
 exit /b 1
)
if not exist "node_modules\vite\bin\vite.js" (
 call npm.cmd ci
 if errorlevel 1 (
  pause
  exit /b 1
 )
)
call npm.cmd run dev -- --open
if errorlevel 1 pause
