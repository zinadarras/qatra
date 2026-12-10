"""Modèle de prix appris sur des prix publics (ia/modele_prix.py)."""
from datetime import date

from app.services import prix_public
from app.services.recommendation import recommander_prix


def test_ordre_des_canaux_et_produits():
    d, en_ligne, superm = (prix_public.prix_litre("zhar", c, v) for c, v in
                           [("direct", 1000), ("boutique_en_ligne", 250), ("supermarche", 1000)])
    assert superm < d < en_ligne                       # l'industriel est le moins cher, la petite bouteille artisanale la plus chère
    assert prix_public.prix_litre("atarchia") < prix_public.prix_litre("zhar") < prix_public.prix_litre("ward")
    assert 20 <= d <= 45                               # ordre de grandeur publié en 2026 (27,5 à 30 DT/L)


def test_petites_bouteilles_plus_cheres_au_litre():
    assert prix_public.facteur_volume(250) > 1.5 > 1.0 == prix_public.facteur_volume(1000)


def test_reco_sans_releve_utilise_les_prix_publics(db):
    r = recommander_prix(db, "zhar", 250, jour=date(2026, 12, 1))
    assert "prix publics" in r.source
    assert any("petites bouteilles" in x for x in r.raisons)
    assert r.prix_conseille > prix_public.prix_litre("zhar", "direct", 1000, 2026) / 4


def test_resume_pour_ou_vendre():
    s = prix_public.resume("ward")
    assert s["observations"] >= 30 and s["en_ligne_250"] > s["direct_litre"] / 4
