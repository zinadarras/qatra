"""Client MQTT du backend : écoute les boîtiers et renvoie les commandes vocales."""
from __future__ import annotations

import json
import logging

import paho.mqtt.client as mqtt

from .. import config
from ..db import SessionLocal
from .ingestion import traiter_message

log = logging.getLogger("zhar.mqtt")


class MqttWorker:
    def __init__(self) -> None:
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="zhar-backend")
        self.client.on_connect = self._on_connect
        self.client.on_message = self._on_message
        self.client.reconnect_delay_set(min_delay=1, max_delay=30)
        if config.MQTT_USER:
            self.client.username_pw_set(config.MQTT_USER, config.MQTT_PASSWORD)

    def start(self) -> None:
        try:
            self.client.connect_async(config.MQTT_HOST, config.MQTT_PORT, keepalive=30)
            self.client.loop_start()
            log.info("MQTT : connexion à %s:%s", config.MQTT_HOST, config.MQTT_PORT)
        except Exception:  # le backend reste utilisable sans broker
            log.exception("MQTT indisponible")

    def stop(self) -> None:
        self.client.loop_stop()
        self.client.disconnect()

    def publier(self, topic: str, payload: dict) -> None:
        self.client.publish(topic, json.dumps(payload), qos=1)

    def _on_connect(self, client, userdata, flags, reason_code, properties):
        if reason_code.is_failure:
            log.error("MQTT refusé : %s", reason_code)
            return
        client.subscribe(f"{config.MQTT_TOPIC_ROOT}/+/up/#", qos=1)
        client.subscribe(f"{config.MQTT_VERGER_ROOT}/+/up/#", qos=1)
        log.info("MQTT : abonné à %s/+/up/# et %s/+/up/#", config.MQTT_TOPIC_ROOT, config.MQTT_VERGER_ROOT)

    def _on_message(self, client, userdata, msg):
        db = SessionLocal()
        try:
            for topic, payload in traiter_message(db, msg.topic, msg.payload):
                self.publier(topic, payload)
        except Exception:
            db.rollback()
            log.exception("échec du traitement de %s", msg.topic)
        finally:
            db.close()


worker: MqttWorker | None = None


def publier_commande(boitier_id: str, **payload) -> bool:
    """Envoi d'une commande depuis l'API (ex. rejouer un message vocal)."""
    if worker is None:
        return False
    worker.publier(f"{config.MQTT_TOPIC_ROOT}/{boitier_id}/down/cmd", payload)
    return True
