"""Accès à l'atelier par carte QR personnelle, ou par le code de 8 chiffres imprimé dessus.

- La carte imprimée contient l'URL  <PUBLIC_BASE_URL>/carte/<jeton_carte>.
- Si le scan ne marche pas (pas de caméra, ordinateur), elle tape le code de la carte
  sur un grand pavé de chiffres à l'écran. Après 5 erreurs, l'entrée par code est bloquée
  10 minutes pour cet appareil (on ne peut pas essayer tous les codes).
- En la scannant, le téléphone échange ce jeton contre un jeton de session,
  gardé ensuite par le téléphone : la productrice n'a plus rien à faire.
- Seules les empreintes SHA-256 des jetons sont stockées en base.
- Carte perdue : on en imprime une nouvelle (nouveau QR et nouveau code), l'ancienne et ses sessions sont révoquées.

Comme une clé de maison, la carte donne accès à qui la possède : à garder
à l'abri, et à refaire si elle est photographiée ou perdue.
"""
import hashlib
from datetime import datetime, timedelta, timezone
import secrets
import time
from collections import defaultdict, deque

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..models import CodeAcces, Productrice, SessionAtelier


def empreinte(jeton: str) -> str:
    return hashlib.sha256(jeton.encode()).hexdigest()


LONGUEUR_CODE = 8
ESSAIS_MAX = 5
BLOCAGE_S = 600
_echecs: dict[str, deque] = defaultdict(deque)  # appareil (IP) → heures des derniers codes faux


def nouvelle_carte(db: Session, p: Productrice) -> str:
    """Crée (ou remplace) la carte d'une productrice et renvoie l'URL à imprimer."""
    jeton = secrets.token_urlsafe(24)
    p.carte_hash = empreinte(jeton)
    db.execute(update(SessionAtelier).where(SessionAtelier.productrice_id == p.id).values(revoquee=True))
    db.commit()
    return url_carte(jeton)


def definir_code(db: Session, p: Productrice, code: str) -> None:
    ca = db.get(CodeAcces, p.id) or CodeAcces(productrice_id=p.id)
    ca.code_hash = empreinte(code)
    db.add(ca)
    db.commit()


def nouveau_code(db: Session, p: Productrice) -> str:
    """Code de 8 chiffres imprimé sur la carte (remplace l'ancien). Unique entre productrices."""
    while True:
        code = "".join(secrets.choice("0123456789") for _ in range(LONGUEUR_CODE))
        autre = db.scalars(select(CodeAcces).where(CodeAcces.code_hash == empreinte(code))).first()
        if autre is None or autre.productrice_id == p.id:
            definir_code(db, p, code)
            return code


def _bloque(appareil: str) -> bool:
    q = _echecs[appareil]
    while q and time.monotonic() - q[0] > BLOCAGE_S:
        q.popleft()
    return len(q) >= ESSAIS_MAX


def ouvrir_session_code(db: Session, code: str, appareil: str) -> tuple[Productrice, str]:
    if _bloque(appareil):
        raise HTTPException(429, "trop d'essais : réessayez dans 10 minutes")
    code = "".join(c for c in code if c.isdigit())
    ca = db.scalars(select(CodeAcces).where(CodeAcces.code_hash == empreinte(code))).first() \
        if len(code) == LONGUEUR_CODE else None
    if ca is None:
        _echecs[appareil].append(time.monotonic())
        raise HTTPException(401, "code faux")
    _echecs.pop(appareil, None)
    return _session(db, db.get(Productrice, ca.productrice_id))


def url_carte(jeton: str) -> str:
    return f"{config.PUBLIC_BASE_URL.rstrip('/')}/carte/{jeton}"


def ouvrir_session(db: Session, jeton_carte: str) -> tuple[Productrice, str]:
    p = db.scalars(select(Productrice).where(Productrice.carte_hash == empreinte(jeton_carte))).first()
    if p is None:
        raise HTTPException(401, "carte inconnue ou remplacée")
    return _session(db, p)


def _session(db: Session, p: Productrice) -> tuple[Productrice, str]:
    jeton = secrets.token_urlsafe(32)
    db.add(SessionAtelier(productrice_id=p.id, jeton_hash=empreinte(jeton)))
    db.commit()
    return p, jeton


def fermer_session(db: Session, jeton: str) -> None:
    db.execute(update(SessionAtelier).where(SessionAtelier.jeton_hash == empreinte(jeton)).values(revoquee=True))
    db.commit()


def productrice_courante(authorization: str = Header(default=""), db: Session = Depends(get_db)) -> Productrice:
    """Dépendance FastAPI : la productrice propriétaire de l'atelier."""
    jeton = authorization.removeprefix("Bearer ").strip()
    if not jeton:
        raise HTTPException(401, "scannez votre carte")
    s = db.scalars(select(SessionAtelier).where(
        SessionAtelier.jeton_hash == empreinte(jeton), SessionAtelier.revoquee.is_(False))).first()
    if s is None:
        raise HTTPException(401, "session expirée : scannez votre carte")
    cree = s.cree_le if s.cree_le.tzinfo else s.cree_le.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) - cree > timedelta(days=config.SESSION_JOURS):
        s.revoquee = True
        db.commit()
        raise HTTPException(401, "session expirée : scannez votre carte")
    return db.get(Productrice, s.productrice_id)
