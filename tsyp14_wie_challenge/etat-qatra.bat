@echo off
cd /d "%~dp0"
> lancer.txt (
docker compose ps -a 2>&1
echo --- backend ---
docker compose logs --tail 60 backend 2>&1
echo --- nodered ---
docker compose logs --tail 15 nodered 2>&1
)
