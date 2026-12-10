#!/usr/bin/env python3
"""Simulateur du boîtier « قطّار ذكي » (en attendant le matériel).

Rejoue une تقطيرة complète avec le même contrat MQTT que le firmware ESP32 :
  1. la productrice pose les fleurs et appuie sur le bouton du produit ;
  2. la sonde DS18B20 mesure l'eau de refroidissement, qui se réchauffe ;
  3. si le boîtier reçoit « بدّلي الماء », la productrice change l'eau (la température redescend) ;
  4. à la fin, elle pose le contenant d'eau florale sur la balance et rappuie sur le bouton.

Exemples :
  python simulateur_boitier.py --produit zhar --fleurs 12
  python simulateur_boitier.py --produit ward --diluee          # pour tester la détection d'anomalie
  python simulateur_boitier.py --vitesse 600 --duree-min 300    # 5 h de distillation en 30 s
  python simulateur_boitier.py --veille                         # reste allumé : répond aux commandes
                                                                # (pesée du contenant vide, voix)
"""
import argparse
import json
import os
import random
import threading
import time

import paho.mqtt.client as mqtt

MESSAGES = {  # mêmes numéros que backend/app/audio.py et firmware/include/audio.h
    1: "بدينا تقطيرة الزهر", 2: "بدينا تقطيرة الورد", 3: "بدينا تقطيرة العطرشية",
    4: "بدّلي الماء، الماء سخون", 5: "كملت التقطيرة؟ حطّي الماء على الميزان واضغطي",
    6: "تسجّل الماء، يعطيك الصحة", 7: "حطّي الفلور على الميزان", 8: "ما فماش كونكسيون، المعطيات محفوظة",
    9: "التقطيرة كملت، شوفي التليفون باش تقرري", 10: "اسقي الشجر", 11: "عاودي من فضلك",
    12: "تسجّل وزن البيدون الفارغ", 13: "جاتك طلبية جديدة",
}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", default=os.getenv("MQTT_HOST", "localhost"))
    ap.add_argument("--port", type=int, default=int(os.getenv("MQTT_PORT", "1883")))
    ap.add_argument("--boitier", default=os.getenv("DEVICE_ID", "ktr-001"))
    ap.add_argument("--produit", choices=["zhar", "ward", "atarchia"], default="zhar")
    ap.add_argument("--fleurs", type=float, default=None, help="kg de fleurs (aléatoire si absent)")
    ap.add_argument("--tare", type=float, default=1.2, help="poids du contenant vide (kg)")
    ap.add_argument("--diluee", action="store_true", help="ajoute de l'eau à la fin (fraude simulée)")
    ap.add_argument("--duree-min", type=float, default=240, help="durée simulée de la تقطيرة (min)")
    ap.add_argument("--vitesse", type=float, default=240, help="facteur d'accélération du temps")
    ap.add_argument("--periode-s", type=float, default=60, help="période de mesure simulée (s)")
    ap.add_argument("--veille", action="store_true", help="pas de distillation : attend les commandes")
    a = ap.parse_args()

    racine = f"zhar/ktr/{a.boitier}"
    eau_changee = threading.Event()

    dernier = {"n": 0, "t": 0.0}

    def jouer(n: int, bip: bool = False) -> None:
        # Comme le firmware : une consigne déjà jouée il y a moins de 15 s n'est pas répétée.
        if n == dernier["n"] and time.time() - dernier["t"] < 15:
            return
        dernier.update(n=n, t=time.time())
        print(f"   🔊 [{n:02d}] {MESSAGES.get(n, '?')}{' 🔔' if bip else ''}")

    def on_message(client, userdata, msg):
        cmd = json.loads(msg.payload)
        if cmd.get("action") == "tare":
            poids = round(a.tare + random.uniform(-0.03, 0.03), 3)
            print(f"⚖️  contenant vide sur la balance : {poids} kg")
            client.publish(f"{racine}/up/tare", json.dumps({"poids_kg": poids}), qos=1)
            jouer(12)
        if "audio" in cmd:
            jouer(cmd["audio"], cmd.get("buzzer", False))
            if cmd["audio"] == 4:
                eau_changee.set()

    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"sim-{a.boitier}")
    c.will_set(f"{racine}/up/status", json.dumps({"online": False}), qos=1, retain=True)
    c.on_message = on_message
    if os.getenv('MQTT_USER'):
        c.username_pw_set(os.getenv('MQTT_USER'), os.getenv('MQTT_PASSWORD', ''))
    c.connect(a.host, a.port, keepalive=30)
    c.subscribe(f"{racine}/down/cmd", qos=1)
    c.loop_start()

    def pub(sous_topic: str, data: dict) -> None:
        c.publish(f"{racine}/up/{sous_topic}", json.dumps(data), qos=1).wait_for_publish(5)

    pub("status", {"online": True, "fw": "sim-0.1.0"})
    if a.veille:
        print(f"Boîtier {a.boitier} en veille (Ctrl+C pour arrêter)")
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            pub("status", {"online": False})
            return
    fleurs = a.fleurs or round(random.uniform(8, 15), 2)
    print(f"🌸 {fleurs} kg de fleurs sur la balance — appui sur le bouton « {a.produit} »")
    jouer({"zhar": 1, "ward": 2, "atarchia": 3}[a.produit])  # joué localement, sans attendre le réseau
    pub("session", {"event": "start", "produit": a.produit, "poids_fleurs_kg": fleurs})

    pas = a.periode_s / a.vitesse
    n = int(a.duree_min * 60 / a.periode_s)
    temp = 22.0
    for i in range(n):
        if eau_changee.is_set():
            print("   💧 la productrice change l'eau de refroidissement")
            temp = 22.0
            eau_changee.clear()
        temp += random.uniform(0.3, 0.9)
        pub("telemetry", {"temp_c": round(temp, 1), "poids_kg": None})
        # flux live (firmware 0.3) pour le tableau de bord Node-RED : QoS 0, hors journal
        c.publish(f"{racine}/up/live", json.dumps({
            "poids_kg": fleurs, "temp_c": round(temp, 1), "etat": "distillation",
            "produit": a.produit, "attente": 0, "uptime_s": int(i * a.periode_s)}))
        if i % 10 == 0:
            print(f"   🌡️  t={i * a.periode_s / 60:5.0f} min  eau de refroidissement {temp:.1f} °C")
        time.sleep(pas)

    eau = fleurs * random.uniform(0.95, 1.15) * (1.7 if a.diluee else 1.0)
    brut = round(eau + a.tare, 2)
    print(f"🫙 contenant posé sur la balance : {brut} kg bruts — nouvel appui sur le bouton")
    jouer(6)
    pub("session", {"event": "end", "poids_brut_kg": brut})
    time.sleep(1.5)
    pub("status", {"online": True, "fw": "sim-0.1.0"})
    c.loop_stop()
    c.disconnect()


if __name__ == "__main__":
    main()
