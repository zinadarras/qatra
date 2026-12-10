"""Boutique en ligne et « où vendre ».

- /atelier/... : la productrice gère ses offres et ses commandes (cloisonné par sa carte QR) ;
- /public/boutique : catalogue et commande pour les clients, sans compte, paiement à la remise.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audio, config
from ..db import get_db
from ..models import Boitier, Commande, Offre, Productrice
from ..schemas import CommandeIn, OffreIn, OffreMaj, StatutCommandeIn
from ..services import boutique, cartes, mqtt_worker, ou_vendre
from ..services.journal import tracer

atelier = APIRouter(prefix="/atelier", tags=["atelier · boutique"])
public = APIRouter(prefix="/public", tags=["public · boutique"])
Moi = Depends(cartes.productrice_courante)


def _offre_out(db: Session, o: Offre, publique: bool = False) -> dict:
    d = {"id": o.id, "produit": o.produit, "produit_ar": config.PRODUITS[o.produit]["ar"],
         "produit_fr": config.PRODUITS[o.produit]["fr"], "volume_ml": o.volume_ml, "prix_dt": o.prix_dt,
         "retrait": o.retrait, "disponible": boutique.disponible(db, o), **boutique.qualite_offre(db, o)}
    if publique:  # jamais le nom de la productrice
        p = o.productrice
        d |= {"village": p.village, "cooperative": p.cooperative.nom, "ville": p.cooperative.ville}
    else:
        d["active"] = o.active
    return d


def _commande_out(c: Commande) -> dict:
    return {"id": c.id, "code_suivi": c.code_suivi, "statut": c.statut, "quantite": c.quantite,
            "prix_unitaire_dt": c.prix_unitaire_dt, "total_dt": round(c.quantite * c.prix_unitaire_dt, 2),
            "produit": c.offre.produit, "volume_ml": c.offre.volume_ml, "retrait": c.offre.retrait,
            "nom_client": c.nom_client, "telephone_client": c.telephone_client, "message": c.message,
            "cree_le": c.cree_le}


# --------------------------------------------------------------------------- #
# Atelier : ses offres et ses commandes
# --------------------------------------------------------------------------- #
@atelier.get("/ou-vendre")
def ou_vendre_route(p: Productrice = Moi, db: Session = Depends(get_db)):
    return ou_vendre.ou_vendre(db)


@atelier.get("/offres")
def mes_offres(p: Productrice = Moi, db: Session = Depends(get_db)):
    offres = db.scalars(select(Offre).where(Offre.productrice_id == p.id).order_by(Offre.id)).all()
    return [_offre_out(db, o) for o in offres]


@atelier.post("/offres", status_code=201)
def creer_offre(body: OffreIn, p: Productrice = Moi, db: Session = Depends(get_db)):
    existe = db.scalars(select(Offre).where(Offre.productrice_id == p.id, Offre.produit == body.produit,
                                            Offre.volume_ml == body.volume_ml)).first()
    if existe:
        raise HTTPException(409, "une offre existe déjà pour ce produit et ce volume : modifiez-la")
    o = Offre(productrice_id=p.id, **body.model_dump())
    db.add(o)
    db.flush()
    tracer(db, p, "creer_offre", str(o.id), f"{o.produit} {o.volume_ml} ml à {o.prix_dt} DT")
    db.commit()
    return _offre_out(db, o)


@atelier.patch("/offres/{offre_id}")
def modifier_offre(offre_id: int, body: OffreMaj, p: Productrice = Moi, db: Session = Depends(get_db)):
    o = db.get(Offre, offre_id)
    if o is None or o.productrice_id != p.id:
        raise HTTPException(404, "offre inconnue")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(o, k, v)
    tracer(db, p, "modifier_offre", str(o.id), str(body.model_dump(exclude_none=True)))
    db.commit()
    return _offre_out(db, o)


@atelier.get("/commandes")
def mes_commandes(p: Productrice = Moi, db: Session = Depends(get_db)):
    cs = db.scalars(select(Commande).where(Commande.productrice_id == p.id)
                    .order_by(Commande.cree_le.desc()).limit(200)).all()
    return [_commande_out(c) for c in cs]


@atelier.post("/commandes/{commande_id}/statut")
def statut_commande(commande_id: int, body: StatutCommandeIn, p: Productrice = Moi, db: Session = Depends(get_db)):
    c = db.get(Commande, commande_id)
    if c is None or c.productrice_id != p.id:
        raise HTTPException(404, "commande inconnue")
    boutique.changer_statut(db, c, body.statut)
    tracer(db, p, "commande", c.code_suivi, body.statut)
    db.commit()
    return _commande_out(c)


# --------------------------------------------------------------------------- #
# Public : catalogue, commande, suivi
# --------------------------------------------------------------------------- #
@public.get("/boutique")
def catalogue(db: Session = Depends(get_db)):
    offres = db.scalars(select(Offre).where(Offre.active.is_(True)).order_by(Offre.produit, Offre.prix_dt)).all()
    return [d for d in (_offre_out(db, o, publique=True) for o in offres) if d["disponible"] > 0]


@public.post("/boutique/commandes", status_code=201)
def commander(body: CommandeIn, db: Session = Depends(get_db)):
    o = db.get(Offre, body.offre_id)
    if o is None or not o.active:
        raise HTTPException(404, "cette offre n'est plus disponible")
    dispo = boutique.disponible(db, o)
    if body.quantite > dispo:
        raise HTTPException(409, f"il ne reste que {dispo} bouteille(s)")
    tel = body.telephone_client.strip()
    if boutique.commandes_recentes(db, tel) >= 5:
        raise HTTPException(429, "trop de commandes depuis ce numéro : réessayez plus tard")
    c = Commande(code_suivi=boutique.nouveau_code(db), offre_id=o.id, productrice_id=o.productrice_id,
                 quantite=body.quantite, prix_unitaire_dt=o.prix_dt, nom_client=body.nom_client.strip(),
                 telephone_client=tel, message=body.message)
    db.add(c)
    db.commit()
    b = db.scalars(select(Boitier).where(Boitier.productrice_id == o.productrice_id)).first()
    if b:  # « جاتك طلبية جديدة » sur son boîtier
        mqtt_worker.publier_commande(b.id, audio=audio.COMMANDE_RECUE)
    return {"code_suivi": c.code_suivi, "statut": c.statut, "total_dt": round(c.quantite * c.prix_unitaire_dt, 2),
            "retrait": o.retrait}


@public.get("/commandes/{code}")
def suivi(code: str, db: Session = Depends(get_db)):
    c = db.scalars(select(Commande).where(Commande.code_suivi == code.upper())).first()
    if c is None:
        raise HTTPException(404, "commande inconnue")
    p = db.get(Productrice, c.productrice_id)
    return {"code_suivi": c.code_suivi, "statut": c.statut, "quantite": c.quantite,
            "produit_ar": config.PRODUITS[c.offre.produit]["ar"], "volume_ml": c.offre.volume_ml,
            "total_dt": round(c.quantite * c.prix_unitaire_dt, 2), "retrait": c.offre.retrait,
            "cooperative": p.cooperative.nom, "contact_telephone": p.cooperative.telephone, "cree_le": c.cree_le}
