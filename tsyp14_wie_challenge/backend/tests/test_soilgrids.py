"""Estimation du sol par SoilGrids. La réponse ci-dessous est un EXEMPLE au format de l'API
(chiffres inventés), pas une donnée réelle."""
import json
import sys
from pathlib import Path

from app.services import sol

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ia"))
import sol_soilgrids as sg  # noqa: E402


def couche(nom, facteur, valeurs):
    return {"name": nom, "unit_measure": {"d_factor": facteur},
            "depths": [{"label": l, "values": {"mean": m, "Q0.05": m - 5, "Q0.95": m + 5}}
                       for l, m in zip(["0-5cm", "5-15cm", "15-30cm"], valeurs)]}


REPONSE = {"properties": {"layers": [
    couche("phh2o", 10, [78, 80, 82]), couche("soc", 10, [120, 90, 60]), couche("clay", 10, [180, 200, 220]),
    couche("sand", 10, [740, 720, 710]), couche("silt", 10, [100, 100, 90]), couche("cec", 10, [150, 150, 140]),
    couche("nitrogen", 100, [120, 100, 80])]}}


def test_conversion_et_moyenne_0_30cm():
    l = sg.ligne_village("Korba", 36.577, 10.858, REPONSE)
    assert l["ph"] == round((7.8 * 5 + 8.0 * 10 + 8.2 * 15) / 30, 2)
    assert l["mo_pct"] == round(l["carbone_g_kg"] / 10 * 1.724, 2)
    assert 71 < l["sable_pct"] < 73 and l["ph_bas"] < l["ph"] < l["ph_haut"]


def test_estimation_dans_l_ecran_sol(tmp_path, monkeypatch):
    monkeypatch.setattr(sg, "CSV", tmp_path / "sol.csv")
    monkeypatch.setattr(sg, "SORTIE", tmp_path / "sol.json")
    sg.ecrire([sg.ligne_village("Korba", 36.577, 10.858, REPONSE)])
    monkeypatch.setattr(sol, "SOILGRIDS", tmp_path / "sol.json")
    monkeypatch.setattr(sol, "SOTWIS", tmp_path / "absent.json")
    sol._soilgrids.cache_clear()
    sol._sotwis.cache_clear()
    try:
        e = sol.estimation_village("korba", "zhar")
        assert e["source"].startswith("SoilGrids") and {c["cle"] for c in e["criteres"]} == {"ph", "mo"}
        assert e["texture_ar"] == "رملية"           # ≈ 72 % de sable
        assert sol.estimation_village("Village inconnu", "zhar") is None
        # reconstruction depuis le CSV (saisie manuelle, ex. Google Earth Engine)
        monkeypatch.setattr(sys, "argv", ["sg", "--depuis-csv"])
        sg.main()
        assert "korba" in json.loads((tmp_path / "sol.json").read_text(encoding="utf-8"))["villages"]
    finally:
        sol._soilgrids.cache_clear()
        sol._sotwis.cache_clear()


def test_texture():
    assert sol.texture(45, 20)[0] == "طينية" and sol.texture(20, 40)[0] == "متوسطة" and sol.texture(None, 10) is None


def test_sotwis_risques_de_la_region(monkeypatch, tmp_path):
    """Vraies valeurs SOTWIS-Tunisia (backend/app/modeles/sol_sotwis.json), sans SoilGrids."""
    monkeypatch.setattr(sol, "SOILGRIDS", tmp_path / "absent.json")
    sol._soilgrids.cache_clear()
    sol._sotwis.cache_clear()
    try:
        e = sol.estimation_village("Dar Chaabane", "zhar")
        assert e["source"].startswith("SOTWIS") and e["mesures_pct"] == 0     # unité TN34 : profils synthétiques
        r = {x["cle"]: x for x in e["risques"]}
        assert r["ce"]["niveau"] == "orange" and "تحليل الملوحة" in r["ce"]["conseil_ar"]
        assert all(x["niveau"] != "rouge" for x in e["risques"])              # jamais un verdict sur la parcelle
        assert {c["cle"] for c in e["criteres"]} == {"ph", "mo"}
        assert all(c["niveau"] != "rouge" for c in e["criteres"])            # MO 0,66 % : orange, pas rouge
        k = sol.estimation_village("Korba", "ward")
        assert {x["cle"]: x["niveau"] for x in k["risques"]}["ce"] == "vert"
    finally:
        sol._soilgrids.cache_clear()
        sol._sotwis.cache_clear()
