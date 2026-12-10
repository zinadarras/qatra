"""Boutique en ligne : disponibilité, réservation des bouteilles, remise et vente."""
from __future__ import annotations

import secrets
import statistics
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Bouteille, Commande, Distillation, Offre, Vente
from . import recommendation as reco

TRANSITIONS = {
    "nouvelle": {"acceptee", "refusee"},
    "acceptee": {"prete", "remise", "annulee"},
    "prete": {"remise", "annulee"},
}
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


def _bouteilles_libres(db: Session, productrice_id: int, produit: str, volume_ml: int):
    """Bouteilles qu'elle a décidé de vendre, étiquetées, en stock et non réservées."""
    return (select(Bouteille).join(Distillation)
            .where(Distillation.productrice_id == productrice_id, Distillation.produit == produit,
                   Distillation.accord == "accepte", Bouteille.volume_ml == volume_ml,
                   Bouteille.statut == "en_stock")
            .order_by(Bouteille.cree_le))


def disponible(db: Session, o: Offre) -> int:
    """Disponible = bouteilles libres − bouteilles promises aux commandes pas encore acceptées."""
    libres = db.scalar(select(func.count()).select_from(
        _bouteilles_libres(db, o.productrice_id, o.produit, o.volume_ml).subquery())) or 0
    en_attente = db.scalar(select(func.coalesce(func.sum(Commande.quantite), 0)).join(Offre).where(
        Commande.productrice_id == o.productrice_id, Commande.statut == "nouvelle",
        Offre.produit == o.produit, Offre.volume_ml == o.volume_ml)) or 0
    return max(libres - en_attente, 0)


def qualite_offre(db: Session, o: Offre) -> dict:
    """Qualité moyenne de ses dernières distillations du produit (ratio eau / fleurs)."""
    ratios = db.scalars(select(Distillation.ratio).where(
        Distillation.productrice_id == o.productrice_id, Distillation.produit == o.produit,
        Distillation.ratio.is_not(None), Distillation.anomalie.is_(False))
        .order_by(Distillation.debut.desc()).limit(5)).all()
    if not ratios:
        return {"ratio": None, "qualite": "non mesuré"}
    r = round(statistics.median(ratios), 2)
    return {"ratio": r, "qualite": reco.niveau_qualite(o.produit, r)}


def nouveau_code(db: Session) -> str:
    while True:
        code = "C-" + "".join(secrets.choice(ALPHABET) for _ in range(6))
        if not db.scalar(select(Commande.id).where(Commande.code_suivi == code)):
            return code


def changer_statut(db: Session, c: Commande, statut: str) -> None:
    if statut not in TRANSITIONS.get(c.statut, set()):
        raise HTTPException(409, f"impossible de passer de « {c.statut} » à « {statut} »")
    if statut == "acceptee":
        bouteilles = db.scalars(_bouteilles_libres(db, c.productrice_id, c.offre.produit, c.offre.volume_ml)
                                .limit(c.quantite)).all()
        if len(bouteilles) < c.quantite:
            raise HTTPException(409, f"il ne reste que {len(bouteilles)} bouteille(s) disponibles")
        for b in bouteilles:
            b.statut, b.commande_id = "reservee", c.id
    elif statut in ("refusee", "annulee"):
        for b in db.scalars(select(Bouteille).where(Bouteille.commande_id == c.id)).all():
            b.statut, b.commande_id = "en_stock", None
    elif statut == "remise":
        for b in db.scalars(select(Bouteille).where(Bouteille.commande_id == c.id)).all():
            b.statut = "vendue"
            db.add(Vente(bouteille_id=b.id, canal="en_ligne", prix_dt=c.prix_unitaire_dt))
    c.statut = statut


def commandes_recentes(db: Session, telephone: str, heures: int = 1) -> int:
    """Garde-fou simple contre les commandes en rafale depuis un même numéro."""
    depuis = datetime.now(timezone.utc) - timedelta(hours=heures)
    return db.scalar(select(func.count()).select_from(Commande).where(
        Commande.telephone_client == telephone, Commande.cree_le >= depuis)) or 0
