"""Indice de demande par mois (Google Trends, voir ia/tendances.py). Absent = pas d'effet."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

FICHIER = Path(__file__).resolve().parents[1] / "modeles" / "saisonnalite.json"
SEUIL_FORT = 1.3  # 30 % de recherches en plus que la moyenne de l'année


@lru_cache(maxsize=1)
def _donnees() -> dict | None:
    try:
        return json.loads(FICHIER.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def indice(produit: str, mois: int) -> float | None:
    d = _donnees()
    if not d:
        return None
    v = d.get("indice", {}).get(produit, {})
    return v.get(str(mois), v.get(mois))


def mois_forts(produit: str) -> list[int]:
    d = _donnees()
    if not d:
        return []
    return sorted(int(m) for m, v in d.get("indice", {}).get(produit, {}).items() if v >= SEUIL_FORT)


def regions(produit: str, n: int = 3) -> list[str]:
    """Gouvernorats où ce produit est le plus cherché sur Google (part relative des recherches)."""
    d = _donnees()
    if not d:
        return []
    return [r["region"] for r in d.get("regions", {}).get(produit, [])[:n]]


def resume(produit: str) -> dict | None:
    d = _donnees()
    if not d or produit not in d.get("indice", {}):
        return None
    return {"mois_forts": mois_forts(produit), "regions": regions(produit),
            "periode": d.get("periode", {}).get(produit)}
