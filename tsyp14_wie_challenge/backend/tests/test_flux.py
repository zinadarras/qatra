"""Parcours de bout en bout dans l'atelier personnel d'une productrice."""
from datetime import date

from app import audio
from app.models import Boitier, Distillation
from app.services import recommendation as reco
from app.services.ingestion import traiter_message

from .conftest import entrer


def distiller(db, boitier="ktr-001", fleurs=10.0, brut=11.0, temps=(30, 40, 50), produit="zhar"):
    T = f"zhar/ktr/{boitier}/up"
    cmds = traiter_message(db, f"{T}/session", {"event": "start", "produit": produit, "poids_fleurs_kg": fleurs})
    assert cmds[0][1]["audio"] == audio.DEBUT[produit]
    alertes = []
    for t in temps:
        alertes += traiter_message(db, f"{T}/telemetry", {"temp_c": t})
    cmds = traiter_message(db, f"{T}/session", {"event": "end", "poids_brut_kg": brut})
    assert cmds[0][1]["audio"] == audio.DECIDER
    return db.query(Distillation).order_by(Distillation.id.desc()).first(), alertes


def test_distillation_ratio_et_alerte(db):
    d, alertes = distiller(db)
    assert (d.statut, d.poids_eau_kg, d.ratio, d.anomalie) == ("terminee", 10.0, 1.0, False)
    assert d.alertes_refroidissement == 1
    assert alertes[0] == ("zhar/ktr/ktr-001/down/cmd", {"audio": audio.CHANGER_EAU, "buzzer": True})


def test_eau_diluee_detectee(db):
    d, _ = distiller(db, fleurs=10, brut=19)
    assert d.anomalie and "diluée" in d.anomalie_motif


def test_messages_invalides_ignores(db):
    assert traiter_message(db, "zhar/ktr/inconnu/up/session", {"event": "start"}) == []
    assert traiter_message(db, "zhar/ktr/ktr-001/up/session", b"pas du json") == []
    r = traiter_message(db, "zhar/ktr/ktr-001/up/session", {"event": "start", "produit": "jasmin"})
    assert r[0][1]["audio"] == audio.ERREUR


def test_tare_a_distance(db):
    traiter_message(db, "zhar/ktr/ktr-001/up/tare", {"poids_kg": 1.35})
    assert db.get(Boitier, "ktr-001").tare_contenant_kg == 1.35


def test_acces_par_carte(client, db):
    assert client.get("/atelier/moi").status_code == 401
    assert client.post("/atelier/entrer", json={"jeton_carte": "x" * 20}).status_code == 401
    h = entrer(client, db.cartes["a"])
    assert client.get("/atelier/moi", headers=h).json()["nom"] == "Secret Nom A"


def test_cloisonnement_entre_productrices(client, db):
    d, _ = distiller(db, boitier="ktr-001")
    hb = entrer(client, db.cartes["b"])
    assert client.get("/atelier/distillations", headers=hb).json() == []
    assert client.get(f"/atelier/distillations/{d.id}", headers=hb).status_code == 404
    assert client.post(f"/atelier/distillations/{d.id}/decision", json={"decision": "vendre"},
                       headers=hb).status_code == 404


def test_nouvelle_carte_desactive_l_ancienne(client, db):
    from app.models import Productrice
    from app.services.cartes import nouvelle_carte
    h = entrer(client, db.cartes["a"])
    nouvelle_carte(db, db.get(Productrice, 1))  # carte perdue → nouvelle carte
    assert client.get("/atelier/moi", headers=h).status_code == 401
    assert client.post("/atelier/entrer", json={"jeton_carte": db.cartes["a"]}).status_code == 401


def test_parcours_complet(client, db):
    d, _ = distiller(db)
    h = entrer(client, db.cartes["a"])
    moi = client.get("/atelier/moi", headers=h).json()
    assert moi["a_decider"] == 1

    # Étiquettes : 10 L pesés → 18 × 500 ml possibles (+2 % de tolérance), pas 25
    assert client.post(f"/atelier/distillations/{d.id}/bouteilles", json={"nombre": 25, "volume_ml": 500},
                       headers=h).status_code == 409
    r = client.post(f"/atelier/distillations/{d.id}/bouteilles", json={"nombre": 6, "volume_ml": 500}, headers=h)
    codes = [b["code"] for b in r.json()]

    # Pas de vente tant qu'elle n'a pas décidé « نبيع »
    s = client.post("/atelier/souk/ouvrir", json={"souk": "Souk de Nabeul"}, headers=h).json()
    r = client.post(f"/atelier/souk/{s['id']}/sortie", json={"lignes": [{"produit": "zhar", "nombre": 4}]},
                    headers=h).json()
    assert r["lignes"][0]["emportees"] == 0

    assert client.post(f"/atelier/distillations/{d.id}/decision", json={"decision": "vendre"},
                       headers=h).json()["accord"] == "accepte"
    r = client.post(f"/atelier/souk/{s['id']}/sortie", json={"lignes": [{"produit": "zhar", "nombre": 4}]},
                    headers=h).json()
    assert r["lignes"][0]["emportees"] == 4
    stock = client.get("/atelier/moi", headers=h).json()["stock"][0]
    assert (stock["a_vendre"], stock["au_souk"]) == (2, 4)

    # Fin de journée : 4 emportées − 1 revenue = 3 vendues
    r = client.post(f"/atelier/souk/{s['id']}/cloture",
                    json={"lignes": [{"produit": "zhar", "retours": 1, "prix_dt": 16}]}, headers=h).json()
    assert r == {"vendues": 3, "retours": 1, "total_dt": 48.0}
    gains = client.get("/atelier/moi", headers=h).json()["gains"]
    assert (gains["mois_dt"], gains["bouteilles"]) == (48.0, 3)

    # Fiche publique sans nom ; la précommande arrive chez elle, pas chez une autre
    fiche = client.get(f"/public/b/{codes[0]}").json()
    assert fiche["produit_ar"] == "ماء الزهر" and "Secret" not in str(fiche)
    assert client.get(f"/public/qr/{codes[0]}.png").headers["content-type"] == "image/png"
    assert client.post("/public/precommandes", json={"code_origine": codes[0], "quantite": 2, "nom_client": "Client",
                                                      "telephone_client": "+21600000"}).status_code == 201
    pcs = client.get("/atelier/precommandes", headers=h).json()
    assert len(pcs) == 1 and pcs[0]["produit"] == "zhar"
    assert client.get("/atelier/precommandes", headers=entrer(client, db.cartes["b"])).json() == []
    assert client.post(f"/atelier/precommandes/{pcs[0]['id']}/statut", json={"statut": "prete"},
                       headers=h).json()["statut"] == "prete"

    # Prix observé au souk → base des prix conseillés
    client.post("/atelier/prix-observe", json={"produit": "zhar", "souk": "Nabeul", "prix_litre_dt": 40}, headers=h)
    prix = client.get("/atelier/prix", headers=h).json()["zhar"]
    assert "relevé" in prix["source"] and prix["prix_plancher"] <= prix["prix_conseille"]


def test_conseil_vendre_stocker():
    assert reco.conseil_vendre_stocker(date(2027, 1, 10))["conseil"] == "stocker"
    assert reco.conseil_vendre_stocker(date(2027, 2, 20))["conseil"] == "vendre"
    assert reco.conseil_vendre_stocker(date(2027, 11, 1))["conseil"] == "vendre"
