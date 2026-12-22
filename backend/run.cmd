@echo off
setlocal
chcp 65001 >nul
if "%~1"=="" (
  call "%~f0" start
  exit /b
)
where py >nul 2>&1
if errorlevel 1 (
  python "%~dp0run.py" %*
) else (
  py -3 "%~dp0run.py" %*
)
exit /b %errorlevel%
