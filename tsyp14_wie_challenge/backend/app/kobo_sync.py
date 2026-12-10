"""Synchronisation de l'enquête KoboToolbox vers la base Qatra.

Récupère toutes les réponses des deux formulaires (productrices, acheteurs) par l'API v2
de Kobo et les range dans les tables enquete_* (voir models_enquete.py). La base devient
un miroir de Kobo : une réponse modifiée dans Kobo est mise à jour, une réponse supprimée
dans Kobo est supprimée ici.

Configuration (fichier .env ou variables d'environnement) :
  KOBO_SERVER              https://kf.kobotoolbox.org (serveur mondial ; https://eu.kobotoolbox.org pour le serveur européen)
  KOBO_TOKEN               clé API : Kobo → Paramètres du compte → Sécurité → Clé API (ne jamais la versionner)
  KOBO_ASSET_PRODUCTRICE   identifiant du projet, dans l'adresse : .../#/forms/<identifiant>/summary
  KOBO_ASSET_ACHETEUR      idem pour le questionnaire acheteurs

Utilisation (dossier backend) :
  python -m app.kobo_sync                       # synchronise une fois
  python -m app.kobo_sync --toutes-les 30       # synchronise toutes les 30 minutes
  python -m app.kobo_sync --csv export_ml       # exporte les tables en CSV pour l'apprentissage
  python -m app.kobo_sync --fichier-productrice reponses.json   # importe un export JSON de l'API (essai hors ligne)
Avec Docker :  docker compose exec backend python -m app.kobo_sync
"""
from __future__ import annotations

import argparse
import csv
import json
import logging
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import Base, SessionLocal, engine
from .models_enquete import EnqueteAcheteur, EnqueteDistillation, EnqueteProductrice, EnqueteSouk, EnqueteVente
from .services import souks_enquete

log = logging.getLogger("zhar.kobo")

# Questions à choix multiples : Kobo les renvoie sous forme « a b c ».
MULTIPLES = {"produits", "mois_saison", "signe_eau", "jours_souk", "stock_lieu", "pics", "preuve",
             "irrigation", "cultures_arbres", "usage", "periodes", "juge"}
REPETES = {"distillations", "ventes", "souks_frequentes"}


# --------------------------------------------------------------------------- #
# Lecture d'une réponse Kobo
# --------------------------------------------------------------------------- #
def _cle(chemin: str) -> str:
    """« s2/energie » → « energie » ; « ventes/v_prix_dt » → « prix_dt »."""
    nom = chemin.rsplit("/", 1)[-1]
    for prefixe in ("d_", "v_", "k_"):
        if "/" in chemin and chemin.split("/")[0] in REPETES and nom.startswith(prefixe):
            return nom[len(prefixe):]
    return nom


def _est_meta(chemin: str) -> bool:
    return chemin.startswith(("_", "meta/", "formhub/")) or chemin in {"__version__", "start", "end", "today", "deviceid"}


def aplatir(soumission: dict) -> tuple[dict, dict[str, list[dict]]]:
    """Sépare les réponses simples (par nom de question) des blocs répétés."""
    simples: dict = {}
    repetes: dict[str, list[dict]] = {}
    for chemin, valeur in soumission.items():
        if _est_meta(chemin):
            continue
        nom = chemin.rsplit("/", 1)[-1]
        if isinstance(valeur, list) and nom in REPETES:
            repetes[nom] = [{_cle(k): v for k, v in item.items()} for item in valeur if isinstance(item, dict)]
            continue
        cle = _cle(chemin)
        if cle.endswith(("_aide", "_lire")):
            continue
        simples[cle] = valeur.split() if cle in MULTIPLES and isinstance(valeur, str) else valeur
    return simples, repetes


def nombre(v) -> float | None:
    if v in (None, ""):
        return None
    try:
        x = float(str(v).replace(",", "."))
    except ValueError:
        return None
    return x if x >= 0 else None


def entier(v) -> int | None:
    x = nombre(v)
    return int(x) if x is not None else None


def date_kobo(v) -> datetime | None:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def volume_ml(item: dict) -> float | None:
    if item.get("volume") == "autre":
        return nombre(item.get("volume_autre_ml"))
    return nombre(item.get("volume"))


def prix_litre(prix, ml) -> float | None:
    return round(prix * 1000 / ml, 2) if prix and ml else None


# --------------------------------------------------------------------------- #
# Écriture dans la base
# --------------------------------------------------------------------------- #
def importer_productrices(db: Session, soumissions: list[dict], miroir: bool = True) -> dict:
    vus, crees, maj = set(), 0, 0
    for s in soumissions:
        kobo_id = s.get("_id")
        if kobo_id is None:
            continue
        vus.add(kobo_id)
        r, rep = aplatir(s)
        e = db.scalars(select(EnqueteProductrice).where(EnqueteProductrice.kobo_id == kobo_id)).first()
        if e is None:
            e = EnqueteProductrice(kobo_id=kobo_id)
            db.add(e)
            crees += 1
        else:
            maj += 1
        e.soumis_le = date_kobo(s.get("_submission_time"))
        e.date_entretien = r.get("date")
        e.enqueteur = (r.get("enqueteur") or "").strip()[:80] or None
        e.village = r.get("village_autre") if r.get("village") == "autre" else r.get("village")
        e.energie, e.materiau, e.source_fleurs = r.get("energie"), r.get("materiau"), r.get("source_fleurs")
        lignes_souks = rep.get("souks_frequentes", [])
        libres = [l["souk_autre"] for l in lignes_souks if l.get("souk") == "autre" and l.get("souk_autre")]
        e.reponses = {**r, "_souks_libres": libres} if libres else r
        e.souks = [EnqueteSouk(souk=k, jour=j) for k, j in souks_enquete.souks_d_une_reponse(r, lignes_souks)]
        e.distillations = []
        for i, d in enumerate(rep.get("distillations", []), start=1):
            fleurs, eau = nombre(d.get("fleurs_kg")), nombre(d.get("eau_l"))
            e.distillations.append(EnqueteDistillation(
                n=i, produit=d.get("produit"), mois=entier(d.get("mois")), fleurs_kg=fleurs, eau_l=eau,
                ratio_l_par_kg=round(eau / fleurs, 3) if fleurs and eau else None,
                duree_h=nombre(d.get("duree_h")), changements=entier(d.get("changements")),
                qualite=d.get("qualite"), remarque=(d.get("remarque") or None)))
        e.ventes = []
        for i, v in enumerate(rep.get("ventes", []), start=1):
            ml, prix = volume_ml(v), nombre(v.get("prix_dt"))
            e.ventes.append(EnqueteVente(
                n=i, produit=v.get("produit"), volume_ml=ml, prix_dt=prix, prix_litre_dt=prix_litre(prix, ml),
                quantite=entier(v.get("quantite")), canal=v.get("canal"), souk_nom=v.get("souk_nom") or None,
                periode=v.get("periode"), mois=entier(v.get("mois")), tout_vendu=v.get("tout_vendu")))
    supprimes = 0
    if miroir:
        for e in db.scalars(select(EnqueteProductrice).where(EnqueteProductrice.kobo_id.not_in(vus or {-1}))).all():
            db.delete(e)
            supprimes += 1
    db.commit()
    return {"nouveaux": crees, "mis_a_jour": maj, "supprimes": supprimes}


def importer_acheteurs(db: Session, soumissions: list[dict], miroir: bool = True) -> dict:
    vus, crees, maj = set(), 0, 0
    for s in soumissions:
        kobo_id = s.get("_id")
        if kobo_id is None:
            continue
        vus.add(kobo_id)
        r, _ = aplatir(s)
        a = db.scalars(select(EnqueteAcheteur).where(EnqueteAcheteur.kobo_id == kobo_id)).first()
        if a is None:
            a = EnqueteAcheteur(kobo_id=kobo_id)
            db.add(a)
            crees += 1
        else:
            maj += 1
        ml, prix = volume_ml(r), nombre(r.get("prix_dt"))
        a.soumis_le = date_kobo(s.get("_submission_time"))
        a.date_entretien = r.get("date")
        a.enqueteur = (r.get("enqueteur") or "").strip()[:80] or None
        a.souk = r.get("souk")
        a.produit = r.get("produit")
        a.volume_ml, a.prix_dt, a.prix_litre_dt = ml, prix, prix_litre(prix, ml)
        a.payer_plus_dt = nombre(r.get("payer_plus"))
        a.reponses = r
    supprimes = 0
    if miroir:
        for a in db.scalars(select(EnqueteAcheteur).where(EnqueteAcheteur.kobo_id.not_in(vus or {-1}))).all():
            db.delete(a)
            supprimes += 1
    db.commit()
    return {"nouveaux": crees, "mis_a_jour": maj, "supprimes": supprimes}


# --------------------------------------------------------------------------- #
# API Kobo
# --------------------------------------------------------------------------- #
def telecharger(serveur: str, token: str, asset: str, transport: httpx.BaseTransport | None = None) -> list[dict]:
    """Toutes les réponses d'un formulaire (API v2, paginée)."""
    url = f"{serveur.rstrip('/')}/api/v2/assets/{asset}/data/?format=json&limit=1000"
    resultats: list[dict] = []
    with httpx.Client(headers={"Authorization": f"Token {token}"}, timeout=60, transport=transport) as client:
        while url:
            r = client.get(url)
            if r.status_code == 401:
                raise SystemExit("Kobo refuse la clé API (KOBO_TOKEN) : vérifiez-la dans Paramètres du compte → Sécurité.")
            if r.status_code == 404:
                raise SystemExit(f"Formulaire introuvable ({asset}) : vérifiez l'identifiant dans l'adresse du projet Kobo.")
            r.raise_for_status()
            page = r.json()
            resultats.extend(page.get("results", []))
            url = page.get("next")
    return resultats


def synchroniser(fichiers: dict[str, Path] | None = None) -> dict:
    Base.metadata.create_all(engine)
    serveur = os.getenv("KOBO_SERVER", "https://kf.kobotoolbox.org")
    token = os.getenv("KOBO_TOKEN", "")
    bilan = {}
    for formulaire, importer, var in (("productrices", importer_productrices, "KOBO_ASSET_PRODUCTRICE"),
                                      ("acheteurs", importer_acheteurs, "KOBO_ASSET_ACHETEUR")):
        if fichiers and fichiers.get(formulaire):
            donnees = json.loads(fichiers[formulaire].read_text(encoding="utf-8"))
            soumissions = donnees.get("results", donnees) if isinstance(donnees, dict) else donnees
        elif fichiers:
            continue
        else:
            asset = os.getenv(var, "")
            if not token or not asset:
                log.warning("%s : KOBO_TOKEN ou %s manquant, formulaire ignoré", formulaire, var)
                continue
            soumissions = telecharger(serveur, token, asset)
        with SessionLocal() as db:
            bilan[formulaire] = {"recues": len(soumissions), **importer(db, soumissions)}
            if formulaire == "productrices":
                bilan["calendrier"] = souks_enquete.mettre_a_jour_calendrier(db)
    return bilan


# --------------------------------------------------------------------------- #
# Export pour l'apprentissage
# --------------------------------------------------------------------------- #
def exporter_csv(dossier: Path) -> list[Path]:
    dossier.mkdir(parents=True, exist_ok=True)
    sorties = []
    with SessionLocal() as db:
        tables = {
            "distillations": [
                {"entretien": d.enquete.kobo_id, "village": d.enquete.village, "energie": d.enquete.energie,
                 "materiau": d.enquete.materiau, **{c: getattr(d, c) for c in
                 ("n", "produit", "mois", "fleurs_kg", "eau_l", "ratio_l_par_kg", "duree_h", "changements", "qualite")}}
                for d in db.scalars(select(EnqueteDistillation)).all()],
            "ventes": [
                {"entretien": v.enquete.kobo_id, "village": v.enquete.village, **{c: getattr(v, c) for c in
                 ("n", "produit", "volume_ml", "prix_dt", "prix_litre_dt", "quantite", "canal", "souk_nom",
                  "periode", "mois", "tout_vendu")}}
                for v in db.scalars(select(EnqueteVente)).all()],
            "acheteurs": [
                {c: getattr(a, c) for c in ("kobo_id", "date_entretien", "souk", "produit", "volume_ml", "prix_dt",
                                            "prix_litre_dt", "payer_plus_dt")}
                | {k: (" ".join(v) if isinstance(v, list) else v) for k, v in a.reponses.items()
                   if k in {"usage", "frequence", "periodes", "juge", "deja_trompe", "smartphone", "qr", "precommande", "age"}}
                for a in db.scalars(select(EnqueteAcheteur)).all()],
            "productrices": [
                {"kobo_id": e.kobo_id, "date_entretien": e.date_entretien, "village": e.village}
                | {k: (" ".join(v) if isinstance(v, list) else v) for k, v in e.reponses.items()
                   if k not in {"enqueteur", "date", "village", "village_autre", "citation", "notes", "consentement"}}
                for e in db.scalars(select(EnqueteProductrice)).all()],
        }
    for nom, lignes in tables.items():
        chemin = dossier / f"enquete_{nom}.csv"
        colonnes = list(dict.fromkeys(k for l in lignes for k in l)) or ["vide"]
        with chemin.open("w", newline="", encoding="utf-8-sig") as f:
            w = csv.DictWriter(f, fieldnames=colonnes)
            w.writeheader()
            w.writerows(lignes)
        sorties.append(chemin)
    return sorties


def charger_env() -> None:
    """Lit un fichier .env (dossier courant ou parent) sans écraser les variables déjà définies."""
    for chemin in (Path(".env"), Path("..") / ".env"):
        if chemin.is_file():
            for ligne in chemin.read_text(encoding="utf-8").splitlines():
                ligne = ligne.strip()
                if ligne and not ligne.startswith("#") and "=" in ligne:
                    k, v = ligne.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip())
            break


def main() -> None:
    charger_env()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--toutes-les", type=float, metavar="MINUTES", help="synchronise en boucle")
    ap.add_argument("--csv", type=Path, metavar="DOSSIER", help="exporte les tables d'enquête en CSV")
    ap.add_argument("--fichier-productrice", type=Path, help="JSON de l'API Kobo enregistré (au lieu du réseau)")
    ap.add_argument("--fichier-acheteur", type=Path, help="idem pour les acheteurs")
    a = ap.parse_args()

    if a.csv:
        Base.metadata.create_all(engine)
        for p in exporter_csv(a.csv):
            print(p)
        return
    fichiers = None
    if a.fichier_productrice or a.fichier_acheteur:
        fichiers = {"productrices": a.fichier_productrice, "acheteurs": a.fichier_acheteur}
    while True:
        for formulaire, b in synchroniser(fichiers).items():
            if formulaire == "calendrier":
                log.info("calendrier : %d souk(s) d'après l'enquête (%d nouveaux, %d retirés)",
                         b["souks"], b["nouveaux"], b["retires"])
                continue
            log.info("%s : %d reçues, %d nouvelles, %d mises à jour, %d supprimées",
                     formulaire, b["recues"], b["nouveaux"], b["mis_a_jour"], b["supprimes"])
        if not a.toutes_les:
            break
        time.sleep(a.toutes_les * 60)


if __name__ == "__main__":
    main()
