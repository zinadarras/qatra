"""Import Google Trends → indice mensuel → conseil vendre / garder.
Le CSV de test est un EXEMPLE de format (chiffres inventés), pas une donnée réelle."""
import json
import sys
from datetime import date
from pathlib import Path

from app.services import recommendation as reco
from app.services import saisonnalite

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ia"))
import tendances  # noqa: E402

EXEMPLE = Path(__file__).parent / "fixtures" / "trends_exemple.csv"


def test_import_et_conseil(tmp_path, monkeypatch):
    sortie = tmp_path / "saisonnalite.json"
    monkeypatch.setattr(tendances, "SORTIE", sortie)
    monkeypatch.setattr(tendances, "graphique", lambda res: None)  # ne pas écraser la vraie figure
    monkeypatch.setattr(sys, "argv", ["tendances", str(EXEMPLE), "--produits", "zhar,ward"])
    tendances.main()
    d = json.loads(sortie.read_text(encoding="utf-8"))
    assert d["termes"]["zhar"].startswith("ماء الزهر")
    assert max(d["indice"]["zhar"], key=d["indice"]["zhar"].get) == "3"
    monkeypatch.setattr(saisonnalite, "FICHIER", sortie)
    saisonnalite._donnees.cache_clear()
    try:
        assert 3 in saisonnalite.mois_forts("zhar")
        # hors des pics du calendrier : la saisonnalité en ligne décide
        assert reco.conseil_vendre_stocker(date(2026, 3, 10), "zhar")["conseil"] == "vendre"
        assert reco.conseil_vendre_stocker(date(2026, 1, 10), "zhar")["conseil"] == "stocker"
        assert "Google Trends" in reco.conseil_vendre_stocker(date(2026, 1, 10), "zhar")["raison"]
    finally:
        saisonnalite._donnees.cache_clear()


def test_vrais_exports_trends(tmp_path, monkeypatch):
    """Exports réels (ia/donnees/trends/, un fichier par terme + régions)."""
    sortie = tmp_path / "s.json"
    monkeypatch.setattr(tendances, "SORTIE", sortie)
    monkeypatch.setattr(tendances, "graphique", lambda res: None)
    monkeypatch.setattr(sys, "argv", ["tendances"])
    tendances.main()
    d = json.loads(sortie.read_text(encoding="utf-8"))
    assert set(d["indice"]) == {"zhar", "ward", "atarchia"}
    assert d["serie_creuse"]["atarchia"] and not d["serie_creuse"]["zhar"]
    assert d["regions"]["zhar"][0]["region"] and len(d["regions"]["ward"]) == 5
    assert d["periode"]["zhar"][1] == "2026-10-01"  # dernier mois (incomplet) ignoré


def test_sans_fichier_pas_d_effet(monkeypatch, tmp_path):
    monkeypatch.setattr(saisonnalite, "FICHIER", tmp_path / "absent.json")
    saisonnalite._donnees.cache_clear()
    assert reco.conseil_vendre_stocker(date(2026, 1, 10), "zhar")["raison"] == "aucun pic de demande proche"
    saisonnalite._donnees.cache_clear()
