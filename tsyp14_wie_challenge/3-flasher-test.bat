@echo off
title Qatra - firmware de TEST
cd /d "%~dp0firmware-test"
findstr /c:"A-REMPLIR" ..\firmware\include\secrets.h >nul && (echo Remplissez d abord WIFI_PASSWORD dans firmware\include\secrets.h & pause & exit /b 1)
echo Compilation et televersement (la premiere fois : 5 a 10 min de telechargement)...
python -m platformio run -t upload
if errorlevel 1 (echo ECHEC : carte branchee ? bouton BOOT maintenu pendant "Connecting..." ? & pause & exit /b 1)
echo.
echo Moniteur serie : tapez h puis Entree pour l aide, Ctrl+C pour quitter.
python -m platformio device monitor
pause
