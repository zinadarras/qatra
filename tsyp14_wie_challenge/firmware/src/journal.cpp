#include "journal.h"

#include <LittleFS.h>
#include <Preferences.h>
#include <time.h>

#include "config.h"

static const char* FICHIER = "/j.log";
static const char* TEMP = "/j.tmp";
static Preferences prefs;
static uint32_t seqCourant = 0;
static uint32_t bootId = 0;
static bool fsOk = false;

void journalDemarrer() {
  fsOk = LittleFS.begin(true);  // formate au premier démarrage
  prefs.begin("journal", false);
  seqCourant = prefs.getUInt("seq", 0);
  bootId = esp_random();
  if (!fsOk) Serial.println("[journal] LittleFS indisponible : envoi direct seulement");
}

uint32_t journalDernierSeq() { return seqCourant; }
uint32_t journalBootId() { return bootId; }

// Garde les JOURNAL_GARDER derniers messages quand le fichier devient trop gros.
static void tourner() {
  File f = LittleFS.open(FICHIER, "r");
  if (!f || f.size() < JOURNAL_MAX_OCTETS) { if (f) f.close(); return; }
  uint32_t seuil = seqCourant > JOURNAL_GARDER ? seqCourant - JOURNAL_GARDER : 0;
  File t = LittleFS.open(TEMP, "w");
  JsonDocument filtre;
  filtre["s"] = true;
  while (f.available()) {
    String ligne = f.readStringUntil('\n');
    JsonDocument doc;
    if (deserializeJson(doc, ligne, DeserializationOption::Filter(filtre))) continue;
    if (doc["s"].as<uint32_t>() > seuil) t.println(ligne);
  }
  f.close();
  t.close();
  LittleFS.remove(FICHIER);
  LittleFS.rename(TEMP, FICHIER);
}

uint32_t journalAjouter(const char* type, JsonDocument& data, String* ligneOut) {
  seqCourant++;
  prefs.putUInt("seq", seqCourant);
  data["seq"] = seqCourant;
  data["t"] = millis();
  data["b"] = bootId;
  time_t maintenant = time(nullptr);
  if (maintenant > 1700000000) data["ts"] = (uint32_t)maintenant;  // horloge réglée par NTP

  JsonDocument ligneDoc;
  ligneDoc["s"] = seqCourant;
  ligneDoc["y"] = type;
  ligneDoc["d"] = data;
  String ligne;
  serializeJson(ligneDoc, ligne);
  if (fsOk) {
    File f = LittleFS.open(FICHIER, "a");
    if (f) { f.println(ligne); f.close(); }
    tourner();
  }
  if (ligneOut) *ligneOut = ligne;
  return seqCourant;
}

void journalParcourir(uint32_t depuis,
                      std::function<bool(uint32_t, const String&, const String&, const String&)> f) {
  if (!fsOk) return;
  File fichier = LittleFS.open(FICHIER, "r");
  if (!fichier) return;
  while (fichier.available()) {
    String ligne = fichier.readStringUntil('\n');
    ligne.trim();
    if (ligne.isEmpty()) continue;
    JsonDocument doc;
    if (deserializeJson(doc, ligne)) continue;
    uint32_t s = doc["s"] | 0;
    if (s <= depuis) continue;
    String message;
    serializeJson(doc["d"], message);
    if (!f(s, doc["y"].as<String>(), message, ligne)) break;
  }
  fichier.close();
}
