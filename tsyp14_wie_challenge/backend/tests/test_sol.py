"""Module verger : analyse de sol (feux et conseils), capteur d'humidité, alerte « اسقي الشجر »."""
from datetime import date, timedelta

from app import audio
from app.models import Productrice
from app.models_sol import AnalyseSol, CapteurVerger, MesureVerger
from app.services import ingestion, sol
from tests.conftest import entrer


def _analyse(**kw):
    base = dict(productrice_id=1, culture="zhar", date_prelevement=date.today(), ph=7.0, ce_ds_m=1.0, mo_pct=2.5,
                p_ppm=20, k_ppm=250, calcaire_actif_pct=5)
    return AnalyseSol(**(base | kw))


def test_feux():
    assert sol.niveau_global(sol.evaluer(_analyse())) == "vert"
    crit = {c.cle: c for c in sol.evaluer(_analyse(ph=8.0, ce_ds_m=3.0, mo_pct=0.8))}
    assert crit["ph"].niveau == "orange" and crit["ce"].niveau == "rouge" and crit["mo"].niveau == "rouge"
    assert "مالحة" in crit["ce"].conseil_ar
    # même salinité : le géranium la supporte mieux que le bigaradier (seuils par culture)
    assert {c.cle: c for c in sol.evaluer(_analyse(culture="atarchia", ce_ds_m=1.8))}["ce"].niveau == "vert"
    assert {c.cle: c for c in sol.evaluer(_analyse(ce_ds_m=1.8))}["ce"].niveau == "orange"
    # valeur absente : critère non affiché
    assert "k" not in {c.cle for c in sol.evaluer(_analyse(k_ppm=None))}


def test_capteur_et_alerte_arrosage(db):
    a = db.query(Productrice).filter_by(nom="Secret Nom A").one()
    db.add(CapteurVerger(id="vrg-001", productrice_id=a.id, culture="zhar"))
    db.commit()
    cmds = ingestion.traiter_message(db, "zhar/vrg/vrg-001/up/mesure", '{"sol_pct": 30, "t_air": 25, "batt_v": 3.9}')
    assert cmds == []  # sol humide : rien à dire
    cmds = ingestion.traiter_message(db, "zhar/vrg/vrg-001/up/mesure", {"sol_pct": 12})
    assert cmds == [("zhar/ktr/ktr-001/down/cmd", {"audio": audio.ARROSER})]  # son boîtier, pas celui de B
    assert ingestion.traiter_message(db, "zhar/vrg/vrg-001/up/mesure", {"sol_pct": 11}) == []  # pas de répétition
    assert db.query(MesureVerger).count() == 3
    # valeurs aberrantes ignorées, capteur inconnu ignoré
    ingestion.traiter_message(db, "zhar/vrg/vrg-001/up/mesure", {"sol_pct": 250})
    assert db.query(MesureVerger).order_by(MesureVerger.id.desc()).first().humidite_sol_pct is None
    assert ingestion.traiter_message(db, "zhar/vrg/inconnu/up/mesure", {"sol_pct": 5}) == []
    # 13 h plus tard, l'alerte peut revenir
    c = db.get(CapteurVerger, "vrg-001")
    c.alerte_arrosage_le = c.alerte_arrosage_le - timedelta(hours=13)
    db.commit()
    assert ingestion.traiter_message(db, "zhar/vrg/vrg-001/up/mesure", {"sol_pct": 10}) != []


def test_ecran_sol_cloisonne(client, db):
    a = db.query(Productrice).filter_by(nom="Secret Nom A").one()
    ha, hb = entrer(client, db.cartes["a"]), entrer(client, db.cartes["b"])
    # pas de verger : l'écran n'apparaît pas
    assert client.get("/atelier/sol", headers=ha).json() == {"verger": False}
    assert client.get("/atelier/moi", headers=ha).json()["verger"] is None

    db.add(CapteurVerger(id="vrg-001", productrice_id=a.id, culture="zhar"))
    db.add(_analyse(productrice_id=a.id, ph=8.1, date_prelevement=date.today() - timedelta(days=500)))
    db.commit()
    ingestion.traiter_message(db, "zhar/vrg/vrg-001/up/mesure", {"sol_pct": 12})

    v = client.get("/atelier/sol", headers=ha).json()
    assert v["verger"] and v["capteurs"][0]["etat"] == "sec" and v["capteurs"][0]["en_ligne"]
    an = v["analyses"][0]
    assert an["niveau"] == "orange" and an["a_refaire"] and an["culture_ar"] == "شجر القارص"
    assert "اسقي الشجر" in v["voix"] and "تحليل جديد" in v["voix"]
    assert client.get("/atelier/moi", headers=ha).json()["verger"] == {"a_arroser": True}
    # l'autre productrice ne voit rien de ce verger
    assert client.get("/atelier/sol", headers=hb).json() == {"verger": False}
