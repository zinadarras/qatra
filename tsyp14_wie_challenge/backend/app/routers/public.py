"""Pages publiques (QR des bouteilles) : aucune donnée privée de la productrice n'est exposée."""
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audio, config
from ..db import get_db
from ..models import Boitier, Bouteille, Precommande
from ..schemas import FichePublique, PrecommandeIn
from ..services import mqtt_worker, qr
from ..services import recommendation as reco

router = APIRouter(prefix="/public", tags=["public"])


def _bouteille(db: Session, code: str) -> Bouteille:
    b = db.scalars(select(Bouteille).where(Bouteille.code == code.upper())).first()
    if b is None:
        raise HTTPException(404, "bouteille inconnue")
    return b


@router.get("/b/{code}", response_model=FichePublique)
def fiche(code: str, db: Session = Depends(get_db)):
    b = _bouteille(db, code)
    b.scans += 1  # mesure de fidélisation
    db.commit()
    d = b.distillation
    p = d.productrice
    coop = p.cooperative
    noms = config.PRODUITS[d.produit]
    return FichePublique(
        code=b.code, produit=d.produit, produit_ar=noms["ar"], produit_fr=noms["fr"],
        volume_ml=b.volume_ml, date_distillation=d.debut, ratio=d.ratio,
        qualite=reco.niveau_qualite(d.produit, d.ratio), village=p.village,
        cooperative=coop.nom, ville=coop.ville,
        contact_telephone=coop.telephone, contact_whatsapp=coop.whatsapp,
    )


@router.get("/qr/{code}.png", responses={200: {"content": {"image/png": {}}}})
def image_qr(code: str, db: Session = Depends(get_db)):
    """Le QR ne contient que l'adresse publique de la fiche (code aléatoire, sans donnée privée)."""
    b = _bouteille(db, code)
    return Response(qr.image_png(b.code), media_type="image/png")


@router.post("/precommandes", status_code=201)
def precommander(body: PrecommandeIn, db: Session = Depends(get_db)):
    """« اطلب مرة أخرى » : la précommande va directement à la productrice qui a fait la bouteille."""
    b = _bouteille(db, body.code_origine)
    d = b.distillation
    pc = Precommande(
        cooperative_id=d.productrice.cooperative_id, productrice_id=d.productrice_id,
        produit=d.produit, volume_ml=b.volume_ml, code_origine=b.code,
        **body.model_dump(exclude={"code_origine"}),
    )
    db.add(pc)
    db.commit()
    boitier = db.scalars(select(Boitier).where(Boitier.productrice_id == d.productrice_id)).first()
    if boitier:  # « جاتك طلبية جديدة » sur son boîtier
        mqtt_worker.publier_commande(boitier.id, audio=audio.COMMANDE_RECUE)
    return {"ok": True}
