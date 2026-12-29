@echo off
rem Launch CellCat startup wizard (PowerShell 7 preferred, Windows PowerShell 5.1 fallback).
set "PS7=%USERPROFILE%\.local\bin\pwsh7\pwsh.exe"
where pwsh >nul 2>nul
if %errorlevel%==0 (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-cellcat.ps1"
  goto :done
)
if exist "%PS7%" (
  "%PS7%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-cellcat.ps1"
  goto :done
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-cellcat.ps1"
:done
echo.
pause
