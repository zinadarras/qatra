# Intelligence artificielle de Qatra — sans données de terrain (pour l'instant)

L'enquête de terrain n'a pas encore fourni de distillations ni de ventes mesurées. Plutôt que d'inventer
un modèle « entraîné » sur rien, Qatra utilise trois sources honnêtes, et chaque modèle se ré-entraîne
avec un seul script dès que les vraies données arrivent.

| Besoin | Données utilisées maintenant | Méthode | Fichiers |
|---|---|---|---|
| Repérer une eau possiblement **diluée** | Simulation fondée sur des rendements publiés | Score « ratio + débit » (retenu) ; Isolation Forest comparé | `ia/simulation_dilution.py`, `ia/entrainer_iforest.py`, `backend/app/services/recommendation.py`, `anomalie_ml.py` |
| **Prix** de référence et effet du canal / de la bouteille | 31 prix publics réels (presse 2009–2026, boutiques en ligne, supermarchés, export) | Régression Ridge sur log(prix/L) | `ia/donnees/prix_publics.csv`, `ia/modele_prix.py`, `services/prix_public.py` |
| **Saison** de la demande et régions clientes | Google Trends Tunisie, 5 ans (exports réels) | Indice mensuel (zéros traités) | `ia/tendances.py`, `services/saisonnalite.py` |
| **Sol** sans analyse de laboratoire | SOTWIS-Tunisia (ISRIC, salinité, sodium, calcaire) + SoilGrids (250 m) | Estimation régionale + système expert à seuils | `ia/sol_sotwis.py`, `ia/sol_soilgrids.py`, `services/sol.py` |
| **Arrosage** du verger | Open-Meteo (ET0 FAO et pluie, prévision 48 h) + capteur | Bilan hydrique FAO-56 | `services/meteo.py` |

Installer : `pip install -r ia/requirements.txt`.

## 1. Détection de dilution

**Idée physique.** Le boîtier connaît trois choses : le poids des fleurs, le poids de l'eau florale, et la durée
(début → fin). En temps normal, plus d'eau florale veut dire une chauffe plus longue : le **débit apparent**
(litres par heure) dépend du feu et du قطّار, pas des fleurs. De l'eau ajoutée dans le bidon augmente le ratio
**et** le débit apparent, sans allonger la chauffe.

**Simulation** (`python ia/simulation_dilution.py`) : 40 productrices × 30 distillations, 10 % diluées de +5 à +40 %.
- Rendement propre à chaque productrice tiré entre 0,6 et 1,0 L/kg (600 L par tonne en distillerie ;
  16 kg → 16 L chez une productrice de Nabeul ; « en moyenne 1 L/kg » chez les marques artisanales),
  variation de 4 à 8 % d'une fois à l'autre.
- Débit du قطّار 1,5 à 3,5 L/h, ±10 %. Erreur de balance ±50 g.
- Chaque distillation est jugée avec l'historique de la productrice **avant** elle (8 distillations minimum).

**Résultats** (3 tirages, détection à 5 % de fausses alertes) :

| Détecteur | AUC | Dilutions détectées | +5–10 % | +10–20 % | +20–30 % | +30–40 % |
|---|---|---|---|---|---|---|
| Plage fixe du ratio (ancienne règle, 0,8–1,3) | 0,33 | 1 % | 4 % | 0 % | 0 % | 0 % |
| Ratio à 2,5 σ de son historique (ancienne règle) | 0,86 | 66 % | 19 % | 41 % | 79 % | 95 % |
| **Ratio + débit apparent** (retenu) | **0,95** | **79 %** | 31 % | 70 % | 93 % | 100 % |
| Isolation Forest par productrice | 0,90 | 64 % | 14 % | 45 % | 74 % | 96 % |
| Isolation Forest commun, sens « dilution » | 0,94 | 76 % | 21 % | 68 % | 88 % | 99 % |

![Courbes ROC et détection par niveau](../ia/resultats/dilution_detection.png)

Ce qu'on en retient :
- **Une plage fixe ne marche pas** : les rendements varient trop d'une productrice à l'autre (une productrice
  honnête à 0,7 L/kg était signalée « sous la plage »). La borne basse passe à 0,5 L/kg ; la plage ne sert plus
  qu'à repérer les valeurs absurdes.
- **Ajouter la durée** fait passer la détection de 66 % à 79 %, et de 41 % à 70 % pour +10–20 % d'eau.
- **L'Isolation Forest** promis dans le rapport a été testé honnêtement : par productrice (peu d'historique),
  il fait moins bien que la règle physique ; entraîné une fois sur toutes les productrices simulées (« commun »)
  et limité au sens dilution, il s'en approche (0,94 contre 0,95). Le backend utilise la règle « ratio + débit »
  par défaut ; `ANOMALIE_METHODE=iforest` active l'Isolation Forest commun (`ia/entrainer_iforest.py`).
- Une dilution de moins de 10 % reste difficile à voir : le verdict reste **indicatif**, jamais une preuve.

**Avec les vraies données** : exporter les distillations (`productrice,produit,fleurs_kg,eau_kg,duree_h`),
puis `python ia/entrainer_iforest.py --csv distillations.csv` et recaler `SEUIL_RATIO_DEBIT` / `SEUIL_IFOREST`
(`backend/app/config.py`) pour garder environ 5 % de fausses alertes.

**Limite** : la durée mesurée va de l'appui sur le bouton (fleurs pesées) à la pesée de l'eau ; elle inclut
la mise en route. Une productrice qui laisse le bidon longtemps avant de le peser aura un débit apparent plus bas
(jamais une fausse alerte de dilution, mais une dilution moins visible).

## 2. Prix à partir de prix publics

`ia/donnees/prix_publics.csv` : 31 prix relevés sur Internet, chacun avec son lien — presse tunisienne
(La Presse, Assabah News, Sky News Arabia, Kapitalis, Asharq Al-Awsat, Zajel/Anadolu, Turess), boutiques
artisanales tunisiennes (Seniatna, Jardins Sidi Amor, Miels Épiceries, Souk El Kahina), supermarchés en ligne
(Savanna, Founa) et épiceries européennes (El Barka, Beit El Mouna, Souk Oriental, Épicerie Sabah).
Prix en euros convertis à 3,40 DT/€ (à mettre à jour).

Modèle (`python ia/modele_prix.py`) :
`log(prix/L) = base(produit) + effet(canal) − 0,47 × log(volume en L) + 7,6 %/an`.
Erreur médiane en validation croisée (leave-one-out) : **21 %**, contre 54 % sans modèle (prix moyen).

Prix prédits pour 2026 (DT) :

| | Vente directe, 1 L | Boutique en ligne, bouteille 250 ml | Supermarché (industriel), 1 L |
|---|---|---|---|
| ماء الزهر | 31 | 15 | 13 |
| ماء الورد | 39 | 19 | 16 |
| ماء العطرشية | 23 | 11 | 9 |

![Prix publics par canal](../ia/resultats/prix_publics.png)

Utilisation :
- **prix de référence** quand aucune productrice n'a signalé de prix au souk depuis 7 jours (avant : un prix fixe) ;
- **petites bouteilles** : le prix conseillé d'une bouteille de 250 ml tient compte du prix au litre plus élevé ;
- écran **وين نبيع** : bloc « السوم في البلايص الأخرى » (vente directe / bouteille 250 ml en ligne / industriel).

Les relevés au souk et les ventes de l'enquête Kobo s'ajoutent au CSV (canal `direct`) : relancer le script.

## 3. Saison de la demande (Google Trends)

Exports réels (Tunisie, déc. 2021 → oct. 2026) dans `ia/donnees/trends/` : un fichier « intérêt au fil du temps »
et un fichier « intérêt par région » pour « ماء الزهر », « ماء الورد » et « ماء العطرشية ».
`python ia/tendances.py` → `backend/app/modeles/saisonnalite.json` et `ia/resultats/saisonnalite_trends.png`.

Chez Google Trends, **0 veut dire « pas assez de recherches »**, pas « aucune demande » :
- ماء الزهر et ماء الورد (séries pleines) : un 0 isolé est un trou de données, ignoré ;
- ماء العطرشية (78 % de zéros, série creuse) : le fait d'apparaître un mois donné est le signal, les 0 sont gardés.
Le dernier mois de l'export (nov. 2026, incomplet) est ignoré.

| Produit | Mois forts (≥ 1,3 × la moyenne) | Gouvernorats qui cherchent le plus |
|---|---|---|
| ماء الزهر | avril (1,45), mai (1,31) | Sidi Bouzid, Béja, Jendouba, Sfax, Nabeul |
| ماء الورد | avril (1,32), mai (1,45) ; été au-dessus de la moyenne (mariages) | Tataouine, Jendouba, Kébili, Siliana, Sidi Bouzid |
| ماء العطرشية | avril, mai, octobre (série creuse : à prendre avec prudence) | Médenine, Jendouba, Kairouan, La Manouba, Ariana |

![Saisonnalité des recherches](../ia/resultats/saisonnalite_trends.png)

Ce qu'on en retient :
- Les recherches culminent **pendant la saison de distillation** (avril–mai), chaque année, alors que le Ramadan s'est
  déplacé d'avril (2022) à février–mars (2026) : le pic suit la récolte plus que le Ramadan. Cinq ans ne suffisent pas
  à séparer proprement les deux effets.
- Les gouvernorats qui cherchent le plus **ne produisent pas** (Sidi Bouzid, Béja, Jendouba, sud) : ce sont des
  clients à viser avec la boutique en ligne et la livraison, plutôt que le souk local.
- L'indice mesure la part relative des recherches, pas des volumes de vente.

Utilisation dans l'appli :
- conseil « vendre / garder » : hors des pics du calendrier, « بيعي توا » pendant un mois fort et « خلّي شوية » le mois
  d'avant ;
- écran **وين نبيع** : bloc « 🔎 شكون يلوّج عليه في الإنترنت » (mois forts et gouvernorats, lus à voix haute).

Mettre à jour une fois par an : refaire les 6 exports, les ranger sous `<produit>_temps.csv` / `<produit>_regions.csv`,
relancer le script.

## 4. Sol du village (SoilGrids + SOTWIS-Tunisia) quand il n'y a pas d'analyse

L'écran « أرضي » évalue le sol avec un **système expert** : 6 valeurs d'une analyse de laboratoire comparées à des seuils
sourcés par culture (`backend/app/services/sol.py`, seuils À CALIBRER). Pas de modèle d'apprentissage : il faudrait
de nombreuses analyses reliées aux résultats des arbres, qui n'existent pas encore.

Pour une productrice **sans analyse**, l'écran montre une **estimation**, toujours présentée comme telle
(« هذا تقدير من خرايط التربة… اعملي تحليل ») et **jamais en rouge** (au plus orange : « faites l'analyse ») :

| Source | Échelle | Ce qu'elle apporte | Script |
|---|---|---|---|
| SoilGrids 2.0 (ISRIC) | 250 m | pH (avec fourchette 5–95 %), matière organique, texture | `ia/sol_soilgrids.py` (à lancer sur un PC, API bêta) |
| **SOTWIS-Tunisia v1.0** (ISRIC, Batjes 2010, CC BY 3.0) | 1/1 000 000 | **salinité (CEe), sodium (ESP), calcaire total**, type de sol FAO, réserve en eau ; et pH / MO / texture si SoilGrids manque | `ia/sol_sotwis.py` (fait : `backend/app/modeles/sol_sotwis.json`) |

SOTWIS : moyenne 0–40 cm, pondérée par la part de chaque sol dans l'unité cartographique. Résultats pour les villages :

| Village(s) | Unité | Sol dominant | Profils mesurés | pH | CEe (dS/m) | ESP | Calcaire total |
|---|---|---|---|---|---|---|---|
| Nabeul, Dar Chaabane, Béni Khiar, Hammamet | TN34 | Solonchak (salé) | **0 %** | 8,1 | 18 | 47 % | 11 % |
| Korba | TN94 | Luvisol | 70 % | 7,8 | 1,2 | 2 % | 16 % |
| Menzel Temime | TN95 | Luvisol | 100 % | 8,4 | 1,8 | 8 % | 20 % |
| Grombalia | TN82 | Vertisol | 100 % | 7,9 | 15,5 | 76 % | 26 % |
| Soliman | TN84 | Solonchak | 100 % | 8,1 | 18 | 27 % | 27 % |

**Lecture honnête.** À 1/1 000 000, une unité couvre des centaines de km² : la zone de Nabeul est classée « sols salés »
parce que les sebkhas et la plaine côtière dominent l'unité, et elle n'est décrite que par des **profils synthétiques**
(aucune mesure). Les jardins de bigaradiers n'y sont évidemment pas tous à 18 dS/m. L'appli affiche donc ces valeurs comme
des **risques de la région** (« في المنطقة فما أراضي مالحة : اعملي تحليل الملوحة قبل كل شي »), avec la part de profils
mesurés (« ⚠️ تقدير ضعيف » quand elle est nulle). Leur vraie utilité : dire **quelle analyse faire en priorité** —
à Nabeul, la salinité et le sodium ; à Menzel Temime, le calcaire.

Données brutes (18 Mo, non versionnées) : « SOTER-based soil parameter estimates (SOTWIS) for Tunisia », data.isric.org.
Recalculer : `pip install pyshp shapely`, puis `python ia/sol_sotwis.py chemin/vers/SOTWIS_TN`.
SoilGrids (pH, MO, texture plus fins) : `python ia/sol_soilgrids.py` sur un PC ; sans lui, SOTWIS sert de base.

## 5. Arrosage avec la météo (Open-Meteo)

Le serveur lit pour le village de la productrice l'évapotranspiration de référence ET0 et la pluie des 7 derniers
jours, et la pluie annoncée sur 48 h (Open-Meteo, gratuit, sans clé, CC BY 4.0). Bilan FAO-56 :
besoin = Kc × ET0 (Kc bigaradier 0,70, rosier et géranium 0,80 — À CALIBRER), pluie utile = 80 % de la pluie.
- Capteur « sec » + ≥ 5 mm annoncés (probabilité ≥ 60 %) → « استنّي، المطر جاي » et le boîtier **ne dit pas** « اسقي ».
- Capteur « sec » sans pluie → « اسقي الشجر : تقريب N لتر لكل شجرة » (3 jours de besoin × surface par plant).
- Sans capteur : conseil d'après le bilan seul (déficit ≥ 20 mm sur 7 jours).
- Sans réseau : conseil du capteur seul, comme avant. Tests : `backend/tests/test_meteo.py` (Open-Meteo simulé).

## Sources

- Rendement 600 L/t : Middle East Eye, *White gold: Why Tunisians love floral waters*.
- 16 kg → 16 L à Nabeul : Africanews, *Orange blossom water brings pride, flavour to Tunisia* (avril 2023).
- « en moyenne 1 L d'eau par kg de fleurs » : fiches produits Terre Exotique et Beit El Mouna.
- Prix : liens dans `ia/donnees/prix_publics.csv`.
- SOTWIS-Tunisia : Batjes N.H. (2010), *Soil property estimates for Tunisia derived from SOTER and WISE (SOTWIS-Tunisia, ver. 1.0)*, ISRIC Report 2010/01, CC BY 3.0.
- SoilGrids 2.0 : Poggio et al. (2021), *SOIL* 7, 217–240 ; https://rest.isric.org (API bêta).
- FAO-56 : Allen et al., *Crop evapotranspiration*, FAO Irrigation and Drainage Paper 56 (1998), tableau 12.
- Open-Meteo : https://open-meteo.com/en/docs
