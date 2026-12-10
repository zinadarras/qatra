"""Saisonnalité de la demande à partir de Google Trends (exports CSV faits à la main).

Google Trends n'a pas d'API officielle : on exporte les CSV depuis le site, une fois par an.
  1. https://trends.google.com/trends/explore?geo=TN&date=today%205-y
  2. Un terme par produit : « ماء الزهر », « ماء الورد », « ماء العطرشية » (Tunisie, 5 ans)
  3. « Intérêt au fil du temps » → ⤓ (time_series_TN_….csv) et « Intérêt par région » → ⤓ (by_region_TN_….csv)
  4. Ranger les fichiers dans ia/donnees/trends/ sous les noms <produit>_temps.csv et <produit>_regions.csv
     (produit = zhar, ward ou atarchia), puis :  python ia/tendances.py
     Un ancien export « multiTimeline.csv » à plusieurs colonnes marche aussi :
     python ia/tendances.py multiTimeline.csv --produits zhar,ward,atarchia

Sortie : backend/app/modeles/saisonnalite.json
  - indice par mois (1 = moyenne de l'année) pour le conseil « vendre / garder » ;
  - régions qui cherchent le plus chaque produit (écran « وين نبيع »).

Attention aux zéros : chez Google Trends, 0 veut dire « pas assez de recherches », pas « aucune demande ».
  - série bien remplie (zhar, ward) : un 0 isolé est un trou de données → ignoré ;
  - série creuse (atarchia : surtout des 0) : le fait d'apparaître un mois donné EST le signal → 0 gardé.
Le dernier mois de l'export est souvent incomplet → ignoré.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

ICI = Path(__file__).resolve().parent
DOSSIER = ICI / "donnees" / "trends"
SORTIE = ICI.parents[0] / "backend" / "app" / "modeles" / "saisonnalite.json"
PRODUITS = ["zhar", "ward", "atarchia"]
SEUIL_CREUX = 0.5  # plus de la moitié de zéros = série creuse
MOIS_AR = ["جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان", "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]


def lire_trends(chemin) -> tuple[list[str], list[tuple[str, list[float]]]]:
    """Lit un export Google Trends (lignes d'en-tête variables, valeurs « <1 »)."""
    lignes = list(csv.reader(open(chemin, encoding="utf-8-sig")))
    debut = next(i for i, l in enumerate(lignes)
                 if l and l[0].strip().lower() in ("mois", "month", "semaine", "week", "time", "temps"))
    termes = [t.split(":")[0].strip() for t in lignes[debut][1:]]
    donnees = []
    for l in lignes[debut + 1:]:
        if len(l) < 2 or not l[0]:
            continue
        vals = [0.5 if v.strip() == "<1" else float(v or 0) for v in l[1:]]
        donnees.append((l[0], vals))
    return termes, donnees


def lire_regions(chemin) -> list[dict]:
    lignes = list(csv.reader(open(chemin, encoding="utf-8-sig")))
    debut = next(i for i, l in enumerate(lignes) if l and l[0].strip().lower() in ("region", "région", "région/état"))
    return [{"region": l[0], "indice": int(float(l[1]))} for l in lignes[debut + 1:] if len(l) >= 2 and l[1].strip()]


def indice_mensuel(serie: list[tuple[str, float]], garder_dernier: bool = False) -> dict:
    if not garder_dernier:
        serie = serie[:-1]
    valeurs = [v for _, v in serie]
    creuse = sum(v == 0 for v in valeurs) / max(len(valeurs), 1) > SEUIL_CREUX
    par_mois: dict[int, list[float]] = defaultdict(list)
    for periode, v in serie:
        if v == 0 and not creuse:
            continue  # trou de données
        par_mois[int(periode[5:7])].append(v)
    moy = {m: sum(v) / len(v) for m, v in par_mois.items() if v}
    globale = sum(moy.values()) / len(moy) if moy else 1.0
    return {"creuse": creuse, "annees": round(len(serie) / 12, 1),
            "indice": {m: round(moy[m] / globale, 2) for m in sorted(moy)}}


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # console Windows : termes en arabe
    ap = argparse.ArgumentParser()
    ap.add_argument("csv", nargs="?", help="ancien export multiTimeline.csv (sinon : ia/donnees/trends/)")
    ap.add_argument("--produits", default="zhar,ward,atarchia")
    ap.add_argument("--dossier", default=str(DOSSIER))
    ap.add_argument("--garder-dernier", action="store_true", help="garder le dernier mois (souvent incomplet)")
    a = ap.parse_args()

    series: dict[str, tuple[str, list[tuple[str, float]]]] = {}
    regions: dict[str, list[dict]] = {}
    if a.csv:
        termes, donnees = lire_trends(a.csv)
        for i, p in enumerate(a.produits.split(",")[:len(termes)]):
            series[p] = (termes[i], [(t, v[i]) for t, v in donnees])
    else:
        d = Path(a.dossier)
        for p in PRODUITS:
            if (d / f"{p}_temps.csv").exists():
                termes, donnees = lire_trends(d / f"{p}_temps.csv")
                series[p] = (termes[0], [(t, v[0]) for t, v in donnees])
            if (d / f"{p}_regions.csv").exists():
                regions[p] = lire_regions(d / f"{p}_regions.csv")
    if not series:
        sys.exit(f"aucun export trouvé dans {a.dossier} (voir l'aide en haut du fichier)")

    res = {"source": "Google Trends (Tunisie)", "termes": {}, "periode": {}, "indice": {}, "serie_creuse": {},
           "regions": {p: r[:5] for p, r in regions.items()}}
    for p, (terme, serie) in series.items():
        r = indice_mensuel(serie, a.garder_dernier)
        res["termes"][p], res["indice"][p], res["serie_creuse"][p] = terme, r["indice"], r["creuse"]
        res["periode"][p] = [serie[0][0], serie[-1 if a.garder_dernier else -2][0]]
        forts = [m for m, v in r["indice"].items() if v >= 1.3]
        print(f"{p:9s} ({terme}) {'série creuse' if r['creuse'] else 'série pleine'} · mois forts (≥ 1,3) : "
              + (", ".join(f"{MOIS_AR[m - 1]} {r['indice'][m]}" for m in forts) or "aucun"))
        if p in regions:
            print("          régions : " + ", ".join(x["region"] for x in regions[p][:5]))
    SORTIE.parent.mkdir(parents=True, exist_ok=True)
    SORTIE.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    print("→", SORTIE)
    graphique(res)


def graphique(res: dict):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        return
    couleurs = {"zhar": "#b7830f", "ward": "#b2405f", "atarchia": "#4f7f2e"}
    noms = {"zhar": "eau de fleur d'oranger", "ward": "eau de rose", "atarchia": "eau de géranium"}
    fig, ax = plt.subplots(figsize=(7.5, 3.6))
    for p, ind in res["indice"].items():
        mois = list(range(1, 13))
        ax.plot(mois, [ind.get(m, ind.get(str(m), 0)) for m in mois], marker="o", lw=2, color=couleurs.get(p),
                label=f"{noms.get(p, p)}" + (" (série creuse)" if res["serie_creuse"].get(p) else ""))
    ax.axhline(1, color="#999", lw=1, ls=":")
    ax.axhline(1.3, color="#d93025", lw=1, ls="--")
    ax.set_xticks(range(1, 13), ["jan", "fév", "mar", "avr", "mai", "juin", "juil", "août", "sep", "oct", "nov", "déc"])
    ax.set_ylabel("recherches / moyenne de l'année")
    ax.set_title("Saisonnalité des recherches Google en Tunisie (déc. 2021 – oct. 2026)")
    ax.legend(fontsize=8)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    (ICI / "resultats").mkdir(exist_ok=True)
    fig.savefig(ICI / "resultats" / "saisonnalite_trends.png", dpi=160)


if __name__ == "__main__":
    main()
