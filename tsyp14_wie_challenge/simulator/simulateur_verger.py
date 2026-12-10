#!/usr/bin/env python3
"""Simulateur du capteur de verger (humidité du sol + DHT22, sur panneau solaire).

Le sol sèche jour après jour ; quand il passe sous le seuil, le serveur demande au boîtier
« قطّار ذكي » de la productrice de dire « اسقي الشجر ». Avec --arrosage, la productrice
arrose dès que le sol est sec et l'humidité remonte.

Contrat MQTT (docs/mqtt.md) :
  zhar/vrg/<capteur>/up/mesure   {"sol_pct": 22.5, "t_air": 27.1, "h_air": 55, "batt_v": 3.9}

Exemples :
  python simulateur_verger.py                          # 3 jours en ~36 s, une mesure par heure simulée
  python simulateur_verger.py --depart 22 --jours 2    # sol déjà presque sec
  python simulateur_verger.py --arrosage               # elle arrose quand le sol est sec
"""
import argparse
import json
import math
import os
import random
import time

import paho.mqtt.client as mqtt

SEUIL_SEC = 18.0  # même valeur que backend/app/services/sol.py (À CALIBRER)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", default=os.getenv("MQTT_HOST", "localhost"))
    ap.add_argument("--port", type=int, default=int(os.getenv("MQTT_PORT", "1883")))
    ap.add_argument("--capteur", default=os.getenv("CAPTEUR_ID", "vrg-001"))
    ap.add_argument("--depart", type=float, default=30.0, help="humidité du sol au départ (%%)")
    ap.add_argument("--jours", type=float, default=3, help="durée simulée (jours)")
    ap.add_argument("--pas-s", type=float, default=0.5, help="secondes réelles entre deux mesures (1 mesure = 1 h)")
    ap.add_argument("--arrosage", action="store_true", help="la productrice arrose quand le sol est sec")
    a = ap.parse_args()

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"sim-{a.capteur}")
    if os.getenv('MQTT_USER'):
        client.username_pw_set(os.getenv('MQTT_USER'), os.getenv('MQTT_PASSWORD', ''))
    client.connect(a.host, a.port, keepalive=30)
    client.loop_start()
    topic = f"zhar/vrg/{a.capteur}/up/mesure"
    print(f"Capteur {a.capteur} → {topic}")

    h = a.depart
    for heure in range(int(a.jours * 24)):
        jour = math.sin((heure % 24 - 8) / 24 * 2 * math.pi)  # > 0 en journée
        t_air = 21 + 8 * jour + random.uniform(-0.8, 0.8)
        h -= 0.18 + max(jour, 0) * 0.35  # le sol sèche surtout en journée
        if a.arrosage and h < SEUIL_SEC:
            print("   💧 elle arrose")
            h = 34.0
        h = max(h, 3.0)
        mesure = {"sol_pct": round(h + random.uniform(-0.4, 0.4), 1), "t_air": round(t_air, 1),
                  "h_air": round(62 - 18 * jour), "batt_v": round(3.7 + 0.3 * max(jour, 0), 2)}
        client.publish(topic, json.dumps(mesure), qos=1)
        etat = "sec → le boîtier dira « اسقي الشجر »" if mesure["sol_pct"] < SEUIL_SEC else ""
        print(f"J{heure // 24 + 1} {heure % 24:02d}h  sol {mesure['sol_pct']:5.1f} %  air {mesure['t_air']:4.1f} °C  {etat}")
        time.sleep(a.pas_s)
    time.sleep(1)
    client.loop_stop()


if __name__ == "__main__":
    main()
