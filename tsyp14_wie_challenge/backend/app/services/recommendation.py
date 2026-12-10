"""Moteur de recommandation Qatra (v1 : règles transparentes).

Chaque recommandation renvoie ses « raisons » en clair, pour que la
productrice puisse les comprendre (et les entendre) dans son atelier. Une régression
scikit-learn remplacera la règle de prix quand assez de ventes seront
enregistrées (voir docs/roadmap.md).
"""
from __future__ import annotations

import math
import statistics
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from ..models import Distillation, PrixReference


# --------------------------------------------------------------------------- #
# Qualité / pureté : ratio eau / fleurs
# --------------------------------------------------------------------------- #
def calculer_ratio(poids_fleurs_kg: float | None, poids_eau_kg: float | None) -> float | None:
    if not poids_fleurs_kg or poids_fleurs_kg <= 0 or poids_eau_kg is None or poids_eau_kg < 0:
        return None
    return round(poids_eau_kg / poids_fleurs_kg, 3)


@dataclass
class Verdict:
    anomalie: bool
    motifs: list[str] = field(default_factory=list)
    score: float | None = None      # score de dilution (plus grand = plus suspect), si calculable
    methode: str = "regle"


@dataclass
class Passe:
    """Une distillation passée de la productrice : ratio (L/kg) et débit apparent (L/h)."""
    ratio: float
    debit: float | None = None


def debit_apparent(poids_eau_kg: float | None, debut: datetime | None, fin: datetime | None) -> float | None:
    """Litres d'eau florale par heure de distillation (≈ 1 kg = 1 L). Dépend du feu et du قطّار,
    pas des fleurs : une eau ajoutée dans le bidon le fait monter sans allonger la chauffe."""
    if not poids_eau_kg or not debut or not fin:
        return None
    heures = (fin - debut).total_seconds() / 3600
    return round(poids_eau_kg / heures, 3) if 0.5 <= heures <= 24 else None


def _z(valeur: float, histo: list[float]) -> float:
    """Écart à l'habitude en écarts-types, sur le logarithme (les rendements sont multiplicatifs)."""
    lh = [math.log(v) for v in histo]
    moy, et = statistics.mean(lh), statistics.pstdev(lh)
    return (math.log(valeur) - moy) / max(et, 1e-6)


def detecter_anomalie(produit: str, ratio: float | None, historique: list[float] | list[Passe],
                      debit: float | None = None) -> Verdict:
    """Indicatif, jamais certifiant. Étude et seuils : ia/simulation_dilution.py, docs/ia.md.

    1. le ratio dépasse-t-il la plage attendue pour le produit ?
    2. avec au moins 5 distillations passées et la durée connue : score « ratio + débit »
       = écart vers le haut du ratio + écart vers le haut du débit apparent (en écarts-types).
       Plus d'eau que d'habitude SANS chauffe plus longue → eau possiblement ajoutée.
       (Méthode « iforest » : Isolation Forest commun, voir services/anomalie_ml.py.)
    3. sinon, avec au moins 5 ratios passés : règle des 2,5 écarts-types sur le ratio seul.
    """
    if ratio is None or ratio <= 0:
        return Verdict(True, ["mesure incomplète : poids des fleurs ou de l'eau manquant"])
    passes = [h if isinstance(h, Passe) else Passe(float(h)) for h in historique]
    passes = [h for h in passes if h.ratio and h.ratio > 0]
    motifs: list[str] = []
    bas, haut = config.RATIO_ATTENDU.get(produit, (0.5, 2.0))
    if ratio > haut:
        motifs.append(f"ratio {ratio:.2f} L/kg au-dessus de la plage attendue ({bas}–{haut}) : eau possiblement diluée")
    elif ratio < bas:
        motifs.append(f"ratio {ratio:.2f} L/kg sous la plage attendue ({bas}–{haut}) : vérifier la pesée")

    avec_debit = [h for h in passes if h.debit and h.debit > 0]
    score, methode = None, "regle"
    if debit and len(avec_debit) >= 5:
        z_r = _z(ratio, [h.ratio for h in avec_debit])
        z_d = _z(debit, [h.debit for h in avec_debit])
        if config.ANOMALIE_METHODE == "iforest":
            from . import anomalie_ml
            score, methode = anomalie_ml.score(z_r, z_d), "iforest"
            seuil = config.SEUIL_IFOREST
        else:
            score, methode = max(z_r, 0.0) + max(z_d, 0.0), "ratio_debit"
            seuil = config.SEUIL_RATIO_DEBIT
        if score >= seuil:
            motifs.append(f"plus d'eau que d'habitude ({ratio:.2f} L/kg) sans chauffe plus longue "
                          f"(débit {debit:.1f} L/h) : eau possiblement ajoutée")
    elif len(passes) >= 5:
        hist = [h.ratio for h in passes]
        moy, ecart = statistics.mean(hist), statistics.pstdev(hist)
        if ecart > 0:
            score, methode = abs(ratio - moy) / ecart, "sigma"
            if score > 2.5:
                motifs.append(f"ratio inhabituel pour cette productrice (moyenne {moy:.2f} L/kg)")
    return Verdict(bool(motifs), motifs, None if score is None else round(score, 2), methode)


def niveau_qualite(produit: str, ratio: float | None) -> str:
    """Libellé affiché sur la fiche QR publique."""
    if ratio is None:
        return "non mesuré"
    bas, haut = config.RATIO_ATTENDU.get(produit, (0.5, 2.0))
    if ratio < bas or ratio > haut:
        return "à vérifier"
    tiers = bas + (haut - bas) / 3
    return "concentrée" if ratio <= tiers else "standard"


# --------------------------------------------------------------------------- #
# Prix
# --------------------------------------------------------------------------- #
@dataclass
class RecoPrix:
    produit: str
    volume_ml: int
    prix_bas: float
    prix_conseille: float
    prix_haut: float
    prix_plancher: float
    source: str
    raisons: list[str]


def prix_reference_litre(db: Session, produit: str, jour: date | None = None) -> tuple[float, str]:
    jour = jour or date.today()
    depuis = datetime.combine(jour - timedelta(days=7), datetime.min.time(), tzinfo=timezone.utc)
    prix = db.scalars(
        select(PrixReference.prix_litre_dt).where(
            PrixReference.produit == produit, PrixReference.releve_le >= depuis
        )
    ).all()
    if prix:
        return statistics.median(prix), f"médiane de {len(prix)} relevé(s) au souk sur 7 jours"
    from . import prix_public
    estime = prix_public.prix_litre(produit, "direct", 1000, jour.year)
    if estime:
        n = prix_public.modele()["observations"]
        return estime, f"estimation d'après {n} prix publics (presse, boutiques en ligne), aucun relevé récent"
    return config.PRIX_DEFAUT_LITRE[produit], "prix par défaut (aucun relevé récent)"


def pic_en_cours_ou_proche(jour: date) -> tuple[dict | None, dict | None]:
    en_cours = next((p for p in config.PICS_DEMANDE if p["debut"] <= jour <= p["fin"]), None)
    futurs = sorted((p for p in config.PICS_DEMANDE if p["debut"] > jour), key=lambda p: p["debut"])
    return en_cours, (futurs[0] if futurs else None)


def recommander_prix(db: Session, produit: str, volume_ml: int, ratio: float | None = None,
                     jour: date | None = None) -> RecoPrix:
    jour = jour or date.today()
    litres = volume_ml / 1000
    ref, source = prix_reference_litre(db, produit, jour)
    raisons = [f"prix de référence : {ref:.1f} DT/L ({source})"]

    facteur = 1.0
    if niveau_qualite(produit, ratio) == "concentrée":
        facteur += 0.05
        raisons.append("eau concentrée (ratio bas) : +5 %")
    en_cours, _ = pic_en_cours_ou_proche(jour)
    if en_cours:
        facteur += config.HAUSSE_PIC
        raisons.append(f"période de forte demande ({en_cours['nom']}) : +{int(config.HAUSSE_PIC * 100)} %")

    from . import prix_public
    f_vol = prix_public.facteur_volume(volume_ml)
    if abs(f_vol - 1) >= 0.05:
        raisons.append(f"bouteille de {volume_ml} ml : prix au litre × {f_vol:.2f} (les petites bouteilles "
                       "se vendent plus cher au litre, d'après les prix publics)")
    conseille = ref * facteur * f_vol * litres
    plancher = config.COUT_REVIENT_LITRE[produit] * config.MARGE_PLANCHER * litres
    conseille = max(conseille, plancher)
    raisons.append(f"prix plancher : coût de revient estimé × {config.MARGE_PLANCHER:.2f}")
    return RecoPrix(
        produit=produit,
        volume_ml=volume_ml,
        prix_bas=round(max(conseille * 0.9, plancher), 1),
        prix_conseille=round(conseille, 1),
        prix_haut=round(conseille * 1.1, 1),
        prix_plancher=round(plancher, 1),
        source=source,
        raisons=raisons,
    )


# --------------------------------------------------------------------------- #
# Vendre ou stocker
# --------------------------------------------------------------------------- #
def conseil_vendre_stocker(jour: date | None = None, produit: str | None = None) -> dict:
    jour = jour or date.today()
    en_cours, prochain = pic_en_cours_ou_proche(jour)
    if en_cours:
        return {"conseil": "vendre", "message_ar": "بيعي توا، الطلب عالي",
                "raison": f"pic de demande en cours : {en_cours['nom']}"}
    if prochain and (prochain["debut"] - jour).days <= config.FENETRE_STOCKAGE_JOURS:
        jours = (prochain["debut"] - jour).days
        return {"conseil": "stocker", "message_ar": "خلّي شوية للموسم",
                "raison": f"{prochain['nom']} dans {jours} jours : garder une partie du stock "
                          "(sous réserve des conditions de conservation)"}
    if produit:  # saisonnalité observée dans les recherches en ligne (Google Trends), si importée
        from . import saisonnalite
        ici = saisonnalite.indice(produit, jour.month)
        suivant = saisonnalite.indice(produit, jour.month % 12 + 1)
        if ici and ici >= saisonnalite.SEUIL_FORT:
            return {"conseil": "vendre", "message_ar": "بيعي توا، الناس تلوّج عليه برشا هالشهر",
                    "raison": f"recherches en ligne {ici:.1f}× la moyenne ce mois-ci (Google Trends)"}
        if suivant and suivant >= saisonnalite.SEUIL_FORT:
            return {"conseil": "stocker", "message_ar": "خلّي شوية للشهر الجاي",
                    "raison": f"recherches en ligne {suivant:.1f}× la moyenne le mois prochain (Google Trends)"}
    return {"conseil": "vendre", "message_ar": "بيعي على راحتك",
            "raison": "aucun pic de demande proche"}


# --------------------------------------------------------------------------- #
# Historique d'une productrice
# --------------------------------------------------------------------------- #
def historique(db: Session, productrice_id: int, produit: str, exclure_id: int | None = None,
               limite: int = 30) -> list[Passe]:
    """Les dernières distillations terminées de la productrice pour ce produit (hors anomalies)."""
    q = (select(Distillation).where(Distillation.productrice_id == productrice_id, Distillation.produit == produit,
                                    Distillation.ratio.is_not(None), Distillation.statut == "terminee",
                                    Distillation.anomalie.is_(False))
         .order_by(Distillation.debut.desc()).limit(limite))
    if exclure_id is not None:
        q = q.where(Distillation.id != exclure_id)
    return [Passe(d.ratio, debit_apparent(d.poids_eau_kg, _utc(d.debut), _utc(d.fin))) for d in db.scalars(q)]


def _utc(d: datetime | None) -> datetime | None:
    return d.replace(tzinfo=timezone.utc) if d is not None and d.tzinfo is None else d


def historique_ratios(db: Session, productrice_id: int, produit: str, exclure_id: int | None = None) -> list[float]:
    q = select(Distillation.ratio).where(
        Distillation.productrice_id == productrice_id,
        Distillation.produit == produit,
        Distillation.ratio.is_not(None),
    )
    if exclure_id is not None:
        q = q.where(Distillation.id != exclure_id)
    return [r for r in db.scalars(q).all() if r is not None]
