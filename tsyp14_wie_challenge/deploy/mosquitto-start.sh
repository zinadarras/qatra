#!/bin/sh
# Crée le fichier de mots de passe du broker, puis lance Mosquitto.
set -e
: "${MQTT_USER:?MQTT_USER manquant dans deploy/.env}"
: "${MQTT_PASSWORD:?MQTT_PASSWORD manquant dans deploy/.env}"
mkdir -p /mosquitto/data
mosquitto_passwd -b -c /mosquitto/data/passwd "$MQTT_USER" "$MQTT_PASSWORD"
chown mosquitto:mosquitto /mosquitto/data/passwd 2>/dev/null || true
chmod 0700 /mosquitto/data/passwd
exec mosquitto -c /mosquitto/config/mosquitto.conf
