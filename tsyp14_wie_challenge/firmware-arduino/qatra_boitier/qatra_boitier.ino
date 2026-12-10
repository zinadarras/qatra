// ===========================================================================
// VERSION ARDUINO IDE du firmware du boîtier (même code que firmware/src/main.cpp)
// Carte : « ESP32 Dev Module » · Partition Scheme : « Minimal SPIFFS (1.9MB APP with OTA/190KB SPIFFS) »
// Bibliothèques (Gestionnaire de bibliothèques) : HX711 (Bogdan Necula), OneWire, DallasTemperature,
//   DFRobotDFPlayerMini, PubSubClient (Nick O'Leary), ArduinoJson 7.x, NimBLE-Arduino **1.4.x** (pas 2.x)
// Remplir secrets.h (onglet du croquis) avant de téléverser. Moniteur série : 115200 bauds.
// ===========================================================================
// ===========================================================================
// Qatra — boîtier « قطّار ذكي » (ESP32)
//
// Conception « sans écran » : la productrice n'utilise que 3 gros boutons,
// entend des messages vocaux en dialecte et voit 2 LED.
//
//   Au repos      : LED verte lente. Elle pose les fleurs sur la balance et
//                   appuie sur le bouton du produit → pesée + « بدينا تقطيرة ... »
//   Distillation  : LED verte fixe. Température de l'eau de refroidissement
//                   mesurée chaque minute ; si trop chaude → buzzer + « بدّلي الماء ».
//   Fin           : elle pose le contenant d'eau florale sur la balance et
//                   rappuie sur le même bouton → pesée + « تسجّل الماء ».
//   Contenant vide: depuis son atelier (téléphone), elle demande la pesée du
//                   contenant vide → commande MQTT « tare » → réponse up/tare.
//
// Tout fonctionne hors ligne : les alertes sont locales, chaque message est
// d'abord écrit dans un journal en mémoire flash (journal.h), puis envoyé :
//   - par MQTT, en Wi-Fi ou en GSM/4G (option USE_GSM), dès que le réseau est là ;
//   - par Bluetooth au téléphone de la productrice ou au point de collecte (ble_relais.h).
// La session en cours est aussi sauvegardée en mémoire flash (NVS).
// Contrat MQTT : docs/mqtt.md · Bluetooth et synchro : docs/bluetooth.md
//
// Firmware 0.3 : lecture non bloquante de la balance et de la sonde, et flux
// « up/live » toutes les 2 s pour le tableau de bord Node-RED (docs/nodered.md).
// ===========================================================================
#include <Arduino.h>
#include <ArduinoJson.h>
#include <DallasTemperature.h>
#include <DFRobotDFPlayerMini.h>
#include <HX711.h>
#include <OneWire.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <time.h>

#include "audio.h"
#include "ble_relais.h"
#include "config.h"
#include "journal.h"

#ifdef USE_GSM
// Option GSM/4G : module SIM800L sur Serial1 (voir docs/cablage.md). Le Wi-Fi n'est alors pas utilisé.
#define TINY_GSM_MODEM_SIM800
#include <TinyGsmClient.h>
HardwareSerial serialGsm(1);
TinyGsm modem(serialGsm);
TinyGsmClient reseau(modem);
#else
WiFiClient reseau;
#endif

// --- Périphériques -----------------------------------------------------------
HX711 balance;
OneWire oneWire(PIN_DS18B20);
DallasTemperature sonde(&oneWire);
HardwareSerial serialDfp(2);
DFRobotDFPlayerMini lecteur;
bool lecteurOk = false;
PubSubClient mqtt(reseau);
Preferences nvs;

// --- État de la session -----------------------------------------------------
enum Etat { REPOS, DISTILLATION };
Etat etat = REPOS;
String produitEnCours;
uint32_t derniereMesure = 0;
uint32_t derniereAlerte = 0;

// --- Lectures en continu (non bloquantes) -------------------------------------
float poidsLive = NAN;       // moyenne glissante de la balance (kg)
float tempCache = NAN;       // dernière température lue (°C)
uint32_t demandeTemp = 0;    // instant de la dernière demande de conversion DS18B20

// --- Boutons ---------------------------------------------------------------
struct Bouton { uint8_t pin; const char* produit; Piste piste; bool etatPrec; uint32_t t; };
Bouton boutons[] = {
  {PIN_BTN_ZHAR, "zhar", AUDIO_DEBUT_ZHAR, true, 0},
  {PIN_BTN_WARD, "ward", AUDIO_DEBUT_WARD, true, 0},
  {PIN_BTN_ATARCHIA, "atarchia", AUDIO_DEBUT_ATARCHIA, true, 0},
};

// --- Envoi MQTT du journal ----------------------------------------------------
uint32_t mqttAck = 0;  // dernier numéro de message publié en MQTT (sauvegardé en NVS)

// ===========================================================================
// Audio
// ===========================================================================
uint8_t dernierePiste = 0;
uint32_t dernierJeu = 0;

void jouer(uint8_t piste, bool bip = false) {
  // Évite de rejouer une consigne déjà jouée localement puis renvoyée par le serveur.
  if (piste == dernierePiste && millis() - dernierJeu < ANTI_DOUBLON_MS) return;
  dernierePiste = piste;
  dernierJeu = millis();
  if (bip) {
    for (int i = 0; i < 3; i++) { digitalWrite(PIN_BUZZER, HIGH); delay(150); digitalWrite(PIN_BUZZER, LOW); delay(100); }
  }
  if (lecteurOk) lecteur.playMp3Folder(piste);
  Serial.printf("[audio] piste %u\n", piste);
}

// ===========================================================================
// MQTT
// ===========================================================================
String topic(const char* suffixe) { return String(MQTT_RACINE) + BOITIER_ID + suffixe; }

// suffixe : "/up/session", "/up/telemetry", "/up/tare" ou "/up/status"
void publier(const char* suffixe, JsonDocument& doc) {
  const char* type = strrchr(suffixe, '/') + 1;
  String ligne;
  journalAjouter(type, doc, &ligne);  // toujours écrit dans le journal d'abord
  bleNotifierLigne(ligne);            // relais en direct si un téléphone est connecté
  // L'envoi MQTT se fait dans viderJournal(), appelé à chaque tour de boucle.
}

// Publie en MQTT les messages du journal pas encore envoyés (au plus 20 par tour).
void viderJournal() {
  if (!mqtt.connected() || journalDernierSeq() <= mqttAck) return;
  int n = 0;
  journalParcourir(mqttAck, [&](uint32_t s, const String& type, const String& message, const String&) {
    String t = topic(("/up/" + type).c_str());
    if (!mqtt.publish(t.c_str(), message.c_str())) return false;
    mqttAck = s;
    return ++n < 20;
  });
  nvs.putUInt("mqtt_ack", mqttAck);
}

float lirePoids();

void peserContenant() {
  // Pas pendant une distillation : la balance porte alors les fleurs.
  if (etat == DISTILLATION) { jouer(AUDIO_ERREUR); return; }
  float poids = lirePoids();
  if (isnan(poids)) { jouer(AUDIO_ERREUR); return; }
  JsonDocument doc;
  doc["poids_kg"] = roundf(poids * 1000) / 1000;
  publier("/up/tare", doc);
  jouer(AUDIO_TARE_OK);
}

// Commande du serveur, reçue par MQTT ou relayée par Bluetooth.
void executerCommande(JsonDocument& doc) {
  if (doc["action"] == "tare") peserContenant();
  if (doc["audio"].is<uint8_t>()) jouer(doc["audio"].as<uint8_t>(), doc["buzzer"] | false);
}

void surCommande(char* t, byte* payload, unsigned int len) {
  JsonDocument doc;
  if (deserializeJson(doc, payload, len)) return;
  executerCommande(doc);
}

// Réseau disponible ? (Wi-Fi ou GSM selon la compilation)
bool reseauPret() {
#ifdef USE_GSM
  static uint32_t essaiGsm = 0;
  if (modem.isGprsConnected()) return true;
  if (millis() - essaiGsm < 30000) return false;
  essaiGsm = millis();
  if (!modem.waitForNetwork(10000)) return false;
  return modem.gprsConnect(GSM_APN, GSM_USER, GSM_PASS);
#else
  if (strlen(WIFI_SSID) == 0) return false;  // boîtier sans Wi-Fi : Bluetooth seulement
  static bool heureDemandee = false;
  if (WiFi.status() != WL_CONNECTED) return false;  // le Wi-Fi se reconnecte tout seul
  if (!heureDemandee) { configTime(0, 0, "pool.ntp.org", "time.google.com"); heureDemandee = true; }
  return true;
#endif
}

void maintenirReseau() {
  static uint32_t essai = 0;
  if (!reseauPret()) return;
  if (mqtt.connected()) { mqtt.loop(); viderJournal(); return; }
  if (millis() - essai < 5000) return;
  essai = millis();
  String lwt = topic("/up/status");
#ifdef MQTT_USER
  bool ok = mqtt.connect(BOITIER_ID, MQTT_USER, MQTT_PASSWORD, lwt.c_str(), 1, true, "{\"online\":false}");
#else
  bool ok = mqtt.connect(BOITIER_ID, lwt.c_str(), 1, true, "{\"online\":false}");
#endif
  if (ok) {
    mqtt.subscribe(topic("/down/cmd").c_str(), 1);
    JsonDocument doc;
    // Envoyé tout de suite, hors journal : donne au serveur le repère d'horloge (b, t)
    // pour dater les messages en attente qui partent juste après.
    doc["online"] = true;
    doc["fw"] = FW_VERSION;
    doc["b"] = journalBootId();
    doc["t"] = millis();
    doc["direct"] = true;
    String payload;
    serializeJson(doc, payload);
    mqtt.publish(topic("/up/status").c_str(), payload.c_str(), true);
    viderJournal();
  }
}

// ===========================================================================
// Mesures
// ===========================================================================
float lirePoids() {
  if (!balance.wait_ready_timeout(1000)) return NAN;
  return balance.get_units(10);  // moyenne de 10 lectures
}

// La conversion DS18B20 dure ~750 ms : on ne l'attend plus (setWaitForConversion(false)),
// majCapteurs() relit la valeur 800 ms après chaque demande. La boucle reste réactive aux boutons.
float lireTemperature() { return tempCache; }

void majCapteurs() {
  // Balance : un échantillon dès qu'il est prêt (10 par seconde), moyenne glissante.
  if (balance.is_ready()) {
    float p = balance.get_units(1);
    poidsLive = isnan(poidsLive) ? p : 0.8f * poidsLive + 0.2f * p;
  }
  // Sonde : lecture du résultat de la conversion précédente, puis nouvelle demande.
  if (millis() - demandeTemp >= 800) {
    float t = sonde.getTempCByIndex(0);
    tempCache = (t == DEVICE_DISCONNECTED_C) ? NAN : t;
    sonde.requestTemperatures();
    demandeTemp = millis();
  }
}

// Flux live pour Node-RED : hors journal, QoS 0, seulement si le broker est joignable.
void publierLive() {
#if LIVE_ACTIF && !defined(USE_GSM)  // pas de flux live en GSM : il consommerait ~6 Mo de données par jour
  static uint32_t dernier = 0;
  if (!mqtt.connected() || millis() - dernier < LIVE_PERIODE_MS) return;
  dernier = millis();
  JsonDocument doc;
  if (isnan(poidsLive)) doc["poids_kg"] = nullptr; else doc["poids_kg"] = roundf(poidsLive * 100) / 100;
  if (isnan(tempCache)) doc["temp_c"] = nullptr; else doc["temp_c"] = roundf(tempCache * 10) / 10;
  doc["etat"] = etat == DISTILLATION ? "distillation" : "repos";
  doc["produit"] = produitEnCours;
#ifndef USE_GSM
  doc["rssi"] = WiFi.RSSI();
#endif
  doc["attente"] = journalDernierSeq() > mqttAck ? journalDernierSeq() - mqttAck : 0;  // messages du journal pas encore publiés
  doc["uptime_s"] = millis() / 1000;
  String payload;
  serializeJson(doc, payload);
  mqtt.publish(topic("/up/live").c_str(), payload.c_str());
#endif
}

void sauverSession() {
  nvs.putBool("en_cours", etat == DISTILLATION);
  nvs.putString("produit", produitEnCours);
}

// ===========================================================================
// Déroulé d'une تقطيرة
// ===========================================================================
void demarrer(Bouton& b) {
  float poids = lirePoids();
  if (isnan(poids) || poids < POIDS_MIN_KG) { jouer(AUDIO_BALANCE_VIDE); return; }
  etat = DISTILLATION;
  produitEnCours = b.produit;
  sauverSession();
  jouer(b.piste);
  JsonDocument doc;
  doc["event"] = "start";
  doc["produit"] = b.produit;
  doc["poids_fleurs_kg"] = roundf(poids * 100) / 100;
  publier("/up/session", doc);
  derniereMesure = 0;  // première mesure de température immédiate
}

void terminer() {
  float poids = lirePoids();
  if (isnan(poids) || poids < POIDS_MIN_KG) { jouer(AUDIO_PESER_EAU); return; }
  etat = REPOS;
  produitEnCours = "";
  sauverSession();
  jouer(AUDIO_EAU_ENREGISTREE);
  JsonDocument doc;
  doc["event"] = "end";
  doc["poids_brut_kg"] = roundf(poids * 100) / 100;  // la tare du contenant est déduite par le serveur
  publier("/up/session", doc);
}

void lireBoutons() {
  for (Bouton& b : boutons) {
    bool niveau = digitalRead(b.pin);
    if (niveau != b.etatPrec && millis() - b.t > 50) {  // anti-rebond 50 ms
      b.t = millis();
      b.etatPrec = niveau;
      if (niveau == LOW) {  // appui
        if (etat == REPOS) demarrer(b);
        else if (produitEnCours == b.produit) terminer();
        else jouer(AUDIO_ERREUR);  // autre bouton pendant une distillation
      }
    }
  }
}

void surveiller() {
  if (etat != DISTILLATION || millis() - derniereMesure < PERIODE_MESURE_MS) return;
  derniereMesure = millis();
  float t = lireTemperature();
  JsonDocument doc;
  if (isnan(t)) doc["temp_c"] = nullptr; else doc["temp_c"] = roundf(t * 10) / 10;
  publier("/up/telemetry", doc);
  // Alerte locale : fonctionne même sans réseau
  if (!isnan(t) && t > TEMP_MAX_C && millis() - derniereAlerte > RAPPEL_ALERTE_MS) {
    derniereAlerte = millis();
    jouer(AUDIO_CHANGER_EAU, true);
  }
}

void leds() {
  bool alerte = millis() - derniereAlerte < 10000 && derniereAlerte != 0;
  digitalWrite(PIN_LED_ROUGE, alerte ? (millis() / 250) % 2 : LOW);
  digitalWrite(PIN_LED_VERT, etat == DISTILLATION ? HIGH : (millis() / 1000) % 2);
}

// ===========================================================================
void setup() {
  Serial.begin(115200);
  for (Bouton& b : boutons) pinMode(b.pin, INPUT_PULLUP);
  pinMode(PIN_LED_VERT, OUTPUT);
  pinMode(PIN_LED_ROUGE, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  balance.begin(PIN_HX711_DOUT, PIN_HX711_SCK);
  balance.set_scale(HX711_FACTEUR_KG);
  balance.tare();  // la balance doit être vide à la mise sous tension
  sonde.begin();
  sonde.setWaitForConversion(false);  // lecture non bloquante (voir majCapteurs)
  sonde.requestTemperatures();
  demandeTemp = millis();
  serialDfp.begin(9600, SERIAL_8N1, PIN_DFP_RX, PIN_DFP_TX);
  lecteurOk = lecteur.begin(serialDfp);
  if (lecteurOk) lecteur.volume(VOLUME_AUDIO);

  // Reprise après coupure de courant pendant une distillation
  nvs.begin("zhar", false);
  if (nvs.getBool("en_cours", false)) {
    etat = DISTILLATION;
    produitEnCours = nvs.getString("produit", "");
  }
  mqttAck = nvs.getUInt("mqtt_ack", 0);
  journalDemarrer();
  bleDemarrer(executerCommande);

#ifdef USE_GSM
  serialGsm.begin(9600, SERIAL_8N1, PIN_GSM_RX, PIN_GSM_TX);
  modem.restart();
#else
  if (strlen(WIFI_SSID) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  }
#endif
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(surCommande);
  mqtt.setBufferSize(512);  // messages du journal (seq, t, b, ts) : 256 octets ne suffisent pas
  Serial.printf("Qatra %s — boîtier %s prêt\n", FW_VERSION, BOITIER_ID);
}

void loop() {
  majCapteurs();
  lireBoutons();
  surveiller();
  maintenirReseau();
  bleBoucle();
  publierLive();
  leds();
}
