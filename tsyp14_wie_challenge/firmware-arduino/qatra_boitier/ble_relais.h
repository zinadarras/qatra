#pragma once
// ---------------------------------------------------------------------------
// Bluetooth (BLE) du boîtier : le téléphone de la productrice, ou celui du
// point de collecte, se connecte et relaie le journal vers le serveur.
//
// Service Qatra (UUID ci-dessous), 3 caractéristiques :
//   INFO    (lecture)  {"id":"ktr-001","fw":"0.2.0","b":<boot>,"t":<millis>,"seq":<dernier>}
//   JOURNAL (notify)   une ligne du journal par notification, puis {"fin":true,"seq":N}
//   CMD     (écriture) {"sync_from":N}  → envoie les messages de numéro > N
//                      {"audio":4,"buzzer":true} | {"action":"tare"}  → commandes du serveur
// Pendant la connexion, chaque nouveau message est aussi notifié aussitôt (relais en direct).
// Le nom Bluetooth du boîtier est « Qatra-<BOITIER_ID> ».
// ---------------------------------------------------------------------------
#include <Arduino.h>
#include <ArduinoJson.h>
#include <functional>

#define QATRA_BLE_SERVICE "6e5a0001-7a1c-4f6b-9d2e-0a7a7a71a001"
#define QATRA_BLE_INFO    "6e5a0002-7a1c-4f6b-9d2e-0a7a7a71a001"
#define QATRA_BLE_JOURNAL "6e5a0003-7a1c-4f6b-9d2e-0a7a7a71a001"
#define QATRA_BLE_CMD     "6e5a0004-7a1c-4f6b-9d2e-0a7a7a71a001"

void bleDemarrer(std::function<void(JsonDocument&)> surCommande);
void bleBoucle();                       // à appeler dans loop()
void bleNotifierLigne(const String& ligne);  // relais en direct d'un nouveau message
bool bleConnecte();
