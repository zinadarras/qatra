"""Configuration du backend Qatra (variables d'environnement + paramètres métier).

Les paramètres métier marqués « À CALIBRER » sont des hypothèses de départ :
ils doivent être remplacés par les valeurs relevées sur le terrain
(entretiens productrices, relevés de prix au souk).
"""
import os
from datetime import date


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).lower() in {"1", "true", "yes", "oui"}


DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./zhar.db")
MQTT_HOST = os.getenv("MQTT_HOST", "localhost")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_ENABLED = _bool("MQTT_ENABLED", True)
MQTT_USER = os.getenv("MQTT_USER", "")          # vide = broker sans mot de passe (développement)
MQTT_PASSWORD = os.getenv("MQTT_PASSWORD", "")
# Une session d'atelier (jeton gardé par le téléphone) expire après ce nombre de jours sans être recréée.
SESSION_JOURS = int(os.getenv("SESSION_JOURS", "90"))
MQTT_TOPIC_ROOT = os.getenv("MQTT_TOPIC_ROOT", "zhar/ktr")
MQTT_VERGER_ROOT = os.getenv("MQTT_VERGER_ROOT", "zhar/vrg")  # capteurs d'humidité du verger
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "http://localhost:5173")
SEED_DEMO = _bool("SEED_DEMO", False)
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")

# Voix tunisienne synthétique (Azure Speech). Sans clé, l'atelier garde la voix du téléphone.
AZURE_SPEECH_KEY = os.getenv("AZURE_SPEECH_KEY", "")
AZURE_SPEECH_REGION = os.getenv("AZURE_SPEECH_REGION", "westeurope")
VOIX_NOM = os.getenv("VOIX_NOM", "ar-TN-ReemNeural")  # voix de femme ; ar-TN-HediNeural = voix d'homme
VOIX_VITESSE = os.getenv("VOIX_VITESSE", "-10%")
VOIX_CACHE = os.getenv("VOIX_CACHE", "./voix_cache")

# --- Produits ---------------------------------------------------------------
PRODUITS = {
    "zhar": {"ar": "ماء الزهر", "fr": "Eau de fleur d'oranger (bigaradier)"},
    "ward": {"ar": "ماء الورد", "fr": "Eau de rose"},
    "atarchia": {"ar": "ماء العطرشية", "fr": "Eau de géranium"},
}

# --- Ratio eau / fleurs (litres d'eau florale par kg de fleurs) -------------
# À CALIBRER : plage « normale » par produit. Un ratio au-dessus de la plage
# peut signaler une eau trop diluée ; en dessous, une mesure erronée.
# Bas de plage abaissé à 0,5 : on publie 0,6 L/kg en distillerie (600 L par tonne) et ~1 L/kg chez
# une productrice de Nabeul ; la plage fixe ne sert qu'à repérer les valeurs absurdes. La vraie
# détection se fait par rapport à l'historique de CHAQUE productrice (voir docs/ia.md).
RATIO_ATTENDU = {
    "zhar": (0.5, 1.3),
    "ward": (0.5, 1.3),
    "atarchia": (0.5, 1.5),
}

# --- Détection d'une eau possiblement diluée (étude : ia/simulation_dilution.py) ---------------
# ratio_debit : écart vers le haut du ratio + du débit apparent (meilleur score de l'étude, AUC ≈ 0,95)
# iforest     : Isolation Forest commun entraîné sur des distillations simulées (AUC ≈ 0,93)
ANOMALIE_METHODE = os.getenv("ANOMALIE_METHODE", "ratio_debit")
SEUIL_RATIO_DEBIT = 3.0   # ≈ 5 % de fausses alertes sur des distillations honnêtes simulées (À CALIBRER)
SEUIL_IFOREST = 0.54      # idem pour l'Isolation Forest

# --- Température de l'eau de refroidissement (°C) ---------------------------
# À CALIBRER : au-delà, la condensation se dégrade → « بدّلي الماء ».
TEMP_REFROIDISSEMENT_MAX = float(os.getenv("TEMP_REFROIDISSEMENT_MAX", "45"))

# --- Prix (DT par litre) ---------------------------------------------------
# À CALIBRER : prix par défaut utilisés tant qu'aucun prix de référence
# n'a été signalé par les productrices pour les 7 derniers jours.
PRIX_DEFAUT_LITRE = {"zhar": 30.0, "ward": 25.0, "atarchia": 20.0}
# Coût de revient estimé par litre (fleurs + gaz + bouteille + étiquette).
COUT_REVIENT_LITRE = {"zhar": 18.0, "ward": 15.0, "atarchia": 12.0}
MARGE_PLANCHER = 1.10  # prix plancher = coût de revient × 1,10

# --- Pics de demande ----------------------------------------------------------
# Dates approximatives (calendrier lunaire) : à vérifier chaque année.
PICS_DEMANDE = [
    {"nom": "رمضان", "debut": date(2027, 2, 7), "fin": date(2027, 3, 8)},
    {"nom": "عيد الفطر", "debut": date(2027, 3, 9), "fin": date(2027, 3, 11)},
    {"nom": "عيد الأضحى", "debut": date(2027, 5, 15), "fin": date(2027, 5, 18)},
    {"nom": "موسم الأعراس", "debut": date(2027, 6, 15), "fin": date(2027, 9, 15)},
]
FENETRE_STOCKAGE_JOURS = 45  # conseiller de stocker si un pic arrive dans ce délai
HAUSSE_PIC = 0.20  # hausse de prix attendue pendant un pic (À CALIBRER)

# --- Débouchés (écran « وين نبيع ») ------------------------------------------
# Repères généraux, à enrichir avec l'enquête terrain : aucun prix n'est inventé ici,
# les prix affichés viennent des relevés au souk et des ventes de l'enquête.
CANAUX = [
    {"id": "souk", "enquete": "souk", "ar": "السوق الأسبوعي", "fr": "Souk hebdomadaire",
     "conseil_ar": "بيعي بالقارورة للناس مباشرة. شوفي السوم في السوق قبل ما تخرجي.",
     "conseil_fr": "Vente au détail, à la bouteille. Comparez les prix des souks ci-dessous."},
    {"id": "intermediaire", "enquete": "intermediaire", "ar": "الجمّاع (الوسيط)", "fr": "Intermédiaire",
     "conseil_ar": "يشري الكل مرة وحدة أما بسوم أقل. قارني سومو مع سوم السوق قبل ما تبيعي.",
     "conseil_fr": "Il achète tout d'un coup mais moins cher : comparez avec le prix au souk avant d'accepter."},
    {"id": "patissier", "enquete": "patissier", "ar": "الحلواجية", "fr": "Pâtissiers",
     "conseil_ar": "يشريو بالكمية قبل رمضان والأعياد والأعراس. اعرضي بيدون من 1 لـ 5 لتر.",
     "conseil_fr": "Achats en quantité avant Ramadan, les fêtes et les mariages. Proposez des bidons de 1 à 5 L."},
    {"id": "herboristerie", "enquete": "magasin", "ar": "العطّارة والصيدليات", "fr": "Herboristeries et parapharmacies",
     "conseil_ar": "يحبّو قوارير صغار نظاف بإتيكة واضحة. الكود QR يطمّنهم على الصفاء.",
     "conseil_fr": "Petites bouteilles propres et bien étiquetées ; la fiche QR rassure sur la pureté."},
    {"id": "hotel", "enquete": "magasin", "ar": "النزل والحمّامات", "fr": "Hôtels et spas",
     "conseil_ar": "طلبيات منتظمة في موسم السياحة. لازم كمية ثابتة كل شهر.",
     "conseil_fr": "Commandes régulières en saison touristique ; il faut pouvoir livrer une quantité stable."},
    {"id": "diaspora", "enquete": "diaspora", "ar": "التوانسة في الخارج", "fr": "Diaspora",
     "conseil_ar": "العايلة اللي تجي في الصيف تهز معاها. الطلبية من البوتيك تسهّل.",
     "conseil_fr": "Les familles en visite l'été emportent des bouteilles ; la boutique en ligne permet de commander avant."},
    {"id": "neroli", "enquete": None, "ar": "معامل النيرولي", "fr": "Distilleries de néroli",
     "conseil_ar": "يشريو النوّار الطري موش الماء. قارني سوم النوّار مع اللي تربحيه بالتقطير.",
     "conseil_fr": "Elles achètent surtout la fleur fraîche, pas l'eau : comparez ce prix avec ce que rapporte la distillation."},
]

# Point de collecte Bluetooth (page /collecte) : clé partagée par la coopérative. Vide = fermé.
COLLECTE_CLE = os.getenv("COLLECTE_CLE", "")

# Météo du verger (Open-Meteo, sans clé). false = conseils du capteur seul (tests, pas de réseau).
METEO_ACTIVE = os.getenv("METEO_ACTIVE", "true").lower() == "true"
