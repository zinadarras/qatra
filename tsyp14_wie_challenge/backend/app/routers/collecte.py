"""Point de collecte de la coopérative : un téléphone ramasse en Bluetooth les journaux
des boîtiers sans Internet, puis les envoie ici. Protégé par la clé COLLECTE_CLE
(en-tête X-Cle-Collecte) ; si la clé n'est pas configurée, le point de collecte est fermé."""
import hmac

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..models import Boitier
from ..services import synchro

router = APIRouter(prefix="/collecte", tags=["collecte"])


def cle_valide(x_cle_collecte: str = Header(default="")) -> None:
    if not config.COLLECTE_CLE or not hmac.compare_digest(x_cle_collecte, config.COLLECTE_CLE):
        raise HTTPException(401, "clé du point de collecte invalide")


@router.get("/verifier", dependencies=[Depends(cle_valide)])
def verifier():
    return {"ok": True}


@router.get("/boitier/{boitier_id}/dernier-seq", dependencies=[Depends(cle_valide)])
def dernier_seq(boitier_id: str, db: Session = Depends(get_db)):
    if db.get(Boitier, boitier_id) is None:
        raise HTTPException(404, "boîtier inconnu")
    return {"seq": synchro.dernier_seq(db, boitier_id)}


@router.post("/boitier/{boitier_id}/lot", dependencies=[Depends(cle_valide)])
def lot(boitier_id: str, body: dict, db: Session = Depends(get_db)):
    if db.get(Boitier, boitier_id) is None:
        raise HTTPException(404, "boîtier inconnu")
    return synchro.traiter_lot(db, boitier_id, body, canal="collecte")
