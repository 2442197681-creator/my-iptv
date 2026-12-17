@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PYCMD=python"
where py >nul 2>nul && set "PYCMD=py"
echo Starting IPTV Channel Manager...
%PYCMD% server.py %*
echo.
echo Server stopped.
pause