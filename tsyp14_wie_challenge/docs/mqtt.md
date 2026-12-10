# Contrat MQTT boîtier ⇄ backend

Racine : `zhar/ktr/<boitier>` (ex. `zhar/ktr/ktr-001`). QoS 1. Charge utile JSON.
Le boîtier doit être associé à une productrice (`python -m app.admin boitier --id ... --productrice ...`),
sinon ses messages sont ignorés.

## Montant (boîtier → backend)

| Topic | Quand | Charge utile |
|---|---|---|
| `…/up/status` | connexion (hors journal, *retained*), et message de dernière volonté | `{"online": true, "fw": "0.2.0", "b": 3141592653, "t": 81234, "direct": true}` / `{"online": false}` |
| `…/up/session` | appui sur un bouton produit, balance chargée de fleurs | `{"event": "start", "produit": "zhar" \| "ward" \| "atarchia", "poids_fleurs_kg": 12.4}` |
| `…/up/telemetry` | chaque minute pendant la distillation | `{"temp_c": 38.5}` (`null` si la sonde est débranchée) |
| `…/up/session` | nouvel appui sur le même bouton, contenant d'eau sur la balance | `{"event": "end", "poids_brut_kg": 13.6}` |
| `…/up/tare` | réponse à la commande `tare` (contenant vide sur la balance) | `{"poids_kg": 1.35}` |
| `…/up/live` | toutes les 2 s si le broker est joignable (firmware 0.3, pas en GSM), QoS 0, **hors journal** | `{"poids_kg": 12.41, "temp_c": 22.5, "etat": "repos", "produit": "", "rssi": -61, "attente": 0, "uptime_s": 300}` |

Le flux `live` sert seulement à l'affichage en direct ([Node-RED](nodered.md)) : le backend ne l'enregistre pas.
Le firmware de test (`firmware-test/`) publie sur `zhar/test/<boitier>` (hors contrat, ignoré par le backend).

- La tare du contenant est déduite **par le serveur** (`Boitier.tare_contenant_kg`), réglable sans reflasher.
- `poids_eau_kg` est accepté à la place de `poids_brut_kg` (déjà taré, sans déduction).
- Une nouvelle session ouverte alors qu'une autre est en cours clôture l'ancienne comme « interrompue ».
- **Firmware 0.2 : journal hors ligne.** Chaque message montant (sauf le `status` de connexion) est d'abord écrit
  dans la mémoire flash du boîtier (LittleFS, les 400 derniers) et porte en plus :
  `"seq"` (numéro croissant, gardé même après une coupure de courant), `"t"` (millis), `"b"` (identifiant du démarrage)
  et `"ts"` (heure Unix) quand l'horloge a été réglée par Internet.
  Exemple : `{"event": "start", "produit": "zhar", "poids_fleurs_kg": 12.4, "seq": 57, "t": 912345, "b": 3141592653, "ts": 1764331200}`.
- Le boîtier renvoie les messages pas encore publiés dès que le réseau revient (Wi-Fi, ou GSM avec l'option `USE_GSM`).
  Les mêmes messages peuvent aussi arriver par **Bluetooth** (relais du téléphone, point de collecte) : voir [bluetooth.md](bluetooth.md).
- Le serveur ignore un `seq` déjà reçu (table `messages_recus`) et date chaque message : `ts` s'il existe, sinon
  `heure du repère − (t du repère − t du message)` quand `b` est le même que celui du dernier repère d'horloge
  (`status` de connexion ou lecture Bluetooth), sinon l'heure de réception.
- Une consigne vocale n'est renvoyée que pour un message de moins de 2 minutes.

## Descendant (backend → boîtier)

`…/down/cmd` :
- `{"audio": <n°>, "buzzer": true|false}` — numéros dans [audio.md](audio.md) ;
- `{"action": "tare"}` — envoyée quand la productrice touche « وزني البيدون » dans son atelier ; refusée pendant une distillation.

Le boîtier joue déjà localement les consignes de début, de fin et d'alerte (il fonctionne sans réseau).
Il ignore une consigne identique reçue moins de 15 s après l'avoir jouée.

## Capteur du verger (module sol, priorité 2)

Petit capteur solaire planté dans le verger : humidité du sol (sonde capacitive) + DHT22 (air).
Une mesure par heure, QoS 1.

| Topic | Contenu |
|---|---|
| `zhar/vrg/<capteur>/up/mesure` | `{"sol_pct": 22.5, "t_air": 27.1, "h_air": 55, "batt_v": 3.9, "fw": "0.1.0"}` |

Sans Wi-Fi, le capteur garde jusqu'à 24 mesures (mémoire RTC) et les renvoie au réveil suivant avec
`"retard_min"` (âge de la mesure en minutes) : le serveur la date en conséquence et ne déclenche pas
d'alerte d'arrosage pour une mesure ancienne. Firmware : [`firmware-verger/`](../firmware-verger).

Le capteur n'a pas de haut-parleur. Quand le sol passe sous `HUMIDITE_SEC` (18 %, À CALIBRER),
le backend envoie `{"audio": 10}` (« اسقي الشجر ») au boîtier قطّار ذكي de la même productrice,
au plus une fois toutes les 12 heures. Valeurs hors bornes ignorées.

Simulateur : `python simulator/simulateur_verger.py` (ou `docker compose --profile sim run --rm verger`).

## Ratio et anomalie

`ratio = poids_eau_kg / poids_fleurs_kg` (litres d'eau florale par kg de fleurs).
Anomalie (indicative, jamais certifiante) si le ratio sort de la plage attendue du produit
ou s'écarte de plus de 2,5 écarts-types de l'historique de la productrice (≥ 5 distillations).
