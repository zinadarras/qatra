# Mettre Qatra en ligne (prototype déployé)

Résultat : l'appli est servie en **HTTPS** sur un vrai nom de domaine (les QR des bouteilles s'ouvrent
sur n'importe quel téléphone, l'appli s'installe), les boîtiers ESP32 envoient leurs mesures au broker
MQTT **protégé par mot de passe**, et la base de données n'est pas exposée sur Internet.

## 1. Un serveur

N'importe quel petit serveur Linux (VPS) avec Docker : 1 vCPU et 1 à 2 Go de RAM suffisent.

- **Azure for Students** (100 $ de crédit, sans carte bancaire) : une machine virtuelle Ubuntu taille B1s ou B2s.
- Ou tout autre VPS (Oracle Cloud offre gratuite, Hetzner, OVH…).

Ouvrir dans le pare-feu du serveur (« règles de port entrant » sur Azure) : **80**, **443** (site) et **1883** (boîtiers).

## 2. Un nom de domaine gratuit

1. Sur https://www.duckdns.org, se connecter et créer un sous-domaine, par exemple `qatra-demo`.
2. Mettre l'**IP publique du serveur** dans la case *current ip*.
3. Le domaine est alors `qatra-demo.duckdns.org`.

Pour l'anonymat du concours, utiliser un compte et un nom de domaine qui ne contiennent aucun nom.

## 3. Installer et lancer

Sur le serveur :

```bash
sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
git clone https://github.com/<dépôt>/tsyp14_wie_challenge.git qatra
cd qatra/deploy
cp .env.example .env
nano .env        # DOMAIN, mots de passe de la base et du broker, SEED_DEMO
sudo docker compose -f docker-compose.prod.yml up -d --build
```

Au premier lancement, Caddy obtient tout seul le certificat HTTPS (quelques secondes à une minute).
Vérifier : `https://<DOMAIN>/` (l'appli) et `https://<DOMAIN>/api/docs` (l'API).

Journaux : `sudo docker compose -f docker-compose.prod.yml logs -f backend web`

## 4. Cartes de démonstration pour le jury

Avec `SEED_DEMO=true`, trois productrices fictives existent :

| Productrice (démo) | Lien de la carte | Code à taper |
|---|---|---|
| فاطمة | `https://<DOMAIN>/carte/demo-productrice-a` | 1111 2222 |
| مبروكة | `https://<DOMAIN>/carte/demo-productrice-b` | 3333 4444 |
| زينب | `https://<DOMAIN>/carte/demo-productrice-c` | 5555 6666 |

Vraie productrice : `sudo docker compose -f docker-compose.prod.yml exec backend python -m app.admin productrice ...`
(la carte PNG est créée dans le volume `cartes`).

## 5. Brancher un vrai boîtier

Dans `firmware/include/secrets.h` :

```c
#define MQTT_HOST      "qatra-demo.duckdns.org"
#define MQTT_PORT      1883
#define MQTT_USER      "qatra"                 // = MQTT_USER de deploy/.env
#define MQTT_PASSWORD  "…"                     // = MQTT_PASSWORD de deploy/.env
#define BOITIER_ID     "ktr-001"
```

Puis associer le boîtier à une productrice : `... exec backend python -m app.admin boitier --id ktr-001 --productrice 1`.

**Sans Internet au village** : le boîtier garde ses messages et la productrice les relaie avec son téléphone
(tuile « 📶 البلوتوث » de l'atelier, Chrome sur Android). Pour un **point de collecte** de la coopérative, choisir
une clé `COLLECTE_CLE` dans `deploy/.env`, puis ouvrir `https://<domaine>/collecte` sur le téléphone de collecte
et y saisir la clé (détails : [bluetooth.md](bluetooth.md)).

## Mettre à jour

```bash
cd qatra && git pull && cd deploy
sudo docker compose -f docker-compose.prod.yml up -d --build
```

## Limites connues (prototype)

- MQTT est protégé par mot de passe mais pas chiffré (TLS sur le port 8883 : étape suivante).
- Pas de migrations de base de données : après un changement du modèle, repartir d'une base vide
  (`docker compose -f docker-compose.prod.yml down -v`, ce qui efface les données).
- Les sessions d'atelier expirent après `SESSION_JOURS` jours (90 par défaut) : il faut alors rescanner la carte.
