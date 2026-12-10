"""Prix de référence appris sur des prix PUBLICS (presse, boutiques en ligne) : ia/modele_prix.py.

Utilisé tant qu'il n'y a pas de relevés au souk récents, et pour montrer à la productrice ce que
valent ses eaux selon le canal et la taille de bouteille. Toujours « à titre indicatif ».
"""
from __future__ import annotations

import json
import math
from datetime import date
from functools import lru_cache
from pathlib import Path

FICHIER = Path(__file__).resolve().parents[1] / "modeles" / "prix_public.json"


@lru_cache(maxsize=1)
def modele() -> dict | None:
    try:
        return json.loads(FICHIER.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def prix_litre(produit: str, canal: str = "direct", volume_ml: int = 1000, annee: int | None = None) -> float | None:
    """Prix estimé en DT par litre."""
    m = modele()
    if m is None:
        return None
    c = m["coefficients"]
    annee = annee or date.today().year
    v = (m["intercept"] + c.get(f"produit_{produit}", 0.0) + c.get(f"canal_{canal}", 0.0)
         + c["log_litres"] * math.log(volume_ml / 1000) + c["annees_depuis_2026"] * (annee - 2026))
    return round(math.exp(v), 1)


def facteur_volume(volume_ml: int) -> float:
    """Prix au litre d'une bouteille de ce volume par rapport à 1 L (les petites se vendent plus cher au litre)."""
    m = modele()
    if m is None:
        return 1.0
    return math.exp(m["coefficients"]["log_litres"] * math.log(volume_ml / 1000))


def resume(produit: str) -> dict | None:
    m = modele()
    if m is None:
        return None
    return {
        "direct_litre": prix_litre(produit, "direct", 1000),
        "en_ligne_250": round(prix_litre(produit, "boutique_en_ligne", 250) / 4, 1),
        "supermarche_litre": prix_litre(produit, "supermarche", 1000),
        "export_250": round(prix_litre(produit, "export", 250) / 4, 1),
        "observations": m["observations"],
        "erreur": m["erreur_loo_mediane"],
    }
