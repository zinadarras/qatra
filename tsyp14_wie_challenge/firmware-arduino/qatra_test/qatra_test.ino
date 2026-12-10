// ===========================================================================
// VERSION ARDUINO IDE du firmware de test (même code que firmware-test/src/main.cpp)
// Carte : « ESP32 Dev Module » · Moniteur série : 115200 bauds, fin de ligne « Nouvelle ligne »
// Bibliothèques : HX711 (Bogdan Necula), OneWire, DallasTemperature, DFRobotDFPlayerMini,
//   PubSubClient, ArduinoJson 7.x. Remplir secrets.h (onglet du croquis) avant de téléverser.
// ===========================================================================
// ===========================================================================
// Qatra — test du matériel du boîtier « قطّار ذكي » (ESP32 DevKit v1)
//
// À flasher avant le vrai firmware, pour vérifier le câblage (docs/cablage.md)
// et calibrer la balance. Moniteur série à 115200 bauds ; commandes :
//   h            aide
//   t            tare (balance vide)
//   c 5          calibration avec une masse connue de 5 kg posée sur la balance
//   p 4          joue la piste /mp3/0004.mp3 du DFPlayer
//   b            bip du buzzer
//   l            clignotement des deux LED
//   s            affichage en continu on/off
// Toutes les 2 s, si le Wi-Fi et le broker répondent, les mesures sont publiées sur
// zhar/test/<BOITIER_ID> : onglet « Test matériel » du tableau de bord Node-RED.
// ===========================================================================
#include <Arduino.h>
#include <ArduinoJson.h>
#include <DallasTemperature.h>
#include <DFRobotDFPlayerMini.h>
#include <HX711.h>
#include <OneWire.h>
#include <PubSubClient.h>
#include <WiFi.h>

#include "config.h"  // ../firmware/include : mêmes broches et mêmes secrets que le boîtier

HX711 balance;
OneWire oneWire(PIN_DS18B20);
DallasTemperature sonde(&oneWire);
HardwareSerial serialDfp(2);
DFRobotDFPlayerMini lecteur;
WiFiClient wifi;
PubSubClient mqtt(wifi);

bool lecteurOk = false;
bool affichage = true;
float facteur = HX711_FACTEUR_KG;
const uint8_t PINS_BTN[3] = {PIN_BTN_ZHAR, PIN_BTN_WARD, PIN_BTN_ATARCHIA};
const char* NOMS_BTN[3] = {"zhar", "ward", "atarchia"};
bool btnPrec[3] = {true, true, true};

void bip(int n = 1) {
  for (int i = 0; i < n; i++) { digitalWrite(PIN_BUZZER, HIGH); delay(120); digitalWrite(PIN_BUZZER, LOW); delay(100); }
}

void aide() {
  Serial.println(F("\n--- Qatra : test du matériel ---"));
  Serial.println(F("h aide | t tare | c <kg> calibrer | p <n> piste | b buzzer | l LED | s affichage on/off"));
  Serial.printf("Facteur balance actuel : %.1f (HX711_FACTEUR_KG dans firmware/include/config.h)\n", facteur);
}

float lireTemp() {
  sonde.requestTemperatures();  // bloquant ~750 ms : acceptable pour un test
  float t = sonde.getTempCByIndex(0);
  return t == DEVICE_DISCONNECTED_C ? NAN : t;
}

void commande(String ligne) {
  ligne.trim();
  if (ligne.isEmpty()) return;
  char c = ligne.charAt(0);
  float arg = ligne.length() > 1 ? ligne.substring(1).toFloat() : 0;
  switch (c) {
    case 'h': aide(); break;
    case 't': balance.tare(20); Serial.println(F("[balance] tare faite (balance vide)")); break;
    case 'c': {
      if (arg <= 0) { Serial.println(F("usage : c 5   (masse connue en kg)")); break; }
      balance.set_scale(1.0f);
      double brut = balance.get_value(20);  // lecture brute moins la tare
      facteur = brut / arg;
      balance.set_scale(facteur);
      Serial.printf("[balance] lecture brute %.0f pour %.3f kg\n", brut, arg);
      Serial.printf(">>> Mettre dans firmware/include/config.h :  #define HX711_FACTEUR_KG %.1ff\n", facteur);
      break;
    }
    case 'p':
      if (!lecteurOk) { Serial.println(F("[audio] DFPlayer absent : câblage TX/RX, carte SD FAT32 ?")); break; }
      lecteur.playMp3Folder((int)arg);
      Serial.printf("[audio] piste /mp3/%04d.mp3\n", (int)arg);
      break;
    case 'b': bip(2); Serial.println(F("[buzzer] bip")); break;
    case 'l':
      for (int i = 0; i < 4; i++) {
        digitalWrite(PIN_LED_VERT, HIGH); digitalWrite(PIN_LED_ROUGE, LOW); delay(250);
        digitalWrite(PIN_LED_VERT, LOW); digitalWrite(PIN_LED_ROUGE, HIGH); delay(250);
      }
      digitalWrite(PIN_LED_ROUGE, LOW);
      Serial.println(F("[led] verte puis rouge"));
      break;
    case 's': affichage = !affichage; break;
    default: Serial.println(F("commande inconnue (h pour l'aide)"));
  }
}

void maintenirMqtt() {
  static uint32_t essai = 0;
  if (strlen(WIFI_SSID) == 0 || WiFi.status() != WL_CONNECTED) return;
  if (mqtt.connected()) { mqtt.loop(); return; }
  if (millis() - essai < 5000) return;
  essai = millis();
  String id = String("test-") + BOITIER_ID;
#ifdef MQTT_USER
  bool ok = mqtt.connect(id.c_str(), MQTT_USER, MQTT_PASSWORD);
#else
  bool ok = mqtt.connect(id.c_str());
#endif
  Serial.printf("[mqtt] %s:%d → %s (état %d)\n", MQTT_HOST, MQTT_PORT, ok ? "connecté" : "ÉCHEC", mqtt.state());
}

void setup() {
  Serial.begin(115200);
  delay(500);
  for (uint8_t p : PINS_BTN) pinMode(p, INPUT_PULLUP);
  pinMode(PIN_LED_VERT, OUTPUT);
  pinMode(PIN_LED_ROUGE, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  Serial.println(F("\n=== Qatra : test du matériel ==="));
  // 1. LED + buzzer
  digitalWrite(PIN_LED_VERT, HIGH); digitalWrite(PIN_LED_ROUGE, HIGH); bip(1); delay(400);
  digitalWrite(PIN_LED_VERT, LOW); digitalWrite(PIN_LED_ROUGE, LOW);
  Serial.println(F("[1] LED verte + rouge allumées 0,4 s et un bip : les avez-vous vus / entendu ?"));
  // 2. Balance
  balance.begin(PIN_HX711_DOUT, PIN_HX711_SCK);
  if (balance.wait_ready_timeout(2000)) {
    balance.set_scale(facteur);
    balance.tare(20);
    Serial.println(F("[2] HX711 OK (tare faite : la balance doit être vide)"));
  } else {
    Serial.println(F("[2] HX711 ne répond pas : DOUT=GPIO32, SCK=GPIO33, VCC=3,3 V, GND ?"));
  }
  // 3. Sonde
  sonde.begin();
  Serial.printf("[3] DS18B20 : %d sonde(s) trouvée(s)%s\n", sonde.getDeviceCount(),
                sonde.getDeviceCount() ? "" : " → résistance 4,7 kΩ DATA↔3,3 V, DATA=GPIO15 ?");
  // 4. DFPlayer
  serialDfp.begin(9600, SERIAL_8N1, PIN_DFP_RX, PIN_DFP_TX);
  lecteurOk = lecteur.begin(serialDfp);
  if (lecteurOk) { lecteur.volume(VOLUME_AUDIO); lecteur.playMp3Folder(1); }
  Serial.println(lecteurOk ? F("[4] DFPlayer OK : lecture de /mp3/0001.mp3")
                           : F("[4] DFPlayer absent : TX DFP→GPIO16, RX DFP→GPIO17 (1 kΩ), 5 V, carte SD ?"));
  // 5. Wi-Fi + MQTT
  if (strlen(WIFI_SSID) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    Serial.printf("[5] Wi-Fi : connexion à « %s »...\n", WIFI_SSID);
    mqtt.setServer(MQTT_HOST, MQTT_PORT);
  } else {
    Serial.println(F("[5] WIFI_SSID vide dans secrets.h : test réseau ignoré"));
  }
  aide();
}

void loop() {
  // Commandes série
  if (Serial.available()) commande(Serial.readStringUntil('\n'));

  // Boutons : chaque appui fait un bip et joue la piste du produit (1, 2, 3)
  for (int i = 0; i < 3; i++) {
    bool niv = digitalRead(PINS_BTN[i]);
    if (niv != btnPrec[i]) {
      delay(30);
      if (digitalRead(PINS_BTN[i]) == niv) {
        btnPrec[i] = niv;
        if (niv == LOW) {
          Serial.printf("[bouton] %s appuyé (GPIO %d)\n", NOMS_BTN[i], PINS_BTN[i]);
          bip(1);
          if (lecteurOk) lecteur.playMp3Folder(i + 1);
          if (mqtt.connected()) {
            String t = String("zhar/test/") + BOITIER_ID + "/bouton";
            mqtt.publish(t.c_str(), NOMS_BTN[i]);
          }
        }
      }
    }
  }

  // Wi-Fi : afficher le changement d'état une seule fois
  static wl_status_t wifiPrec = WL_IDLE_STATUS;
  if (strlen(WIFI_SSID) > 0 && WiFi.status() != wifiPrec) {
    wifiPrec = WiFi.status();
    if (wifiPrec == WL_CONNECTED)
      Serial.printf("[wifi] connecté, IP %s, signal %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  }
  maintenirMqtt();

  // Mesures toutes les 2 s : série + MQTT
  static uint32_t dernier = 0;
  if (millis() - dernier < 2000) return;
  dernier = millis();
  bool hxOk = balance.is_ready() || balance.wait_ready_timeout(200);
  long brut = hxOk ? balance.read_average(5) : 0;
  float kg = hxOk ? balance.get_units(5) : NAN;
  float t = lireTemp();
  if (affichage)
    Serial.printf("brut=%ld  poids=%.3f kg  temp=%.1f °C  boutons=%d%d%d  wifi=%s  mqtt=%s\n",
                  brut, kg, t, !digitalRead(PIN_BTN_ZHAR), !digitalRead(PIN_BTN_WARD),
                  !digitalRead(PIN_BTN_ATARCHIA), WiFi.status() == WL_CONNECTED ? "oui" : "non",
                  mqtt.connected() ? "oui" : "non");
  if (mqtt.connected()) {
    JsonDocument doc;
    doc["brut"] = brut;
    if (isnan(kg)) doc["poids_kg"] = nullptr; else doc["poids_kg"] = roundf(kg * 1000) / 1000;
    if (isnan(t)) doc["temp_c"] = nullptr; else doc["temp_c"] = roundf(t * 10) / 10;
    doc["hx711"] = hxOk;
    doc["dfplayer"] = lecteurOk;
    doc["sondes"] = sonde.getDeviceCount();
    doc["rssi"] = WiFi.RSSI();
    doc["facteur"] = facteur;
    String payload;
    serializeJson(doc, payload);
    String topic = String("zhar/test/") + BOITIER_ID;
    mqtt.publish(topic.c_str(), payload.c_str());
  }
}
