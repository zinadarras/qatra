"""Modèle de prix à partir de prix PUBLICS trouvés sur Internet (presse et boutiques en ligne).

Sans données de vente de terrain, on apprend la structure des prix observés publiquement :
  log(prix au litre) = base(produit) + effet(canal) + élasticité × log(volume) + tendance × (année − 2026)
Régression Ridge (scikit-learn), validée en « leave-one-out ». Les coefficients sont exportés
en JSON (backend/app/modeles/prix_public.json) : le backend n'a besoin que d'un produit scalaire.

Dès que les productrices signalent leurs prix au souk et que l'enquête Kobo arrive, on ajoute
ces lignes au CSV (canal « direct ») et on relance :  python ia/modele_prix.py
"""
from __future__ import annotations

import csv
import json
import math
from pathlib import Path

import numpy as np
from sklearn.linear_model import Ridge
from sklearn.model_selection import LeaveOneOut

ICI = Path(__file__).resolve().parent
DONNEES = ICI / "donnees" / "prix_publics.csv"
SORTIE = ICI.parent / "backend" / "app" / "modeles" / "prix_public.json"
EUR_TND = 3.40   # taux indicatif 2026 (À METTRE À JOUR) ; seuls les prix « export » sont en euros
ANNEE_REF = 2026
PRODUITS = ["zhar", "ward", "atarchia"]
CANAUX = ["direct", "salon", "boutique_en_ligne", "supermarche", "export", "export_industriel"]


def charger():
    lignes = []
    for r in csv.DictReader(open(DONNEES, encoding="utf-8")):
        prix = float(r["prix"]) * (EUR_TND if r["devise"] == "EUR" else 1.0)
        litres = int(r["volume_ml"]) / 1000
        lignes.append({**r, "prix_litre": prix / litres, "litres": litres, "annee": int(r["annee"])})
    return lignes


def matrice(lignes):
    X = []
    for l in lignes:
        x = [1.0 if l["produit"] == p else 0.0 for p in PRODUITS[1:]]          # zhar = référence
        x += [1.0 if l["canal"] == c else 0.0 for c in CANAUX[1:]]             # direct = référence
        x += [math.log(l["litres"]), l["annee"] - ANNEE_REF]
        X.append(x)
    return np.array(X)


def main():
    lignes = charger()
    X, y = matrice(lignes), np.log([l["prix_litre"] for l in lignes])
    alpha = 0.3
    erreurs = []
    for tr, te in LeaveOneOut().split(X):
        m = Ridge(alpha=alpha).fit(X[tr], y[tr])
        erreurs.append(abs(math.exp(m.predict(X[te])[0]) / math.exp(y[te][0]) - 1))
    erreur_moyenne = [abs(math.exp(y.mean()) / math.exp(v) - 1) for v in y]
    m = Ridge(alpha=alpha).fit(X, y)
    noms = [f"produit_{p}" for p in PRODUITS[1:]] + [f"canal_{c}" for c in CANAUX[1:]] + ["log_litres", "annees_depuis_2026"]
    coef = dict(zip(noms, m.coef_.round(4).tolist()))
    sortie = {
        "description": "log(prix DT/L) = intercept + coefficients ; référence : zhar, vente directe, 1 L, 2026",
        "intercept": round(float(m.intercept_), 4), "coefficients": coef,
        "observations": len(lignes), "erreur_loo_mediane": round(float(np.median(erreurs)), 3),
        "erreur_moyenne_naive": round(float(np.median(erreur_moyenne)), 3),
        "eur_tnd": EUR_TND, "source": "ia/donnees/prix_publics.csv",
    }
    SORTIE.parent.mkdir(parents=True, exist_ok=True)
    SORTIE.write_text(json.dumps(sortie, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{len(lignes)} prix publics · erreur médiane (leave-one-out) {np.median(erreurs):.0%}"
          f" · sans modèle (moyenne) {np.median(erreur_moyenne):.0%}")
    print("coefficients :", coef, "intercept", round(float(m.intercept_), 3))

    def predire(produit, canal, ml, annee=ANNEE_REF):
        l = {"produit": produit, "canal": canal, "litres": ml / 1000, "annee": annee}
        return math.exp(m.predict(matrice([l]))[0])
    print("\nPrix prédits 2026 (DT par litre) :")
    for p in PRODUITS:
        print(f"  {p:9s}" + "".join(f"  {c}@{v}ml={predire(p, c, v):6.1f}" for c, v in
                                    [("direct", 1000), ("boutique_en_ligne", 250), ("supermarche", 1000), ("export", 250)]))
    graphique(lignes, predire)


def graphique(lignes, predire):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    couleurs = {"zhar": "#b7830f", "ward": "#b2405f", "atarchia": "#4f7f2e"}
    fig, ax = plt.subplots(figsize=(7.5, 4.2))
    canaux = [c for c in CANAUX if any(l["canal"] == c for l in lignes)]
    for i, c in enumerate(canaux):
        for j, p in enumerate(PRODUITS):
            pts = [l["prix_litre"] for l in lignes if l["canal"] == c and l["produit"] == p and l["annee"] >= 2023]
            ax.scatter([i + (j - 1) * 0.18] * len(pts), pts, color=couleurs[p], s=28, alpha=0.85,
                       label=p if i == 0 else None)
    ax.set_xticks(range(len(canaux)), ["vente directe\n(souk, marché)", "salon", "boutique en\nligne (TN)",
                                       "supermarché\n(industriel)", "export\nartisanal", "export\nindustriel"][:len(canaux)],
                  fontsize=8)
    ax.set_ylabel("DT par litre")
    ax.set_yscale("log")
    ax.set_title("Prix publics des eaux florales tunisiennes (2023–2026)")
    ax.legend(title="produit", fontsize=8)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(ICI / "resultats" / "prix_publics.png", dpi=160)


if __name__ == "__main__":
    main()
