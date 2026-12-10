"""Traçabilité des actions faites depuis les ateliers."""
from sqlalchemy.orm import Session

from ..models import JournalAction, Productrice


def tracer(db: Session, qui: Productrice | str, action: str, cible: str | None = None,
           details: str | None = None) -> None:
    acteur = f"productrice:{qui.id}" if isinstance(qui, Productrice) else qui
    db.add(JournalAction(acteur=acteur, action=action, cible=cible, details=details))
