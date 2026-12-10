"""Synchro hors ligne : journal du boîtier relayé par Bluetooth (téléphone ou point de collecte)."""
from datetime import datetime, timedelta, timezone

from app import config
from app.models import Distillation, Mesure, MessageRecu
from app.services.ingestion import traiter_message

from .conftest import entrer

BOOT = 123456789


def journal(debut_ms=1_000, n_temp=3):
    """Une distillation complète vue par le journal du boîtier (sans heure NTP)."""
    l = [{"s": 1, "y": "session", "d": {"event": "start", "produit": "zhar", "poids_fleurs_kg": 10.0,
                                         "seq": 1, "t": debut_ms, "b": BOOT}}]
    for i in range(n_temp):
        l.append({"s": 2 + i, "y": "telemetry",
                  "d": {"temp_c": 40 + i, "seq": 2 + i, "t": debut_ms + 60_000 * (i + 1), "b": BOOT}})
    s = 2 + n_temp
    l.append({"s": s, "y": "session", "d": {"event": "end", "poids_brut_kg": 11.0, "seq": s,
                                             "t": debut_ms + 4 * 3_600_000, "b": BOOT}})
    return l


def test_lot_bluetooth_reconstitue_les_heures(client, db):
    h = entrer(client, db.cartes["a"])
    assert client.get("/atelier/boitier/ktr-001/dernier-seq", headers=h).json() == {"seq": 0}
    # Le téléphone lit le boîtier 2 h après la fin de la distillation
    fin_ms = 1_000 + 4 * 3_600_000
    lu_le = datetime.now(timezone.utc)
    info = {"b": BOOT, "t": fin_ms + 2 * 3_600_000, "lu_le": lu_le.isoformat()}
    r = client.post("/atelier/boitier/ktr-001/lot", headers=h, json={"info": info, "lignes": journal()}).json()
    assert (r["traites"], r["ignores"], r["dernier_seq"]) == (5, 0, 5)
    assert r["commandes"] == []  # messages anciens : pas de consigne vocale rejouée
    d = db.query(Distillation).one()
    db.refresh(d)
    fin = d.fin if d.fin.tzinfo else d.fin.replace(tzinfo=timezone.utc)
    debut = d.debut if d.debut.tzinfo else d.debut.replace(tzinfo=timezone.utc)
    assert abs((lu_le - fin) - timedelta(hours=2)) < timedelta(seconds=5)
    assert abs((fin - debut) - timedelta(hours=4)) < timedelta(seconds=1)
    assert (d.statut, d.poids_eau_kg) == ("terminee", 10.0)
    assert db.query(Mesure).count() == 3
    assert client.get("/atelier/boitier/ktr-001/dernier-seq", headers=h).json() == {"seq": 5}


def test_doublons_mqtt_puis_bluetooth(client, db):
    # Les deux premiers messages sont passés par MQTT…
    for l in journal()[:2]:
        traiter_message(db, f"zhar/ktr/ktr-001/up/{l['y']}", dict(l["d"]))
    h = entrer(client, db.cartes["a"])
    # …puis le téléphone renvoie tout le journal : rien n'est compté deux fois
    r = client.post("/atelier/boitier/ktr-001/lot", headers=h,
                    json={"info": {"b": BOOT, "t": 5 * 3_600_000}, "lignes": journal()}).json()
    assert (r["traites"], r["ignores"]) == (3, 2)
    r = client.post("/atelier/boitier/ktr-001/lot", headers=h, json={"lignes": journal()}).json()
    assert (r["traites"], r["ignores"]) == (0, 5)
    assert db.query(Distillation).count() == 1 and db.query(Mesure).count() == 3
    assert {m.canal for m in db.query(MessageRecu)} == {"mqtt", "ble"}


def test_relais_en_direct_renvoie_la_consigne(client, db):
    """Message tout juste lu (relais en direct) : la consigne vocale revient au téléphone."""
    h = entrer(client, db.cartes["a"])
    t = 50_000
    lignes = [{"s": 1, "y": "session", "d": {"event": "start", "produit": "zhar", "poids_fleurs_kg": 8,
                                              "seq": 1, "t": t, "b": BOOT}}]
    r = client.post("/atelier/boitier/ktr-001/lot", headers=h,
                    json={"info": {"b": BOOT, "t": t + 500}, "lignes": lignes}).json()
    assert r["commandes"] and "audio" in r["commandes"][0]


def test_cloisonnement_et_cle_de_collecte(client, db, monkeypatch):
    h = entrer(client, db.cartes["a"])
    assert client.post("/atelier/boitier/ktr-002/lot", headers=h, json={"lignes": journal()}).status_code == 404
    assert client.post("/collecte/boitier/ktr-002/lot", json={"lignes": journal()}).status_code == 401
    monkeypatch.setattr(config, "COLLECTE_CLE", "cle-de-test")
    k = {"X-Cle-Collecte": "cle-de-test"}
    assert client.post("/collecte/boitier/ktr-002/lot", headers={"X-Cle-Collecte": "faux"},
                       json={"lignes": journal()}).status_code == 401
    r = client.post("/collecte/boitier/ktr-002/lot", headers=k, json={"lignes": journal()}).json()
    assert r["traites"] == 5
    assert client.get("/collecte/boitier/ktr-002/dernier-seq", headers=k).json() == {"seq": 5}
    assert client.get("/collecte/boitier/inconnu/dernier-seq", headers=k).status_code == 404


def test_heure_ntp_prioritaire(db):
    ts = (datetime.now(timezone.utc) - timedelta(days=1)).timestamp()
    traiter_message(db, "zhar/ktr/ktr-001/up/session",
                    {"event": "start", "produit": "zhar", "poids_fleurs_kg": 9, "seq": 7, "t": 1, "b": 1, "ts": ts})
    d = db.query(Distillation).one()
    debut = d.debut if d.debut.tzinfo else d.debut.replace(tzinfo=timezone.utc)
    assert abs(debut.timestamp() - ts) < 1
