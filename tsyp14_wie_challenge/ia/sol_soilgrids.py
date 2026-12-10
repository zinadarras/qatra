"""Estimation du sol des villages de Nabeul à partir de SoilGrids (ISRIC, carte mondiale à 250 m).

À lancer UNE FOIS sur un PC qui a Internet (le serveur de l'appli n'appelle jamais SoilGrids en direct :
son API est en version bêta et parfois suspendue).

  python ia/sol_soilgrids.py                 # interroge SoilGrids pour chaque village
  python ia/sol_soilgrids.py --village "Dar Chaabane" --lat 36.470 --lon 10.750   # ajouter un village

Sortie : ia/donnees/sol_villages.csv (lisible) et backend/app/modeles/sol_villages.json (lu par l'appli).
L'écran « أرضي » l'affiche comme « تقدير » tant que la productrice n'a pas d'analyse de laboratoire.

Ce que SoilGrids donne (0–30 cm, moyenne pondérée des couches 0–5, 5–15 et 15–30 cm) :
  pH eau, carbone organique (→ matière organique = C × 1,724), argile, sable, limon, CEC, azote total.
Ce qu'il ne donne PAS : salinité, phosphore, potassium, calcaire actif → seule l'analyse de laboratoire les mesure.
Précision : ± environ 0,5 unité de pH ; une estimation régionale, pas la parcelle.

Si l'API répond « paused » ou 5xx : réessayer plus tard, ou récupérer les mêmes couches dans Google Earth Engine
(collection « projects/soilgrids-isric/… ») et remplir ia/donnees/sol_villages.csv à la main, puis :
  python ia/sol_soilgrids.py --depuis-csv
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ICI = Path(__file__).resolve().parent
CSV = ICI / "donnees" / "sol_villages.csv"
SORTIE = ICI.parents[0] / "backend" / "app" / "modeles" / "sol_villages.json"
URL = "https://rest.isric.org/soilgrids/v2.0/properties/query"

# Mêmes villages que backend/app/services/meteo.py
VILLAGES = {
    "Nabeul": (36.456, 10.735), "Dar Chaabane": (36.470, 10.750), "Beni Khiar": (36.468, 10.782),
    "Korba": (36.577, 10.858), "Menzel Temime": (36.781, 10.987), "Hammamet": (36.400, 10.617),
    "Grombalia": (36.599, 10.500), "Soliman": (36.696, 10.491),
}
PROPRIETES = ["phh2o", "soc", "clay", "sand", "silt", "cec", "nitrogen"]
COUCHES = {"0-5cm": 5, "5-15cm": 10, "15-30cm": 15}
COLONNES = ["village", "lat", "lon", "ph", "ph_bas", "ph_haut", "carbone_g_kg", "mo_pct", "argile_pct", "sable_pct",
            "limon_pct", "cec_cmol_kg", "azote_g_kg"]


def interroger(lat: float, lon: float) -> dict:
    params = [("lon", lon), ("lat", lat)] + [("property", p) for p in PROPRIETES] \
        + [("depth", d) for d in COUCHES] + [("value", v) for v in ("mean", "Q0.05", "Q0.95")]
    url = URL + "?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept": "application/json"}), timeout=60) as r:
        return json.load(r)


def moyenne_0_30(couche: dict, valeur: str = "mean") -> float | None:
    facteur = couche.get("unit_measure", {}).get("d_factor", 1) or 1
    total = poids = 0.0
    for d in couche.get("depths", []):
        v = d.get("values", {}).get(valeur)
        if v is None or d["label"] not in COUCHES:
            continue
        total += v / facteur * COUCHES[d["label"]]
        poids += COUCHES[d["label"]]
    return round(total / poids, 2) if poids else None


def ligne_village(nom: str, lat: float, lon: float, reponse: dict) -> dict:
    couches = {c["name"]: c for c in reponse.get("properties", {}).get("layers", [])}
    m = {p: moyenne_0_30(couches[p]) if p in couches else None for p in PROPRIETES}
    carbone = m["soc"]  # dg/kg ÷ 10 = g/kg
    return {
        "village": nom, "lat": lat, "lon": lon,
        "ph": m["phh2o"],
        "ph_bas": moyenne_0_30(couches["phh2o"], "Q0.05") if "phh2o" in couches else None,
        "ph_haut": moyenne_0_30(couches["phh2o"], "Q0.95") if "phh2o" in couches else None,
        "carbone_g_kg": carbone,
        "mo_pct": round(carbone / 10 * 1.724, 2) if carbone is not None else None,
        "argile_pct": m["clay"], "sable_pct": m["sand"], "limon_pct": m["silt"],  # g/kg ÷ 10 = %
        "cec_cmol_kg": m["cec"], "azote_g_kg": m["nitrogen"],
    }


def ecrire(lignes: list[dict]):
    CSV.parent.mkdir(parents=True, exist_ok=True)
    with open(CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLONNES)
        w.writeheader()
        w.writerows(lignes)
    donnees = {l["village"].strip().lower(): {k: v for k, v in l.items() if k != "village"} | {"nom": l["village"]}
               for l in lignes}
    SORTIE.parent.mkdir(parents=True, exist_ok=True)
    SORTIE.write_text(json.dumps({"source": "SoilGrids 2.0 (ISRIC), 0–30 cm, résolution 250 m",
                                  "villages": donnees}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{len(lignes)} village(s) → {CSV} et {SORTIE}")


def lire_csv() -> list[dict]:
    lignes = []
    for r in csv.DictReader(open(CSV, encoding="utf-8")):
        lignes.append({k: (r[k] if k == "village" else (float(r[k]) if r.get(k) not in (None, "") else None))
                       for k in COLONNES})
    return lignes


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--village")
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    ap.add_argument("--depuis-csv", action="store_true", help="reconstruire le JSON depuis le CSV (saisie manuelle)")
    a = ap.parse_args()
    if a.depuis_csv:
        return ecrire(lire_csv())

    villages = {a.village: (a.lat, a.lon)} if a.village else VILLAGES
    deja = {l["village"]: l for l in lire_csv()} if CSV.exists() else {}
    for nom, (lat, lon) in villages.items():
        try:
            deja[nom] = ligne_village(nom, lat, lon, interroger(lat, lon))
            l = deja[nom]
            print(f"{nom:14s} pH {l['ph']} ({l['ph_bas']}–{l['ph_haut']}) · MO {l['mo_pct']} % · "
                  f"argile {l['argile_pct']} % · sable {l['sable_pct']} %")
        except Exception as e:  # API suspendue, réseau, quota
            print(f"{nom:14s} échec : {e}  (voir l'aide en haut du fichier)")
        time.sleep(1.5)  # rester poli avec un service gratuit
    if deja:
        ecrire(list(deja.values()))


if __name__ == "__main__":
    main()
