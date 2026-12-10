# Firmware en version Arduino IDE

Même code que `firmware/` et `firmware-test/` (PlatformIO), rangé pour l'Arduino IDE :
chaque croquis est un dossier qui porte le nom de son `.ino`.

| Croquis | Rôle |
|---|---|
| `qatra_simple/qatra_simple.ino` | **version simple en un seul fichier** pour le boîtier à 5 boutons (3 fleurs + pesée du bidon + rejouer), sans Bluetooth ni journal hors ligne |
| `qatra_test/qatra_test.ino` | à téléverser d'abord : test de chaque composant + calibration de la balance (`c 5`) |
| `qatra_verger/qatra_verger.ino` | capteur de verger solaire : humidité du sol, DHT22, tension de l'accu, sommeil profond (`MODE_DEMO` 1 = 1 mesure/min) |
| `qatra_boitier/qatra_boitier.ino` | firmware du boîtier (0.3) : boutons, balance, sonde, voix, journal hors ligne, MQTT, Bluetooth |

## Réglages
1. Préférences → URL de gestionnaire de cartes : `https://espressif.github.io/arduino-esp32/package_esp32_index.json`,
   puis Gestionnaire de cartes → **esp32** (Espressif).
2. Outils → Carte : **ESP32 Dev Module** ; Port : le COM de la carte.
3. Pour `qatra_boitier` : Outils → Partition Scheme → **Minimal SPIFFS (1.9MB APP with OTA/190KB SPIFFS)**
   (le Bluetooth rend le programme trop gros pour le schéma par défaut).
4. Bibliothèques (verger : PubSubClient, ArduinoJson 7.x, DHT sensor library + Adafruit Unified Sensor) : HX711 (Bogdan Necula), OneWire, DallasTemperature, DFRobotDFPlayerMini,
   PubSubClient, ArduinoJson 7.x, **NimBLE-Arduino 1.4.x** (choisir 1.4.3 dans la liste des versions : la 2.x a changé son API).
5. Copier `secrets.example.h` en `secrets.h` dans chaque croquis et le remplir (Wi-Fi, IP du PC). Les `secrets.h` ne sont pas versionnés.

Après une calibration, reporter `HX711_FACTEUR_KG` dans l'onglet `config.h` de **qatra_boitier** (et de `firmware/include/config.h`).
