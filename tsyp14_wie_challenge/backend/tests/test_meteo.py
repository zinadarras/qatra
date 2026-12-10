"""Conseil d'arrosage avec la météo (Open-Meteo simulé : pas d'accès réseau dans les tests)."""
from app.services import meteo


def jours(et0, pluie, proba):
    return {"et0_fao_evapotranspiration": et0, "precipitation_sum": pluie, "precipitation_probability_max": proba}


SEC = jours([5.0] * 10, [0.0] * 10, [0] * 10)                       # 7 jours chauds sans pluie
PLUIE = jours([4.0] * 10, [0.0] * 7 + [12.0, 6.0, 0.0], [0] * 7 + [85, 70, 10])


def test_bilan_fao56():
    b = meteo.bilan(SEC, "zhar")
    assert b.et0_7j == 35.0 and b.besoin_7j == 24.5 and b.deficit_7j == 24.5
    assert b.besoin_jour == 3.5 and b.litres_par_plant == round(3.5 * 3 * 9)
    assert not b.pluie_annoncee


def test_pluie_annoncee_on_attend():
    b = meteo.bilan(PLUIE, "zhar")
    assert b.pluie_annoncee and b.pluie_48h == 18.0
    ar, fr = meteo.conseil("sec", b, "zhar")
    assert "attendre" in fr and "استنّي" in ar


def test_sec_dit_combien_arroser():
    ar, fr = meteo.conseil("sec", meteo.bilan(SEC, "zhar"), "zhar")
    assert "94 L" in fr


def test_sans_capteur_bilan_seul():
    assert "arroser" in meteo.conseil("inconnu", meteo.bilan(SEC, "zhar"), "zhar")[1]
    assert "pas besoin" in meteo.conseil("inconnu", meteo.bilan(PLUIE, "zhar"), "zhar")[1]
    assert meteo.conseil("ok", meteo.bilan(SEC, "zhar"), "zhar") is None
    assert meteo.conseil("sec", None, "zhar") is None  # pas de réseau : conseil du capteur


def test_boitier_se_tait_si_pluie(db, monkeypatch):
    from app.models import Productrice
    from app.models_sol import CapteurVerger
    from app.services.sol import traiter_message_verger
    p = db.query(Productrice).first()
    db.add(CapteurVerger(id="vrg-9", productrice_id=p.id, culture="zhar"))
    db.commit()
    monkeypatch.setattr(meteo, "bilan_village", lambda v, c: meteo.bilan(PLUIE, c))
    assert traiter_message_verger(db, "zhar/vrg/vrg-9/up/mesure", {"sol_pct": 10}) == []
    monkeypatch.setattr(meteo, "bilan_village", lambda v, c: meteo.bilan(SEC, c))
    db.get(CapteurVerger, "vrg-9").alerte_arrosage_le = None
    assert traiter_message_verger(db, "zhar/vrg/vrg-9/up/mesure", {"sol_pct": 10})


def test_coordonnees():
    assert meteo.coordonnees("Dar Chaabane") == (36.470, 10.750)
    assert meteo.coordonnees(None) == meteo.VILLAGES["nabeul"]
