"""Voix de l'atelier : MP3 d'une phrase dans la voix tunisienne synthétique.

Une phrase déjà générée est servie à tout le monde (cache). Une phrase nouvelle n'est demandée
à Azure que pour une productrice connectée (ou une phrase de l'écran d'entrée) : le quota Azure
ne peut pas être consommé par n'importe qui.
"""
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from sqlalchemy.orm import Session

from .. import voix
from ..db import get_db
from ..services import cartes

router = APIRouter(tags=["voix"])

# Phrases de l'écran d'entrée (avant le scan de la carte, donc sans session)
PHRASES_PUBLIQUES = {
    "باش تدخلي لورشتك، امسحي الكارطة متاعك بكاميرا التليفون.",
    "الكارطة هذي ما عادش تخدم. اطلبي كارطة جديدة من التعاونية.",
    "اكتبي الأرقام اللي مكتوبة على الكارطة متاعك.",
    "الرمز غالط. شوفي الكارطة وعاودي.",
    "غلطتي برشا مرات. استنّي عشرة دقايق وعاودي.",
    "ما فماش كونكسيون. عاودي بعد شوية.",
}
ENTETES = {"Cache-Control": "public, max-age=604800"}


@router.get("/voix/etat")
def etat():
    return {"disponible": voix.configuree()}


@router.get("/voix", responses={200: {"content": {"audio/mpeg": {}}}})
def phrase(t: str = Query(..., max_length=voix.LONGUEUR_MAX), authorization: str = Header(default=""),
           db: Session = Depends(get_db)):
    texte = " ".join(t.split())
    mp3 = voix.en_cache(texte)
    if mp3 is None:
        if texte not in PHRASES_PUBLIQUES:
            cartes.productrice_courante(authorization, db)  # 401 sans carte
        try:
            mp3 = voix.synthetiser(texte)
        except ValueError as e:
            raise HTTPException(422, str(e))
        except voix.VoixIndisponible as e:
            raise HTTPException(503, str(e))
    return Response(mp3, media_type="audio/mpeg", headers=ENTETES)
