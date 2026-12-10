"""Import des réponses KoboToolbox (format JSON de l'API v2)."""
import csv

import httpx

from app import kobo_sync
from app.models_enquete import EnqueteAcheteur, EnqueteDistillation, EnqueteProductrice, EnqueteVente


def productrice(kobo_id=101, **extra):
    """Réponse telle que Kobo la renvoie : chemins de groupes, nombres en texte, choix multiples séparés par des espaces."""
    s = {
        "_id": kobo_id, "_uuid": f"uuid-{kobo_id}", "_submission_time": "2026-10-30T09:15:02",
        "formhub/uuid": "x", "meta/instanceID": f"uuid:{kobo_id}", "__version__": "v1", "start": "2026-10-30T08:40:00",
        "s1/enqueteur": " EJ ", "s1/date": "2026-10-30", "s1/village": "dar_chaabane", "s1/consentement": "oui",
        "s2/produits": "zhar ward", "s2/nb_taqtirat": "12",
        "s3/energie": "gaz", "s3/materiau": "cuivre", "s3/source_fleurs": "achat", "s3/prix_kg_zhar": "9.5",
        "s3/mois_saison": "3 4",
        "distillations": [
            {"distillations/d_produit": "zhar", "distillations/d_mois": "4", "distillations/d_fleurs_kg": "12",
             "distillations/d_eau_l": "13.2", "distillations/d_duree_h": "4", "distillations/d_changements": "3",
             "distillations/d_qualite": "bonne", "distillations/d_ratio_l_par_kg": "1.1"},
            {"distillations/d_produit": "ward", "distillations/d_fleurs_kg": "8"},  # eau inconnue
        ],
        "ventes": [
            {"ventes/v_produit": "zhar", "ventes/v_volume": "500", "ventes/v_prix_dt": "16", "ventes/v_quantite": "10",
             "ventes/v_canal": "souk", "ventes/v_souk_nom": "Nabeul", "ventes/v_periode": "ramadan", "ventes/v_mois": "3"},
            {"ventes/v_produit": "ward", "ventes/v_volume": "autre", "ventes/v_volume_autre_ml": "330",
             "ventes/v_prix_dt": "6.6", "ventes/v_canal": "intermediaire"},
        ],
        "s7b/prix_intermediaire_l": "20",
    }
    s.update(extra)
    return s


def test_aplatir():
    r, rep = kobo_sync.aplatir(productrice())
    assert r["enqueteur"] == " EJ " and r["village"] == "dar_chaabane"
    assert r["produits"] == ["zhar", "ward"] and r["mois_saison"] == ["3", "4"]
    assert "consentement" in r and "instanceID" not in r and "uuid" not in r
    assert rep["distillations"][0]["fleurs_kg"] == "12" and rep["ventes"][1]["volume_autre_ml"] == "330"


def test_import_puis_miroir(db):
    b = kobo_sync.importer_productrices(db, [productrice(101), productrice(102, **{"s1/village": "korba"})])
    assert b == {"nouveaux": 2, "mis_a_jour": 0, "supprimes": 0}
    e = db.query(EnqueteProductrice).filter_by(kobo_id=101).one()
    assert (e.enqueteur, e.village, e.energie, e.source_fleurs) == ("EJ", "dar_chaabane", "gaz", "achat")
    d1, d2 = e.distillations
    assert (d1.fleurs_kg, d1.eau_l, d1.ratio_l_par_kg, d1.mois, d1.changements) == (12.0, 13.2, 1.1, 4, 3)
    assert d2.eau_l is None and d2.ratio_l_par_kg is None
    v1, v2 = e.ventes
    assert (v1.volume_ml, v1.prix_dt, v1.prix_litre_dt, v1.periode) == (500.0, 16.0, 32.0, "ramadan")
    assert (v2.volume_ml, v2.prix_litre_dt) == (330.0, 20.0)

    # Réponse 101 corrigée dans Kobo (une seule distillation), réponse 102 supprimée dans Kobo
    corrigee = productrice(101, distillations=[{"distillations/d_produit": "zhar", "distillations/d_fleurs_kg": "10",
                                                "distillations/d_eau_l": "10"}])
    b = kobo_sync.importer_productrices(db, [corrigee])
    assert b == {"nouveaux": 0, "mis_a_jour": 1, "supprimes": 1}
    assert db.query(EnqueteProductrice).count() == 1
    assert db.query(EnqueteDistillation).count() == 1 and db.query(EnqueteVente).count() == 2


def test_valeurs_invalides_ignorees(db):
    s = productrice(103, distillations=[{"distillations/d_fleurs_kg": "-3", "distillations/d_eau_l": "abc"}], ventes=[])
    kobo_sync.importer_productrices(db, [s])
    d = db.query(EnqueteDistillation).one()
    assert d.fleurs_kg is None and d.eau_l is None and d.ratio_l_par_kg is None


def test_acheteurs(db):
    s = {"_id": 7, "_submission_time": "2026-10-31T10:00:00Z", "s1/enqueteur": "MB", "s1/souk": "Nabeul",
         "s2/produit": "zhar", "s2/volume": "500", "s2/prix_dt": "15", "s2/usage": "patisserie cadeau",
         "s3/payer_plus": "2", "s3/qr": "oui"}
    kobo_sync.importer_acheteurs(db, [s])
    a = db.query(EnqueteAcheteur).one()
    assert (a.souk, a.prix_litre_dt, a.payer_plus_dt) == ("Nabeul", 30.0, 2.0)
    assert a.reponses["usage"] == ["patisserie", "cadeau"]


def test_telechargement_pagine():
    pages = {
        "/api/v2/assets/aXYZ/data/": [productrice(1), productrice(2)],
    }
    appels = []

    def repondre(req: httpx.Request):
        appels.append(str(req.url))
        assert req.headers["Authorization"] == "Token secret"
        if "page=2" in str(req.url):
            return httpx.Response(200, json={"next": None, "results": [productrice(3)]})
        return httpx.Response(200, json={"next": "https://kf.kobotoolbox.org/api/v2/assets/aXYZ/data/?format=json&page=2",
                                         "results": pages["/api/v2/assets/aXYZ/data/"]})

    res = kobo_sync.telecharger("https://kf.kobotoolbox.org", "secret", "aXYZ", transport=httpx.MockTransport(repondre))
    assert [r["_id"] for r in res] == [1, 2, 3] and len(appels) == 2


def test_cle_refusee():
    t = httpx.MockTransport(lambda req: httpx.Response(401, json={"detail": "Invalid token"}))
    try:
        kobo_sync.telecharger("https://kf.kobotoolbox.org", "mauvais", "aXYZ", transport=t)
    except SystemExit as e:
        assert "clé API" in str(e)
    else:
        raise AssertionError("une clé refusée doit arrêter la synchronisation")


def test_export_csv(db, tmp_path):
    kobo_sync.importer_productrices(db, [productrice(101)])
    fichiers = {p.name: p for p in kobo_sync.exporter_csv(tmp_path)}
    with fichiers["enquete_ventes.csv"].open(encoding="utf-8-sig") as f:
        lignes = list(csv.DictReader(f))
    assert lignes[0]["prix_litre_dt"] == "32.0" and lignes[0]["village"] == "dar_chaabane"
    with fichiers["enquete_productrices.csv"].open(encoding="utf-8-sig") as f:
        p = next(csv.DictReader(f))
    assert "enqueteur" not in p and p["produits"] == "zhar ward"


def _avec_souks(kobo_id, souks):
    return productrice(kobo_id, souks_frequentes=[
        {f"souks_frequentes/k_{k}": v for k, v in s.items()} for s in souks])


def test_souks_du_calendrier(db):
    from app.models import Evenement
    from app.services import souks_enquete
    db.add(Evenement(nom="Souk saisi à la main", type="souk", lieu="x", jour_semaine=2))  # jamais touché
    db.commit()
    reponses = [
        _avec_souks(1, [{"souk": "nabeul", "jour": "ven"}, {"souk": "korba", "jour": "mar"}]),
        _avec_souks(2, [{"souk": "nabeul", "jour": "ven"}, {"souk": "autre", "souk_autre": "Souk Tazarka", "jour": "dim"}]),
        _avec_souks(3, [{"souk": "nabeul", "jour": "ven"}, {"souk": "autre", "souk_autre": "tazarka", "jour": "dim"}]),
        # ancien questionnaire : un seul souk et un seul jour → utilisable ; plusieurs → ignoré
        productrice(4, **{"s8/souks": "Korba", "s8/jours_souk": "mar"}),
        productrice(5, **{"s8/souks": "Nabeul, Korba", "s8/jours_souk": "ven mar"}),
    ]
    bilan = kobo_sync.importer_productrices(db, reponses)
    assert bilan["nouveaux"] == 5
    cal = souks_enquete.mettre_a_jour_calendrier(db)
    assert cal["souks"] == 3
    ev = {(e.nom, e.jour_semaine): e for e in db.query(Evenement).filter_by(source="enquete")}
    nabeul = ev[("سوق نابل", 4)]
    assert nabeul.nb_sources == 3 and not nabeul.a_confirmer
    assert ev[("سوق قربة", 1)].nb_sources == 2 and ev[("سوق قربة", 1)].a_confirmer
    assert ("سوق Tazarka", 6) in ev
    assert db.query(Evenement).filter_by(source="manuel").count() == 1

    # Une productrice retire Korba : il n'est plus cité que par une seule → retiré du calendrier
    kobo_sync.importer_productrices(db, [reponses[0] | {"souks_frequentes": [{"souks_frequentes/k_souk": "nabeul",
                                                                                 "souks_frequentes/k_jour": "ven"}]},
                                         *reponses[1:]])
    cal = souks_enquete.mettre_a_jour_calendrier(db)
    assert cal["retires"] == 1
    assert db.query(Evenement).filter_by(source="enquete", nom="سوق قربة").count() == 0
    assert db.query(Evenement).filter_by(source="manuel").count() == 1


def test_cle_souk():
    from app.services.souks_enquete import cle_souk
    assert cle_souk("Dar Chaâbane") == cle_souk("dar chaabane") == "dar_chaabane"
    assert cle_souk("Souk Tazarka") == cle_souk("tazarka")
