# Bluetooth et synchronisation hors ligne

Beaucoup d'ateliers de Nabeul n'ont pas de Wi-Fi stable. Le boîtier Qatra ne perd donc jamais une mesure :
il l'écrit d'abord dans sa mémoire flash, puis la fait remonter par **le premier chemin disponible**.

```
                ┌──────────── Wi-Fi ou GSM/4G (MQTT) ────────────┐
Boîtier ESP32 ──┤                                                ├──▶ Serveur Qatra
 journal flash  ├── Bluetooth ─▶ téléphone de la productrice ────┤    (ignore les doublons,
 (seq 1, 2, 3…) └── Bluetooth ─▶ téléphone du point de collecte ─┘     date chaque message)
                                  (garde les lots hors ligne)
```

## Côté boîtier (firmware 0.2)

- `journal.cpp` : chaque message reçoit un numéro `seq` (sauvegardé en NVS) et est ajouté à `/j.log` (LittleFS).
  Au-delà de 64 Ko, on garde les 400 derniers (plusieurs semaines de distillations).
- `ble_relais.cpp` : service GATT NimBLE, nom Bluetooth `Qatra-<BOITIER_ID>`.

| Caractéristique | UUID | Accès | Contenu |
|---|---|---|---|
| Service | `6e5a0001-7a1c-4f6b-9d2e-0a7a7a71a001` | | |
| INFO | `6e5a0002-…` | lecture | `{"id":"ktr-001","fw":"0.2.0","b":<démarrage>,"t":<millis>,"seq":<dernier>}` |
| JOURNAL | `6e5a0003-…` | notification | une ligne `{"s":12,"y":"session","d":{…}}` par notification, puis `{"fin":true,"seq":N}` |
| CMD | `6e5a0004-…` | écriture | `{"sync_from":N}` (envoie les messages > N) · `{"audio":4,"buzzer":true}` · `{"action":"tare"}` |

Pendant la connexion, chaque nouveau message est aussi notifié aussitôt : le téléphone sert de **relais en direct**
et renvoie au boîtier les consignes vocales du serveur.

## Côté serveur

| Route | Qui | Rôle |
|---|---|---|
| `GET /atelier/boitier/{id}/dernier-seq` | la productrice (sa session, son boîtier seulement) | dernier numéro reçu |
| `POST /atelier/boitier/{id}/lot` | idem | envoie un lot de lignes ; réponse `{"traites","ignores","dernier_seq","commandes"}` |
| `GET /collecte/verifier`, `GET /collecte/boitier/{id}/dernier-seq`, `POST /collecte/boitier/{id}/lot` | point de collecte, en-tête `X-Cle-Collecte` = `COLLECTE_CLE` | n'importe quel boîtier enregistré |

Lot : `{"info": {"b": …, "t": …, "lu_le": "2026-12-01T09:30:00Z"}, "lignes": [ … ]}`.
`info` est lu dans INFO au moment de la connexion : le serveur en déduit l'heure réelle des messages sans heure NTP.
Un `seq` déjà reçu (par MQTT ou un autre téléphone) est ignoré. Tests : `backend/tests/test_synchro.py`.

## Côté téléphone (PWA, Web Bluetooth)

- **Atelier → « 📶 البلوتوث »** (`/atelier/bluetooth`) : « وصّلي الصندوق » → lecture du journal depuis `dernier-seq`,
  envoi du lot, puis relais en direct tant que le téléphone reste près du boîtier.
  Le téléphone refuse un boîtier qui n'est pas celui de la productrice.
- **Point de collecte** (`/collecte`) : la personne de la coopérative saisit la clé une fois, puis « زيد صندوق »
  pour chaque boîtier. Sans réseau, les lots sont gardés dans le téléphone et envoyés automatiquement au retour d'Internet.
- Web Bluetooth : Chrome ou Edge sur Android et ordinateur, en HTTPS (ou `localhost`). Pas sur iPhone.

Test sans matériel : `navigator.bluetooth` simulé dans Playwright (boîtier factice avec un journal de 4 messages,
puis un message en direct) : 5 messages remontés, consigne audio réécrite dans CMD, doublons ignorés au 2ᵉ passage.

## Limites

- Une ligne doit tenir dans une notification (MTU négocié 247 octets ; Chrome Android négocie automatiquement).
- Le Bluetooth n'est pas appairé ni chiffré : n'importe quel téléphone proche peut **lire** le journal (poids, températures,
  pas de nom ni de téléphone) et jouer une consigne vocale. L'envoi au serveur, lui, exige la session de la productrice
  ou la clé de collecte. Appairage avec code (NimBLE *bonding*) : étape suivante.
- Messages d'un démarrage précédent sans heure NTP : datés à la réception (le boîtier ne connaît pas l'heure).
