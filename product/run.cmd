@echo off
setlocal
chcp 65001 >nul
node "%~dp0run.mjs" %*
exit /b %errorlevel%
