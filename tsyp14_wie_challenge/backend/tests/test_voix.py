"""Voix tunisienne synthétique : appel Azure simulé, cache, protection du quota."""
import httpx
import pytest

from app import config, voix


@pytest.fixture
def azure(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "VOIX_CACHE", str(tmp_path / "cache"))
    monkeypatch.setattr(config, "AZURE_SPEECH_KEY", "cle-test")
    appels = []

    def repondre(req: httpx.Request):
        appels.append(req)
        assert req.headers["Ocp-Apim-Subscription-Key"] == "cle-test"
        assert "ar-TN-ReemNeural" in req.content.decode()
        return httpx.Response(200, content=b"ID3-mp3")

    vrai = httpx.Client
    monkeypatch.setattr(voix.httpx, "Client", lambda **kw: vrai(**{**kw, "transport": httpx.MockTransport(repondre)}))
    return appels


def test_synthese_puis_cache(azure):
    assert voix.synthetiser("جاتك  طلبية جديدة") == b"ID3-mp3"
    assert voix.synthetiser("جاتك طلبية جديدة") == b"ID3-mp3"
    assert len(azure) == 1  # la deuxième fois vient du cache


def test_ssml_echappe():
    assert "&lt;b&gt;" in voix.ssml("<b>")


def test_sans_cle(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "VOIX_CACHE", str(tmp_path))
    monkeypatch.setattr(config, "AZURE_SPEECH_KEY", "")
    with pytest.raises(voix.VoixIndisponible):
        voix.synthetiser("سلام")


def test_route(client, db, azure):
    from tests.conftest import entrer
    # phrase quelconque sans carte : refusée (le quota Azure est protégé)
    assert client.get("/voix", params={"t": "فلوسك"}).status_code == 401
    # écran d'entrée : autorisé sans carte
    r = client.get("/voix", params={"t": "باش تدخلي لورشتك، امسحي الكارطة متاعك بكاميرا التليفون."})
    assert r.status_code == 200 and r.headers["content-type"] == "audio/mpeg"
    # productrice connectée : autorisé, puis servi depuis le cache à tous
    assert client.get("/voix", params={"t": "فلوسك"}, headers=entrer(client, db.cartes["a"])).status_code == 200
    assert client.get("/voix", params={"t": "فلوسك"}).status_code == 200
    assert len(azure) == 2


def test_boitier(azure, tmp_path):
    faits = voix.fichiers_boitier(tmp_path / "sd")
    assert faits[0].name == "0001.mp3" and len(faits) == 13
