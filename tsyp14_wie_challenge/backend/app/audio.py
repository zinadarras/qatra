"""Numéros des messages vocaux stockés sur la carte SD du DFPlayer Mini.

Fichiers /mp3/0001.mp3, 0002.mp3, ... enregistrés par des femmes de la région,
en dialecte. Ce tableau est la référence commune backend ⇄ firmware
(voir firmware/include/audio.h et docs/audio.md).
"""
DEBUT = {"zhar": 1, "ward": 2, "atarchia": 3}  # « بدينا تقطيرة ... »
CHANGER_EAU = 4        # « بدّلي الماء، الماء سخون »
PESER_EAU = 5          # « كملت التقطيرة؟ حطّي الماء على الميزان واضغطي »
EAU_ENREGISTREE = 6    # « تسجّل الماء، يعطيك الصحة »
BALANCE_VIDE = 7       # « حطّي الفلور على الميزان »
HORS_LIGNE = 8         # « ما فماش كونكسيون، المعطيات محفوظة »
DECIDER = 9            # « التقطيرة كملت، شوفي التليفون باش تقرري »
ARROSER = 10           # « اسقي الشجر » (module verger, priorité 2)
ERREUR = 11            # « عاودي من فضلك »
TARE_ENREGISTREE = 12  # « تسجّل وزن البيدون الفارغ »
COMMANDE_RECUE = 13    # « جاتك طلبية جديدة »

# Texte de chaque message (référence pour l'enregistrement ou la voix synthétique : python -m app.voix --boitier)
TEXTES = {
    1: "بدينا تقطيرة الزهر",
    2: "بدينا تقطيرة الورد",
    3: "بدينا تقطيرة العطرشية",
    4: "بدّلي الماء، الماء سخون",
    5: "كمّلت التقطيرة؟ حطّي الماء على الميزان واضغطي",
    6: "تسجّل الماء، يعطيك الصحة",
    7: "حطّي الفلور على الميزان",
    8: "ما فماش كونكسيون، المعطيات محفوظة",
    9: "التقطيرة كمّلت، شوفي التليفون باش تقرّري",
    10: "اسقي الشجر",
    11: "عاودي من فضلك",
    12: "تسجّل وزن البيدون الفارغ",
    13: "جاتك طلبية جديدة",
}
