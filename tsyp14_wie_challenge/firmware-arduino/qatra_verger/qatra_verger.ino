// ===========================================================================
// Qatra — capteur de verger solaire (ESP32), VERSION ARDUINO IDE
//
// Cycle : réveil → mesure (sol, air, batterie) → envoi MQTT → sommeil profond.
//   Message : zhar/vrg/<id>/up/mesure
//   {"sol_pct":22.5,"t_air":27.1,"h_air":55,"batt_v":3.92,"fw":"0.2.0"}
// Sans Wi-Fi ou sans serveur, la mesure est gardée en mémoire RTC (24 au plus) et
// renvoyée au réveil suivant avec "retard_min" (son âge en minutes).
// Le backend en déduit le conseil d'arrosage ; si le sol est trop sec, il fait dire
// « اسقي الشجر » au boîtier قطّار ذكي de la même productrice.
//
// Carte : « ESP32 Dev Module ». Moniteur série : 115200 bauds.
// Bibliothèques : PubSubClient (Nick O'Leary), ArduinoJson 7.x,
//   DHT sensor library (Adafruit) + Adafruit Unified Sensor.
// Remplir l'onglet secrets.h ; MODE_DEMO dans config.h (1 mesure/min pour tester).
//
// Câblage :
//   Sonde capacitive  VCC → GPIO25   GND → GND   AOUT → GPIO34
//   DHT22             VCC → 3,3 V    GND → GND   DATA → GPIO4 (+ 10 kΩ vers 3,3 V)
//   Accu 18650 (+)    → 100 kΩ → GPIO35 → 100 kΩ → GND   (mesure de la tension)
//   Panneau 6 V → TP4056 (IN+/IN-) ; accu sur B+/B- ; OUT+/OUT- → régulateur 3,3 V
//   (ex. HT7333 / MCP1700) → broche 3V3 de l'ESP32 (pas sur VIN : 3,0–4,2 V est trop bas)
// ===========================================================================
#include <Arduino.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <PubSubClient.h>
#include <WiFi.h>

#include "config.h"

struct Mesure { float sol, t, h, v; uint16_t age; };
RTC_DATA_ATTR Mesure enAttente[MAX_ATTENTE];  // survit au sommeil profond
RTC_DATA_ATTR uint8_t nbAttente = 0;
RTC_DATA_ATTR uint32_t nbReveils = 0;

DHT dht(PIN_DHT, DHT22);
WiFiClient wifi;
PubSubClient mqtt(wifi);
float solBrut = 0;

// Humidité du sol en % (sonde alimentée seulement pendant la mesure : moins de corrosion,
// moins de consommation).
float lireSol() {
  pinMode(PIN_SOL_ALIM, OUTPUT);
  digitalWrite(PIN_SOL_ALIM, HIGH);
  delay(300);  // stabilisation de la sonde
  uint32_t somme = 0;
  for (int i = 0; i < 16; i++) { somme += analogRead(PIN_SOL); delay(5); }
  digitalWrite(PIN_SOL_ALIM, LOW);
  solBrut = somme / 16.0f;
  float pct = 100.0f * (SOL_SEC - solBrut) / (SOL_SEC - SOL_EAU);
  return constrain(pct, 0.0f, 100.0f);
}

// Tension de l'accu (pont diviseur ÷2).
float lireBatterie() {
  uint32_t mv = 0;
  for (int i = 0; i < 8; i++) mv += analogReadMilliVolts(PIN_BATT);
  return (mv / 8.0f) * 2.0f / 1000.0f;
}

bool envoyer(const Mesure& m) {
  JsonDocument doc;
  doc["sol_pct"] = roundf(m.sol * 10) / 10;
  if (!isnan(m.t)) doc["t_air"] = roundf(m.t * 10) / 10;
  if (!isnan(m.h)) doc["h_air"] = roundf(m.h);
  doc["batt_v"] = roundf(m.v * 100) / 100;
  doc["fw"] = FW_VERSION;
  if (m.age) doc["retard_min"] = m.age;
  String payload;
  serializeJson(doc, payload);
  String topic = String(MQTT_TOPIC_ROOT) + "/" + CAPTEUR_ID + "/up/mesure";
  bool ok = mqtt.publish(topic.c_str(), payload.c_str());
  Serial.printf("[mqtt] %s %s → %s\n", topic.c_str(), payload.c_str(), ok ? "OK" : "ÉCHEC");
  return ok;
}

void dormir() {
  Serial.printf("[verger] sommeil profond %d min\n\n", PERIODE_MIN);
  Serial.flush();
  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);
  esp_sleep_enable_timer_wakeup((uint64_t)PERIODE_MIN * 60ULL * 1000000ULL);
  esp_deep_sleep_start();
}

void setup() {
  Serial.begin(115200);
  delay(200);
  nbReveils++;
  Serial.printf("\n=== Qatra verger %s — capteur %s — réveil n°%lu%s ===\n", FW_VERSION, CAPTEUR_ID,
                (unsigned long)nbReveils, MODE_DEMO ? " (MODE DÉMO : 1 mesure/min)" : "");
  dht.begin();
  analogSetPinAttenuation(PIN_SOL, ADC_11db);
  analogSetPinAttenuation(PIN_BATT, ADC_11db);
  delay(2000);  // le DHT22 a besoin de 2 s après la mise sous tension

  Mesure m{lireSol(), dht.readTemperature(), dht.readHumidity(), lireBatterie(), 0};
  Serial.printf("[mesure] sol %.1f %% (sol_brut=%.0f)  air %.1f °C %.0f %%  accu %.2f V\n",
                m.sol, solBrut, m.t, m.h, m.v);
  if (isnan(m.t)) Serial.println("  ⚠ DHT22 ne répond pas : DATA=GPIO4, résistance 10 kΩ vers 3,3 V ?");
  if (solBrut < 100) Serial.println("  ⚠ sonde de sol : lecture ~0, AOUT=GPIO34 et VCC=GPIO25 ?");
  if (m.v < 2.5f) Serial.println("  ⚠ accu : pont diviseur 100k/100k sur GPIO35 absent ? (normal sur USB sans accu)");
  Serial.printf("  Étalonnage : sol_brut à l'air → SOL_SEC, dans l'eau → SOL_EAU (config.h)\n");

  // Vieillit les mesures en attente, ajoute la nouvelle (la plus ancienne est perdue si plein)
  for (uint8_t i = 0; i < nbAttente; i++) enAttente[i].age += PERIODE_MIN;
  if (nbAttente == MAX_ATTENTE) {
    memmove(enAttente, enAttente + 1, sizeof(Mesure) * (MAX_ATTENTE - 1));
    nbAttente--;
  }
  enAttente[nbAttente++] = m;

  // Wi-Fi seulement le temps d'envoyer
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint32_t debut = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - debut < WIFI_TIMEOUT_MS) delay(200);
  if (WiFi.status() != WL_CONNECTED) {
    Serial.printf("[wifi] « %s » injoignable : %u mesure(s) gardée(s) pour le prochain réveil\n",
                  WIFI_SSID, nbAttente);
    dormir();
  }
  Serial.printf("[wifi] connecté, IP %s, %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  String client = String("qatra-") + CAPTEUR_ID;
#ifdef MQTT_USER
  bool ok = mqtt.connect(client.c_str(), MQTT_USER, MQTT_PASSWORD);
#else
  bool ok = mqtt.connect(client.c_str());
#endif
  if (ok) {
    uint8_t envoyes = 0;
    while (envoyes < nbAttente && envoyer(enAttente[envoyes])) { envoyes++; mqtt.loop(); delay(50); }
    memmove(enAttente, enAttente + envoyes, sizeof(Mesure) * (nbAttente - envoyes));
    nbAttente -= envoyes;
    mqtt.loop();
    delay(100);  // laisse partir le dernier paquet avant de couper
    mqtt.disconnect();
    Serial.printf("[verger] %u mesure(s) envoyée(s), %u en attente\n", envoyes, nbAttente);
  } else {
    Serial.printf("[mqtt] broker %s:%d injoignable (état %d) : pare-feu du PC, IP, docker compose ?\n",
                  MQTT_HOST, MQTT_PORT, mqtt.state());
  }
  dormir();
}

void loop() {}  // jamais atteint : l'ESP32 redémarre à chaque réveil
