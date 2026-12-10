"""Isolation Forest commun pour la détection de dilution (ANOMALIE_METHODE=iforest).

Le modèle travaille dans l'espace « écart à son propre historique » (z du log-ratio, z du log-débit),
ce qui le rend valable pour toutes les productrices. Il est entraîné par ia/entrainer_iforest.py
(distillations simulées, puis vraies distillations quand elles existent).
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

MODELE = Path(__file__).resolve().parents[1] / "modeles" / "iforest_dilution.joblib"


@lru_cache(maxsize=1)
def _modele():
    import joblib
    return joblib.load(MODELE)


def score(z_ratio: float, z_debit: float) -> float:
    """Plus grand = plus suspect. Un ratio plus bas que d'habitude n'est jamais une dilution."""
    if z_ratio <= 0:
        return 0.0
    return float(-_modele().score_samples([[z_ratio, z_debit]])[0])
