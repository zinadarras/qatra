"""Codes et images QR des bouteilles."""
import io
import secrets

import qrcode

from .. import config

# Alphabet sans caractères ambigus (0/O, 1/I/L) : lisible si le QR est abîmé
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


def nouveau_code() -> str:
    return "QT-" + "".join(secrets.choice(ALPHABET) for _ in range(6))


def url_publique(code: str) -> str:
    return f"{config.PUBLIC_BASE_URL.rstrip('/')}/b/{code}"


def image_png(code: str, box_size: int = 8) -> bytes:
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=box_size, border=2)
    qr.add_data(url_publique(code))
    qr.make(fit=True)
    buf = io.BytesIO()
    qr.make_image().save(buf, format="PNG")
    return buf.getvalue()
