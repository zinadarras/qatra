#pragma once
// ---------------------------------------------------------------------------
// Journal hors ligne du boîtier (mémoire flash LittleFS).
//
// Chaque message (début / fin de distillation, température, tare, état) reçoit
// un numéro croissant `seq` et est écrit dans /j.log AVANT tout envoi. Le journal
// survit aux coupures de courant. Il est ensuite envoyé :
//   - par MQTT (Wi-Fi ou GSM) dès que le réseau est là ;
//   - par Bluetooth au téléphone de la productrice ou au point de collecte.
// Le serveur ignore un `seq` déjà reçu : un message envoyé deux fois n'est compté qu'une fois.
//
// Ligne du journal : {"s":12,"y":"session","d":{...message..., "seq":12, "t":<ms>, "b":<boot>, "ts":<epoch>?}}
//   t  = millis() au moment du message, b = identifiant du démarrage (aléatoire) :
//        le serveur en déduit l'heure réelle d'un message envoyé plus tard ;
//   ts = heure Unix quand l'horloge a été réglée par Internet (NTP), sinon absent.
// ---------------------------------------------------------------------------
#include <Arduino.h>
#include <ArduinoJson.h>
#include <functional>

void journalDemarrer();
uint32_t journalAjouter(const char* type, JsonDocument& data, String* ligne = nullptr);
uint32_t journalDernierSeq();
uint32_t journalBootId();
// Parcourt les messages de numéro > depuis (du plus ancien au plus récent).
// f(seq, type, message JSON, ligne complète) renvoie false pour arrêter.
void journalParcourir(uint32_t depuis,
                      std::function<bool(uint32_t, const String&, const String&, const String&)> f);
