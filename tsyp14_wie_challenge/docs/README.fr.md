# Qatra — Smart Distillation & Women Market Access

Projet TSYP14 — *Women & Rural Agriculture Innovation Challenge* (IEEE WIE).
Track 2 : fragmentation de la chaîne d'approvisionnement et accès direct au marché.

> « Elle n'a pas besoin d'apprendre la technologie ; c'est la technologie qui a appris son métier. »

Les productrices de Nabeul distillent ماء الزهر, ماء الورد et ماء العطرشية au قطّار.
Qatra ajoute au قطّار un boîtier amovible **sans écran** (3 gros boutons, voix en dialecte)
qui pèse les fleurs et l'eau florale, surveille l'eau de refroidissement et transforme chaque
تقطيرة en une preuve de qualité lisible par l'acheteur (QR sur la bouteille).

Chaque productrice a son **atelier personnel** sur son téléphone : elle y entre en scannant
sa **carte QR**, ou en tapant le **code de 8 chiffres** imprimé dessus si le scan ne marche pas
(grand pavé de chiffres à l'écran, sans clavier), et n'y voit que ses propres données. Tout y passe par des
pictogrammes, de gros chiffres, des boutons – / + et une voix sur chaque écran :
décider de vendre ou garder, créer et imprimer ses étiquettes, compter ses bouteilles au souk,
voir ses gains, recevoir ses précommandes, peser le contenant vide à distance.

## Architecture

```
 Boîtier قطّار ذكي (ESP32)          Backend                           Interfaces
 ┌──────────────────────┐   MQTT   ┌──────────────┐   ┌───────────┐   ┌──────────────────────┐
 │ 3 boutons · LED      │ ───────▶ │ Mosquitto    │──▶│ FastAPI   │──▶│ React : atelier perso│
 │ HX711 + cellule      │ ◀─────── │ (broker)     │◀──│ + moteur  │   │ React : fiche QR     │
 │ DS18B20 · DFPlayer   │  voix    └──────────────┘   │ de reco   │   │ (public, en arabe)   │
 └──────────────────────┘                             └─────┬─────┘   └──────────────────────┘
        ▲ simulateur Python (tant que le matériel n'est pas là)   │
                                                     PostgreSQL
```

| Dossier | Contenu |
|---|---|
| `firmware/` | Boîtier ESP32 (PlatformIO) : boutons, pesée, température, voix, journal hors ligne, MQTT (Wi-Fi ou GSM), Bluetooth |
| `firmware-verger/` | Capteur de verger ESP32 (sol + air, sommeil profond) |
| `deploy/` | Mise en ligne : Caddy (HTTPS), Mosquitto avec mot de passe, Docker Compose de production |
| `simulator/` | Simulateurs du boîtier et du capteur de verger, même contrat MQTT que le matériel |
| `backend/` | API FastAPI, ingestion MQTT, ratio et détection d'anomalie, prix, souk, QR |
| `frontend/` | Atelier personnel de la productrice (arabe, mobile) + fiche publique scannée par l'acheteur |
| `mosquitto/` | Configuration du broker MQTT |
| `docs/` | Contrat MQTT, Bluetooth et synchro, messages vocaux, câblage, déploiement, feuille de route |

## Démarrer

### Avec Docker (recommandé)

```bash
cp .env.example .env
docker compose up --build
```

- Documentation de l'API : http://localhost:8000/docs
- Une coopérative, trois productrices et des distillations **fictives** sont créées au premier lancement (`SEED_DEMO=true`).
- Ateliers de démonstration (équivalent du scan de la carte) :
  - http://localhost:5173/carte/demo-productrice-a  (boîtier `ktr-001`)
  - http://localhost:5173/carte/demo-productrice-b  (boîtier `ktr-002`)
  - http://localhost:5173/carte/demo-productrice-c  (sans boîtier)

Simuler une تقطيرة (dans un second terminal) :

```bash
docker compose --profile sim run --rm simulator --produit zhar --fleurs 12
docker compose --profile sim run --rm simulator --produit ward --diluee   # déclenche la détection d'anomalie
docker compose --profile sim run --rm simulator --veille                  # répond à « وزني البيدون »
```

## Enquête de terrain (KoboToolbox)

Les questionnaires sont dans `enquete/` (`zhar_productrice.xlsx`, `zhar_acheteur.xlsx`, format XLSForm).
Ils sont déployés sur KoboToolbox : les enquêteurs remplissent par un simple lien, sans compte, même hors ligne.

Pour copier les réponses dans la base Qatra (tables `enquete_productrices`, `enquete_distillations`,
`enquete_ventes`, `enquete_acheteurs`) :

1. Dans `.env`, renseigner :
   - `KOBO_TOKEN` : Kobo → Paramètres du compte → Sécurité → Clé API (secret, `.env` n'est pas versionné) ;
   - `KOBO_ASSET_PRODUCTRICE` et `KOBO_ASSET_ACHETEUR` : l'identifiant dans l'adresse du projet,
     `https://kf.kobotoolbox.org/#/forms/<identifiant>/summary`.
2. Lancer :

```bash
cd backend
python -m app.kobo_sync                  # une fois
python -m app.kobo_sync --toutes-les 30  # en continu, toutes les 30 minutes
python -m app.kobo_sync --csv export_ml  # tables prêtes pour l'apprentissage (CSV)
# avec Docker : docker compose exec backend python -m app.kobo_sync
```

Si une ancienne base existe déjà (`backend/zhar.db` ou le volume PostgreSQL), supprimez-la après une mise à
jour du modèle : les tables sont recréées au démarrage (pas encore de migrations).

La base est un miroir de Kobo : une réponse corrigée dans Kobo est mise à jour, une réponse supprimée
dans Kobo est supprimée. Le ratio eau/fleurs et le prix au litre sont recalculés à l'import.

## Où vendre et boutique en ligne

Deux écrans de plus dans l'atelier, pour les productrices à l'aise avec un smartphone :

- **وين نبيع (où vendre)** : prix de l'eau florale par souk (relevés des deux derniers mois), autres débouchés
  (intermédiaire, pâtissiers, herboristeries, hôtels, diaspora, distilleries de néroli) avec le prix observé
  dans l'enquête quand il y a au moins 3 ventes, et calendrier (souks, festivals, salons, périodes de forte demande).
  Les souks se remplissent tout seuls à partir de l'enquête Kobo : un souk et son jour cités par au moins
  2 productrices apparaissent (« à confirmer » jusqu'à 3). Ils sont recalculés à chaque `python -m app.kobo_sync`.
  Ajout manuel possible : `python -m app.admin evenement --nom "سوق نابل" --type souk --lieu نابل --jour 4`.
- **متجري (ma boutique)** : elle met en vente une partie de ses bouteilles (« نبيعو » + étiquetées), fixe son prix
  et le lieu de retrait, et partage le lien de la boutique. Les clients commandent sur `/boutique` sans compte ;
  elle accepte (les bouteilles sont réservées), prépare, puis marque « تسلّمت » : la vente s'ajoute à ses gains.
  Paiement à la remise, aucun paiement en ligne. Le client suit sa commande sur `/suivi/<code>`.

L'interface est une **appli web installable** : sur le téléphone, ouvrir le site puis « Ajouter à l'écran
d'accueil ». Cela demande que le site soit servi en HTTPS (déploiement), sauf sur `localhost`.

## Mon sol et mon verger (أرضي)

Pour les productrices qui s'occupent de leurs arbres (bigaradier, rosier, géranium), l'écran **أرضي**
de l'atelier montre :

- **l'eau dans le sol**, mesurée par un petit capteur solaire dans le verger : chiffre, feu, courbe des
  7 derniers jours. Quand le sol est sec, son boîtier قطّار ذكي dit « اسقي الشجر » ;
- **la qualité du sol**, d'après une analyse de laboratoire faite une fois par an (pas de capteurs NPK
  ou pH bon marché, trop imprécis) : pH, salinité, matière organique, phosphore, potassium, calcaire
  actif, chacun avec un feu vert / orange / rouge et un conseil en dialecte, lu à voix haute.

Les seuils dépendent de la culture (le bigaradier supporte mal le sel, le géranium mieux) et sont
marqués **À CALIBRER** dans `backend/app/services/sol.py`, avec leurs sources. Les conseils renvoient
toujours vers la vulgarisation agricole pour le choix d'un engrais.

```bash
docker compose exec backend python -m app.admin verger --productrice 1 --culture zhar --capteur vrg-001
docker compose exec backend python -m app.admin analyse-sol --productrice 1 --culture zhar --date 2026-10-15 \
    --ph 7.9 --ce 1.6 --mo 1.3 --p 12 --k 180 --calcaire-actif 9 --labo "Laboratoire ..."
docker compose --profile sim run --rm verger            # capteur simulé : le sol sèche heure par heure
```

En démo, فاطمة (`/carte/demo-productrice-a`) a un verger avec une analyse fictive et un sol presque sec.

## Voix tunisienne

Chaque bouton 🔊 de l'atelier lit sa phrase avec une voix synthétique **arabe – Tunisie**
(Azure Speech, voix de femme `ar-TN-ReemNeural`). Sans clé Azure, c'est la voix du téléphone qui lit
(arabe standard). Un enregistrement d'une femme de la région, posé dans `frontend/public/audio/<cle>.mp3`,
passe toujours avant la voix synthétique.

1. Créer un compte Azure gratuit, puis une ressource **Speech** (offre gratuite F0).
2. Copier la clé et la région (ex. `westeurope`) dans `.env` : `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`.
   La clé reste sur le serveur, jamais dans le navigateur ni sur GitHub.
3. `docker compose up -d backend`

Chaque phrase n'est demandée à Azure qu'une fois, puis gardée dans le volume `voix`. Pour protéger
le quota, une phrase nouvelle n'est générée que pour une productrice connectée.

```bash
docker compose exec backend python -m app.voix --essai "جاتك طلبية جديدة"   # écouter : backend/essai.mp3
# Messages du boîtier pour la carte micro-SD du DFPlayer (mp3/0001.mp3 ... 0013.mp3)
docker compose exec backend python -m app.voix --boitier /data/sd
docker compose cp backend:/data/sd ./firmware/sd
```

## Inscrire une productrice et imprimer sa carte

Il n'y a pas de représentante : l'équipe Qatra fait l'installation une fois, puis la productrice est autonome.

```bash
cd backend
python -m app.admin cooperative --nom "Coopérative du Cap Bon" --ville Nabeul --telephone "+216 ..."
python -m app.admin productrice --cooperative 1 --nom "فاطمة" --village "Dar Chaabane" --boitier ktr-001
python -m app.admin carte --productrice 1     # carte perdue : la nouvelle remplace l'ancienne
```

La carte (PNG au format carte bancaire, 300 dpi) est créée dans `backend/cartes/`, avec le QR et le
**code de 8 chiffres** à taper si le scan ne marche pas (écran « اكتبي الرمز اللي على الكارطة » sur `/entrer`).
Après 5 codes faux, l'entrée par code est bloquée 10 minutes sur cet appareil. Codes de démo :
فاطمة `1111 2222`, مبروكة `3333 4444`, زينب `5555 6666`. Elle donne accès à
l'atelier comme une clé : à plastifier, à garder à l'abri, et à refaire si elle est perdue ou photographiée.
Avec Docker : `docker compose exec backend python -m app.admin ...`

### Sans Docker

```bash
# 1. Broker MQTT : installer Mosquitto, puis
mosquitto -c mosquitto/mosquitto.conf

# 2. Backend (SQLite par défaut)
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows : .venv\Scripts\activate
pip install -r requirements-dev.txt
SEED_DEMO=true uvicorn app.main:app --reload       # Windows : set SEED_DEMO=true puis uvicorn ...

# 3. Interface
cd frontend && npm install && npm run dev

# 4. Simulateur
cd simulator && pip install -r requirements.txt && python simulateur_boitier.py
```

### Tests

```bash
cd backend && pytest
```

Les tests couvrent : messages du boîtier → ratio et alerte de refroidissement → pesée du
contenant à distance → accès par carte et révocation → cloisonnement entre productrices →
pas de vente sans « نبيعو » → étiquettes → journée au souk (ventes = emportées − revenues)
→ gains → fiche publique sans donnée privée → précommande reçue par la bonne productrice.

## Parcours de démonstration

1. Ouvrir `/carte/demo-productrice-a` sur un téléphone (ou en vue mobile) : l'atelier de فاطمة s'ouvre.
2. Lancer le simulateur : la bannière « تقطيرة ... خدّامة » apparaît, puis la distillation dans **تقطيراتي**, avec la courbe de température et les alertes « بدّلي الماء ».
3. Ouvrir la distillation → **نبيعو** → **اعملي الإتيكات** → **اطبعي الإتيكات**.
4. Scanner un QR (ou ouvrir `/b/<code>`) : fiche publique en arabe, sans le nom de la productrice, avec « اطلب مرة أخرى » ; la précommande arrive dans **طلبيات** et son boîtier annonce « جاتك طلبية جديدة ».
5. **السوق** → choisir le souk, compter les bouteilles emportées → le soir, compter les retours et le prix → **كمّلت النهار** ; les gains s'ajoutent dans **فلوسي**.
6. **الميزان** (simulateur en `--veille`) → **وزني البيدون** : le contenant vide est pesé à distance.

## Ce qui reste à calibrer sur le terrain

Les valeurs marquées **À CALIBRER** dans `backend/app/config.py` et `firmware/include/config.h`
sont des hypothèses : plage normale du ratio eau/fleurs, seuil de température de l'eau de
refroidissement, prix par défaut et coût de revient, facteur de la cellule de charge.
Les dates de Ramadan et des Aïds sont approximatives (calendrier lunaire).

## Avant un usage réel

- Faire écouter la voix synthétique aux productrices ; si elle passe mal, enregistrer une femme de la région (`frontend/public/audio/<cle>.mp3`, et la carte SD du boîtier).
- HTTPS obligatoire (le jeton de session vaut la carte) : fait par Caddy en production, sessions expirées après `SESSION_JOURS`.
- Broker MQTT : mot de passe en production (`deploy/`), TLS à ajouter (`allow_anonymous` reste activé en développement).
- Appairage Bluetooth avec code (voir [bluetooth.md](bluetooth.md)).
- Migrations Alembic au lieu de `create_all`.
- Pictogrammes dessinés et testés avec les productrices à la place des emojis du prototype.
