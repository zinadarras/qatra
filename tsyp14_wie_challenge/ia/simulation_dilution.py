"""Étude de simulation : détecter une eau florale diluée sans données de terrain.

Pourquoi une simulation ? L'enquête de terrain n'a pas encore fourni de distillations mesurées.
On construit donc des distillations « plausibles » à partir de valeurs publiées, on y ajoute
des dilutions connues, et on compare des détecteurs. Quand les vraies données du boîtier
arriveront, le même script se relance sur elles (option --csv) et les seuils sont recalés.

Hypothèses (sources dans docs/ia.md) :
  - rendement : 0,6 à 1,0 L d'eau florale par kg de fleurs de bigaradier
    (600 L par tonne en distillerie ; 16 L pour 16 kg chez une productrice de Nabeul) ;
  - chaque productrice a SON rendement habituel (même قطّار, même feu, mêmes arbres),
    qui varie peu d'une fois à l'autre (coefficient de variation 4 à 8 %) ;
  - le débit du قطّار (litres par heure) dépend du feu et de l'appareil, pas des fleurs :
    1,5 à 3,5 L/h selon la productrice, ±10 % d'une fois à l'autre ;
  - une dilution = de l'eau ajoutée dans le bidon avant la pesée finale : le ratio ET le débit
    apparent montent du même facteur, alors que la durée de chauffe ne change pas.

Le point clé : en temps normal, plus d'eau florale veut dire une chauffe plus longue (débit stable).
Une eau ajoutée après coup augmente l'eau sans allonger la chauffe. Le boîtier connaît la durée
(début → fin) : c'est ce second signal qui permet de voir des dilutions faibles.

Usage :
  python ia/simulation_dilution.py                 # étude complète → ia/resultats/
  python ia/simulation_dilution.py --graine 7      # autre tirage
"""
from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import roc_auc_score, roc_curve

ICI = Path(__file__).resolve().parent
RESULTATS = ICI / "resultats"


# --------------------------------------------------------------------------- simulation
@dataclass
class Params:
    productrices: int = 40
    distillations: int = 30          # par productrice et par saison
    taux_dilution: float = 0.10      # part des distillations diluées
    dilution_min: float = 0.05       # +5 % d'eau ajoutée
    dilution_max: float = 0.40       # +40 %
    rendement: tuple = (0.6, 1.0)    # L/kg, moyenne propre à chaque productrice
    cv_rendement: tuple = (0.04, 0.08)
    debit: tuple = (1.5, 3.5)        # L/h, propre à chaque قطّار
    cv_debit: float = 0.10
    fleurs: tuple = (6.0, 18.0)      # kg par تقطيرة
    erreur_balance_kg: float = 0.05


def simuler(p: Params, rng: np.random.Generator) -> list[dict]:
    lignes = []
    for prod in range(p.productrices):
        r_moy = rng.uniform(*p.rendement)
        r_cv = rng.uniform(*p.cv_rendement)
        d_moy = rng.uniform(*p.debit)
        for i in range(p.distillations):
            fleurs = rng.uniform(*p.fleurs)
            eau_vraie = fleurs * r_moy * rng.lognormal(0, r_cv)
            debit = d_moy * rng.lognormal(0, p.cv_debit)
            duree_h = eau_vraie / debit
            dilue = rng.random() < p.taux_dilution
            facteur = 1 + rng.uniform(p.dilution_min, p.dilution_max) if dilue else 1.0
            eau = eau_vraie * facteur + rng.normal(0, p.erreur_balance_kg)
            fl = fleurs + rng.normal(0, p.erreur_balance_kg)
            lignes.append({"productrice": prod, "rang": i, "fleurs_kg": fl, "eau_kg": eau,
                           "duree_h": duree_h, "dilue": dilue, "dilution": facteur - 1})
    return lignes


# --------------------------------------------------------------------------- détecteurs
def caracteristiques(fleurs, eau, duree_h):
    ratio = eau / fleurs
    debit = eau / duree_h
    return np.log(ratio), np.log(debit)


def score_plage(x, histo, plage=(0.8, 1.3)):
    """Règle actuelle n°1 : ratio hors de la plage attendue (score = distance à la plage)."""
    r = np.exp(x[0])
    return max(plage[0] - r, r - plage[1], 0.0)


def score_sigma(x, histo):
    """Règle actuelle n°2 : écart au ratio habituel, en écarts-types (règle des 2,5 σ)."""
    if len(histo) < 5:
        return np.nan
    h = np.exp(histo[:, 0])
    s = h.std()
    return abs(np.exp(x[0]) - h.mean()) / s if s > 0 else 0.0


def score_debit_ratio(x, histo):
    """Règle physique : ratio ET débit apparent au-dessus de l'habitude (somme des z-scores positifs)."""
    if len(histo) < 5:
        return np.nan
    z = (x - histo.mean(0)) / np.maximum(histo.std(0), 1e-6)
    return max(z[0], 0) + max(z[1], 0)


def score_iforest(x, histo, graine=0):
    """Isolation Forest entraîné sur l'historique de la productrice (ratio, débit),
    données centrées-réduites ; score = anomalie (plus grand = plus suspect)."""
    if len(histo) < 8:
        return np.nan
    mu, sd = histo.mean(0), np.maximum(histo.std(0), 1e-6)
    modele = IsolationForest(n_estimators=50, random_state=graine).fit((histo - mu) / sd)
    return -modele.score_samples(((x - mu) / sd).reshape(1, -1))[0]


def _z(x, histo):
    return (x - histo.mean(0)) / np.maximum(histo.std(0), 1e-6)


_MODELE_COMMUN: IsolationForest | None = None


def modele_commun(graine=0) -> IsolationForest:
    """Isolation Forest COMMUN, entraîné une fois sur des distillations honnêtes simulées
    (indépendantes du jeu évalué), dans l'espace « écart à son propre historique » (z_ratio, z_débit).
    Il apprend que ratio et débit bougent ensemble ou séparément selon les causes naturelles."""
    global _MODELE_COMMUN
    if _MODELE_COMMUN is None:
        rng = np.random.default_rng(10_000 + graine)
        p = Params(productrices=60, taux_dilution=0.0)
        Z = []
        par_prod: dict[int, list] = {}
        for l in simuler(p, rng):
            par_prod.setdefault(l["productrice"], []).append(caracteristiques(l["fleurs_kg"], l["eau_kg"], l["duree_h"]))
        for liste in par_prod.values():
            X = np.array(liste)
            for i in range(8, len(X)):
                Z.append(_z(X[i], X[:i]))
        _MODELE_COMMUN = IsolationForest(n_estimators=200, random_state=graine).fit(np.array(Z))
    return _MODELE_COMMUN


def score_iforest_commun(x, histo):
    """Isolation Forest commun, ne compte que les écarts « vers le haut » du ratio
    (une eau plus concentrée que d'habitude n'est pas une dilution)."""
    if len(histo) < 5:
        return np.nan
    z = _z(x, histo)
    s = -modele_commun().score_samples(z.reshape(1, -1))[0]
    return s if z[0] > 0 else 0.0


DETECTEURS = {
    "Plage fixe du ratio (règle actuelle)": score_plage,
    "Ratio à 2,5 σ de son historique (règle actuelle)": score_sigma,
    "Ratio + débit apparent (z-scores)": score_debit_ratio,
    "Isolation Forest par productrice (ratio + débit)": score_iforest,
    "Isolation Forest commun, sens « dilution »": score_iforest_commun,
}


def evaluer(lignes: list[dict]) -> dict:
    """Chaque distillation est jugée avec l'historique de la productrice AVANT elle
    (comme en vrai : l'historique peut contenir d'anciennes dilutions non vues)."""
    par_prod: dict[int, list[dict]] = {}
    for l in lignes:
        par_prod.setdefault(l["productrice"], []).append(l)
    scores = {n: [] for n in DETECTEURS}
    verite, dilution = [], []
    for liste in par_prod.values():
        X = np.array([caracteristiques(l["fleurs_kg"], l["eau_kg"], l["duree_h"]) for l in liste])
        for i, l in enumerate(liste):
            if i < 8:  # même départ pour tous : 8 distillations d'historique
                continue
            for n, f in DETECTEURS.items():
                scores[n].append(f(X[i], X[:i]))
            verite.append(l["dilue"])
            dilution.append(l["dilution"])
    verite, dilution = np.array(verite), np.array(dilution)
    res = {}
    for n, s in scores.items():
        s = np.nan_to_num(np.array(s, dtype=float))
        fpr, tpr, seuils = roc_curve(verite, s)
        # seuil qui donne au plus 5 % de fausses alertes
        k = np.searchsorted(fpr, 0.05, side="right") - 1
        seuil = seuils[k]
        alerte = s >= seuil
        par_niveau = {}
        for a, b in [(0.05, 0.10), (0.10, 0.20), (0.20, 0.30), (0.30, 0.40)]:
            m = verite & (dilution >= a) & (dilution < b + 1e-9)
            par_niveau[f"{int(a*100)}–{int(b*100)} %"] = float(alerte[m].mean()) if m.any() else None
        res[n] = {"auc": float(roc_auc_score(verite, s)),
                  "detection_a_5pct_fausses_alertes": float(tpr[k]),
                  "fausses_alertes": float(fpr[k]),
                  "detection_par_niveau": par_niveau,
                  "roc": (fpr.tolist(), tpr.tolist())}
    return res, int(verite.sum()), int(len(verite))


# --------------------------------------------------------------------------- rapport
def graphique(res: dict, chemin: Path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    couleurs = ["#9aa0a6", "#5f6368", "#1a73e8", "#f29900", "#0b8043"]
    fig, (a, b) = plt.subplots(1, 2, figsize=(11, 4.2))
    for (n, r), c in zip(res.items(), couleurs):
        a.plot(*r["roc"], color=c, lw=2, label=f"{n} (AUC {r['auc']:.2f})")
    a.plot([0, 1], [0, 1], ls=":", color="#ccc")
    a.axvline(0.05, ls="--", color="#d93025", lw=1)
    a.set_xlabel("Fausses alertes (part des distillations honnêtes)")
    a.set_ylabel("Dilutions détectées")
    a.set_title("Courbes ROC")
    a.legend(fontsize=7.5, loc="lower right")
    niveaux = list(next(iter(res.values()))["detection_par_niveau"])
    x = np.arange(len(niveaux))
    w = 0.16
    for j, ((n, r), c) in enumerate(zip(res.items(), couleurs)):
        v = [r["detection_par_niveau"][k] or 0 for k in niveaux]
        b.bar(x + (j - 2) * w, v, w, color=c, label=n)
    b.set_xticks(x, niveaux)
    b.set_xlabel("Eau ajoutée")
    b.set_ylabel("Part détectée (à 5 % de fausses alertes)")
    b.set_ylim(0, 1)
    b.set_title("Détection selon la dilution")
    for s in (a, b):
        s.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(chemin, dpi=160)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--graine", type=int, default=42)
    ap.add_argument("--repetitions", type=int, default=5)
    a = ap.parse_args()
    RESULTATS.mkdir(exist_ok=True)
    toutes = []
    for k in range(a.repetitions):
        rng = np.random.default_rng(a.graine + k)
        res, n_dil, n = evaluer(simuler(Params(), rng))
        toutes.append(res)
        if k == 0:
            graphique(res, RESULTATS / "dilution_detection.png")
    noms = list(toutes[0])
    resume = {}
    for n in noms:
        auc = [r[n]["auc"] for r in toutes]
        det = [r[n]["detection_a_5pct_fausses_alertes"] for r in toutes]
        niv = {k: float(np.mean([r[n]["detection_par_niveau"][k] for r in toutes]))
               for k in toutes[0][n]["detection_par_niveau"]}
        resume[n] = {"auc": [round(float(np.mean(auc)), 3), round(float(np.std(auc)), 3)],
                     "detection_a_5pct": [round(float(np.mean(det)), 3), round(float(np.std(det)), 3)],
                     "par_niveau": {k: round(v, 3) for k, v in niv.items()}}
    (RESULTATS / "dilution_resultats.json").write_text(json.dumps(
        {"parametres": Params().__dict__, "repetitions": a.repetitions, "resume": resume},
        ensure_ascii=False, indent=2, default=list), encoding="utf-8")
    for n, r in resume.items():
        print(f"{n:52s} AUC {r['auc'][0]:.3f}±{r['auc'][1]:.3f}  détection@5% {r['detection_a_5pct'][0]:.2f}"
              f"  par niveau {r['par_niveau']}")


if __name__ == "__main__":
    main()
