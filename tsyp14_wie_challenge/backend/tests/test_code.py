"""Deuxième façon d'entrer : le code de 8 chiffres de la carte."""
from app.models import CodeAcces, Productrice
from app.services import cartes


def test_entrer_par_code(client, db):
    a = db.query(Productrice).filter_by(nom="Secret Nom A").one()
    code = cartes.nouveau_code(db, a)
    assert len(code) == 8 and code.isdigit()
    assert db.get(CodeAcces, a.id).code_hash != code  # seule l'empreinte est stockée
    r = client.post("/atelier/entrer-code", json={"code": f"{code[:4]} {code[4:]}"})  # espace toléré
    assert r.status_code == 200
    moi = client.get("/atelier/moi", headers={"Authorization": f"Bearer {r.json()['jeton']}"}).json()
    assert moi["nom"] == "Secret Nom A"
    # nouvelle carte : l'ancien code ne marche plus
    cartes.nouvelle_carte(db, a)
    nouveau = cartes.nouveau_code(db, a)
    assert client.post("/atelier/entrer-code", json={"code": code}).status_code == (401 if nouveau != code else 200)
    assert client.post("/atelier/entrer-code", json={"code": nouveau}).status_code == 200


def test_blocage_apres_5_erreurs(client, db):
    a = db.query(Productrice).filter_by(nom="Secret Nom A").one()
    code = cartes.nouveau_code(db, a)
    cartes._echecs.clear()
    faux = "00000000" if code != "00000000" else "11111111"
    for _ in range(5):
        assert client.post("/atelier/entrer-code", json={"code": faux}).status_code == 401
    # même le bon code est refusé pendant 10 minutes depuis cet appareil
    assert client.post("/atelier/entrer-code", json={"code": code}).status_code == 429
    cartes._echecs.clear()
    assert client.post("/atelier/entrer-code", json={"code": code}).status_code == 200


def test_sortir(client, db):
    from tests.conftest import entrer
    h1, h2 = entrer(client, db.cartes["a"]), entrer(client, db.cartes["a"])  # deux appareils
    assert client.post("/atelier/sortir", headers=h1).status_code == 200
    assert client.get("/atelier/moi", headers=h1).status_code == 401  # ce téléphone est sorti
    assert client.get("/atelier/moi", headers=h2).status_code == 200  # l'autre reste connecté
    assert client.post("/atelier/entrer", json={"jeton_carte": db.cartes["a"]}).status_code == 200  # la carte marche


def test_session_expiree(client, db, monkeypatch):
    from datetime import datetime, timedelta, timezone
    from app import config
    from app.models import SessionAtelier
    from tests.conftest import entrer
    h = entrer(client, db.cartes["a"])
    assert client.get("/atelier/moi", headers=h).status_code == 200
    s = db.query(SessionAtelier).order_by(SessionAtelier.id.desc()).first()
    s.cree_le = datetime.now(timezone.utc) - timedelta(days=config.SESSION_JOURS + 1)
    db.commit()
    assert client.get("/atelier/moi", headers=h).status_code == 401
