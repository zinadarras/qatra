"""Voix tunisienne synthétique (Azure Speech, voix « arabe – Tunisie »).

Chaque phrase n'est demandée à Azure qu'une seule fois : le MP3 est gardé dans VOIX_CACHE
(nom = empreinte de la voix, de la vitesse et du texte). La clé Azure reste sur le serveur.

Ligne de commande :
    python -m app.voix --essai "جاتك طلبية جديدة"      # écrit essai.mp3 pour écouter la voix
    python -m app.voix --boitier ../firmware/sd       # fichiers mp3/0001.mp3 ... pour la carte SD du DFPlayer
"""
from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path
from xml.sax.saxutils import escape

import httpx

from . import config

FORMAT = "audio-24khz-48kbitrate-mono-mp3"
LONGUEUR_MAX = 400  # caractères : une phrase d'écran, pas un texte libre


class VoixIndisponible(Exception):
    """Pas de clé Azure, ou Azure injoignable : l'appli garde la voix du téléphone."""


def configuree() -> bool:
    return bool(config.AZURE_SPEECH_KEY)


def _fichier(texte: str) -> Path:
    h = hashlib.sha256(f"{config.VOIX_NOM}|{config.VOIX_VITESSE}|{texte}".encode()).hexdigest()[:32]
    return Path(config.VOIX_CACHE) / f"{h}.mp3"


def en_cache(texte: str) -> bytes | None:
    f = _fichier(texte.strip())
    return f.read_bytes() if f.exists() else None


def ssml(texte: str) -> str:
    return (
        "<speak version='1.0' xml:lang='ar-TN'>"
        f"<voice name='{config.VOIX_NOM}'><prosody rate='{config.VOIX_VITESSE}'>{escape(texte)}</prosody></voice>"
        "</speak>"
    )


def synthetiser(texte: str, transport: httpx.BaseTransport | None = None) -> bytes:
    """MP3 de la phrase, depuis le cache ou depuis Azure."""
    texte = " ".join(texte.split())
    if not texte or len(texte) > LONGUEUR_MAX:
        raise ValueError("texte vide ou trop long")
    deja = en_cache(texte)
    if deja:
        return deja
    if not configuree():
        raise VoixIndisponible("AZURE_SPEECH_KEY absente")
    url = f"https://{config.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1"
    try:
        with httpx.Client(transport=transport, timeout=15) as c:
            r = c.post(url, content=ssml(texte).encode("utf-8"), headers={
                "Ocp-Apim-Subscription-Key": config.AZURE_SPEECH_KEY,
                "Content-Type": "application/ssml+xml",
                "X-Microsoft-OutputFormat": FORMAT,
                "User-Agent": "zhar",
            })
    except httpx.HTTPError as e:
        raise VoixIndisponible(f"Azure injoignable : {e}") from e
    if r.status_code in (401, 403):
        raise VoixIndisponible("clé Azure refusée : vérifier AZURE_SPEECH_KEY et AZURE_SPEECH_REGION")
    if r.status_code != 200 or not r.content:
        raise VoixIndisponible(f"Azure a répondu {r.status_code}")
    f = _fichier(texte)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(r.content)
    return r.content


def fichiers_boitier(dossier: str | Path) -> list[Path]:
    """Messages du boîtier au format du DFPlayer Mini : <dossier>/mp3/0001.mp3, 0002.mp3, ..."""
    from .audio import TEXTES
    sortie = Path(dossier) / "mp3"
    sortie.mkdir(parents=True, exist_ok=True)
    faits = []
    for n, texte in sorted(TEXTES.items()):
        f = sortie / f"{n:04d}.mp3"
        f.write_bytes(synthetiser(texte))
        faits.append(f)
    return faits


def main() -> None:
    from .kobo_sync import charger_env
    charger_env()
    # relire la configuration après le chargement de .env
    config.AZURE_SPEECH_KEY = os.getenv("AZURE_SPEECH_KEY", config.AZURE_SPEECH_KEY)
    config.AZURE_SPEECH_REGION = os.getenv("AZURE_SPEECH_REGION", config.AZURE_SPEECH_REGION)
    config.VOIX_NOM = os.getenv("VOIX_NOM", config.VOIX_NOM)

    p = argparse.ArgumentParser(description="Voix tunisienne synthétique (Azure)")
    p.add_argument("--essai", metavar="TEXTE", help="écrit essai.mp3 avec ce texte")
    p.add_argument("--boitier", metavar="DOSSIER", help="crée DOSSIER/mp3/0001.mp3 ... pour la carte SD")
    a = p.parse_args()
    try:
        if a.essai:
            Path("essai.mp3").write_bytes(synthetiser(a.essai))
            print(f"essai.mp3 écrit (voix {config.VOIX_NOM})")
        elif a.boitier:
            for f in fichiers_boitier(a.boitier):
                print(f)
        else:
            p.print_help()
    except VoixIndisponible as e:
        raise SystemExit(f"Voix indisponible : {e}")


if __name__ == "__main__":
    main()
