# Câblage du boîtier (ESP32 DevKit v1)

| Élément | Broche ESP32 | Remarque |
|---|---|---|
| Bouton زهر | GPIO 25 | vers GND, pull-up interne |
| Bouton ورد | GPIO 26 | vers GND, pull-up interne |
| Bouton عطرشية | GPIO 27 | vers GND, pull-up interne |
| LED verte | GPIO 18 | résistance 220 Ω |
| LED rouge | GPIO 19 | résistance 220 Ω |
| Buzzer actif | GPIO 23 | via transistor NPN (2N2222) si buzzer 5 V |
| HX711 DOUT | GPIO 32 | HX711 alimenté en 3,3 V |
| HX711 SCK | GPIO 33 | |
| DS18B20 (DATA) | GPIO 15 | résistance 4,7 kΩ entre DATA et 3,3 V ; version étanche (inox) dans l'eau de refroidissement |
| DFPlayer TX | GPIO 16 (RX2) | |
| DFPlayer RX | GPIO 17 (TX2) | résistance 1 kΩ en série |
| DFPlayer SPK1/SPK2 | haut-parleur 3 W | DFPlayer alimenté en 5 V |
| MQ-2 (option) | GPIO 34 | entrée analogique ; diviseur de tension si sortie 5 V |

| SIM800L (option GSM) TX | GPIO 13 (RX1) | variante `esp32dev-gsm` seulement |
| SIM800L (option GSM) RX | GPIO 14 (TX1) | diviseur 10 kΩ / 20 kΩ conseillé (SIM800L en 2,8 V) |

Alimentation : 5 V / 2 A (le DFPlayer tire des pointes de courant ; condensateur 470 µF près du module conseillé).
Option GSM : le SIM800L s'alimente entre 3,7 et 4,2 V et tire des pointes de 2 A — module abaisseur réglé à 4,0 V
(ou accu Li-ion) + condensateur 1000 µF, masse commune avec l'ESP32. Carte SIM avec forfait data (ex. 1 Go suffit
largement : un message fait ~150 octets). Le Bluetooth est intégré à l'ESP32 : aucun câblage.

## Calibration de la balance

1. Mettre sous tension **balance vide** (tare automatique au démarrage).
2. Poser une masse connue (ex. 5 kg), relever la lecture brute sur le moniteur série.
3. `HX711_FACTEUR_KG = lecture_brute / 5` dans `include/config.h`, puis reflasher.

## Première mise en service

```bash
cd firmware
cp include/secrets.example.h include/secrets.h   # Wi-Fi, IP du broker, identifiant du boîtier
pio run -t upload && pio device monitor          # variante GSM : pio run -e esp32dev-gsm -t upload
```

Boîtier sans aucun réseau : laisser `WIFI_SSID ""` ; il garde tout dans son journal et se synchronise
en Bluetooth (page « البلوتوث » de l'atelier ou point de collecte, voir [bluetooth.md](bluetooth.md)).

Puis enregistrer le boîtier dans l'interface (page **Boîtiers**) avec la tare du contenant d'eau vide.

## Capteur du verger (module sol, priorité 2)

Nœud séparé, planté dans le verger, sans écran ni haut-parleur (la voix passe par le boîtier قطّار ذكي).
Firmware : [`firmware-verger/`](../firmware-verger) (`cp include/secrets.example.h include/secrets.h`, puis `pio run -t upload`).

| Élément | Rôle | Branchement ESP32 |
|---|---|---|
| Sonde d'humidité capacitive (v1.2 ou v2.0) | humidité du sol, à 20–30 cm près des racines | AOUT → GPIO34 (ADC1), alimentée en 3,3 V par GPIO25 seulement pendant la mesure |
| DHT22 | température et humidité de l'air | DATA → GPIO4 (résistance de rappel 10 kΩ) |
| Panneau solaire 6 V 2 W + chargeur TP4056 + accu 18650 | autonomie | pont diviseur 100 kΩ / 100 kΩ → GPIO35 pour la tension de l'accu |

Une mesure par heure puis sommeil profond (`esp_deep_sleep`), Wi-Fi seulement le temps d'envoyer.
Étalonnage de la sonde : relever la valeur brute dans la terre sèche puis saturée d'eau, et convertir
en pourcentage entre ces deux points (`SOL_SEC` / `SOL_EAU` dans `firmware-verger/include/config.h`) (les seuils 18 % / 40 % du backend sont À CALIBRER sur ce sol).
