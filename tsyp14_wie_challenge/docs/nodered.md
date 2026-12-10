# Node-RED : tableau de bord MQTT du matériel

Node-RED se branche sur le même broker Mosquitto que le backend. Il **observe** les boîtiers
et le capteur du verger en direct et **envoie des commandes** au boîtier. Il n'écrit jamais en base :
le backend FastAPI reste la source de vérité (ratio officiel, anomalies, fiches QR, atelier).

```
 ESP32 boîtier ──MQTT──▶ Mosquitto ──▶ backend FastAPI ──▶ PostgreSQL ──▶ atelier React
 ESP32 verger  ──MQTT──▶     │
 ESP32 test    ──MQTT──▶     └──────▶ Node-RED (tableau de bord : jauges, courbe, journal, commandes)
                                         │
 ESP32 boîtier ◀──── zhar/ktr/<id>/down/cmd ◀┘  (tare, message vocal, buzzer)
```

## Lancer

```bash
docker compose up --build          # lance aussi Node-RED
```

- Éditeur : http://localhost:1880
- Tableau de bord : http://localhost:1880/ui (4 onglets : قطّار ذكي, Verger, Test matériel, Journal MQTT)

Sans matériel : `docker compose --profile sim run --rm simulator` (le simulateur publie aussi le flux live).

## Topics utilisés

| Sens | Topic | Usage dans le tableau de bord |
|---|---|---|
| ← | `zhar/ktr/+/up/status` | Connexion (en ligne / hors ligne, firmware) |
| ← | `zhar/ktr/+/up/live` | Jauges poids et température, courbe, état, signal Wi-Fi (firmware 0.3, toutes les 2 s) |
| ← | `zhar/ktr/+/up/telemetry` | Point « mesure (1/min) » sur la courbe ; alerte si l'eau dépasse `TEMP_MAX_C` |
| ← | `zhar/ktr/+/up/session` | Début / fin de distillation, ratio **estimé** (le ratio officiel est calculé par le backend) |
| ← | `zhar/ktr/+/up/tare` | Poids du contenant vide |
| ← | `zhar/vrg/+/up/mesure` | Onglet Verger : sol, air, batterie |
| ← | `zhar/test/#` | Onglet Test matériel (firmware `firmware-test/`) |
| → | `zhar/ktr/<id>/down/cmd` | Boutons : peser le contenant vide, test buzzer, jouer un message vocal 1–13 |

L'onglet Journal MQTT (30 derniers messages, tous boîtiers) aide à vérifier le contrat MQTT ([mqtt.md](mqtt.md)).

## Variables (docker-compose)

| Variable | Rôle | Défaut |
|---|---|---|
| `MQTT_HOST` | adresse du broker | `mqtt` |
| `MQTT_USER`, `MQTT_PASSWORD` | identifiants du broker (production) | vides |
| `BOITIER_ID` | boîtier affiché au démarrage | `ktr-001` |
| `TEMP_MAX_C` | seuil d'alerte de l'eau de refroidissement (même valeur que le firmware) | `45` |
| `NODE_RED_ADMIN_HASH` | protège l'éditeur par mot de passe (production) | vide |

`nodered/data/flows_cred.json` ne contient que `${MQTT_USER}` et `${MQTT_PASSWORD}` :
**ne jamais taper le mot de passe du broker dans l'éditeur**, il serait écrit en clair dans ce fichier.

## Production (VPS)

Node-RED n'est pas exposé sur Internet (port lié à `127.0.0.1`). Pour l'ouvrir depuis le PC :

```bash
ssh -L 1880:localhost:1880 utilisateur@qatra.duckdns.org
# puis http://localhost:1880/ui dans le navigateur du PC
```

Sur le VPS, le dossier doit appartenir à l'utilisateur de Node-RED : `sudo chown -R 1000:1000 nodered/data`.

## Modifier le tableau de bord

Modifier les flows dans l'éditeur, cliquer **Deploy** : `nodered/data/flows.json` est mis à jour
et peut être commité. Le tableau de bord utilise `node-red-dashboard` 3.6 (stable, mais plus maintenu ;
passage possible plus tard à `@flowfuse/node-red-dashboard`).
