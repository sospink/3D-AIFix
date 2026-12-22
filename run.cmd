@echo off
setlocal
chcp 65001 >nul
if "%~1"=="" (
  wsl.exe --cd "%~dp0." --exec python3 run.py start
) else (
  wsl.exe --cd "%~dp0." --exec python3 run.py %*
)
exit /b %errorlevel%
