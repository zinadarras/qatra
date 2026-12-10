@echo off
cd /d "%~dp0"
title Qatra - simulation
echo Simulation d une distillation (boitier ktr-001)...
docker compose --profile sim run --rm simulator --host mqtt --produit zhar --fleurs 12 --vitesse 300 --duree-min 120
pause
