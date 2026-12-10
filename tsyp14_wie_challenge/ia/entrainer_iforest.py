"""Entraîne l'Isolation Forest COMMUN utilisé par le backend (ANOMALIE_METHODE=iforest).

Entrée : distillations honnêtes simulées (ia/simulation_dilution.py) — puis, quand elles existent,
les vraies distillations du boîtier (option --csv, colonnes productrice,produit,fleurs_kg,eau_kg,duree_h,
lignes marquées suspectes exclues).
Sortie : backend/app/modeles/iforest_dilution.joblib + son seuil à 5 % de fausses alertes.

  python ia/entrainer_iforest.py
  python ia/entrainer_iforest.py --csv export_ml/distillations.csv
"""
import argparse
import csv
import json
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest

import simulation_dilution as S

SORTIE = Path(__file__).resolve().parents[1] / "backend" / "app" / "modeles"


def series_simulees(graine: int) -> list[np.ndarray]:
    rng = np.random.default_rng(graine)
    par = {}
    for l in S.simuler(S.Params(productrices=80, taux_dilution=0.0), rng):
        par.setdefault(l["productrice"], []).append(S.caracteristiques(l["fleurs_kg"], l["eau_kg"], l["duree_h"]))
    return [np.array(v) for v in par.values()]


def series_csv(chemin: str) -> list[np.ndarray]:
    par = {}
    with open(chemin, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            try:
                x = S.caracteristiques(float(r["fleurs_kg"]), float(r["eau_kg"]), float(r["duree_h"]))
            except (KeyError, ValueError, ZeroDivisionError):
                continue
            par.setdefault((r["productrice"], r.get("produit", "")), []).append(x)
    return [np.array(v) for v in par.values() if len(v) >= 6]


def points_z(series: list[np.ndarray]) -> np.ndarray:
    Z = []
    for X in series:
        for i in range(5, len(X)):
            Z.append(S._z(X[i], X[:i]))
    return np.array(Z)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", help="vraies distillations (ajoutées aux simulées)")
    ap.add_argument("--graine", type=int, default=2026)
    a = ap.parse_args()
    series = series_simulees(a.graine)
    if a.csv:
        reelles = series_csv(a.csv)
        print(f"{len(reelles)} série(s) réelle(s) ajoutée(s)")
        series += reelles
    Z = points_z(series)
    modele = IsolationForest(n_estimators=200, random_state=a.graine).fit(Z)
    s = -modele.score_samples(Z)
    s[Z[:, 0] <= 0] = 0.0
    seuil = float(np.quantile(s, 0.95))
    SORTIE.mkdir(parents=True, exist_ok=True)
    joblib.dump(modele, SORTIE / "iforest_dilution.joblib", compress=3)
    (SORTIE / "iforest_dilution.json").write_text(json.dumps(
        {"points": int(len(Z)), "seuil_5pct": round(seuil, 3), "caracteristiques": ["z_log_ratio", "z_log_debit"],
         "reelles": bool(a.csv)}, indent=2), encoding="utf-8")
    print(f"modèle : {len(Z)} points, seuil à 5 % de fausses alertes = {seuil:.3f} → {SORTIE}")


if __name__ == "__main__":
    main()
