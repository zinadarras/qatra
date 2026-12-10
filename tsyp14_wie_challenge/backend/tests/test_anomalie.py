"""Détection d'une eau possiblement diluée (étude : ia/simulation_dilution.py)."""
from datetime import datetime, timedelta, timezone

from app import config
from app.services.recommendation import Passe, debit_apparent, detecter_anomalie

# Historique d'une productrice : ~1 L/kg, son قطّار donne ~2,5 L/h
HISTO = [Passe(r, d) for r, d in [(0.95, 2.4), (1.00, 2.6), (1.02, 2.5), (0.98, 2.45), (1.05, 2.55),
                                   (0.97, 2.5), (1.01, 2.6), (1.03, 2.4)]]


def test_debit_apparent():
    t0 = datetime(2026, 3, 20, 8, tzinfo=timezone.utc)
    assert debit_apparent(10.0, t0, t0 + timedelta(hours=4)) == 2.5
    assert debit_apparent(10.0, t0, t0 + timedelta(minutes=10)) is None  # durée absurde


def test_eau_ajoutee_detectee():
    # +12 % d'eau dans le bidon : ratio ET débit montent, la chauffe n'a pas duré plus longtemps
    v = detecter_anomalie("zhar", 1.12, HISTO, debit=2.8)
    assert v.anomalie and v.methode == "ratio_debit" and "ajoutée" in v.motifs[0]


def test_belle_recolte_pas_suspecte():
    # Plus d'eau que d'habitude, mais la chauffe a duré plus longtemps : débit normal
    v = detecter_anomalie("zhar", 1.07, HISTO, debit=2.45)
    assert not v.anomalie and v.score < config.SEUIL_RATIO_DEBIT


def test_eau_plus_concentree_jamais_diluee():
    assert not detecter_anomalie("zhar", 0.9, HISTO, debit=2.2).anomalie


def test_sans_duree_regle_des_sigmas():
    v = detecter_anomalie("zhar", 1.15, [h.ratio for h in HISTO])
    assert v.anomalie and v.methode == "sigma"


def test_isolation_forest(monkeypatch):
    monkeypatch.setattr(config, "ANOMALIE_METHODE", "iforest")
    assert detecter_anomalie("zhar", 1.12, HISTO, debit=2.8).anomalie
    v = detecter_anomalie("zhar", 1.07, HISTO, debit=2.45)
    assert v.methode == "iforest" and not v.anomalie


def test_plage_et_mesure_incomplete():
    assert detecter_anomalie("zhar", 1.8, []).anomalie
    assert detecter_anomalie("zhar", None, []).motifs[0].startswith("mesure incomplète")
    assert not detecter_anomalie("zhar", 0.6, []).anomalie  # 0,6 L/kg : rendement publié, pas une erreur
