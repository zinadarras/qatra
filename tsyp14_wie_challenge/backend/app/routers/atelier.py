"""Atelier personnel de la productrice.

Toutes les routes sont cloisonnées : la productrice (identifiée par sa carte QR)
ne voit et ne modifie que ses propres distillations, bouteilles, ventes et précommandes.
"""
from collections import defaultdict
from dataclasses import asdict
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from .. import config
from ..db import get_db
from ..models import (Boitier, Bouteille, Commande, Distillation, Precommande, PrixReference, Productrice,
                      SessionSouk, SortieSouk, Vente)
from ..schemas import (BouteilleOut, BouteillesIn, ClotureIn, DecisionIn, DistillationDetail,
                       DistillationOut, EntrerCodeIn, EntrerIn, EntrerOut, OuvrirSoukIn, PrecommandeOut,
                       PrixObserveIn, SortieIn, StatutPrecommandeIn)
from ..services import cartes, mqtt_worker, sol, synchro
from ..services import recommendation as reco
from ..services.journal import tracer

router = APIRouter(prefix="/atelier", tags=["atelier"])
Moi = Depends(cartes.productrice_courante)


@router.post("/entrer", response_model=EntrerOut)
def entrer(body: EntrerIn, db: Session = Depends(get_db)):
    """Échange le jeton de la carte QR contre un jeton de session gardé par le téléphone."""
    p, jeton = cartes.ouvrir_session(db, body.jeton_carte)
    tracer(db, p, "entrer_atelier")
    db.commit()
    return EntrerOut(jeton=jeton, nom=p.nom)


@router.post("/sortir")
def sortir(p: Productrice = Moi, authorization: str = Header(default=""), db: Session = Depends(get_db)):
    """Ferme la session de ce téléphone (les autres appareils et la carte restent valables)."""
    cartes.fermer_session(db, authorization.removeprefix("Bearer ").strip())
    tracer(db, p, "sortir_atelier")
    db.commit()
    return {"ok": True}


@router.post("/entrer-code", response_model=EntrerOut)
def entrer_code(body: EntrerCodeIn, request: Request, db: Session = Depends(get_db)):
    """Deuxième façon d'entrer : le code de 8 chiffres imprimé sur la carte."""
    appareil = request.client.host if request.client else "inconnu"
    p, jeton = cartes.ouvrir_session_code(db, body.code, appareil)
    tracer(db, p, "entrer_atelier", "code")
    db.commit()
    return EntrerOut(jeton=jeton, nom=p.nom)


# --------------------------------------------------------------------------- #
# Accueil
# --------------------------------------------------------------------------- #
def _stock(db: Session, p: Productrice) -> list[dict]:
    rows = db.execute(
        select(Distillation.produit, Bouteille.volume_ml, Bouteille.statut, Distillation.accord, func.count())
        .join(Distillation, Bouteille.distillation_id == Distillation.id)
        .where(Distillation.productrice_id == p.id, Bouteille.statut != "vendue")
        .group_by(Distillation.produit, Bouteille.volume_ml, Bouteille.statut, Distillation.accord)
    ).all()
    stock: dict[tuple, dict] = {}
    for produit, vol, statut, accord, n in rows:
        s = stock.setdefault((produit, vol), {"produit": produit, "volume_ml": vol,
                                              "a_vendre": 0, "gardees": 0, "au_souk": 0, "reservees": 0})
        if statut == "au_souk":
            s["au_souk"] += n
        elif statut == "reservee":
            s["reservees"] += n
        elif accord == "accepte":
            s["a_vendre"] += n
        else:
            s["gardees"] += n
    return sorted(stock.values(), key=lambda s: (list(config.PRODUITS).index(s["produit"]), s["volume_ml"]))


def _gains(db: Session, p: Productrice) -> dict:
    rows = db.execute(
        select(Vente.prix_dt, Vente.le, Distillation.produit)
        .join(Bouteille, Vente.bouteille_id == Bouteille.id)
        .join(Distillation, Bouteille.distillation_id == Distillation.id)
        .where(Distillation.productrice_id == p.id)
    ).all()
    maintenant = datetime.now(timezone.utc)
    mois, total = 0.0, 0.0
    par_produit: dict[str, dict] = defaultdict(lambda: {"bouteilles": 0, "dt": 0.0})
    for prix, le, produit in rows:
        le = le if le.tzinfo else le.replace(tzinfo=timezone.utc)
        total += prix
        if (le.year, le.month) == (maintenant.year, maintenant.month):
            mois += prix
        par_produit[produit]["bouteilles"] += 1
        par_produit[produit]["dt"] += prix
    return {"mois_dt": round(mois, 1), "total_dt": round(total, 1), "bouteilles": len(rows),
            "par_produit": {k: {**v, "dt": round(v["dt"], 1)} for k, v in par_produit.items()}}


@router.get("/moi")
def moi(p: Productrice = Moi, db: Session = Depends(get_db)):
    boitier = db.scalars(select(Boitier).where(Boitier.productrice_id == p.id)).first()
    en_cours = db.scalars(select(Distillation).where(
        Distillation.productrice_id == p.id, Distillation.statut == "en_cours")).first()
    a_decider = db.scalar(select(func.count()).select_from(Distillation).where(
        Distillation.productrice_id == p.id, Distillation.statut == "terminee",
        Distillation.accord == "en_attente")) or 0
    nouvelles = db.scalar(select(func.count()).select_from(Precommande).where(
        Precommande.productrice_id == p.id, Precommande.statut == "nouvelle")) or 0
    souk = db.scalars(select(SessionSouk).where(
        SessionSouk.productrice_id == p.id, SessionSouk.cloturee.is_(False))).first()
    commandes_nouvelles = db.scalar(select(func.count()).select_from(Commande).where(
        Commande.productrice_id == p.id, Commande.statut == "nouvelle")) or 0
    return {
        "nom": p.nom, "village": p.village, "cooperative": p.cooperative.nom,
        "boitier": boitier and {"id": boitier.id, "en_ligne": boitier.en_ligne,
                                "tare_kg": boitier.tare_contenant_kg, "tare_le": boitier.tare_mise_a_jour},
        "en_cours": en_cours and {"id": en_cours.id, "produit": en_cours.produit, "debut": en_cours.debut},
        "a_decider": a_decider,
        "precommandes_nouvelles": nouvelles,
        "commandes_nouvelles": commandes_nouvelles,
        "souk_ouvert": souk and {"id": souk.id, "souk": souk.souk},
        "stock": _stock(db, p),
        "gains": _gains(db, p),
        "conseil": reco.conseil_vendre_stocker(produit=_produit_principal(db, p)),
        "verger": sol.resume(db, p),
    }


@router.get("/sol")
def mon_sol(p: Productrice = Moi, db: Session = Depends(get_db)):
    """أرضي : qualité du sol (analyse de labo) et humidité du verger (capteur)."""
    return sol.vue(db, p)


# --------------------------------------------------------------------------- #
# Distillations
# --------------------------------------------------------------------------- #
def _ma_distillation(db: Session, p: Productrice, distillation_id: int) -> Distillation:
    d = db.get(Distillation, distillation_id)
    if d is None or d.productrice_id != p.id:  # jamais les données d'une autre productrice
        raise HTTPException(404, "distillation inconnue")
    return d


def _out(d: Distillation, detail: bool = False) -> dict:
    schema = DistillationDetail if detail else DistillationOut
    data = schema.model_validate(d).model_dump()
    data["qualite"] = reco.niveau_qualite(d.produit, d.ratio)
    data["nb_bouteilles"] = len(d.bouteilles)
    data["volume_etiquete_ml"] = sum(b.volume_ml for b in d.bouteilles)
    return data


@router.get("/distillations", response_model=list[DistillationOut])
def mes_distillations(p: Productrice = Moi, db: Session = Depends(get_db)):
    ds = db.scalars(select(Distillation).options(selectinload(Distillation.bouteilles))
                    .where(Distillation.productrice_id == p.id)
                    .order_by(Distillation.debut.desc()).limit(100)).all()
    return [_out(d) for d in ds]


@router.get("/distillations/{distillation_id}", response_model=DistillationDetail)
def ma_distillation(distillation_id: int, p: Productrice = Moi, db: Session = Depends(get_db)):
    return _out(_ma_distillation(db, p, distillation_id), detail=True)


@router.post("/distillations/{distillation_id}/decision", response_model=DistillationOut)
def decider(distillation_id: int, body: DecisionIn, p: Productrice = Moi, db: Session = Depends(get_db)):
    """« نبيع » ou « نخلّي » : seule la productrice décide de vendre son eau."""
    d = _ma_distillation(db, p, distillation_id)
    if d.statut != "terminee":
        raise HTTPException(409, "la distillation n'est pas terminée")
    if any(b.statut != "en_stock" for b in d.bouteilles) and body.decision == "garder":
        raise HTTPException(409, "des bouteilles sont déjà au souk ou vendues")
    d.accord = "accepte" if body.decision == "vendre" else "refuse"
    d.accord_canal = "atelier"
    d.accord_le = datetime.now(timezone.utc)
    tracer(db, p, "decision", str(d.id), body.decision)
    db.commit()
    return _out(d)


@router.post("/distillations/{distillation_id}/bouteilles", response_model=list[BouteilleOut], status_code=201)
def etiqueter(distillation_id: int, body: BouteillesIn, p: Productrice = Moi, db: Session = Depends(get_db)):
    from ..services import qr
    d = _ma_distillation(db, p, distillation_id)
    if d.statut != "terminee" or d.poids_eau_kg is None:
        raise HTTPException(409, "eau florale non encore pesée")
    disponible_ml = d.poids_eau_kg * 1000 * 1.02 - sum(b.volume_ml for b in d.bouteilles)
    if body.nombre * body.volume_ml > disponible_ml:
        raise HTTPException(409, f"volume insuffisant : {int(max(disponible_ml, 0))} ml disponibles")
    existants = set(db.scalars(select(Bouteille.code)).all())
    crees = []
    for _ in range(body.nombre):
        code = qr.nouveau_code()
        while code in existants:
            code = qr.nouveau_code()
        existants.add(code)
        b = Bouteille(code=code, distillation_id=d.id, volume_ml=body.volume_ml)
        db.add(b)
        crees.append(b)
    tracer(db, p, "etiqueter", str(d.id), f"{body.nombre} × {body.volume_ml} ml")
    db.commit()
    return crees


@router.get("/distillations/{distillation_id}/bouteilles", response_model=list[BouteilleOut])
def bouteilles(distillation_id: int, p: Productrice = Moi, db: Session = Depends(get_db)):
    return sorted(_ma_distillation(db, p, distillation_id).bouteilles, key=lambda b: b.cree_le)


# --------------------------------------------------------------------------- #
# Prix et conseils
# --------------------------------------------------------------------------- #
@router.get("/prix")
def prix(volume_ml: int = 500, p: Productrice = Moi, db: Session = Depends(get_db)):
    return {k: asdict(reco.recommander_prix(db, k, volume_ml)) for k in config.PRODUITS}


@router.post("/prix-observe", status_code=201)
def prix_observe(body: PrixObserveIn, p: Productrice = Moi, db: Session = Depends(get_db)):
    """Elle signale le prix vu au souk : il améliore les prix conseillés de toutes."""
    db.add(PrixReference(productrice_id=p.id, **body.model_dump()))
    tracer(db, p, "prix_observe", body.produit, f"{body.souk} : {body.prix_litre_dt} DT/L")
    db.commit()
    return {"ok": True}


# --------------------------------------------------------------------------- #
# Souk : la productrice compte ses bouteilles au départ et au retour
# --------------------------------------------------------------------------- #
def _ma_session(db: Session, p: Productrice, session_id: int) -> SessionSouk:
    s = db.get(SessionSouk, session_id)
    if s is None or s.productrice_id != p.id:
        raise HTTPException(404, "journée inconnue")
    if s.cloturee:
        raise HTTPException(409, "journée déjà terminée")
    return s


@router.get("/souk")
def mes_journees(p: Productrice = Moi, db: Session = Depends(get_db)):
    sessions = db.scalars(select(SessionSouk).where(SessionSouk.productrice_id == p.id)
                          .order_by(SessionSouk.jour.desc()).limit(30)).all()
    ouverte = next((s for s in sessions if not s.cloturee), None)
    emportees = []
    if ouverte:
        rows = db.execute(
            select(Distillation.produit, Bouteille.volume_ml, func.count())
            .select_from(SortieSouk)
            .join(Bouteille, SortieSouk.bouteille_id == Bouteille.id)
            .join(Distillation, Bouteille.distillation_id == Distillation.id)
            .where(SortieSouk.session_id == ouverte.id)
            .group_by(Distillation.produit, Bouteille.volume_ml)).all()
        emportees = [{"produit": a, "volume_ml": v, "nombre": n} for a, v, n in rows]
    return {
        "ouverte": ouverte and {"id": ouverte.id, "souk": ouverte.souk, "jour": ouverte.jour,
                                "emportees": emportees},
        "historique": [{"id": s.id, "souk": s.souk, "jour": s.jour, "total_dt": s.total_dt}
                       for s in sessions if s.cloturee],
    }


@router.post("/souk/ouvrir", status_code=201)
def ouvrir(body: OuvrirSoukIn, p: Productrice = Moi, db: Session = Depends(get_db)):
    if db.scalars(select(SessionSouk).where(SessionSouk.productrice_id == p.id,
                                            SessionSouk.cloturee.is_(False))).first():
        raise HTTPException(409, "une journée de souk est déjà en cours")
    s = SessionSouk(productrice_id=p.id, souk=body.souk)
    db.add(s)
    db.flush()
    tracer(db, p, "ouvrir_souk", str(s.id), body.souk)
    db.commit()
    return {"id": s.id}


@router.post("/souk/{session_id}/sortie")
def sortie(session_id: int, body: SortieIn, p: Productrice = Moi, db: Session = Depends(get_db)):
    """Elle indique combien de bouteilles elle emporte ; les plus anciennes partent d'abord."""
    s = _ma_session(db, p, session_id)
    resultat = []
    for l in body.lignes:
        if l.nombre == 0:
            continue
        dispo = db.scalars(
            select(Bouteille).join(Distillation)
            .where(Distillation.productrice_id == p.id, Distillation.produit == l.produit,
                   Distillation.accord == "accepte", Bouteille.volume_ml == l.volume_ml,
                   Bouteille.statut == "en_stock")
            .order_by(Bouteille.cree_le).limit(l.nombre)).all()
        for b in dispo:
            b.statut = "au_souk"
            db.add(SortieSouk(session_id=s.id, bouteille_id=b.id))
        resultat.append({"produit": l.produit, "volume_ml": l.volume_ml,
                         "demandees": l.nombre, "emportees": len(dispo)})
    tracer(db, p, "sortie_souk", str(s.id), "; ".join(
        f"{r['produit']} {r['volume_ml']} ml × {r['emportees']}" for r in resultat))
    db.commit()
    return {"lignes": resultat}


@router.post("/souk/{session_id}/cloture")
def cloture(session_id: int, body: ClotureIn, p: Productrice = Moi, db: Session = Depends(get_db)):
    """Fin de journée : ventes = emportées − revenues, au prix qu'elle a pratiqué."""
    s = _ma_session(db, p, session_id)
    sorties = db.scalars(select(SortieSouk).where(SortieSouk.session_id == s.id)
                         .order_by(SortieSouk.id)).all()
    groupes: dict[tuple, list[SortieSouk]] = defaultdict(list)
    for so in sorties:
        groupes[(so.bouteille.distillation.produit, so.bouteille.volume_ml)].append(so)
    lignes = {(l.produit, l.volume_ml): l for l in body.lignes}
    vendues, total = 0, 0.0
    for cle, groupe in groupes.items():
        l = lignes.get(cle)
        if l is None:
            raise HTTPException(422, f"il manque le prix et les retours pour {cle[0]} {cle[1]} ml")
        retours = min(l.retours, len(groupe))
        for so in groupe[len(groupe) - retours:]:  # les dernières sorties reviennent en stock
            so.retour = True
            so.bouteille.statut = "en_stock"
        for so in groupe[:len(groupe) - retours]:
            so.bouteille.statut = "vendue"
            db.add(Vente(bouteille_id=so.bouteille_id, session_id=s.id, canal="souk", prix_dt=l.prix_dt))
            vendues += 1
            total += l.prix_dt
    s.cloturee = True
    s.total_dt = round(total, 1)
    tracer(db, p, "cloture_souk", str(s.id), f"{vendues} vendue(s), {total:.1f} DT")
    db.commit()
    return {"vendues": vendues, "retours": len(sorties) - vendues, "total_dt": round(total, 1)}


# --------------------------------------------------------------------------- #
# Précommandes reçues via la page « اطلب مرة أخرى » de ses bouteilles
# --------------------------------------------------------------------------- #
@router.get("/precommandes", response_model=list[PrecommandeOut])
def mes_precommandes(p: Productrice = Moi, db: Session = Depends(get_db)):
    return db.scalars(select(Precommande).where(Precommande.productrice_id == p.id)
                      .order_by(Precommande.cree_le.desc())).all()


@router.post("/precommandes/{precommande_id}/statut", response_model=PrecommandeOut)
def statut_precommande(precommande_id: int, body: StatutPrecommandeIn, p: Productrice = Moi,
                       db: Session = Depends(get_db)):
    pc = db.get(Precommande, precommande_id)
    if pc is None or pc.productrice_id != p.id:
        raise HTTPException(404, "précommande inconnue")
    pc.statut = body.statut
    tracer(db, p, "precommande", str(pc.id), body.statut)
    db.commit()
    return pc


# --------------------------------------------------------------------------- #
# Boîtier : pesée du contenant vide à distance
# --------------------------------------------------------------------------- #
@router.post("/boitier/tare", status_code=202)
def demander_tare(p: Productrice = Moi, db: Session = Depends(get_db)):
    """Elle pose le contenant vide sur la balance, puis touche « وزني البيدون » dans l'atelier."""
    b = db.scalars(select(Boitier).where(Boitier.productrice_id == p.id)).first()
    if b is None:
        raise HTTPException(404, "aucun boîtier associé")
    envoye = mqtt_worker.publier_commande(b.id, action="tare")
    tracer(db, p, "demande_tare", b.id)
    db.commit()
    return {"envoye": envoye}


# --- Bluetooth : le téléphone relaie le journal du boîtier -----------------------------------
def _mon_boitier(db: Session, p: Productrice, boitier_id: str) -> Boitier:
    b = db.get(Boitier, boitier_id)
    if b is None or b.productrice_id != p.id:
        raise HTTPException(404, "boîtier inconnu")
    return b


@router.get("/boitier/{boitier_id}/dernier-seq")
def boitier_dernier_seq(boitier_id: str, p: Productrice = Moi, db: Session = Depends(get_db)):
    """Numéro du dernier message reçu : le téléphone demande au boîtier la suite (CMD sync_from)."""
    _mon_boitier(db, p, boitier_id)
    return {"seq": synchro.dernier_seq(db, boitier_id)}


@router.post("/boitier/{boitier_id}/lot")
def boitier_lot(boitier_id: str, body: dict, p: Productrice = Moi, db: Session = Depends(get_db)):
    """Messages du journal lus en Bluetooth. Renvoie les consignes à écrire dans le boîtier."""
    _mon_boitier(db, p, boitier_id)
    r = synchro.traiter_lot(db, boitier_id, body, canal="ble")
    if r["traites"]:
        tracer(db, p, "synchro_bluetooth", boitier_id, f"{r['traites']} message(s)")
        db.commit()
    return r


def _produit_principal(db: Session, p: Productrice) -> str | None:
    """Produit le plus distillé par la productrice (pour le conseil vendre / garder)."""
    return db.scalar(select(Distillation.produit).where(Distillation.productrice_id == p.id)
                     .group_by(Distillation.produit).order_by(func.count().desc()).limit(1))
