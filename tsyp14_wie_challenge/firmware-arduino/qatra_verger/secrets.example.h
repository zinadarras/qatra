#pragma once
// Identifiants du capteur de verger (NON versionné).
#define CAPTEUR_ID     "vrg-001"            // déjà associé à la productrice de démo A
#define WIFI_SSID      "mon-wifi"        // 2,4 GHz
#define WIFI_PASSWORD  "A-REMPLIR"          // <-- mot de passe du partage de connexion
#define MQTT_HOST      "192.168.1.10"        // IP du PC qui fait tourner docker compose
#define MQTT_PORT      1883
// En production (broker avec mot de passe) :
// #define MQTT_USER      "qatra"
// #define MQTT_PASSWORD  "..."
