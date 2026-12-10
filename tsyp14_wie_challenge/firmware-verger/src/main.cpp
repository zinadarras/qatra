// Capteur de verger Qatra : mesure → envoi MQTT → sommeil profond.
// Message : zhar/vrg/<id>/up/mesure {"sol_pct":22.5,"t_air":27.1,"h_air":55,"batt_v":3.9,"fw":"0.1.0","rate":0}
// Si le Wi-Fi ou le serveur ne répond pas, la mesure est gardée en mémoire RTC et
// renvoyée au réveil suivant avec "retard_min" (jusqu'à 24 mesures).
#include <Arduino.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <PubSubClient.h>
#include <WiFi.h>

#include "config.h"

struct Mesure { float sol, t, h, v; uint16_t age; };
RTC_DATA_ATTR Mesure enAttente[24];
RTC_DATA_ATTR uint8_t nbAttente = 0;

DHT dht(PIN_DHT, DHT22);
WiFiClient wifi;
PubSubClient mqtt(wifi);

float lireSol() {
  pinMode(PIN_SOL_ALIM, OUTPUT);
  digitalWrite(PIN_SOL_ALIM, HIGH);
  delay(300);
  uint32_t somme = 0;
  for (int i = 0; i < 16; i++) { somme += analogRead(PIN_SOL); delay(5); }
  digitalWrite(PIN_SOL_ALIM, LOW);
  float brut = somme / 16.0f;
  float pct = 100.0f * (SOL_SEC - brut) / (SOL_SEC - SOL_EAU);
  return constrain(pct, 0.0f, 100.0f);
}

float lireBatterie() {
  return analogReadMilliVolts(PIN_BATT) * 2.0f / 1000.0f;  // pont diviseur ÷2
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
  return mqtt.publish(topic.c_str(), payload.c_str());
}

void dormir() {
  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);
  esp_sleep_enable_timer_wakeup((uint64_t)PERIODE_MIN * 60ULL * 1000000ULL);
  esp_deep_sleep_start();
}

void setup() {
  Serial.begin(115200);
  dht.begin();
  analogSetPinAttenuation(PIN_SOL, ADC_11db);
  delay(2000);  // le DHT22 a besoin de 2 s après la mise sous tension

  Mesure m{lireSol(), dht.readTemperature(), dht.readHumidity(), lireBatterie(), 0};
  Serial.printf("[verger] sol %.1f %%  air %.1f °C %.0f %%  batt %.2f V\n", m.sol, m.t, m.h, m.v);

  // Vieillit les mesures en attente, ajoute la nouvelle (la plus ancienne est perdue si plein)
  for (uint8_t i = 0; i < nbAttente; i++) enAttente[i].age += PERIODE_MIN;
  if (nbAttente == 24) { memmove(enAttente, enAttente + 1, sizeof(Mesure) * 23); nbAttente--; }
  enAttente[nbAttente++] = m;

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint32_t debut = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - debut < WIFI_TIMEOUT_MS) delay(200);
  if (WiFi.status() != WL_CONNECTED) { Serial.println("[verger] pas de Wi-Fi, envoi au prochain réveil"); dormir(); }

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
    mqtt.disconnect();
    Serial.printf("[verger] %u mesure(s) envoyée(s)\n", envoyes);
  }
  dormir();
}

void loop() {}
