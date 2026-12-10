#pragma once
// Copier ce fichier en secrets.h et le remplir (secrets.h n'est pas versionné).
// Laisser WIFI_SSID vide ("") pour un boîtier sans Wi-Fi : il garde tout et se synchronise en Bluetooth.
#define WIFI_SSID      "mon-wifi"
#define WIFI_PASSWORD  "mot-de-passe"
#define MQTT_HOST      "192.168.1.10"   // IP du PC qui fait tourner docker compose
#define MQTT_PORT      1883
// Broker de production (mot de passe obligatoire) : décommenter les deux lignes.
// #define MQTT_USER      "qatra"
// #define MQTT_PASSWORD  "mot-de-passe-mqtt"
#define BOITIER_ID     "ktr-001"        // doit être associé à une productrice (python -m app.admin boitier)

// Option GSM/4G (env esp32dev-gsm) : APN de l'opérateur (ex. Ooredoo « internet.ooredoo.tn »)
#define GSM_APN        "internet"
#define GSM_USER       ""
#define GSM_PASS       ""
