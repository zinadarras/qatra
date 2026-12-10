"""Boutique en ligne et écran « où vendre »."""
from datetime import date, datetime, timedelta, timezone

from app.models import Bouteille, Distillation, Evenement, PrixReference, Vente
from app.models_enquete import EnqueteProductrice, EnqueteVente
from app.services import ou_vendre

from .conftest import entrer
from .test_flux import distiller


def preparer(client, db, nb=6):
    """Productrice A : une distillation de zhar, « نبيعو », nb bouteilles de 500 ml."""
    d, _ = distiller(db)
    h = entrer(client, db.cartes["a"])
    client.post(f"/atelier/distillations/{d.id}/decision", json={"decision": "vendre"}, headers=h)
    client.post(f"/atelier/distillations/{d.id}/bouteilles", json={"nombre": nb, "volume_ml": 500}, headers=h)
    return h


def test_parcours_commande(client, db):
    h = preparer(client, db)
    o = client.post("/atelier/offres", json={"produit": "zhar", "volume_ml": 500, "prix_dt": 16,
                                             "retrait": "سوق نابل"}, headers=h).json()
    assert o["disponible"] == 6
    assert client.post("/atelier/offres", json={"produit": "zhar", "volume_ml": 500, "prix_dt": 10,
                                                "retrait": "x y"}, headers=h).status_code == 409

    # Catalogue public : sans le nom de la productrice
    cat = client.get("/public/boutique").json()
    assert len(cat) == 1 and cat[0]["village"] == "Dar Chaabane" and "Secret" not in str(cat)
    assert cat[0]["qualite"] in {"concentrée", "standard"}

    # Trop de bouteilles : refusé
    commande = {"offre_id": o["id"], "quantite": 7, "nom_client": "Salma", "telephone_client": "+216 20 000 000"}
    assert client.post("/public/boutique/commandes", json=commande).status_code == 409
    r = client.post("/public/boutique/commandes", json={**commande, "quantite": 4}).json()
    code = r["code_suivi"]
    assert r["total_dt"] == 64 and r["statut"] == "nouvelle"

    # La commande en attente bloque déjà ces 4 bouteilles pour les autres clients
    assert client.get("/public/boutique").json()[0]["disponible"] == 2
    assert client.post("/public/boutique/commandes", json={**commande, "quantite": 3}).status_code == 409

    # La productrice voit la commande, l'accepte : 4 bouteilles réservées
    cs = client.get("/atelier/commandes", headers=h).json()
    assert client.get("/atelier/moi", headers=h).json()["commandes_nouvelles"] == 1
    c = client.post(f"/atelier/commandes/{cs[0]['id']}/statut", json={"statut": "acceptee"}, headers=h).json()
    assert c["statut"] == "acceptee"
    stock = client.get("/atelier/moi", headers=h).json()["stock"][0]
    assert (stock["a_vendre"], stock["reservees"]) == (2, 4)
    # Elles ne partent plus au souk
    s = client.post("/atelier/souk/ouvrir", json={"souk": "سوق نابل"}, headers=h).json()
    r = client.post(f"/atelier/souk/{s['id']}/sortie", json={"lignes": [{"produit": "zhar", "nombre": 6}]}, headers=h).json()
    assert r["lignes"][0]["emportees"] == 2

    # Le client suit sa commande ; remise → 4 ventes en ligne
    assert client.get(f"/public/commandes/{code.lower()}").json()["statut"] == "acceptee"
    assert client.post(f"/atelier/commandes/{cs[0]['id']}/statut", json={"statut": "nouvelle"}, headers=h).status_code == 422
    client.post(f"/atelier/commandes/{cs[0]['id']}/statut", json={"statut": "remise"}, headers=h)
    assert db.query(Vente).filter_by(canal="en_ligne").count() == 4
    assert client.post(f"/atelier/commandes/{cs[0]['id']}/statut", json={"statut": "annulee"}, headers=h).status_code == 409
    assert client.get("/atelier/moi", headers=h).json()["gains"]["total_dt"] == 64


def test_annulation_libere_les_bouteilles(client, db):
    h = preparer(client, db, nb=3)
    o = client.post("/atelier/offres", json={"produit": "zhar", "prix_dt": 16, "retrait": "بالتليفون"}, headers=h).json()
    client.post("/public/boutique/commandes", json={"offre_id": o["id"], "quantite": 3, "nom_client": "Ali",
                                                    "telephone_client": "22000000"})
    cid = client.get("/atelier/commandes", headers=h).json()[0]["id"]
    client.post(f"/atelier/commandes/{cid}/statut", json={"statut": "acceptee"}, headers=h)
    assert db.query(Bouteille).filter_by(statut="reservee").count() == 3
    client.post(f"/atelier/commandes/{cid}/statut", json={"statut": "annulee"}, headers=h)
    assert db.query(Bouteille).filter_by(statut="reservee").count() == 0
    assert client.get("/public/boutique").json()[0]["disponible"] == 3


def test_cloisonnement_et_offre_inactive(client, db):
    h = preparer(client, db)
    o = client.post("/atelier/offres", json={"produit": "zhar", "prix_dt": 16, "retrait": "سوق نابل"}, headers=h).json()
    hb = entrer(client, db.cartes["b"])
    assert client.get("/atelier/offres", headers=hb).json() == []
    assert client.patch(f"/atelier/offres/{o['id']}", json={"prix_dt": 1}, headers=hb).status_code == 404
    client.patch(f"/atelier/offres/{o['id']}", json={"active": False}, headers=h)
    assert client.get("/public/boutique").json() == []
    assert client.post("/public/boutique/commandes", json={"offre_id": o["id"], "quantite": 1, "nom_client": "Ali",
                                                           "telephone_client": "22000000"}).status_code == 404


def test_pas_d_offre_sans_bouteilles_a_vendre(client, db):
    d, _ = distiller(db)
    h = entrer(client, db.cartes["a"])
    client.post(f"/atelier/distillations/{d.id}/bouteilles", json={"nombre": 4, "volume_ml": 500}, headers=h)
    client.post("/atelier/offres", json={"produit": "zhar", "prix_dt": 16, "retrait": "سوق نابل"}, headers=h)
    assert client.get("/public/boutique").json() == []  # pas encore « نبيعو »


def test_ou_vendre(client, db):
    h = entrer(client, db.cartes["a"])
    maintenant = datetime.now(timezone.utc)
    for souk, prix in [("سوق نابل", 30), ("سوق نابل", 34), ("سوق قربة", 36), ("سوق قربة", 20)]:
        db.add(PrixReference(produit="zhar", souk=souk, prix_litre_dt=prix, releve_le=maintenant))
    db.add(PrixReference(produit="zhar", souk="قديم", prix_litre_dt=99, releve_le=maintenant - timedelta(days=90)))
    e = EnqueteProductrice(kobo_id=1, reponses={})
    db.add(e)
    db.flush()
    for i, p in enumerate([20, 22, 24]):
        db.add(EnqueteVente(enquete_id=e.id, n=i, produit="zhar", canal="intermediaire", prix_litre_dt=p))
    db.add(EnqueteVente(enquete_id=e.id, n=9, produit="zhar", canal="patissier", prix_litre_dt=50))  # une seule vente
    db.add(Evenement(nom="سوق تجريبي", type="souk", lieu="نابل", jour_semaine=4))
    db.commit()
    r = client.get("/atelier/ou-vendre", headers=h).json()
    souks = r["souks"]["zhar"]
    assert [s["souk"] for s in souks] == ["سوق نابل", "سوق قربة"] and souks[0]["prix_litre_dt"] == 32
    canaux = {c["id"]: c for c in r["canaux"]}
    assert canaux["intermediaire"]["prix_enquete"]["zhar"] == {"prix_litre_dt": 22, "ventes": 3}
    assert canaux["patissier"]["prix_enquete"] == {}  # moins de 3 ventes : pas de prix affiché
    assert any(x["nom"] == "سوق تجريبي" and x["recurrent"] for x in r["calendrier"])


def test_calendrier_prochain_souk():
    class FauxDb:
        def scalars(self, _):
            class R:
                def all(self_inner):
                    return [Evenement(nom="s", type="souk", lieu="x", jour_semaine=4, a_confirmer=False)]
            return R()
    lundi = date(2026, 11, 2)
    item = next(i for i in ou_vendre.calendrier(FauxDb(), lundi) if i["type"] == "souk")
    assert item["date"] == date(2026, 11, 6) and item["jour_ar"] == "الجمعة"
