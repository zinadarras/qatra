@echo off
title Qatra - firmware du BOITIER
cd /d "%~dp0firmware"
findstr /c:"A-REMPLIR" include\secrets.h >nul && (echo Remplissez d abord WIFI_PASSWORD dans firmware\include\secrets.h & pause & exit /b 1)
python -m platformio run -t upload
if errorlevel 1 (echo ECHEC : lisez le message ci-dessus & pause & exit /b 1)
python -m platformio device monitor
pause
