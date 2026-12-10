#pragma once
// Capteur de verger Qatra — ESP32 + sonde capacitive d'humidité du sol + DHT22.
// Le capteur se réveille toutes les heures, mesure, envoie un message MQTT puis se rendort
// (sommeil profond : quelques µA, une batterie 18650 tient plusieurs mois avec un petit panneau solaire).
#include "secrets.h"

#define FW_VERSION         "0.1.0"
#define MQTT_TOPIC_ROOT    "zhar/vrg"      // zhar/vrg/<CAPTEUR_ID>/up/mesure

#define PIN_SOL            34   // sortie analogique de la sonde capacitive (v1.2)
#define PIN_SOL_ALIM       25   // alimente la sonde seulement pendant la mesure
#define PIN_DHT            4    // DHT22 (température et humidité de l'air)
#define PIN_BATT           35   // pont diviseur 100k/100k sur la batterie

// Étalonnage de la sonde (valeurs brutes ADC) : à mesurer une fois dans l'air sec et dans l'eau
#define SOL_SEC            2900 // sonde dans l'air  → 0 %
#define SOL_EAU            1250 // sonde dans l'eau  → 100 %

#define PERIODE_MIN        60   // une mesure par heure
#define WIFI_TIMEOUT_MS    15000
