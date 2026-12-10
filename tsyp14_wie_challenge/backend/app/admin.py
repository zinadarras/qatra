"""Inscription des productrices et impression des cartes (équipe Qatra, une seule fois).

Il n'y a plus de représentante : une fois sa carte remise, la productrice fait tout
depuis son atelier. Ces commandes servent seulement à l'installation.

  python -m app.admin cooperative --nom "Coopérative du Cap Bon" --ville Nabeul --telephone "+216 ..."
  python -m app.admin productrice --cooperative 1 --nom "فاطمة" --village "Dar Chaabane" [--boitier ktr-001]
  python -m app.admin carte --productrice 1          # carte perdue : nouvelle carte, l'ancienne ne marche plus
  python -m app.admin boitier --id ktr-003 --productrice 1
  python -m app.admin liste
  python -m app.admin evenement --nom "سوق نابل" --type souk --lieu نابل --jour 4      # 0 = lundi … 4 = vendredi
  python -m app.admin evenement --nom "مهرجان الزهر" --type festival --lieu نابل --debut 2027-04-10 --fin 2027-04-20
  python -m app.admin verger --productrice 1 --capteur vrg-001 --culture zhar     # active « أرضي » + capteur d'humidité
  python -m app.admin analyse-sol --productrice 1 --culture zhar --date 2026-10-15 --ph 7.9 --ce 1.6 \
        --mo 1.3 --p 12 --k 180 --calcaire-actif 9 --labo "Laboratoire ..."      # résultats du laboratoire

Chaque carte est enregistrée en PNG dans le dossier cartes/ (prête à imprimer et plastifier).
"""
import argparse
import math
from pathlib import Path

import qrcode
from PIL import Image, ImageDraw
from sqlalchemy import select

from .db import Base, SessionLocal, engine
from .models import Boitier, Cooperative, Evenement, Productrice
from .services.cartes import nouveau_code, nouvelle_carte

DOSSIER_CARTES = Path("cartes")


def imprimer_carte(p: Productrice, url: str, code: str) -> Path:
    """Carte au format bancaire (85 × 54 mm à 300 dpi) : un grand QR, et le code à taper si le scan ne marche pas."""
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_Q, box_size=12, border=2)
    qr.add_data(url)
    img_qr = qr.make_image(fill_color="#1d5a47", back_color="white").convert("RGB").resize((560, 560))
    carte = Image.new("RGB", (1004, 638), "white")
    carte.paste(img_qr, (40, 39))
    d = ImageDraw.Draw(carte)
    d.rectangle([640, 0, 1004, 638], fill="#1d5a47")
    # Pictogramme de fleur dessiné (pas de texte à lire)
    cx, cy, r = 822, 250, 70
    for k in range(5):
        a = k * 2 * math.pi / 5
        d.ellipse([cx + r * math.cos(a) - 55, cy + r * math.sin(a) - 55,
                   cx + r * math.cos(a) + 55, cy + r * math.sin(a) + 55], fill="#f5f7f3")
    d.ellipse([cx - 38, cy - 38, cx + 38, cy + 38], fill="#b7830f")
    d.text((680, 420), f"Qatra  #{p.id}", fill="#f5f7f3", font_size=40)
    d.text((662, 500), f"{code[:4]} {code[4:]}", fill="#f5f7f3", font_size=64)
    DOSSIER_CARTES.mkdir(exist_ok=True)
    chemin = DOSSIER_CARTES / f"carte-productrice-{p.id}.png"
    carte.save(chemin, dpi=(300, 300))
    return chemin


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("cooperative")
    c.add_argument("--nom", required=True)
    c.add_argument("--ville", required=True)
    c.add_argument("--telephone")
    c.add_argument("--whatsapp")
    p = sub.add_parser("productrice")
    p.add_argument("--cooperative", type=int, required=True)
    p.add_argument("--nom", required=True)
    p.add_argument("--village")
    p.add_argument("--telephone")
    p.add_argument("--boitier")
    p.add_argument("--gere-arbres", action="store_true")
    k = sub.add_parser("carte")
    k.add_argument("--productrice", type=int, required=True)
    b = sub.add_parser("boitier")
    b.add_argument("--id", required=True)
    b.add_argument("--productrice", type=int, required=True)
    sub.add_parser("liste")
    ev = sub.add_parser("evenement", help="ajoute un souk, un festival ou un salon au calendrier « où vendre »")
    ev.add_argument("--nom", required=True)
    ev.add_argument("--type", choices=["souk", "festival", "salon"], required=True)
    ev.add_argument("--lieu", required=True)
    ev.add_argument("--jour", type=int, choices=range(7), help="jour du souk : 0 = lundi … 6 = dimanche")
    ev.add_argument("--debut", help="AAAA-MM-JJ")
    ev.add_argument("--fin", help="AAAA-MM-JJ")
    ev.add_argument("--note")
    vg = sub.add_parser("verger", help="active le module verger (écran « أرضي ») et associe un capteur d'humidité")
    vg.add_argument("--productrice", type=int, required=True)
    vg.add_argument("--culture", choices=["zhar", "ward", "atarchia"], required=True)
    vg.add_argument("--capteur", help="identifiant du capteur, ex. vrg-001 (facultatif)")
    an = sub.add_parser("analyse-sol", help="saisit les résultats d'une analyse de sol en laboratoire")
    an.add_argument("--productrice", type=int, required=True)
    an.add_argument("--culture", choices=["zhar", "ward", "atarchia"], required=True)
    an.add_argument("--date", required=True, help="date du prélèvement AAAA-MM-JJ")
    an.add_argument("--labo")
    an.add_argument("--ph", type=float)
    an.add_argument("--ce", type=float, help="salinité, CE de l'extrait de pâte saturée (dS/m)")
    an.add_argument("--mo", type=float, help="matière organique (%%)")
    an.add_argument("--p", type=float, help="phosphore assimilable Olsen (mg/kg)")
    an.add_argument("--k", type=float, help="potassium échangeable (mg/kg)")
    an.add_argument("--calcaire-actif", type=float, help="calcaire actif (%%)")
    an.add_argument("--note")
    a = ap.parse_args()

    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        if a.cmd == "cooperative":
            coop = Cooperative(nom=a.nom, ville=a.ville, telephone=a.telephone, whatsapp=a.whatsapp or a.telephone)
            db.add(coop)
            db.commit()
            print(f"Coopérative n° {coop.id} créée.")
        elif a.cmd == "productrice":
            if db.get(Cooperative, a.cooperative) is None:
                raise SystemExit("Coopérative inconnue.")
            prod = Productrice(cooperative_id=a.cooperative, nom=a.nom, village=a.village,
                               telephone=a.telephone, gere_arbres=a.gere_arbres)
            db.add(prod)
            db.commit()
            if a.boitier:
                db.merge(Boitier(id=a.boitier, productrice_id=prod.id))
                db.commit()
            url, code = nouvelle_carte(db, prod), nouveau_code(db, prod)
            print(f"Productrice n° {prod.id} créée.\nCarte : {imprimer_carte(prod, url, code)}\nLien  : {url}\nCode  : {code}")
        elif a.cmd == "carte":
            prod = db.get(Productrice, a.productrice)
            if prod is None:
                raise SystemExit("Productrice inconnue.")
            url, code = nouvelle_carte(db, prod), nouveau_code(db, prod)
            print(f"Nouvelle carte (l'ancienne et son code sont désactivés) : {imprimer_carte(prod, url, code)}"
                  f"\nLien : {url}\nCode : {code}")
        elif a.cmd == "boitier":
            if db.get(Productrice, a.productrice) is None:
                raise SystemExit("Productrice inconnue.")
            bt = db.get(Boitier, a.id) or Boitier(id=a.id)
            bt.productrice_id = a.productrice
            db.add(bt)
            db.commit()
            print(f"Boîtier {a.id} associé à la productrice n° {a.productrice}.")
        elif a.cmd == "evenement":
            from datetime import datetime, timezone
            d = lambda x: datetime.fromisoformat(x).replace(tzinfo=timezone.utc) if x else None  # noqa: E731
            e = Evenement(nom=a.nom, type=a.type, lieu=a.lieu, jour_semaine=a.jour, debut=d(a.debut), fin=d(a.fin),
                          note=a.note, a_confirmer=not (a.jour is not None or a.debut))
            db.add(e)
            db.commit()
            print(f"Événement n° {e.id} ajouté.")
        elif a.cmd == "verger":
            from .models_sol import CapteurVerger
            prod = db.get(Productrice, a.productrice)
            if prod is None:
                raise SystemExit("Productrice inconnue.")
            prod.gere_arbres = True
            if a.capteur:
                cv = db.get(CapteurVerger, a.capteur) or CapteurVerger(id=a.capteur)
                cv.productrice_id, cv.culture = prod.id, a.culture
                db.add(cv)
            db.commit()
            print(f"Module verger activé pour la productrice n° {prod.id}"
                  + (f", capteur {a.capteur} ({a.culture})." if a.capteur else "."))
        elif a.cmd == "analyse-sol":
            from datetime import date
            from .models_sol import AnalyseSol
            from .services.sol import evaluer
            prod = db.get(Productrice, a.productrice)
            if prod is None:
                raise SystemExit("Productrice inconnue.")
            prod.gere_arbres = True
            an_ = AnalyseSol(productrice_id=prod.id, culture=a.culture, date_prelevement=date.fromisoformat(a.date),
                             labo=a.labo, ph=a.ph, ce_ds_m=a.ce, mo_pct=a.mo, p_ppm=a.p, k_ppm=a.k,
                             calcaire_actif_pct=a.calcaire_actif, note=a.note)
            db.add(an_)
            db.commit()
            print(f"Analyse n° {an_.id} enregistrée :")
            for c in evaluer(an_):
                print(f"  {c.niveau:<6} {c.nom_fr:<24} {c.valeur} {c.unite}  — {c.conseil_fr}")
        elif a.cmd == "liste":
            for prod in db.scalars(select(Productrice)).all():
                bts = ", ".join(x.id for x in prod.boitiers) or "aucun boîtier"
                print(f"{prod.id:>3}  {prod.nom}  ({prod.village or '—'})  {bts}  "
                      f"carte : {'oui' if prod.carte_hash else 'non'}")


if __name__ == "__main__":
    main()
