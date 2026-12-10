@echo off
title Installation de PlatformIO
where python >nul 2>&1
if errorlevel 1 (
  echo Python introuvable. Installez Python 3 depuis https://www.python.org/downloads/ en cochant "Add python.exe to PATH", puis relancez ce fichier.
  pause
  exit /b 1
)
python -m pip install --upgrade platformio
python -m platformio --version
echo.
echo PlatformIO est installe.
pause
