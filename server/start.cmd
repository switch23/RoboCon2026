@echo off
rem Double-click to start the server. Runs start.ps1 regardless of execution policy.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 pause
