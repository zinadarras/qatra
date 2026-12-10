"""Qualité du sol et arrosage : règles simples et transparentes, par culture.

Chaque critère de l'analyse de laboratoire reçoit un feu (vert / orange / rouge) et un conseil
en dialecte. Les seuils sont des points de départ À CALIBRER avec un agronome (CRDA, vulgarisation
agricole) et les analyses réelles des vergers de Nabeul. Sources des seuils de départ :
- salinité des agrumes : FAO, Irrigation and Drainage Paper 29, seuil CEe ≈ 1,3 dS/m pour l'oranger
  (−13 % de rendement par dS/m au-delà) ;
- pH : plages courantes de la littérature horticole (agrumes 6–7,5 ; rosier 6–7 ; géranium rosat 5,5–7) ;
- matière organique, phosphore Olsen, potassium échangeable, calcaire actif : grilles d'interprétation
  agronomiques usuelles.
Ce sont des conseils indicatifs ; ils ne remplacent pas l'avis du laboratoire ou d'un agronome.
"""
from __future__ import annotations

import json
import logging
from functools import lru_cache
from pathlib import Path
from types import SimpleNamespace
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audio, config
from ..models import Boitier, Productrice
from ..models_sol import AnalyseSol, CapteurVerger, MesureVerger

log = logging.getLogger("zhar.sol")

CULTURES = {
    "zhar": {"ar": "شجر القارص", "fr": "bigaradier (fleur d'oranger)"},
    "ward": {"ar": "الورد", "fr": "rosier"},
    "atarchia": {"ar": "العطرشية", "fr": "géranium rosat"},
}

# --- Seuils (À CALIBRER) -------------------------------------------------------------------
# pH : (rouge si < a, orange si < b, vert jusqu'à c, orange jusqu'à d, rouge au-delà)
PH = {"zhar": (5.0, 6.0, 7.5, 8.3), "ward": (5.0, 6.0, 7.0, 7.8), "atarchia": (5.0, 5.5, 7.0, 7.8)}
# Salinité CEe (dS/m) : vert jusqu'à v, orange jusqu'à o, rouge au-delà
CE = {"zhar": (1.3, 2.5), "ward": (1.5, 3.0), "atarchia": (2.0, 4.0)}
# Calcaire actif (%) : le bigaradier (porte-greffe classique des sols calcaires) le supporte mieux
CALCAIRE = {"zhar": (12.0, 20.0), "ward": (8.0, 15.0), "atarchia": (8.0, 15.0)}
MO = (1.0, 2.0)      # matière organique % : rouge < 1, orange < 2, vert ≥ 2
P_OLSEN = (8.0, 15.0)  # mg/kg : rouge < 8, orange < 15
K_ECH = (100.0, 200.0)  # mg/kg : rouge < 100, orange < 200

# Humidité du sol (capteur capacitif, % volumique) — À CALIBRER par type de sol
HUMIDITE_SEC = 18.0
HUMIDITE_TROP = 40.0
DELAI_ALERTE = timedelta(hours=12)  # le boîtier ne répète pas « اسقي الشجر » plus d'une fois en 12 h
ANALYSE_VALIDE_JOURS = 400  # au-delà, refaire l'analyse

NIVEAUX = ("vert", "orange", "rouge")


@dataclass
class Critere:
    cle: str
    nom_ar: str
    nom_fr: str
    valeur: float
    unite: str
    niveau: str
    conseil_ar: str
    conseil_fr: str

    def dict(self) -> dict:
        return self.__dict__.copy()


def _ph(culture: str, v: float) -> tuple[str, str, str]:
    a, b, c, d = PH[culture]
    if b <= v <= c:
        return "vert", "الـ pH مزيان.", "pH adapté."
    if v > c:
        niveau = "orange" if v <= d else "rouge"
        return (niveau, "التربة فيها برشا جير. زيدي السماد العضوي (الغبار) واسألي الإرشاد الفلاحي على سماد مناسب.",
                "Sol trop alcalin : apporter de la matière organique ; engrais adaptés à demander à la vulgarisation.")
    niveau = "orange" if v >= a else "rouge"
    return (niveau, "التربة حامضة شوية. اسألي الإرشاد الفلاحي قبل ما تزيدي حتى شي.",
            "Sol acide : demander conseil avant tout amendement.")


def _ce(culture: str, v: float) -> tuple[str, str, str]:
    vert, orange = CE[culture]
    if v <= vert:
        return "vert", "التربة موش مالحة.", "Salinité faible."
    niveau = "orange" if v <= orange else "rouge"
    return (niveau, "التربة مالحة. اسقي بالماء الحلو إذا تنجمي، وما تزيديش السماد الكيميائي برشا.",
            "Sol salé : irriguer avec une eau peu salée si possible, limiter les engrais minéraux.")


def _calcaire(culture: str, v: float) -> tuple[str, str, str]:
    vert, orange = CALCAIRE[culture]
    if v <= vert:
        return "vert", "الجير ما يقلقش.", "Calcaire actif sans risque."
    niveau = "orange" if v <= orange else "rouge"
    return (niveau, "برشا جير: الورق ينجم يصفار. اسألي الإرشاد الفلاحي على الحديد (الشيلات).",
            "Calcaire actif élevé : risque de chlorose ferrique, demander un apport de fer chélaté adapté.")


def _seuil_bas(v: float, rouge: float, orange: float, ar_bas: str, fr_bas: str, ar_ok: str, fr_ok: str):
    if v >= orange:
        return "vert", ar_ok, fr_ok
    return ("orange" if v >= rouge else "rouge"), ar_bas, fr_bas


def evaluer(a: AnalyseSol) -> list[Critere]:
    c = a.culture if a.culture in CULTURES else "zhar"
    sortie: list[Critere] = []

    def ajouter(cle, nom_ar, nom_fr, valeur, unite, verdict):
        if valeur is not None:
            sortie.append(Critere(cle, nom_ar, nom_fr, round(valeur, 2), unite, *verdict))

    ajouter("ph", "الحموضة", "pH", a.ph, "", _ph(c, a.ph) if a.ph is not None else None)
    ajouter("ce", "الملوحة", "Salinité (CEe)", a.ce_ds_m, "dS/m", _ce(c, a.ce_ds_m) if a.ce_ds_m is not None else None)
    ajouter("mo", "المادة العضوية", "Matière organique", a.mo_pct, "%",
            _seuil_bas(a.mo_pct, *MO, "التربة فقيرة. زيدي الغبار ولا السماد العضوي في الخريف.",
                       "Sol pauvre : apporter fumier ou compost en automne.",
                       "المادة العضوية مزيانة.", "Matière organique correcte.") if a.mo_pct is not None else None)
    ajouter("p", "الفسفور", "Phosphore (Olsen)", a.p_ppm, "mg/kg",
            _seuil_bas(a.p_ppm, *P_OLSEN, "التربة ناقصها فسفور. اسألي الإرشاد الفلاحي على السماد المناسب.",
                       "Phosphore faible : fertilisation à définir avec un conseiller.",
                       "الفسفور كافي.", "Phosphore suffisant.") if a.p_ppm is not None else None)
    ajouter("k", "البوتاس", "Potassium échangeable", a.k_ppm, "mg/kg",
            _seuil_bas(a.k_ppm, *K_ECH, "التربة ناقصها بوتاس. اسألي الإرشاد الفلاحي على السماد المناسب.",
                       "Potassium faible : fertilisation à définir avec un conseiller.",
                       "البوتاس كافي.", "Potassium suffisant.") if a.k_ppm is not None else None)
    ajouter("calcaire", "الجير", "Calcaire actif", a.calcaire_actif_pct, "%",
            _calcaire(c, a.calcaire_actif_pct) if a.calcaire_actif_pct is not None else None)
    return sortie


def niveau_global(criteres: list[Critere]) -> str:
    if not criteres:
        return "vert"
    return max((x.niveau for x in criteres), key=NIVEAUX.index)


def etat_humidite(h: float | None) -> tuple[str, str, str]:
    if h is None:
        return "inconnu", "ما فماش قياس من الجنان.", "Pas de mesure du verger."
    if h < HUMIDITE_SEC:
        return "sec", "التربة شايحة: اسقي الشجر.", "Sol sec : arroser."
    if h > HUMIDITE_TROP:
        return "humide", "التربة فيها برشا ماء: ما تسقيش توّا.", "Sol très humide : ne pas arroser maintenant."
    return "ok", "الرطوبة مزيانة: ما يلزمش سقي توّا.", "Humidité correcte : pas besoin d'arroser."


# --- Estimation du sol du village (SoilGrids, ia/sol_soilgrids.py) -------------------------
SOILGRIDS = Path(__file__).resolve().parents[1] / "modeles" / "sol_villages.json"
VILLAGES_AR = {"nabeul": "نابل", "dar chaabane": "دار شعبان", "beni khiar": "بني خيار", "korba": "قربة",
               "menzel temime": "منزل تميم", "hammamet": "الحمامات", "grombalia": "قرمبالية", "soliman": "سليمان"}


@lru_cache(maxsize=1)
def _soilgrids() -> dict:
    try:
        return json.loads(SOILGRIDS.read_text(encoding="utf-8")).get("villages", {})
    except (OSError, ValueError):
        return {}


def texture(argile: float | None, sable: float | None) -> tuple[str, str, str] | None:
    """Classe de texture simplifiée et conseil d'arrosage (sable : retient peu l'eau ; argile : la garde longtemps)."""
    if argile is None or sable is None:
        return None
    if sable >= 70:
        return ("رملية", "التربة رملية: الماء يهبط بالزربة. اسقي شوية شوية وبالحق أكثر.",
                "Sol sableux : retient peu l'eau, arroser plus souvent en petites quantités.")
    if argile >= 40:
        return ("طينية", "التربة طينية: تشدّ الماء برشا. ما تكثّريش السقي باش العروق ما تتعفّنش.",
                "Sol argileux : garde l'eau longtemps, éviter les excès d'arrosage.")
    return ("متوسطة", "التربة متوسطة: تشدّ الماء مزيان.", "Sol de texture moyenne : bonne réserve en eau.")


SOTWIS = Path(__file__).resolve().parents[1] / "modeles" / "sol_sotwis.json"


@lru_cache(maxsize=1)
def _sotwis() -> dict:
    try:
        return json.loads(SOTWIS.read_text(encoding="utf-8")).get("villages", {})
    except (OSError, ValueError):
        return {}


def risques_region(e: dict, culture: str) -> list[dict]:
    """Risques de la région d'après SOTWIS (carte au 1/1 000 000) : jamais « rouge », car ce n'est pas la parcelle.
    Ils disent quelle analyse faire en priorité."""
    r = []

    def ajouter(cle, nom_ar, nom_fr, valeur, unite, alerte, ar, fr, ar_ok, fr_ok):
        if valeur is not None:
            r.append({"cle": cle, "nom_ar": nom_ar, "nom_fr": nom_fr, "valeur": valeur, "unite": unite,
                      "niveau": "orange" if alerte else "vert", "conseil_ar": ar if alerte else ar_ok,
                      "conseil_fr": fr if alerte else fr_ok})

    ce = e.get("ce_ds_m")
    ajouter("ce", "الملوحة في المنطقة", "Salinité (région)", ce, "dS/m",
            ce is not None and ce > CE.get(culture, CE["zhar"])[0],
            "في المنطقة فما أراضي مالحة. اعملي تحليل الملوحة قبل كل شي، واسقي بالماء الحلو إذا تنجمي.",
            "Sols salés dans la région : faire d'abord une analyse de salinité ; irriguer à l'eau douce si possible.",
            "ما فماش ملوحة كبيرة في المنطقة.", "Pas de salinité marquée dans la région.")
    esp = e.get("esp_pct")
    ajouter("esp", "الصوديوم في المنطقة", "Sodium échangeable (région)", esp, "%", esp is not None and esp >= 15,
            "التربة في المنطقة فيها صوديوم: الماء يدخل بالشوية. زيدي السماد العضوي واسألي الإرشاد على الجبس.",
            "Sols sodiques dans la région : infiltration lente ; matière organique, gypse à discuter avec un conseiller.",
            "الصوديوم عادي.", "Sodium normal.")
    cal = e.get("calcaire_total_pct")
    if culture == "zhar":
        ar, fr = ("التربة جيرية. شجر القارص يتحمّل الجير، أما إذا الورق يصفار اسألي الإرشاد على سماد فيه الحديد.",
                  "Sol calcaire : le bigaradier le tolère ; si les feuilles jaunissent, demander un engrais à base de fer.")
    else:
        ar, fr = ("التربة جيرية: الورق ينجم يصفار (نقص الحديد). اسألي الإرشاد على سماد فيه الحديد.",
                  "Sol calcaire : risque de jaunissement (carence en fer) ; demander un engrais à base de fer.")
    ajouter("calcaire_total", "الجير في المنطقة", "Calcaire total (région)", cal, "%", cal is not None and cal >= 15,
            ar, fr, "الجير معقول.", "Calcaire modéré.")
    return r


def estimation_village(village: str | None, culture: str) -> dict | None:
    """Estimation régionale quand il n'y a pas d'analyse de laboratoire :
    SoilGrids (250 m) pour pH, matière organique et texture ; SOTWIS-Tunisia (1/1 000 000) pour les risques
    de salinité, de sodium et de calcaire. Sans SoilGrids, SOTWIS fournit aussi pH, matière organique et texture."""
    cle = (village or "").strip().lower()
    sg, so = _soilgrids().get(cle), _sotwis().get(cle)
    if not sg and not so:
        return None
    base = sg or so
    faux = SimpleNamespace(culture=culture, ph=base.get("ph"), mo_pct=base.get("mo_pct"), ce_ds_m=None, p_ppm=None,
                           k_ppm=None, calcaire_actif_pct=None)
    # Une estimation n'est jamais un verdict « rouge » sur la parcelle : au plus « orange » (faire l'analyse)
    crit = [Critere(**{**x.dict(), "niveau": "orange" if x.niveau == "rouge" else x.niveau}) for x in evaluer(faux)]
    risques = risques_region(so, culture) if so else []
    t = texture(base.get("argile_pct"), base.get("sable_pct"))
    sources = (["SoilGrids (ISRIC, 250 م)"] if sg else []) + (["SOTWIS-Tunisia (ISRIC 2010)"] if so else [])
    return {
        "village": VILLAGES_AR.get(cle, base.get("nom", village)), "culture": culture,
        "culture_ar": CULTURES.get(culture, {}).get("ar", culture),
        "source": " + ".join(sources), "niveau": niveau_global(crit), "criteres": [x.dict() for x in crit],
        "risques": risques,
        "ph_bas": sg.get("ph_bas") if sg else None, "ph_haut": sg.get("ph_haut") if sg else None,
        "argile_pct": base.get("argile_pct"), "sable_pct": base.get("sable_pct"),
        "texture_ar": t[0] if t else None, "texture_conseil_ar": t[1] if t else None,
        "texture_conseil_fr": t[2] if t else None,
        "sol_ar": so.get("sol_ar") if so else None, "sol_fr": so.get("sol_fr") if so else None,
        "mesures_pct": so.get("fiabilite_pct") if so else None,
        "reserve_eau_mm": so.get("reserve_eau_mm") if so else None,
    }


# --- Ingestion MQTT -------------------------------------------------------------------------
def _nombre(v, mini: float, maxi: float) -> float | None:
    return round(float(v), 2) if isinstance(v, (int, float)) and mini <= v <= maxi else None


def traiter_message_verger(db: Session, topic: str, payload) -> list[tuple[str, dict]]:
    """zhar/vrg/<capteur>/up/mesure {"sol_pct": 22.5, "t_air": 27.1, "h_air": 55, "batt_v": 3.9}

    Si le sol est sec, le boîtier قطّار ذكي de la productrice dit « اسقي الشجر » (au plus une fois en 12 h).
    """
    parties = topic.split("/")
    if len(parties) != 5 or parties[3] != "up" or parties[4] != "mesure":
        return []
    capteur = db.get(CapteurVerger, parties[2])
    if capteur is None:
        log.warning("capteur de verger inconnu : %s (python -m app.admin verger)", parties[2])
        return []
    try:
        data = payload if isinstance(payload, dict) else json.loads(payload)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return []
    maintenant = datetime.now(timezone.utc)
    retard = data.get("retard_min")  # mesure gardée par le capteur pendant une coupure Wi-Fi
    retard = int(retard) if isinstance(retard, (int, float)) and 0 < retard <= 7 * 24 * 60 else 0
    ts_mesure = maintenant - timedelta(minutes=retard)
    m = MesureVerger(capteur_id=capteur.id, ts=ts_mesure,
                     humidite_sol_pct=_nombre(data.get("sol_pct"), 0, 100),
                     temp_air_c=_nombre(data.get("t_air"), -20, 60),
                     hum_air_pct=_nombre(data.get("h_air"), 0, 100))
    db.add(m)
    capteur.vu_le = maintenant
    capteur.batterie_v = _nombre(data.get("batt_v"), 0, 10) or capteur.batterie_v

    cmds: list[tuple[str, dict]] = []
    etat, _, _ = etat_humidite(m.humidite_sol_pct)
    derniere = capteur.alerte_arrosage_le
    if derniere is not None and derniere.tzinfo is None:
        derniere = derniere.replace(tzinfo=timezone.utc)
    pluie = False
    if etat == "sec" and not retard:
        from . import meteo
        prod = db.get(Productrice, capteur.productrice_id)
        b = meteo.bilan_village(prod.village if prod else None, capteur.culture or "zhar")
        pluie = bool(b and b.pluie_annoncee)
    if etat == "sec" and not retard and not pluie and (derniere is None or maintenant - derniere >= DELAI_ALERTE):
        boitiers = db.scalars(select(Boitier.id).where(Boitier.productrice_id == capteur.productrice_id)).all()
        cmds = [(f"{config.MQTT_TOPIC_ROOT}/{b}/down/cmd", {"audio": audio.ARROSER}) for b in boitiers]
        capteur.alerte_arrosage_le = maintenant
    db.commit()
    return cmds


# --- Vue de l'atelier -----------------------------------------------------------------------
def vue(db: Session, p: Productrice) -> dict:
    capteurs = db.scalars(select(CapteurVerger).where(CapteurVerger.productrice_id == p.id)).all()
    analyses = db.scalars(select(AnalyseSol).where(AnalyseSol.productrice_id == p.id)
                          .order_by(AnalyseSol.date_prelevement.desc())).all()
    if not p.gere_arbres and not capteurs and not analyses:
        return {"verger": False}

    # Dernière analyse par culture
    par_culture: dict[str, AnalyseSol] = {}
    for a in analyses:
        par_culture.setdefault(a.culture, a)
    vues_analyses = []
    for a in par_culture.values():
        crit = evaluer(a)
        vues_analyses.append({
            "id": a.id, "culture": a.culture, "culture_ar": CULTURES.get(a.culture, {}).get("ar", a.culture),
            "date": a.date_prelevement.isoformat(), "labo": a.labo,
            "a_refaire": (date.today() - a.date_prelevement).days > ANALYSE_VALIDE_JOURS,
            "niveau": niveau_global(crit), "criteres": [x.dict() for x in crit],
        })

    from . import meteo
    culture_principale = (capteurs[0].culture if capteurs else None) or (analyses[0].culture if analyses else "zhar")
    b_meteo = meteo.bilan_village(p.village, culture_principale)

    depuis = datetime.now(timezone.utc) - timedelta(days=7)
    vues_capteurs = []
    for c in capteurs:
        serie = db.scalars(select(MesureVerger).where(MesureVerger.capteur_id == c.id, MesureVerger.ts >= depuis)
                           .order_by(MesureVerger.ts)).all()
        derniere = serie[-1] if serie else db.scalars(select(MesureVerger).where(MesureVerger.capteur_id == c.id)
                                                      .order_by(MesureVerger.ts.desc())).first()
        h = derniere.humidite_sol_pct if derniere else None
        etat, conseil_ar, conseil_fr = etat_humidite(h)
        mieux = meteo.conseil(etat, b_meteo, c.culture or culture_principale)
        if mieux:
            conseil_ar, conseil_fr = mieux
            if etat == "sec" and b_meteo and b_meteo.pluie_annoncee:
                etat = "attendre_pluie"
        vu = c.vu_le.replace(tzinfo=timezone.utc) if c.vu_le and c.vu_le.tzinfo is None else c.vu_le
        vues_capteurs.append({
            "id": c.id, "culture": c.culture, "culture_ar": CULTURES.get(c.culture, {}).get("ar", c.culture),
            "humidite": h, "temp_air": derniere.temp_air_c if derniere else None,
            "hum_air": derniere.hum_air_pct if derniere else None,
            "derniere_mesure": derniere.ts.isoformat() if derniere else None,
            "en_ligne": bool(vu and datetime.now(timezone.utc) - vu < timedelta(hours=3)),
            "batterie_v": c.batterie_v, "etat": etat, "conseil_ar": conseil_ar, "conseil_fr": conseil_fr,
            "seuils": {"sec": HUMIDITE_SEC, "trop": HUMIDITE_TROP},
            "serie": [{"ts": m.ts.isoformat(), "h": m.humidite_sol_pct} for m in serie[-168:]],
        })

    # Pas d'analyse de laboratoire : estimation régionale SoilGrids pour le village
    estimation = None if vues_analyses else estimation_village(p.village, culture_principale)

    # Sans capteur : conseil d'arrosage d'après la météo seule
    conseil_meteo = None
    if not vues_capteurs and b_meteo and p.gere_arbres:
        ar, fr = meteo.conseil("inconnu", b_meteo, culture_principale)
        conseil_meteo = {"conseil_ar": ar, "conseil_fr": fr}

    # Phrase lue par le haut-parleur de l'écran
    morceaux = [conseil_meteo["conseil_ar"]] if conseil_meteo else []
    for c in vues_capteurs:
        morceaux.append(c["conseil_ar"])
    for a in vues_analyses:
        mauvais = [x for x in a["criteres"] if x["niveau"] != "vert"]
        if not mauvais:
            morceaux.append(f"تربة {a['culture_ar']} مزيانة.")
        else:
            morceaux.append(f"تربة {a['culture_ar']}: " + " ".join(x["conseil_ar"] for x in mauvais))
        if a["a_refaire"]:
            morceaux.append("التحليل قديم: لازم تحليل جديد للتربة.")
    if not vues_analyses:
        if estimation:
            mauvais = [x for x in estimation["criteres"] if x["niveau"] != "vert"]
            mauvais += [x for x in estimation["risques"] if x["niveau"] != "vert"]
            morceaux.append(f"تقدير التربة في {estimation['village']}: "
                            + (" ".join(x["conseil_ar"] for x in mauvais) or "ما فماش مشكلة كبيرة.")
                            + (f" {estimation['texture_conseil_ar']}" if estimation["texture_conseil_ar"] else ""))
        morceaux.append("ما عملناش تحليل للتربة متاعك. التعاونية تنجم تهزّ عيّنة للمخبر.")
    return {"verger": True, "capteurs": vues_capteurs, "analyses": vues_analyses, "voix": " ".join(morceaux),
            "meteo": b_meteo.dict() if b_meteo else None, "conseil_meteo": conseil_meteo, "estimation": estimation}


def resume(db: Session, p: Productrice) -> dict | None:
    """Pour l'accueil de l'atelier : la tuile « أرضي » et l'alerte d'arrosage."""
    capteurs = db.scalars(select(CapteurVerger.id).where(CapteurVerger.productrice_id == p.id)).all()
    a_analyse = db.scalar(select(AnalyseSol.id).where(AnalyseSol.productrice_id == p.id).limit(1)) is not None
    if not (p.gere_arbres or capteurs or a_analyse):
        return None
    a_arroser = False
    for cid in capteurs:
        m = db.scalars(select(MesureVerger).where(MesureVerger.capteur_id == cid)
                       .order_by(MesureVerger.ts.desc())).first()
        if m and etat_humidite(m.humidite_sol_pct)[0] == "sec":
            a_arroser = True
    return {"a_arroser": a_arroser}
