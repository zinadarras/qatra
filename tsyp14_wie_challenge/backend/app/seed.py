"""Données de démonstration (fictives) pour le prototype.

Les cartes de démonstration ont des jetons fixes, pour la vidéo et les essais :
  <PUBLIC_BASE_URL>/carte/demo-productrice-a   (et -b, -c)
Ne jamais activer SEED_DEMO sur un déploiement réel.
"""
import logging
import math
import random
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import (Boitier, Bouteille, Commande, Cooperative, Distillation, Evenement, Mesure, Offre, Precommande,
                     PrixReference, Productrice, SessionSouk, SortieSouk, Vente)
from .services import qr
from .services.cartes import empreinte, url_carte
from .services.recommendation import calculer_ratio

log = logging.getLogger("zhar.seed")
JETONS_DEMO = ["demo-productrice-a", "demo-productrice-b", "demo-productrice-c"]
CODES_DEMO = ["11112222", "33334444", "55556666"]  # code à taper si le scan ne marche pas


def codes_demo(db: Session) -> None:
    """Donne leur code aux productrices de démo (aussi sur une base créée avant l'entrée par code)."""
    from .models import CodeAcces, Productrice
    from .services.cartes import definir_code
    for jeton, code in zip(JETONS_DEMO, CODES_DEMO):
        p = db.scalars(select(Productrice).where(Productrice.carte_hash == empreinte(jeton))).first()
        if p is not None and db.get(CodeAcces, p.id) is None:
            definir_code(db, p, code)


def seed(db: Session) -> bool:
    if db.scalars(select(Cooperative)).first() is not None:
        codes_demo(db)
        return False
    rnd = random.Random(42)
    coop = Cooperative(nom="Coopérative démo du Cap Bon", ville="Nabeul",
                       telephone="+216 00 000 000", whatsapp="+216 00 000 000")
    db.add(coop)
    db.flush()
    prods = [
        Productrice(cooperative_id=coop.id, nom="فاطمة (démo)", village="Dar Chaabane", gere_arbres=True),
        Productrice(cooperative_id=coop.id, nom="مبروكة (démo)", village="Beni Khiar"),
        Productrice(cooperative_id=coop.id, nom="زينب (démo)", village="Nabeul"),
    ]
    for p, jeton in zip(prods, JETONS_DEMO):
        p.carte_hash = empreinte(jeton)
    db.add_all(prods)
    db.flush()
    db.add_all([
        Boitier(id="ktr-001", productrice_id=prods[0].id, tare_contenant_kg=1.2),
        Boitier(id="ktr-002", productrice_id=prods[1].id, tare_contenant_kg=1.0),
    ])
    db.flush()

    maintenant = datetime.now(timezone.utc)
    for i in range(10):
        p = prods[i % 2]
        produit = ["zhar", "ward", "zhar", "atarchia", "ward"][i % 5]
        fleurs = round(rnd.uniform(8, 15), 1)
        eau = round(fleurs * rnd.uniform(0.9, 1.15), 2)
        if i == 7:  # un cas « eau diluée » pour montrer la détection
            eau = round(fleurs * 1.7, 2)
        debut = maintenant - timedelta(days=24 - 2 * i, hours=rnd.randint(0, 5))
        # durée de chauffe = eau vraiment distillée / débit du قطّار de la productrice (≈ 2 à 3 L/h)
        eau_distillee = fleurs * 1.05 if i == 7 else eau
        duree = timedelta(hours=eau_distillee / ((2.6 if p is prods[0] else 2.1) * rnd.uniform(0.92, 1.08)))
        decidee = i < 7
        d = Distillation(
            boitier_id="ktr-001" if p is prods[0] else "ktr-002", productrice_id=p.id, produit=produit,
            debut=debut, fin=debut + duree, poids_fleurs_kg=fleurs, poids_eau_kg=eau,
            ratio=calculer_ratio(fleurs, eau), statut="terminee",
            accord="accepte" if decidee else "en_attente", accord_canal="atelier" if decidee else None,
            anomalie=(i == 7),
            anomalie_motif="ratio au-dessus de la plage attendue : eau possiblement diluée" if i == 7 else None,
        )
        db.add(d)
        db.flush()
        temp = 22.0
        for m in range(0, 240, 5):  # courbe de l'eau de refroidissement, changée deux fois
            temp = 22.0 if m in (90, 180) else temp + rnd.uniform(1.0, 2.2)
            db.add(Mesure(distillation_id=d.id, ts=debut + timedelta(minutes=m), temp_c=round(temp, 1)))
        d.temp_max_c = 46.0
        d.alertes_refroidissement = 2 if i % 3 == 0 else 0
        if decidee:
            for _ in range(int(eau * 1000 // 500) - 1):
                db.add(Bouteille(code=qr.nouveau_code(), distillation_id=d.id, volume_ml=500,
                                 cree_le=debut + timedelta(hours=5)))
    db.flush()

    # Une journée de souk passée pour la productrice A
    s = SessionSouk(productrice_id=prods[0].id, souk="سوق نابل", jour=maintenant - timedelta(days=3),
                    cloturee=True)
    db.add(s)
    db.flush()
    vendables = db.scalars(select(Bouteille).join(Distillation).where(
        Distillation.productrice_id == prods[0].id).limit(7)).all()
    total = 0.0
    for b in vendables:
        b.statut = "vendue"
        prix = 16.0 if b.distillation.produit == "zhar" else 13.0
        db.add(SortieSouk(session_id=s.id, bouteille_id=b.id))
        db.add(Vente(bouteille_id=b.id, session_id=s.id, canal="souk", prix_dt=prix, le=s.jour))
        total += prix
    s.total_dt = total
    db.add(Precommande(cooperative_id=coop.id, productrice_id=prods[0].id, produit="zhar", quantite=2,
                       volume_ml=500, nom_client="Client démo", telephone_client="+216 00 000 001",
                       souk_retrait="سوق نابل", code_origine=vendables[0].code))

    for souk, ecart in [("سوق نابل", 0), ("سوق دار شعبان", -2), ("سوق قربة", 1)]:
        for produit, prix in [("zhar", 32), ("ward", 26), ("atarchia", 21)]:
            for k in range(2):
                db.add(PrixReference(produit=produit, souk=souk, prix_litre_dt=prix + ecart + k,
                                     releve_le=maintenant - timedelta(days=1 + 3 * k)))

    # Boutique : deux offres de la productrice A et une commande en attente
    o1 = Offre(productrice_id=prods[0].id, produit="zhar", volume_ml=500, prix_dt=16, retrait="سوق نابل، نهار الجمعة")
    o2 = Offre(productrice_id=prods[0].id, produit="ward", volume_ml=500, prix_dt=13.5, retrait="بالتليفون")
    db.add_all([o1, o2])
    db.flush()
    db.add(Commande(code_suivi="C-DEMO01", offre_id=o1.id, productrice_id=prods[0].id, quantite=3,
                    prix_unitaire_dt=16, nom_client="Client démo", telephone_client="+216 00 000 002",
                    message="Pour un mariage samedi"))

    # Calendrier : événements connus, dates à confirmer chaque année
    db.add_all([
        Evenement(nom="مهرجان الزهر", type="festival", lieu="نابل", a_confirmer=True,
                  note="Festival de la fleur d'oranger, pendant la floraison du bigaradier (printemps)."),
        Evenement(nom="عيد الورد", type="festival", lieu="أريانة", a_confirmer=True,
                  note="Fête des roses (printemps)."),
        Evenement(nom="Salon de la création artisanale", type="salon", lieu="الكرم", a_confirmer=True,
                  note="Inscription plusieurs mois avant, auprès du commissariat régional de l'artisanat."),
        Evenement(nom="ArtiCrea", type="salon", lieu="الكرم", a_confirmer=True, note="Octobre."),
    ])

    # Verger de فاطمة (démo) : analyse de sol fictive + 7 jours d'humidité (le sol sèche après un arrosage)
    from datetime import date
    from .models_sol import AnalyseSol, CapteurVerger, MesureVerger
    db.add(CapteurVerger(id="vrg-001", productrice_id=prods[0].id, culture="zhar", batterie_v=3.9,
                         vu_le=maintenant))
    db.add(AnalyseSol(productrice_id=prods[0].id, culture="zhar", date_prelevement=date.today() - timedelta(days=40),
                      labo="Analyse fictive (démo)", ph=8.0, ce_ds_m=1.7, mo_pct=1.4, p_ppm=18, k_ppm=230,
                      calcaire_actif_pct=9))
    for i in range(84):  # une mesure toutes les 2 h
        heures = (83 - i) * 2
        h = 34 - (i % 48) * 0.36 if i < 48 else 33 - (i - 48) * 0.45  # arrosage il y a ~3 jours
        db.add(MesureVerger(capteur_id="vrg-001", ts=maintenant - timedelta(hours=heures),
                            humidite_sol_pct=round(h + rnd.uniform(-0.6, 0.6), 1),
                            temp_air_c=round(22 + 7 * math.sin(heures / 24 * 2 * math.pi) + rnd.uniform(-1, 1), 1),
                            hum_air_pct=round(60 - 15 * math.sin(heures / 24 * 2 * math.pi), 0)))
    db.commit()
    codes_demo(db)
    for p, jeton, code in zip(prods, JETONS_DEMO, CODES_DEMO):
        log.info("Carte de démonstration de %s : %s  (code %s)", p.nom, url_carte(jeton), code)
    return True
