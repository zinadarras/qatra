"""Synchronisation hors ligne : lots de messages relayés par Bluetooth.

Le boîtier garde chaque message dans son journal (firmware 0.2). Quand il n'a pas d'Internet,
un téléphone le lit en Bluetooth et envoie ici un « lot » :
  - le téléphone de la productrice (POST /atelier/boitier/<id>/lot, sa session) ;
  - le téléphone du point de collecte de la coopérative (POST /collecte/boitier/<id>/lot,
    clé COLLECTE_CLE), qui ramasse les journaux de plusieurs boîtiers puis les envoie
    dès qu'il retrouve du réseau.

Lot : {"info": {"b": <boot>, "t": <millis lus à la connexion>, "lu_le": "<ISO, heure du téléphone>"},
       "lignes": [{"s": 12, "y": "session", "d": {...}} , ...]}
Le repère (b, t, lu_le) permet de dater les messages sans heure NTP.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import config
from ..models import MessageRecu
from .ingestion import noter_horloge, traiter_message

TYPES = {"session", "telemetry", "status", "tare"}


def dernier_seq(db: Session, boitier_id: str) -> int:
    return db.scalar(select(func.max(MessageRecu.seq)).where(MessageRecu.boitier_id == boitier_id)) or 0


def _heure_lecture(info: dict, maintenant: datetime) -> datetime:
    """Heure à laquelle le téléphone a lu le boîtier (bornée : pas dans le futur, au plus 30 jours)."""
    try:
        lu = datetime.fromisoformat(str(info.get("lu_le")).replace("Z", "+00:00"))
        lu = lu if lu.tzinfo else lu.replace(tzinfo=timezone.utc)
    except ValueError:
        return maintenant
    if lu > maintenant + timedelta(minutes=5) or lu < maintenant - timedelta(days=30):
        return maintenant
    return min(lu, maintenant)


def traiter_lot(db: Session, boitier_id: str, lot: dict, canal: str) -> dict:
    maintenant = datetime.now(timezone.utc)
    info = lot.get("info") or {}
    noter_horloge(db, boitier_id, info.get("b"), info.get("t"), _heure_lecture(info, maintenant))
    db.commit()
    avant = dernier_seq(db, boitier_id)
    traites = ignores = 0
    commandes: list[dict] = []
    lignes = sorted((l for l in lot.get("lignes", []) if isinstance(l, dict)),
                    key=lambda l: l.get("s") if isinstance(l.get("s"), int) else 0)
    for ligne in lignes:
        type_msg, data = ligne.get("y"), ligne.get("d")
        if type_msg not in TYPES or not isinstance(data, dict):
            ignores += 1
            continue
        if not isinstance(data.get("seq"), int):
            data["seq"] = ligne.get("s")
        deja = isinstance(data["seq"], int) and db.get(MessageRecu, (boitier_id, data["seq"])) is not None
        if deja:
            ignores += 1
            continue
        topic = f"{config.MQTT_TOPIC_ROOT}/{boitier_id}/up/{type_msg}"
        for t, payload in traiter_message(db, topic, json.loads(json.dumps(data)), canal=canal, maintenant=maintenant):
            if t.split("/")[2] == boitier_id:
                commandes.append(payload)  # le téléphone les écrit dans la caractéristique CMD
        traites += 1
    return {"traites": traites, "ignores": ignores, "dernier_seq": max(avant, dernier_seq(db, boitier_id)),
            "commandes": commandes}
