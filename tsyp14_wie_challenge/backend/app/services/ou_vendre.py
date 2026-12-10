"""Écran « وين نبيع » : où vendre, à quel prix, et quand.

Les prix affichés viennent uniquement de données réelles :
- relevés de prix au souk signalés par les productrices (PrixReference) ;
- ventes racontées pendant l'enquête de terrain (EnqueteVente, importées de KoboToolbox).
Un prix n'est montré qu'à partir de MIN_OBSERVATIONS valeurs, pour éviter de conclure sur un seul chiffre.
"""
from __future__ import annotations

import statistics
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from . import prix_public, saisonnalite
from ..models import Evenement, PrixReference
from ..models_enquete import EnqueteVente

MIN_OBSERVATIONS = 3
JOURS_AR = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]


def prix_par_souk(db: Session, jours: int = 60) -> dict[str, list[dict]]:
    depuis = datetime.now(timezone.utc) - timedelta(days=jours)
    rows = db.execute(select(PrixReference.produit, PrixReference.souk, PrixReference.prix_litre_dt,
                             PrixReference.releve_le).where(PrixReference.releve_le >= depuis)).all()
    groupes: dict[tuple, list] = defaultdict(list)
    derniers: dict[tuple, datetime] = {}
    for produit, souk, prix, le in rows:
        cle = (produit, souk.strip())
        groupes[cle].append(prix)
        derniers[cle] = max(derniers.get(cle, le), le)
    res: dict[str, list[dict]] = defaultdict(list)
    for (produit, souk), prix in groupes.items():
        res[produit].append({"souk": souk, "prix_litre_dt": round(statistics.median(prix), 1),
                             "releves": len(prix), "dernier": derniers[(produit, souk)]})
    for lst in res.values():
        lst.sort(key=lambda x: -x["prix_litre_dt"])
    return dict(res)


def prix_par_canal_enquete(db: Session) -> dict[str, dict[str, dict]]:
    rows = db.execute(select(EnqueteVente.produit, EnqueteVente.canal, EnqueteVente.prix_litre_dt)
                      .where(EnqueteVente.prix_litre_dt.is_not(None))).all()
    groupes: dict[tuple, list] = defaultdict(list)
    for produit, canal, prix in rows:
        if produit and canal:
            groupes[(produit, canal)].append(prix)
    res: dict[str, dict[str, dict]] = defaultdict(dict)
    for (produit, canal), prix in groupes.items():
        if len(prix) >= MIN_OBSERVATIONS:
            res[canal][produit] = {"prix_litre_dt": round(statistics.median(prix), 1), "ventes": len(prix)}
    return dict(res)


def calendrier(db: Session, aujourd_hui: date | None = None, horizon_jours: int = 120) -> list[dict]:
    j = aujourd_hui or date.today()
    fin = j + timedelta(days=horizon_jours)
    items: list[dict] = []
    for e in db.scalars(select(Evenement)).all():
        base = {"nom": e.nom, "type": e.type, "lieu": e.lieu, "note": e.note, "a_confirmer": e.a_confirmer,
                "source": e.source, "nb_sources": e.nb_sources}
        if e.jour_semaine is not None:
            delta = (e.jour_semaine - j.weekday()) % 7
            items.append({**base, "date": j + timedelta(days=delta), "jour_ar": JOURS_AR[e.jour_semaine],
                          "recurrent": True})
        elif e.debut is not None:
            d = e.debut.date()
            f = e.fin.date() if e.fin else d
            if f >= j and d <= fin:
                items.append({**base, "date": max(d, j), "fin": f, "recurrent": False})
        else:
            items.append({**base, "date": None, "recurrent": False})
    for p in config.PICS_DEMANDE:
        if p["fin"] >= j and p["debut"] <= fin:
            items.append({"nom": p["nom"], "type": "pic", "lieu": "", "note": None,
                          "a_confirmer": True, "date": max(p["debut"], j), "fin": p["fin"], "recurrent": False})
    items.sort(key=lambda x: (x["date"] is None, x["date"] or date.max))
    return items


def ou_vendre(db: Session) -> dict:
    enquete = prix_par_canal_enquete(db)
    return {
        "souks": prix_par_souk(db),
        "prix_publics": {p: prix_public.resume(p) for p in config.PRODUITS},
        "tendances": {p: saisonnalite.resume(p) for p in config.PRODUITS},
        "canaux": [{**c, "prix_enquete": enquete.get(c["enquete"], {}) if c["enquete"] else {}} for c in config.CANAUX],
        "calendrier": calendrier(db),
        "min_observations": MIN_OBSERVATIONS,
    }
