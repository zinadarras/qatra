"""Calendrier des souks déduit de l'enquête de terrain.

Chaque productrice interrogée indique les souks où elle vend et leur jour. Un couple
(souk, jour) cité par au moins SEUIL productrices différentes devient un souk du calendrier
« وين نبيع ». Les souks saisis à la main par l'équipe (source « manuel ») ne sont jamais
modifiés ici ; ceux venant de l'enquête sont recalculés à chaque synchronisation.
"""
from __future__ import annotations

import unicodedata
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Evenement
from ..models_enquete import EnqueteProductrice, EnqueteSouk

SEUIL = 2  # nombre minimal de productrices différentes pour afficher un souk
JOURS = {"lun": 0, "mar": 1, "mer": 2, "jeu": 3, "ven": 4, "sam": 5, "dim": 6}
SOUKS = {
    "nabeul": ("سوق نابل", "نابل"), "dar_chaabane": ("سوق دار شعبان", "دار شعبان الفهري"),
    "beni_khiar": ("سوق بني خيار", "بني خيار"), "korba": ("سوق قربة", "قربة"),
    "menzel_temime": ("سوق منزل تميم", "منزل تميم"), "hammamet": ("سوق الحمامات", "الحمامات"),
    "kelibia": ("سوق قليبية", "قليبية"), "grombalia": ("سوق قرمبالية", "قرمبالية"),
}
# Anciennes réponses (souks en texte libre) : noms courants → identifiants
ALIAS = {"nabeul": "nabeul", "نابل": "nabeul", "darchaabane": "dar_chaabane", "darchabane": "dar_chaabane",
         "دارشعبان": "dar_chaabane", "benikhiar": "beni_khiar", "بنيخيار": "beni_khiar", "korba": "korba",
         "قربة": "korba", "menzeltemime": "menzel_temime", "منزلتميم": "menzel_temime", "hammamet": "hammamet",
         "الحمامات": "hammamet", "kelibia": "kelibia", "قليبية": "kelibia", "grombalia": "grombalia", "قرمبالية": "grombalia"}


def cle_souk(nom: str) -> str:
    """Identifiant stable d'un souk : « Dar Chaâbane » et « dar chaabane » donnent le même."""
    brut = unicodedata.normalize("NFD", nom or "").encode("ascii", "ignore").decode() or (nom or "")
    compact = "".join(c for c in brut.lower() if c.isalnum()) or "".join((nom or "").split())
    compact = compact.removeprefix("souk").removeprefix("سوق")
    return ALIAS.get(compact, compact)


def souks_d_une_reponse(reponses: dict, lignes: list[dict]) -> list[tuple[str, int]]:
    """Couples (souk, jour) d'un entretien : bloc répété, ou ancien format s'il est sans ambiguïté."""
    couples = []
    for l in lignes:
        jour = JOURS.get(l.get("jour"))
        souk = l.get("souk_autre") if l.get("souk") == "autre" else l.get("souk")
        if jour is not None and souk:
            couples.append((cle_souk(souk) if l.get("souk") == "autre" else souk, jour))
    if not couples:  # ancien questionnaire : un seul souk et un seul jour → pas d'ambiguïté
        noms = [n for n in str(reponses.get("souks") or "").replace("،", ",").split(",") if n.strip()]
        jours = reponses.get("jours_souk") or []
        if len(noms) == 1 and len(jours) == 1 and jours[0] in JOURS:
            couples.append((cle_souk(noms[0]), JOURS[jours[0]]))
    return list(dict.fromkeys(couples))


def mettre_a_jour_calendrier(db: Session, seuil: int = SEUIL) -> dict:
    cites: dict[tuple[str, int], set[int]] = defaultdict(set)
    noms_libres: dict[str, str] = {}
    for s in db.scalars(select(EnqueteSouk)).all():
        cites[(s.souk, s.jour)].add(s.enquete_id)
    for e in db.scalars(select(EnqueteProductrice)).all():  # noms tels que saisis, pour l'affichage
        for l in (e.reponses or {}).get("_souks_libres", []):
            propre = l.strip()
            for pre in ("souk ", "Souk ", "SOUK ", "سوق "):
                propre = propre.removeprefix(pre)
            noms_libres.setdefault(cle_souk(l), propre.strip())

    existants = {(e.cle or "", e.jour_semaine): e for e in db.scalars(
        select(Evenement).where(Evenement.source == "enquete")).all()}
    gardes, crees, maj = set(), 0, 0
    for (souk, jour), qui in cites.items():
        if len(qui) < seuil:
            continue
        cle = (f"enquete:{souk}", jour)
        gardes.add(cle)
        nom, lieu = SOUKS.get(souk, (f"سوق {noms_libres.get(souk, souk)}", noms_libres.get(souk, souk)))
        e = existants.get(cle)
        if e is None:
            e = Evenement(type="souk", source="enquete", cle=cle[0], jour_semaine=jour)
            db.add(e)
            crees += 1
        else:
            maj += 1
        e.nom, e.lieu, e.nb_sources = nom, lieu, len(qui)
        e.a_confirmer = len(qui) < seuil + 1  # confirmé à partir de 3 productrices
    supprimes = 0
    for cle, e in existants.items():
        if cle not in gardes:
            db.delete(e)
            supprimes += 1
    db.commit()
    return {"souks": len(gardes), "nouveaux": crees, "mis_a_jour": maj, "retires": supprimes}
