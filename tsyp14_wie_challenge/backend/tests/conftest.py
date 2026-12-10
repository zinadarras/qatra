import os
import sys
from pathlib import Path

os.environ["DATABASE_URL"] = "sqlite:///./test_zhar.db"
os.environ["MQTT_ENABLED"] = "false"
os.environ["SEED_DEMO"] = "false"
os.environ["METEO_ACTIVE"] = "false"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Boitier, Cooperative, Productrice  # noqa: E402
from app.services.cartes import nouvelle_carte  # noqa: E402


@pytest.fixture()
def db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    s = SessionLocal()
    coop = Cooperative(nom="Coop test", ville="Nabeul", telephone="+216 00", whatsapp="+216 00")
    s.add(coop)
    s.flush()
    a = Productrice(cooperative_id=coop.id, nom="Secret Nom A", village="Dar Chaabane")
    b = Productrice(cooperative_id=coop.id, nom="Secret Nom B", village="Beni Khiar")
    s.add_all([a, b])
    s.flush()
    s.add_all([Boitier(id="ktr-001", productrice_id=a.id, tare_contenant_kg=1.0),
               Boitier(id="ktr-002", productrice_id=b.id, tare_contenant_kg=1.0)])
    s.commit()
    s.cartes = {"a": nouvelle_carte(s, a).rsplit("/", 1)[1], "b": nouvelle_carte(s, b).rsplit("/", 1)[1]}
    yield s
    s.close()


@pytest.fixture()
def client(db):
    with TestClient(app) as c:
        yield c


def entrer(client, jeton_carte: str) -> dict:
    r = client.post("/atelier/entrer", json={"jeton_carte": jeton_carte})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['jeton']}"}
