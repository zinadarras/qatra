"""Météo du verger (Open-Meteo, gratuit, sans clé) : évapotranspiration et pluie à Nabeul.

Sert à deux choses :
  1. ne pas faire arroser pour rien : si le capteur dit « sec » mais qu'une bonne pluie est
     annoncée dans les 48 h, le conseil devient « استنّى، المطر جاي » et le boîtier se tait ;
  2. dire COMBIEN arroser, et conseiller même sans capteur : bilan hydrique FAO-56
     (besoin de l'arbre = Kc × ET0, moins la pluie utile).

Open-Meteo : https://open-meteo.com (CC BY 4.0, usage non commercial gratuit).
Sans réseau, tout se replie sur le capteur seul (aucune erreur visible).
"""
from __future__ import annotations

import logging
import os
import time
from dataclasses import dataclass

import httpx

from .. import config

log = logging.getLogger("zhar.meteo")
URL = os.getenv("METEO_URL", "https://api.open-meteo.com/v1/forecast")

# Coefficient cultural Kc (FAO-56, tableau 12 ; agrumes sans couvert herbacé ≈ 0,65–0,70) — À CALIBRER
KC = {"zhar": 0.70, "ward": 0.80, "atarchia": 0.80}
# Surface qui reçoit l'eau par plant (m²) : 1 mm sur 1 m² = 1 litre — À CALIBRER
SURFACE_M2 = {"zhar": 9.0, "ward": 1.0, "atarchia": 0.5}
PLUIE_UTILE = 0.8          # part de la pluie qui reste dans le sol (FAO : pluie efficace)
PLUIE_ATTENDRE_MM = 5.0    # pluie annoncée sur 48 h au-delà de laquelle on attend
PROBA_ATTENDRE = 60        # % de probabilité de pluie minimum
DEFICIT_ARROSER_MM = 20.0  # sans capteur : déficit sur 7 jours qui déclenche le conseil d'arroser

# Coordonnées des villages connus (sinon Nabeul)
VILLAGES = {
    "nabeul": (36.456, 10.735), "dar chaabane": (36.470, 10.750), "beni khiar": (36.468, 10.782),
    "korba": (36.577, 10.858), "menzel temime": (36.781, 10.987), "hammamet": (36.400, 10.617),
    "grombalia": (36.599, 10.500), "soliman": (36.696, 10.491),
}

_cache: dict[tuple, tuple[float, dict]] = {}


def coordonnees(village: str | None) -> tuple[float, float]:
    return VILLAGES.get((village or "").strip().lower(), VILLAGES["nabeul"])


def lire(lat: float, lon: float) -> dict | None:
    """7 jours passés + 3 jours de prévision, en cache 3 h. None si indisponible."""
    if not config.METEO_ACTIVE:
        return None
    cle = (round(lat, 2), round(lon, 2))
    if cle in _cache and time.time() - _cache[cle][0] < 3 * 3600:
        return _cache[cle][1]
    try:
        r = httpx.get(URL, timeout=6, params={
            "latitude": lat, "longitude": lon, "timezone": "Africa/Tunis", "past_days": 7, "forecast_days": 3,
            "daily": "et0_fao_evapotranspiration,precipitation_sum,precipitation_probability_max,temperature_2m_max",
        })
        r.raise_for_status()
        donnees = r.json()["daily"]
    except Exception as e:  # pas de réseau, quota, format inattendu
        log.info("Open-Meteo indisponible : %s", e)
        return None
    _cache[cle] = (time.time(), donnees)
    return donnees


@dataclass
class Bilan:
    et0_7j: float          # mm évaporés sur les 7 derniers jours (référence gazon)
    besoin_7j: float       # mm dont la culture a eu besoin (Kc × ET0)
    pluie_7j: float        # mm tombés
    deficit_7j: float      # besoin − pluie utile (≥ 0)
    pluie_48h: float       # mm annoncés pour aujourd'hui et demain
    proba_48h: int         # probabilité de pluie maximale (%)
    besoin_jour: float     # mm/jour attendus aujourd'hui
    litres_par_plant: float  # eau pour compenser 3 jours de besoin
    pluie_annoncee: bool

    def dict(self):
        return self.__dict__.copy()


def _n(v) -> float:
    return float(v) if isinstance(v, (int, float)) else 0.0


def bilan(daily: dict, culture: str, aujourd_hui_index: int = 7) -> Bilan:
    """daily = bloc « daily » d'Open-Meteo (past_days=7 → l'indice 7 est aujourd'hui)."""
    kc = KC.get(culture, 0.7)
    et0 = [_n(v) for v in daily.get("et0_fao_evapotranspiration", [])]
    pluie = [_n(v) for v in daily.get("precipitation_sum", [])]
    proba = [int(_n(v)) for v in daily.get("precipitation_probability_max", [])]
    i = min(aujourd_hui_index, max(len(et0) - 1, 0))
    passe_et0, passe_pluie = et0[max(i - 7, 0):i], pluie[max(i - 7, 0):i]
    besoin = kc * sum(passe_et0)
    deficit = max(besoin - PLUIE_UTILE * sum(passe_pluie), 0.0)
    pluie_48 = sum(pluie[i:i + 2])
    proba_48 = max(proba[i:i + 2], default=0)
    besoin_jour = kc * (et0[i] if i < len(et0) else 0.0)
    litres = besoin_jour * 3 * SURFACE_M2.get(culture, 1.0)
    return Bilan(round(sum(passe_et0), 1), round(besoin, 1), round(sum(passe_pluie), 1), round(deficit, 1),
                 round(pluie_48, 1), proba_48, round(besoin_jour, 1), round(litres),
                 pluie_48 >= PLUIE_ATTENDRE_MM and proba_48 >= PROBA_ATTENDRE)


def bilan_village(village: str | None, culture: str) -> Bilan | None:
    d = lire(*coordonnees(village))
    return bilan(d, culture) if d else None


def conseil(etat_capteur: str, b: Bilan | None, culture: str) -> tuple[str, str] | None:
    """Conseil qui remplace celui du capteur seul, ou None pour garder celui du capteur."""
    if b is None:
        return None
    if etat_capteur == "sec" and b.pluie_annoncee:
        return (f"التربة شايحة، أما المطر جاي ({b.pluie_48h:.0f} ملم). استنّي وما تسقيش توّا.",
                f"Sol sec mais {b.pluie_48h:.0f} mm de pluie annoncés sous 48 h : attendre.")
    if etat_capteur == "sec":
        return (f"اسقي الشجر: تقريب {b.litres_par_plant} لتر لكل شجرة.",
                f"Arroser : environ {b.litres_par_plant} L par plant (3 jours de besoin).")
    if etat_capteur == "inconnu":  # pas de capteur : bilan météo seul
        if b.deficit_7j >= DEFICIT_ARROSER_MM and not b.pluie_annoncee:
            return (f"الجمعة هذي ما صبّش برشا والسخانة عالية: اسقي الشجر، تقريب {b.litres_par_plant} لتر لكل شجرة.",
                    f"Déficit de {b.deficit_7j:.0f} mm sur 7 jours : arroser (~{b.litres_par_plant} L par plant).")
        if b.pluie_annoncee:
            return ("المطر جاي: ما يلزمش سقي توّا.", "Pluie annoncée : pas besoin d'arroser.")
        return ("ما يلزمش سقي توّا حسب الطقس.", "D'après la météo, pas besoin d'arroser maintenant.")
    return None
