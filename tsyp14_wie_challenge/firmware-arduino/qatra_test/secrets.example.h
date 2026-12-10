#pragma once
// Identifiants du boîtier (NON versionné : firmware/include/secrets.h est dans .gitignore).
// Utilisé aussi par firmware-test/.
#define WIFI_SSID      "mon-wifi"         // partage de connexion 2,4 GHz
#define WIFI_PASSWORD  "A-REMPLIR"           // <-- mot de passe du partage de connexion
#define MQTT_HOST      "192.168.1.10"         // IP du PC (Wi-Fi) qui fait tourner docker compose
#define MQTT_PORT      1883
#define BOITIER_ID     "ktr-001"             // associé à la productrice de démo A

// Option GSM/4G (env esp32dev-gsm)
#define GSM_APN        "internet"
#define GSM_USER       ""
#define GSM_PASS       ""
