"""Risques du sol par village d'après SOTWIS-Tunisia (ISRIC, 2010, carte au 1/1 000 000, licence CC BY 3.0).

SOTWIS donne ce que SoilGrids ne donne pas : salinité (conductivité de l'extrait saturé), sodium échangeable,
calcaire total, gypse, réserve en eau — pour chaque unité de la carte des sols de Tunisie (250 unités),
décomposée en sols (« composants ») avec leur part de surface.

Usage (une fois ; le jeu de données n'est pas versionné, 18 Mo) :
  1. Télécharger « SOTER-based soil parameter estimates (SOTWIS) for Tunisia » sur https://data.isric.org
  2. Décompresser SOTWIS_TN.zip, puis :
     python ia/sol_sotwis.py chemin/vers/SOTWIS_TN
Sortie : ia/donnees/sol_sotwis.csv et backend/app/modeles/sol_sotwis.json (lu par l'écran « أرضي »).

Calcul : moyenne 0–40 cm (couches D1 0–20 et D2 20–40), pondérée par la part de surface de chaque sol de l'unité.
Fiabilité = part de l'unité décrite par des profils MESURÉS (100 − PropSynthProf). À Nabeul (unité TN34) elle est
de 0 % : les valeurs viennent de profils synthétiques. L'appli les montre donc comme des « risques de la région »
qui disent quelle analyse faire en priorité, jamais comme un verdict sur la parcelle.

Dépendances : pip install pyshp shapely
"""
from __future__ import annotations

import argparse
import csv
import json
import sqlite3
import sys
from pathlib import Path

ICI = Path(__file__).resolve().parent
CSV = ICI / "donnees" / "sol_sotwis.csv"
SORTIE = ICI.parents[0] / "backend" / "app" / "modeles" / "sol_sotwis.json"

# Mêmes villages que backend/app/services/meteo.py
VILLAGES = {
    "Nabeul": (36.456, 10.735), "Dar Chaabane": (36.470, 10.750), "Beni Khiar": (36.468, 10.782),
    "Korba": (36.577, 10.858), "Menzel Temime": (36.781, 10.987), "Hammamet": (36.400, 10.617),
    "Grombalia": (36.599, 10.500), "Soliman": (36.696, 10.491),
}
# Groupes de sols FAO (légende révisée 1990) présents au Cap Bon
GROUPES = {
    "SC": ("ملحية", "Solonchak (sol salé)"), "LV": ("حمراء طينية", "Luvisol"), "LP": ("رقيقة صخرية", "Leptosol"),
    "FL": ("طمي الوديان", "Fluvisol (alluvions)"), "CM": ("بنية", "Cambisol"), "VR": ("طينية تتشقق", "Vertisol"),
    "RG": ("رملية", "Regosol"), "AR": ("رملية", "Arenosol"), "CL": ("جيرية", "Calcisol"), "GY": ("جبسية", "Gypsisol"),
    "KS": ("كستنائية", "Kastanozem"), "SN": ("صودية", "Solonetz"),
}
COLONNES = ["village", "lat", "lon", "unite", "sol_dominant", "fiabilite_pct", "ph", "ce_ds_m", "esp_pct",
            "calcaire_total_pct", "gypse_pct", "carbone_g_kg", "mo_pct", "sable_pct", "argile_pct", "reserve_eau_mm"]
CHAMPS = {"PHAQ": "ph", "ELCO": "ce_ds_m", "ESP": "esp_pct", "TCEQ": "calcaire_total_pct", "GYPS": "gypse_pct",
          "TOTC": "carbone_g_kg", "SDTO": "sable_pct", "CLPC": "argile_pct", "TAWC": "tawc_cm_m"}


def unites_par_point(dossier: Path, points: dict[str, tuple[float, float]]) -> dict[str, int]:
    import shapefile
    from shapely.geometry import Point, shape

    lecteur = shapefile.Reader(str(dossier / "GIS" / "SOTER_primarydata" / "TN_SOTERv1_newsuid.shp"))
    polygones = [(shape(s.shape.__geo_interface__), s.record.as_dict()["SUID"]) for s in lecteur.iterShapeRecords()]
    res = {}
    for nom, (lat, lon) in points.items():
        p = Point(lon, lat)
        dedans = [suid for g, suid in polygones if g.contains(p)]
        res[nom] = dedans[0] if dedans else min(polygones, key=lambda x: x[0].distance(p))[1]  # point côtier : unité la plus proche
    return res


def estimer(db: sqlite3.Connection, suid: int) -> dict:
    compo = db.execute("select NEWSUID, DomFAOgroup, PropSynthProf from SOTERunitComposition where SUID=?",
                       (suid,)).fetchone()
    lignes = db.execute(f"select PROP, TopDep, BotDep, {', '.join(CHAMPS)} from SOTERsummaryFile "
                        "where SUID=? and Layer in ('D1','D2')", (suid,)).fetchall()
    sommes: dict[str, float] = {v: 0.0 for v in CHAMPS.values()}
    poids: dict[str, float] = {v: 0.0 for v in CHAMPS.values()}
    for prop, haut, bas, *vals in lignes:
        w = (prop or 0) * ((bas or 0) - (haut or 0))
        for (code, cle), v in zip(CHAMPS.items(), vals):
            if v is not None and v >= 0 and w > 0:
                sommes[cle] += v * w
                poids[cle] += w
    m = {k: (sommes[k] / poids[k] if poids[k] else None) for k in sommes}
    r = lambda v, n=2: None if v is None else round(v, n)  # noqa: E731
    return {
        "unite": compo[0], "sol_dominant": compo[1], "fiabilite_pct": 100 - int(compo[2] or 0),
        "ph": r(m["ph"]), "ce_ds_m": r(m["ce_ds_m"], 1), "esp_pct": r(m["esp_pct"], 0),
        "calcaire_total_pct": r(m["calcaire_total_pct"] / 10 if m["calcaire_total_pct"] is not None else None, 1),  # g/kg → %
        "gypse_pct": r(m["gypse_pct"] / 10 if m["gypse_pct"] is not None else None, 1),
        "carbone_g_kg": r(m["carbone_g_kg"]),
        "mo_pct": r(m["carbone_g_kg"] / 10 * 1.724 if m["carbone_g_kg"] is not None else None),
        "sable_pct": r(m["sable_pct"], 0), "argile_pct": r(m["argile_pct"], 0),
        "reserve_eau_mm": r(m["tawc_cm_m"] * 4 if m["tawc_cm_m"] is not None else None, 0),  # cm/m sur 40 cm → mm
    }


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("dossier", help="dossier SOTWIS_TN décompressé")
    a = ap.parse_args()
    dossier = Path(a.dossier)
    db = sqlite3.connect(dossier / "Database" / "TN_SOTWISv1.db")
    unites = unites_par_point(dossier, VILLAGES)
    lignes = []
    for nom, (lat, lon) in VILLAGES.items():
        e = {"village": nom, "lat": lat, "lon": lon, **estimer(db, unites[nom])}
        lignes.append(e)
        print(f"{nom:14s} {e['unite']} {e['sol_dominant']} (fiabilité {e['fiabilite_pct']} %) · pH {e['ph']} · "
              f"CEe {e['ce_ds_m']} dS/m · ESP {e['esp_pct']} % · calcaire {e['calcaire_total_pct']} % · "
              f"MO {e['mo_pct']} % · sable {e['sable_pct']} % argile {e['argile_pct']} % · RU {e['reserve_eau_mm']} mm")
    CSV.parent.mkdir(parents=True, exist_ok=True)
    with open(CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLONNES)
        w.writeheader()
        w.writerows(lignes)
    villages = {}
    for l in lignes:
        g = GROUPES.get(l["sol_dominant"], (l["sol_dominant"], l["sol_dominant"]))
        villages[l["village"].lower()] = {**{k: v for k, v in l.items() if k != "village"}, "nom": l["village"],
                                          "sol_ar": g[0], "sol_fr": g[1]}
    SORTIE.parent.mkdir(parents=True, exist_ok=True)
    SORTIE.write_text(json.dumps({
        "source": "SOTWIS-Tunisia v1.0 (ISRIC, Batjes 2010), carte au 1/1 000 000, 0–40 cm, CC BY 3.0",
        "villages": villages}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"→ {CSV}\n→ {SORTIE}")


if __name__ == "__main__":
    main()
