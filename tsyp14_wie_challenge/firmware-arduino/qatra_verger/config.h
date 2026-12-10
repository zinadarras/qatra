#pragma once
// Capteur de verger Qatra — ESP32 + sonde capacitive d'humidité du sol + DHT22,
// alimenté par panneau solaire 6 V + TP4056 + accu 18650.
#include "secrets.h"

#define FW_VERSION         "0.2.0"
#define MQTT_TOPIC_ROOT    "zhar/vrg"      // zhar/vrg/<CAPTEUR_ID>/up/mesure

// --- Mode démo / test ---------------------------------------------------------
// 1 : une mesure par MINUTE (pour tester avec Node-RED et pour la vidéo de démo)
// 0 : une mesure par HEURE (usage réel, l'accu tient des mois)
#define MODE_DEMO          1
#if MODE_DEMO
#define PERIODE_MIN        1
#else
#define PERIODE_MIN        60
#endif

// --- Brochage (ESP32 DevKit v1) -------------------------------------------------
#define PIN_SOL            34   // AOUT de la sonde capacitive (ADC1 : marche avec le Wi-Fi)
#define PIN_SOL_ALIM       25   // VCC de la sonde : alimentée seulement pendant la mesure
#define PIN_DHT            4    // DATA du DHT22 (résistance 10 kΩ vers 3,3 V)
#define PIN_BATT           35   // milieu du pont diviseur 100 kΩ / 100 kΩ sur l'accu

// --- Étalonnage de la sonde (valeurs brutes ADC, affichées sur le moniteur série) ---
// Relever « sol_brut » sonde à l'air libre (sec) puis plantée dans de l'eau / terre saturée.
#define SOL_SEC            2900 // sonde à l'air → 0 %
#define SOL_EAU            1250 // sonde dans l'eau → 100 %

#define WIFI_TIMEOUT_MS    15000
#define MAX_ATTENTE        24   // mesures gardées en mémoire RTC sans Wi-Fi
