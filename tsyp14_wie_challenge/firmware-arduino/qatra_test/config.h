#pragma once
// ---------------------------------------------------------------------------
// Configuration du boîtier « قطّار ذكي »
// Les identifiants Wi-Fi / MQTT sont dans secrets.h (non versionné) :
//   cp include/secrets.example.h include/secrets.h
// ---------------------------------------------------------------------------
#include "secrets.h"

#define FW_VERSION "0.3.0"

// --- Brochage (ESP32 DevKit v1) ---------------------------------------------
#define PIN_BTN_ZHAR      25   // gros bouton pictogramme زهر  (vers GND, pull-up interne)
#define PIN_BTN_WARD      26   // gros bouton pictogramme ورد
#define PIN_BTN_ATARCHIA  27   // gros bouton pictogramme عطرشية
#define PIN_LED_VERT      18   // prêt / distillation en cours
#define PIN_LED_ROUGE     19   // alerte / erreur
#define PIN_BUZZER        23   // buzzer actif 5 V via transistor
#define PIN_HX711_DOUT    32
#define PIN_HX711_SCK     33
#define PIN_DS18B20       15   // résistance de tirage 4,7 kΩ vers 3,3 V
#define PIN_DFP_RX        16   // RX2 de l'ESP32 ← TX du DFPlayer
#define PIN_DFP_TX        17   // TX2 de l'ESP32 → RX du DFPlayer (résistance 1 kΩ en série)
#define PIN_MQ2           34   // optionnel (entrée analogique seule)

// --- Mesures -------------------------------------------------------------
// À CALIBRER avec une masse connue : facteur = lecture_brute / masse_kg
#define HX711_FACTEUR_KG   21500.0f
#define POIDS_MIN_KG       0.2f    // en dessous : balance considérée vide
#define PERIODE_MESURE_MS  60000UL // une mesure de température par minute
#define TEMP_MAX_C         45.0f   // À CALIBRER : seuil « بدّلي الماء » (alerte locale)
#define RAPPEL_ALERTE_MS   120000UL// répétition de l'alerte si l'eau n'est pas changée
#define ANTI_DOUBLON_MS    15000UL // ignore une consigne audio identique jouée récemment
#define VOLUME_AUDIO       25      // 0..30

// --- Flux « live » pour le tableau de bord Node-RED (firmware 0.3) -------------
// Toutes les LIVE_PERIODE_MS, si MQTT est connecté : zhar/ktr/<id>/up/live
// {"poids_kg":..,"temp_c":..,"etat":"repos"|"distillation","produit":..,"rssi":..,"attente":..}
// Message QoS 0, hors journal (pas de seq) : il sert à l'affichage en direct, pas aux calculs.
#define LIVE_ACTIF         1       // 0 pour couper le flux live
#define LIVE_PERIODE_MS    2000UL

// --- Réseau -------------------------------------------------------------
#define MQTT_RACINE        "zhar/ktr/"
#define JOURNAL_MAX_OCTETS 65536   // journal hors ligne en flash : au-delà, on ne garde que...
#define JOURNAL_GARDER     400     // ...les 400 derniers messages (plusieurs jours de distillation)

// --- Option GSM/4G (compiler avec -D USE_GSM, voir platformio.ini [env:esp32dev-gsm]) ---
#define PIN_GSM_RX         13   // RX1 de l'ESP32 ← TX du SIM800L
#define PIN_GSM_TX         14   // TX1 de l'ESP32 → RX du SIM800L
