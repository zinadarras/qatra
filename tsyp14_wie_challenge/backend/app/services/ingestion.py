"""Traitement des messages MQTT envoyés par le boîtier « قطّار ذكي ».

Contrat (détaillé dans docs/mqtt.md) :
  zhar/ktr/<boitier>/up/session    {"event": "start", "produit": "zhar", "poids_fleurs_kg": 12.4}
                                   {"event": "end",   "poids_brut_kg": 10.6}
  zhar/ktr/<boitier>/up/telemetry  {"temp_c": 38.5, "poids_kg": 12.4}
  zhar/ktr/<boitier>/up/status     {"online": true, "fw": "0.1.0"}
  zhar/ktr/<boitier>/up/tare       {"poids_kg": 1.2}   (réponse à la commande « tare »)
  zhar/ktr/<boitier>/down/cmd      {"audio": 4, "buzzer": true} | {"action": "tare"}   (backend → boîtier)

Depuis le firmware 0.2, chaque message montant porte aussi "seq" (numéro croissant du journal
du boîtier), "t" (millis), "b" (identifiant du démarrage) et "ts" (heure Unix) quand l'horloge
est réglée. Le même message peut arriver par MQTT ou par Bluetooth (relais du téléphone ou point
de collecte, voir services/synchro.py et docs/bluetooth.md) : un `seq` déjà vu est ignoré, et
l'heure réelle du message est reconstituée pour un message arrivé en retard. Les commandes
vocales ne sont renvoyées que pour un message récent (une consigne vieille d'une heure n'a plus de sens).

La fonction `traiter_message` est pure côté réseau : elle reçoit le topic et
le contenu, écrit en base et renvoie la liste des commandes à publier.
Elle est donc testable sans broker.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audio, config
from ..models import Boitier, Distillation, HorlogeBoitier, Mesure, MessageRecu
from . import recommendation as reco

log = logging.getLogger("zhar.ingestion")

Commande = tuple[str, dict]
FRAICHEUR = timedelta(minutes=2)   # au-delà, un message est « en retard » : pas de consigne vocale


def _cmd(boitier_id: str, **payload) -> Commande:
    return f"{config.MQTT_TOPIC_ROOT}/{boitier_id}/down/cmd", payload


def _session_en_cours(db: Session, boitier_id: str) -> Distillation | None:
    return db.scalars(
        select(Distillation)
        .where(Distillation.boitier_id == boitier_id, Distillation.statut == "en_cours")
        .order_by(Distillation.debut.desc())
    ).first()


def _utc(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def noter_horloge(db: Session, boitier_id: str, boot_id, t_ms, recu_le: datetime) -> None:
    """Retient « au démarrage b, le boîtier affichait t ms à l'instant recu_le »."""
    if not isinstance(boot_id, int) or not isinstance(t_ms, int):
        return
    h = db.get(HorlogeBoitier, boitier_id)
    if h is None:
        h = HorlogeBoitier(boitier_id=boitier_id)
        db.add(h)
    h.boot_id, h.t_ms, h.recu_le = boot_id, t_ms, recu_le


def heure_message(db: Session, boitier_id: str, data: dict, maintenant: datetime) -> datetime:
    """Heure réelle d'un message : heure NTP du boîtier, sinon reconstituée à partir
    du repère d'horloge du même démarrage, sinon l'heure de réception."""
    ts = data.get("ts")
    if isinstance(ts, (int, float)) and 1_700_000_000 < ts <= maintenant.timestamp() + 300:
        return datetime.fromtimestamp(ts, timezone.utc)
    b, t = data.get("b"), data.get("t")
    h = db.get(HorlogeBoitier, boitier_id)
    if h is not None and isinstance(t, int) and b == h.boot_id:
        estime = _utc(h.recu_le) - timedelta(milliseconds=h.t_ms - t)
        return min(estime, maintenant)
    return maintenant


def traiter_message(db: Session, topic: str, payload: bytes | str | dict, canal: str = "mqtt",
                    maintenant: datetime | None = None) -> list[Commande]:
    if topic.startswith(config.MQTT_VERGER_ROOT + "/"):
        from .sol import traiter_message_verger
        return traiter_message_verger(db, topic, payload)
    parties = topic.split("/")
    # zhar / ktr / <boitier> / up / <type>
    if len(parties) != 5 or parties[3] != "up":
        log.warning("topic ignoré : %s", topic)
        return []
    boitier_id, type_msg = parties[2], parties[4]

    try:
        data = payload if isinstance(payload, dict) else json.loads(payload)
    except (json.JSONDecodeError, UnicodeDecodeError):
        log.warning("payload illisible sur %s", topic)
        return []

    boitier = db.get(Boitier, boitier_id)
    if boitier is None:
        log.warning("boîtier inconnu : %s (à associer avec python -m app.admin boitier)", boitier_id)
        return []
    maintenant = maintenant or datetime.now(timezone.utc)
    boitier.vu_le = maintenant

    seq = data.get("seq")
    if isinstance(seq, int) and seq > 0:
        if db.get(MessageRecu, (boitier.id, seq)) is not None:
            db.commit()
            return []  # déjà reçu par un autre chemin
        db.add(MessageRecu(boitier_id=boitier.id, seq=seq, recu_le=maintenant, canal=canal))
    quand = heure_message(db, boitier.id, data, maintenant)
    frais = maintenant - quand < FRAICHEUR

    if type_msg == "status":
        if data.get("direct") and canal == "mqtt":  # envoyé à la connexion, hors journal : repère d'horloge
            noter_horloge(db, boitier.id, data.get("b"), data.get("t"), maintenant)
        boitier.en_ligne = bool(data.get("online", True))
        boitier.firmware = data.get("fw", boitier.firmware)
        db.commit()
        return []
    if type_msg == "tare":
        poids = data.get("poids_kg")
        if isinstance(poids, (int, float)) and 0 <= poids < 20:
            boitier.tare_contenant_kg = round(float(poids), 3)
            boitier.tare_mise_a_jour = quand
        db.commit()
        return []
    if type_msg == "session":
        cmds = _traiter_session(db, boitier, data, quand)
    elif type_msg == "telemetry":
        cmds = _traiter_telemetrie(db, boitier, data, quand)
    else:
        cmds = []
    db.commit()
    return cmds if frais else []


def _traiter_session(db: Session, boitier: Boitier, data: dict, quand: datetime) -> list[Commande]:
    event = data.get("event")
    if event == "start":
        produit = data.get("produit")
        if produit not in config.PRODUITS:
            return [_cmd(boitier.id, audio=audio.ERREUR, buzzer=True)]
        if boitier.productrice_id is None:
            log.warning("boîtier %s non associé à une productrice", boitier.id)
            return [_cmd(boitier.id, audio=audio.ERREUR, buzzer=True)]
        # Une session oubliée (coupure, boîtier débranché) est clôturée sans eau.
        ancienne = _session_en_cours(db, boitier.id)
        if ancienne:
            ancienne.statut = "terminee"
            ancienne.fin = quand
            ancienne.anomalie = True
            ancienne.anomalie_motif = "session interrompue (pas de pesée de l'eau)"
        d = Distillation(
            boitier_id=boitier.id,
            productrice_id=boitier.productrice_id,
            produit=produit,
            poids_fleurs_kg=data.get("poids_fleurs_kg"),
            debut=quand,
        )
        db.add(d)
        return [_cmd(boitier.id, audio=audio.DEBUT[produit])]

    if event == "end":
        d = _session_en_cours(db, boitier.id)
        if d is None:
            return [_cmd(boitier.id, audio=audio.ERREUR, buzzer=True)]
        brut = data.get("poids_brut_kg")
        if brut is None:
            brut = data.get("poids_eau_kg")
            tare = 0.0
        else:
            tare = boitier.tare_contenant_kg
        d.poids_eau_kg = round(max(brut - tare, 0.0), 3) if brut is not None else None
        d.fin = quand
        d.statut = "terminee"
        d.ratio = reco.calculer_ratio(d.poids_fleurs_kg, d.poids_eau_kg)
        verdict = reco.detecter_anomalie(
            d.produit, d.ratio, reco.historique(db, d.productrice_id, d.produit, exclure_id=d.id),
            debit=reco.debit_apparent(d.poids_eau_kg, reco._utc(d.debut), reco._utc(d.fin)),
        )
        d.anomalie = verdict.anomalie
        d.anomalie_motif = "; ".join(verdict.motifs) or None
        # Le boîtier a déjà dit « تسجّل الماء » ; il invite ensuite à décider dans l'atelier.
        return [_cmd(boitier.id, audio=audio.DECIDER)]

    return []


def _traiter_telemetrie(db: Session, boitier: Boitier, data: dict, quand: datetime) -> list[Commande]:
    d = _session_en_cours(db, boitier.id)
    if d is None:
        return []
    temp = data.get("temp_c")
    db.add(Mesure(distillation_id=d.id, ts=quand, temp_c=temp, poids_kg=data.get("poids_kg")))
    if temp is None:
        return []
    d.temp_max_c = max(d.temp_max_c or temp, temp)
    if temp > config.TEMP_REFROIDISSEMENT_MAX:
        # Le boîtier alerte déjà localement ; le backend compte l'alerte et la
        # renvoie (utile si le seuil a été modifié côté serveur).
        d.alertes_refroidissement += 1
        return [_cmd(boitier.id, audio=audio.CHANGER_EAU, buzzer=True)]
    return []
