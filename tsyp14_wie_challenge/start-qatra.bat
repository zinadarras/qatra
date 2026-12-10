@echo off
chcp 65001 >nul
title Qatra - lancement
cd /d "%~dp0"
echo === Qatra : lancement de l'application ===

rem 1. Docker Desktop
docker info >nul 2>&1
if errorlevel 1 (
  echo Demarrage de Docker Desktop...
  start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
)
:attente
docker info >nul 2>&1
if errorlevel 1 (
  echo   ... Docker demarre, patientez
  timeout /t 5 /nobreak >nul
  goto attente
)
echo Docker est pret.

rem 2. Fichier .env (cree depuis l'exemple s'il manque)
if not exist .env copy .env.example .env >nul

rem 3. Construction et lancement (la premiere fois : plusieurs minutes)
echo Construction et lancement des services...
docker compose up -d --build
if errorlevel 1 (
  echo.
  echo ECHEC du lancement : lisez les messages ci-dessus.
  pause
  exit /b 1
)

rem 4. Attendre que l'interface reponde
echo Attente de l'interface...
:web
curl -s -o nul http://localhost:5173 || (timeout /t 3 /nobreak >nul & goto web)

docker compose ps
start "" http://localhost:5173/carte/demo-productrice-a
start "" http://localhost:1880/ui
start "" http://localhost:8000/docs
echo.
echo === Qatra tourne ===
echo   Atelier productrice : http://localhost:5173/carte/demo-productrice-a
echo   Node-RED            : http://localhost:1880/ui
echo   API                 : http://localhost:8000/docs
echo   Simuler une distillation : docker compose --profile sim run --rm simulator
echo   Arreter : docker compose down
pause
