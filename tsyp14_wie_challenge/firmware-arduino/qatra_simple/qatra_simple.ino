// ===========================================================================
// Qatra — boîtier « قطّار ذكي », VERSION SIMPLE ET ROBUSTE (un seul fichier)
//
//  1. Fleurs sur la balance → bouton زهر / ورد / عطرشية → pesée + « بدينا تقطيرة… »
//  2. Pendant la distillation : eau de refroidissement > 45 °C → buzzer + LED rouge + « بدّلي الماء »
//  3. Eau florale sur la balance → MÊME bouton → pesée + « تسجّل الماء »
//  Bouton 4 : pesée du bidon vide · Bouton 5 : rejouer le dernier message
//
// Robuste au câblage : essaie les deux sens TX/RX du DFPlayer et DT/SCK du HX711 ;
// sans balance, utilise des poids de démonstration (le déroulé complet marche quand même).
// Avec le Wi-Fi : messages MQTT vers le backend et Node-RED (docs/mqtt.md).
//
// Arduino IDE : carte « ESP32 Dev Module », Upload Speed 115200, moniteur 115200 « Nouvelle ligne ».
// Bibliothèques : HX711 (Bogdan Necula), OneWire 2.3.8+, DallasTemperature,
//                 DFRobotDFPlayerMini, PubSubClient (Nick O'Leary), ArduinoJson 7.x
// Commandes série : p 4 = jouer piste 4 · t = tare · c 5 = calibrer avec 5 kg · i = état
// ===========================================================================
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <HX711.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <DFRobotDFPlayerMini.h>
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"

// ---------------- WI-FI ET SERVEUR (à remplir) -------------------------------------
#define WIFI_SSID      "mon-wifi"         // 2,4 GHz
#define WIFI_PASSWORD  "MOT-DE-PASSE-ICI"    // <-- mot de passe du partage de connexion
#define MQTT_HOST      "192.168.1.10"         // IP du PC qui fait tourner docker compose
#define MQTT_PORT      1883
#define BOITIER_ID     "ktr-001"
// Ne pas pousser ce fichier sur GitHub avec le vrai mot de passe.

// ---------------- BROCHES ------------------------------------------------------------
#define BTN_ZHAR       25   // boutons entre la broche et GND (pull-up interne)
#define BTN_WARD       26
#define BTN_ATARCHIA   27
#define BTN_BIDOUN     21   // pesée du bidon vide
#define BTN_REJOUER    22   // rejouer le dernier message
#define LED_VERTE      18   // + résistance 220 Ω
#define LED_ROUGE      19   // + résistance 220 Ω
#define BUZZER         23   // via transistor NPN
#define HX_A           32   // DT/DOUT du HX711 (inversé automatiquement si besoin)
#define HX_B           33   // SCK du HX711
#define SONDE_DS18B20  15   // + résistance 4,7 kΩ entre DATA et 3,3 V
#define DFP_A          16   // vers TX du DFPlayer (inversé automatiquement si besoin)
#define DFP_B          17   // vers RX du DFPlayer (résistance 1 kΩ)

// ---------------- RÉGLAGES ------------------------------------------------------------
float facteurKg = 21500.0;            // À CALIBRER : « c 5 » avec 5 kg sur la balance
#define POIDS_MIN_KG     0.2
#define TEMP_MAX_C       45.0
#define PERIODE_TEMP_MS  10000UL       // démo : toutes les 10 s (60000 en réel)
#define VOLUME           20            // 0..30 (plus fort = plus de courant)
// BALANCE_DEMO 1 : test SANS RIEN SUR LA BALANCE → poids de démonstration toujours utilisés
// BALANCE_DEMO 0 : vraie balance (poids de démonstration seulement si elle ne répond pas)
#define BALANCE_DEMO     1
// Poids utilisés si la balance ne répond pas (pour que le déroulé marche quand même)
#define DEMO_FLEURS_KG   12.4
#define DEMO_EAU_KG      13.6
#define DEMO_BIDON_KG    1.2

enum { V_ZHAR = 1, V_WARD, V_ATARCHIA, V_CHANGER_EAU, V_PESER_EAU, V_EAU_OK, V_POSER_FLEURS,
       V_HORS_LIGNE, V_DECIDER, V_ARROSER, V_ERREUR, V_BIDOUN_OK, V_COMMANDE };

HX711 balance;
OneWire oneWire(SONDE_DS18B20);
DallasTemperature sonde(&oneWire);
HardwareSerial serialDfp(2);
DFRobotDFPlayerMini lecteur;
WiFiClient wifi;
PubSubClient mqtt(wifi);

bool balanceOk = false, dfpRepond = false, sondeOk = false;
float tempDemo = 24.0;                // température simulée si la sonde est absente
int dfpRx = DFP_A, dfpTx = DFP_B;
bool enDistillation = false;
int produit = -1;
const char* NOMS[3] = {"zhar", "ward", "atarchia"};
float temperature = NAN, poidsLive = NAN;
uint32_t tDemandeTemp = 0, tTelemetrie = 0, tAlerte = 0, tLive = 0;
uint8_t dernierePiste = 0;

void peserBidoun();

// ===================== VOIX ET BUZZER =====================
void bip(int n) {
  for (int i = 0; i < n; i++) { digitalWrite(BUZZER, HIGH); delay(150); digitalWrite(BUZZER, LOW); delay(100); }
}

void jouer(uint8_t piste) {
  dernierePiste = piste;
  lecteur.playMp3Folder(piste);          // /mp3/000N.mp3 (envoyé même sans accusé de réception)
  Serial.printf("[voix] piste %u\n", piste);
}

// Essaie de parler au DFPlayer avec ces broches ; true s'il répond.
bool essayerDfp(int rx, int tx) {
  serialDfp.end();
  serialDfp.begin(9600, SERIAL_8N1, rx, tx);
  delay(300);
  return lecteur.begin(serialDfp, true, true);
}

void demarrerDfp() {
  delay(1500);                                        // le DFPlayer lit la carte SD au démarrage
  if (essayerDfp(DFP_A, DFP_B)) { dfpRepond = true; }
  else if (essayerDfp(DFP_B, DFP_A)) { dfpRepond = true; dfpRx = DFP_B; dfpTx = DFP_A; }
  else {                                              // clone muet : on envoie quand même les ordres
    serialDfp.end();
    serialDfp.begin(9600, SERIAL_8N1, DFP_A, DFP_B);
    lecteur.begin(serialDfp, false, false);
  }
  delay(300);
  lecteur.volume(VOLUME);
  delay(100);
}

// Messages du DFPlayer (carte absente, fichier introuvable…)
void suivreDfp() {
  if (!lecteur.available()) return;
  uint8_t type = lecteur.readType();
  int v = lecteur.read();
  if (type == DFPlayerError) {
    Serial.printf("[dfplayer] ERREUR %d : %s\n", v,
      v == FileMismatch ? "fichier introuvable (dossier mp3 / 0001.mp3 ?)" :
      v == Busy ? "carte SD absente ou illisible (FAT32 ?)" : "voir câblage / carte");
  } else if (type == DFPlayerCardRemoved) Serial.println("[dfplayer] carte SD retirée");
  else if (type == DFPlayerCardOnline || type == DFPlayerCardInserted) Serial.println("[dfplayer] carte SD OK");
}

// ===================== MQTT =====================
String topic(const char* fin) { return String("zhar/ktr/") + BOITIER_ID + fin; }

// Messages gardés pendant une coupure, envoyés dès la connexion (20 au plus)
String attenteTopic[20], attenteTxt[20];
int nbAttente = 0;

void publier(const char* fin, JsonDocument& doc) {
  String txt;
  serializeJson(doc, txt);
  if (mqtt.connected()) {
    mqtt.publish(topic(fin).c_str(), txt.c_str());
    Serial.printf("[mqtt] %s %s\n", fin, txt.c_str());
  } else {
    if (nbAttente == 20) {                            // plein : on oublie le plus ancien
      for (int i = 1; i < 20; i++) { attenteTopic[i - 1] = attenteTopic[i]; attenteTxt[i - 1] = attenteTxt[i]; }
      nbAttente--;
    }
    attenteTopic[nbAttente] = topic(fin);
    attenteTxt[nbAttente] = txt;
    nbAttente++;
    Serial.printf("[mqtt] %s %s (gardé, envoi dès la connexion)\n", fin, txt.c_str());
  }
}

void viderAttente() {
  for (int i = 0; i < nbAttente; i++) {
    mqtt.publish(attenteTopic[i].c_str(), attenteTxt[i].c_str());
    mqtt.loop();
    delay(20);
  }
  if (nbAttente) Serial.printf("[mqtt] %d message(s) en attente envoyé(s)\n", nbAttente);
  nbAttente = 0;
}

void surCommande(char*, byte* data, unsigned int len) {
  JsonDocument doc;
  if (deserializeJson(doc, data, len)) return;
  if (doc["action"] == "tare") peserBidoun();
  if (doc["audio"].is<int>() && doc["audio"].as<int>() != dernierePiste) {
    if (doc["buzzer"] | false) bip(3);
    jouer(doc["audio"].as<int>());
  }
}

void reseau() {
  static uint32_t essai = 0;
  static bool wifiAffiche = false;
  if (WiFi.status() != WL_CONNECTED) { wifiAffiche = false; return; }
  if (!wifiAffiche) {
    wifiAffiche = true;
    Serial.printf("[wifi] connecté, IP %s, %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  }
  if (mqtt.connected()) { mqtt.loop(); return; }
  if (millis() - essai < 5000) return;
  essai = millis();
  if (mqtt.connect(BOITIER_ID, topic("/up/status").c_str(), 1, true, "{\"online\":false}")) {
    mqtt.subscribe(topic("/down/cmd").c_str());
    mqtt.publish(topic("/up/status").c_str(), "{\"online\":true,\"fw\":\"simple-1.4\"}", true);
    Serial.println("[mqtt] connecté au serveur");
    viderAttente();
  } else {
    Serial.printf("[mqtt] serveur %s injoignable (état %d) : docker lancé ? pare-feu port 1883 ?\n",
                  MQTT_HOST, mqtt.state());
  }
}

// ===================== BALANCE ET SONDE =====================
void demarrerBalance() {
  balance.begin(HX_A, HX_B);
  if (balance.wait_ready_timeout(1500)) balanceOk = true;
  else {
    balance.begin(HX_B, HX_A);                        // DT et SCK inversés ?
    balanceOk = balance.wait_ready_timeout(1500);
  }
  balance.set_scale(facteurKg);
  if (balanceOk) balance.tare(20);                    // balance VIDE au démarrage
}

float peser() {
  if (!balanceOk || !balance.wait_ready_timeout(1000)) return NAN;
  return balance.get_units(10);
}

void capteurs() {
  if (balanceOk && balance.is_ready()) {
    float p = balance.get_units(1);
    poidsLive = isnan(poidsLive) ? p : 0.8 * poidsLive + 0.2 * p;
  } else if (!balanceOk) {
    poidsLive = enDistillation ? DEMO_FLEURS_KG : 0.0;   // affichage de démonstration
  }
  if (!sondeOk) { temperature = tempDemo; return; }   // sonde absente : température simulée
  if (millis() - tDemandeTemp >= 800) {
    float t = sonde.getTempCByIndex(0);
    temperature = (t == DEVICE_DISCONNECTED_C) ? NAN : t;
    sonde.requestTemperatures();
    tDemandeTemp = millis();
  }
}

// ===================== DÉROULÉ D'UNE DISTILLATION =====================
void boutonProduit(int i) {
  if (!enDistillation) {                              // DÉBUT
    float poids = balanceOk ? peser() : DEMO_FLEURS_KG;
    if (isnan(poids) || poids < POIDS_MIN_KG) { jouer(V_POSER_FLEURS); return; }
    enDistillation = true;
    produit = i;
    jouer(V_ZHAR + i);
    JsonDocument doc;
    doc["event"] = "start";
    doc["produit"] = NOMS[i];
    doc["poids_fleurs_kg"] = round(poids * 100) / 100.0;
    publier("/up/session", doc);
    tTelemetrie = 0;
  } else if (i == produit) {                          // FIN
    float poids = balanceOk ? peser() : DEMO_EAU_KG;
    if (isnan(poids) || poids < POIDS_MIN_KG) { jouer(V_PESER_EAU); return; }
    enDistillation = false;
    jouer(V_EAU_OK);
    JsonDocument doc;
    doc["event"] = "end";
    doc["poids_brut_kg"] = round(poids * 100) / 100.0;
    publier("/up/session", doc);
    produit = -1;
    tempDemo = 24.0;
  } else {
    bip(1);
    jouer(V_ERREUR);
  }
}

void peserBidoun() {
  if (enDistillation) { jouer(V_ERREUR); return; }
  float poids = balanceOk ? peser() : DEMO_BIDON_KG;
  if (isnan(poids)) { jouer(V_ERREUR); return; }
  JsonDocument doc;
  doc["poids_kg"] = round(poids * 1000) / 1000.0;
  publier("/up/tare", doc);
  jouer(V_BIDOUN_OK);
}

void surveillerTemperature() {
  if (!enDistillation || millis() - tTelemetrie < PERIODE_TEMP_MS) return;
  tTelemetrie = millis();
  if (!sondeOk) {                                     // l'eau chauffe ; après l'alerte, elle est changée
    if (tempDemo > TEMP_MAX_C) tempDemo = 26.0;
    else tempDemo += 2.5 + random(0, 15) / 10.0;
    temperature = tempDemo;
  }
  JsonDocument doc;
  if (isnan(temperature)) doc["temp_c"] = nullptr; else doc["temp_c"] = round(temperature * 10) / 10.0;
  publier("/up/telemetry", doc);
  if (!isnan(temperature) && temperature > TEMP_MAX_C && millis() - tAlerte > 60000) {
    tAlerte = millis();
    bip(3);
    jouer(V_CHANGER_EAU);
  }
}

void envoyerLive() {
  if (!mqtt.connected() || millis() - tLive < 2000) return;
  tLive = millis();
  JsonDocument doc;
  if (isnan(poidsLive)) doc["poids_kg"] = nullptr; else doc["poids_kg"] = round(poidsLive * 100) / 100.0;
  if (isnan(temperature)) doc["temp_c"] = nullptr; else doc["temp_c"] = round(temperature * 10) / 10.0;
  doc["etat"] = enDistillation ? "distillation" : "repos";
  doc["produit"] = produit >= 0 ? NOMS[produit] : "";
  doc["rssi"] = WiFi.RSSI();
  doc["uptime_s"] = millis() / 1000;
  String txt;
  serializeJson(doc, txt);
  mqtt.publish(topic("/up/live").c_str(), txt.c_str());
}

void leds() {
  bool alerte = tAlerte && millis() - tAlerte < 10000;
  digitalWrite(LED_ROUGE, alerte ? (millis() / 250) % 2 : LOW);
  digitalWrite(LED_VERTE, enDistillation ? HIGH : (millis() / 1000) % 2);
}

// ===================== BOUTONS =====================
const uint8_t BOUTONS[5] = {BTN_ZHAR, BTN_WARD, BTN_ATARCHIA, BTN_BIDOUN, BTN_REJOUER};
bool etatPrec[5] = {true, true, true, true, true};
uint32_t tBouton[5] = {0, 0, 0, 0, 0};

void lireBoutons() {
  for (int i = 0; i < 5; i++) {
    bool niveau = digitalRead(BOUTONS[i]);
    if (niveau != etatPrec[i] && millis() - tBouton[i] > 50) {
      tBouton[i] = millis();
      etatPrec[i] = niveau;
      if (niveau == LOW) {
        Serial.printf("[bouton] %d\n", i + 1);
        if (i < 3) boutonProduit(i);
        else if (i == 3) peserBidoun();
        else jouer(dernierePiste ? dernierePiste : V_ZHAR);
      }
    }
  }
}

// ===================== ÉTAT ET COMMANDES SÉRIE =====================
void afficherEtat() {
  Serial.println("\n------------- ÉTAT DU BOÎTIER -------------");
  Serial.printf("DFPlayer : %s (RX=%d, TX=%d)\n",
    dfpRepond ? "OK" : "ne répond pas — ordres envoyés quand même ; vérifier 5V/GND, TX↔RX, carte SD",
    dfpRx, dfpTx);
  Serial.printf("Balance  : %s\n", balanceOk ? "OK" : "ABSENTE → poids de démonstration utilisés");
  Serial.printf("Sonde    : %s\n", sondeOk ? "OK" : "ABSENTE → température de démonstration (monte, alerte à 45 °C, eau changée)");
  Serial.printf("Wi-Fi    : %s · MQTT : %s\n", WiFi.status() == WL_CONNECTED ? "connecté" : "non connecté",
    mqtt.connected() ? "connecté" : "non connecté");
  Serial.println("Commandes : p 1..13 (voix) · t (tare) · c 5 (calibrer) · i (état)");
  Serial.println("-------------------------------------------\n");
}

void commandeSerie() {
  if (!Serial.available()) return;
  String l = Serial.readStringUntil('\n');
  l.trim();
  if (l == "i") afficherEtat();
  else if (l == "t") { if (balanceOk) { balance.tare(20); Serial.println("[balance] tare faite"); } }
  else if (l.startsWith("c ") && balanceOk) {
    float kg = l.substring(2).toFloat();
    if (kg <= 0) return;
    balance.set_scale(1.0);
    double brut = balance.get_value(20);
    facteurKg = brut / kg;
    balance.set_scale(facteurKg);
    Serial.printf(">>> facteurKg = %.1f  (à recopier dans RÉGLAGES)\n", facteurKg);
  }
  else if (l.startsWith("p ")) jouer(l.substring(2).toInt());
}

// ===================== SETUP / LOOP =====================
void setup() {
  // Alimentation USB trop faible (DFPlayer + Wi-Fi) : on coupe la détection de baisse de tension
  // pour éviter les redémarrages. En vrai boîtier : alimentation 5 V / 2 A + condensateur 470 µF.
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);
  Serial.begin(115200);
  delay(300);
  Serial.printf("\n=== Qatra (simple 1.4) — boîtier %s ===\n", BOITIER_ID);
  for (uint8_t b : BOUTONS) pinMode(b, INPUT_PULLUP);
  pinMode(LED_VERTE, OUTPUT);
  pinMode(LED_ROUGE, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  digitalWrite(LED_VERTE, HIGH);
  digitalWrite(LED_ROUGE, HIGH);

  demarrerBalance();
#if BALANCE_DEMO
  balanceOk = false;                                  // test sans poids : poids de démonstration
#endif
  sonde.begin();
  sonde.setWaitForConversion(false);
  sondeOk = sonde.getDeviceCount() > 0;
  sonde.requestTemperatures();
  tDemandeTemp = millis();
  randomSeed(esp_random());
  demarrerDfp();

  WiFi.mode(WIFI_STA);
  WiFi.setTxPower(WIFI_POWER_8_5dBm);                 // moins de pics de courant (signal largement suffisant)
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(surCommande);

  digitalWrite(LED_ROUGE, LOW);
  afficherEtat();
  bip(1);
  jouer(V_ZHAR);                                      // test du son au démarrage
}

void loop() {
  commandeSerie();
  capteurs();
  lireBoutons();
  surveillerTemperature();
  reseau();
  envoyerLive();
  suivreDfp();
  leds();
}
