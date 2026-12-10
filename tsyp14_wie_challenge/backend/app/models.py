"""Modèle de données Qatra.

Principes :
- chaque productrice a son atelier personnel et ne voit que ses propres données ;
- elle entre dans son atelier en scannant sa carte QR, ou en tapant le code de 8 chiffres imprimé dessus ;
- c'est elle qui décide de vendre ou de garder chaque تقطيرة (Distillation.accord) ;
- chacune de ses actions est tracée (JournalAction).
"""
from datetime import datetime, timezone

from sqlalchemy import BigInteger, Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class Cooperative(Base):
    __tablename__ = "cooperatives"
    id: Mapped[int] = mapped_column(primary_key=True)
    nom: Mapped[str] = mapped_column(String(120))
    ville: Mapped[str] = mapped_column(String(80))
    telephone: Mapped[str | None] = mapped_column(String(30))
    whatsapp: Mapped[str | None] = mapped_column(String(30))

    productrices: Mapped[list["Productrice"]] = relationship(back_populates="cooperative")


class Productrice(Base):
    __tablename__ = "productrices"
    id: Mapped[int] = mapped_column(primary_key=True)
    cooperative_id: Mapped[int] = mapped_column(ForeignKey("cooperatives.id"))
    nom: Mapped[str] = mapped_column(String(120))  # jamais exposé publiquement
    village: Mapped[str | None] = mapped_column(String(80))
    telephone: Mapped[str | None] = mapped_column(String(30))  # pour l'appel vocal d'accord
    gere_arbres: Mapped[bool] = mapped_column(Boolean, default=False)  # active le module verger
    langue_audio: Mapped[str] = mapped_column(String(10), default="ar-TN")
    # Carte QR personnelle : seule l'empreinte SHA-256 du jeton est stockée.
    carte_hash: Mapped[str | None] = mapped_column(String(64), unique=True, index=True)

    cooperative: Mapped[Cooperative] = relationship(back_populates="productrices")
    boitiers: Mapped[list["Boitier"]] = relationship(back_populates="productrice")


class SessionAtelier(Base):
    """Session ouverte après le scan de la carte (jeton gardé par le téléphone)."""
    __tablename__ = "sessions_atelier"
    id: Mapped[int] = mapped_column(primary_key=True)
    productrice_id: Mapped[int] = mapped_column(ForeignKey("productrices.id"))
    jeton_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    revoquee: Mapped[bool] = mapped_column(Boolean, default=False)


class CodeAcces(Base):
    """Deuxième façon d'entrer : le code de 8 chiffres imprimé sur la carte (si le scan ne marche pas).

    Table séparée pour ne pas modifier la table des productrices d'une base existante.
    Seule l'empreinte SHA-256 du code est stockée.
    """
    __tablename__ = "codes_acces"
    productrice_id: Mapped[int] = mapped_column(ForeignKey("productrices.id"), primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Boitier(Base):
    """Boîtier amovible « قطّار ذكي » (ESP32)."""
    __tablename__ = "boitiers"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # ex. ktr-001
    productrice_id: Mapped[int | None] = mapped_column(ForeignKey("productrices.id"))
    tare_contenant_kg: Mapped[float] = mapped_column(Float, default=0.0)
    tare_mise_a_jour: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    firmware: Mapped[str | None] = mapped_column(String(20))
    en_ligne: Mapped[bool] = mapped_column(Boolean, default=False)
    vu_le: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    productrice: Mapped[Productrice | None] = relationship(back_populates="boitiers")


class Distillation(Base):
    """Une تقطيرة : fleurs pesées au départ, eau florale pesée à la fin."""
    __tablename__ = "distillations"
    id: Mapped[int] = mapped_column(primary_key=True)
    boitier_id: Mapped[str] = mapped_column(ForeignKey("boitiers.id"))
    productrice_id: Mapped[int] = mapped_column(ForeignKey("productrices.id"))
    produit: Mapped[str] = mapped_column(String(20))  # zhar | ward | atarchia
    debut: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    fin: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    poids_fleurs_kg: Mapped[float | None] = mapped_column(Float)
    poids_eau_kg: Mapped[float | None] = mapped_column(Float)
    ratio: Mapped[float | None] = mapped_column(Float)  # litres d'eau / kg de fleurs
    statut: Mapped[str] = mapped_column(String(20), default="en_cours")  # en_cours | terminee
    anomalie: Mapped[bool] = mapped_column(Boolean, default=False)
    anomalie_motif: Mapped[str | None] = mapped_column(Text)
    temp_max_c: Mapped[float | None] = mapped_column(Float)
    alertes_refroidissement: Mapped[int] = mapped_column(Integer, default=0)
    # Décision de la productrice : vendre (accepte) ou garder (refuse)
    accord: Mapped[str] = mapped_column(String(20), default="en_attente")  # en_attente | accepte | refuse
    accord_canal: Mapped[str | None] = mapped_column(String(20))  # atelier | appel
    accord_le: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    productrice: Mapped[Productrice] = relationship()
    mesures: Mapped[list["Mesure"]] = relationship(back_populates="distillation", cascade="all, delete-orphan")
    bouteilles: Mapped[list["Bouteille"]] = relationship(back_populates="distillation")


class Mesure(Base):
    __tablename__ = "mesures"
    id: Mapped[int] = mapped_column(primary_key=True)
    distillation_id: Mapped[int] = mapped_column(ForeignKey("distillations.id"))
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    temp_c: Mapped[float | None] = mapped_column(Float)
    poids_kg: Mapped[float | None] = mapped_column(Float)

    distillation: Mapped[Distillation] = relationship(back_populates="mesures")


class Bouteille(Base):
    """Bouteille étiquetée QR (étiquette pré-imprimée par la coopérative)."""
    __tablename__ = "bouteilles"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    distillation_id: Mapped[int] = mapped_column(ForeignKey("distillations.id"))
    volume_ml: Mapped[int] = mapped_column(Integer)
    statut: Mapped[str] = mapped_column(String(20), default="en_stock")  # en_stock | reservee | au_souk | vendue
    scans: Mapped[int] = mapped_column(Integer, default=0)
    commande_id: Mapped[int | None] = mapped_column(ForeignKey("commandes.id"))  # réservée pour une commande en ligne
    cree_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    distillation: Mapped[Distillation] = relationship(back_populates="bouteilles")


class SessionSouk(Base):
    """Une journée de la productrice au souk : ventes = sorties − retours."""
    __tablename__ = "sessions_souk"
    id: Mapped[int] = mapped_column(primary_key=True)
    productrice_id: Mapped[int] = mapped_column(ForeignKey("productrices.id"))
    souk: Mapped[str] = mapped_column(String(80))
    jour: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    cloturee: Mapped[bool] = mapped_column(Boolean, default=False)
    total_dt: Mapped[float | None] = mapped_column(Float)


class SortieSouk(Base):
    __tablename__ = "sorties_souk"
    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("sessions_souk.id"))
    bouteille_id: Mapped[int] = mapped_column(ForeignKey("bouteilles.id"))
    retour: Mapped[bool] = mapped_column(Boolean, default=False)

    bouteille: Mapped[Bouteille] = relationship()


class Vente(Base):
    __tablename__ = "ventes"
    id: Mapped[int] = mapped_column(primary_key=True)
    bouteille_id: Mapped[int] = mapped_column(ForeignKey("bouteilles.id"), unique=True)
    session_id: Mapped[int | None] = mapped_column(ForeignKey("sessions_souk.id"))
    canal: Mapped[str] = mapped_column(String(30))  # souk | precommande | patissier | ...
    prix_dt: Mapped[float] = mapped_column(Float)
    le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class PrixReference(Base):
    """Prix observé au souk, signalé par une productrice depuis son atelier."""
    __tablename__ = "prix_reference"
    id: Mapped[int] = mapped_column(primary_key=True)
    productrice_id: Mapped[int | None] = mapped_column(ForeignKey("productrices.id"))
    produit: Mapped[str] = mapped_column(String(20))
    souk: Mapped[str] = mapped_column(String(80))
    prix_litre_dt: Mapped[float] = mapped_column(Float)
    releve_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Precommande(Base):
    """Précommande d'un acheteur (depuis la page « اطلب مرة أخرى »), retirée au souk."""
    __tablename__ = "precommandes"
    id: Mapped[int] = mapped_column(primary_key=True)
    cooperative_id: Mapped[int] = mapped_column(ForeignKey("cooperatives.id"))
    # La précommande va à la productrice qui a distillé la bouteille scannée.
    productrice_id: Mapped[int | None] = mapped_column(ForeignKey("productrices.id"))
    produit: Mapped[str] = mapped_column(String(20))
    quantite: Mapped[int] = mapped_column(Integer)
    volume_ml: Mapped[int] = mapped_column(Integer, default=500)
    nom_client: Mapped[str] = mapped_column(String(120))
    telephone_client: Mapped[str] = mapped_column(String(30))
    souk_retrait: Mapped[str | None] = mapped_column(String(80))
    code_origine: Mapped[str | None] = mapped_column(String(16))
    statut: Mapped[str] = mapped_column(String(20), default="nouvelle")  # nouvelle | prete | retiree | annulee
    cree_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class JournalAction(Base):
    """Traçabilité des actions faites depuis les ateliers."""
    __tablename__ = "journal_actions"
    id: Mapped[int] = mapped_column(primary_key=True)
    le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    acteur: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(60))
    cible: Mapped[str | None] = mapped_column(String(60))
    details: Mapped[str | None] = mapped_column(Text)


class Offre(Base):
    """Ce qu'une productrice met en vente dans la boutique en ligne.

    La quantité disponible n'est pas saisie : elle est calculée à partir de ses bouteilles
    étiquetées, en stock et qu'elle a décidé de vendre (« نبيعو »).
    """
    __tablename__ = "offres"
    id: Mapped[int] = mapped_column(primary_key=True)
    productrice_id: Mapped[int] = mapped_column(ForeignKey("productrices.id"))
    produit: Mapped[str] = mapped_column(String(20))
    volume_ml: Mapped[int] = mapped_column(Integer)
    prix_dt: Mapped[float] = mapped_column(Float)
    retrait: Mapped[str] = mapped_column(String(120))  # ex. « سوق نابل » ou « à convenir par téléphone »
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    cree_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    productrice: Mapped[Productrice] = relationship()


class Commande(Base):
    """Commande passée par un client sur la boutique. Paiement à la remise (pas de paiement en ligne)."""
    __tablename__ = "commandes"
    id: Mapped[int] = mapped_column(primary_key=True)
    code_suivi: Mapped[str] = mapped_column(String(12), unique=True, index=True)
    offre_id: Mapped[int] = mapped_column(ForeignKey("offres.id"))
    productrice_id: Mapped[int] = mapped_column(ForeignKey("productrices.id"))
    quantite: Mapped[int] = mapped_column(Integer)
    prix_unitaire_dt: Mapped[float] = mapped_column(Float)  # figé au moment de la commande
    nom_client: Mapped[str] = mapped_column(String(120))
    telephone_client: Mapped[str] = mapped_column(String(30))
    message: Mapped[str | None] = mapped_column(Text)
    # nouvelle → acceptee → prete → remise ; ou refusee / annulee
    statut: Mapped[str] = mapped_column(String(20), default="nouvelle")
    cree_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    maj_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)

    offre: Mapped[Offre] = relationship()


class Evenement(Base):
    """Souk hebdomadaire, festival ou salon : le calendrier « où vendre »."""
    __tablename__ = "evenements"
    id: Mapped[int] = mapped_column(primary_key=True)
    nom: Mapped[str] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(20))  # souk | festival | salon
    lieu: Mapped[str] = mapped_column(String(80))
    jour_semaine: Mapped[int | None] = mapped_column(Integer)  # 0 = lundi … 6 = dimanche (souks)
    debut: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fin: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(Text)
    a_confirmer: Mapped[bool] = mapped_column(Boolean, default=True)
    # « manuel » (saisi par l'équipe) ou « enquete » (déduit des réponses Kobo, mis à jour à chaque synchronisation)
    source: Mapped[str] = mapped_column(String(20), default="manuel")
    nb_sources: Mapped[int | None] = mapped_column(Integer)  # nombre de productrices qui l'ont cité
    cle: Mapped[str | None] = mapped_column(String(120), index=True)  # identifiant interne (souks de l'enquête)


class MessageRecu(Base):
    """Numéro (seq) de chaque message de boîtier déjà traité : un message relayé deux fois
    (MQTT puis Bluetooth, ou deux téléphones) n'est compté qu'une fois."""
    __tablename__ = "messages_recus"
    boitier_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    recu_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    canal: Mapped[str] = mapped_column(String(12), default="mqtt")  # mqtt | ble | collecte


class HorlogeBoitier(Base):
    """Dernier repère d'horloge du boîtier : (démarrage b, millis t) observé à l'instant recu_le.
    Sert à retrouver l'heure réelle d'un message envoyé en retard (sans Internet, pas d'heure NTP)."""
    __tablename__ = "horloges_boitiers"
    boitier_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    boot_id: Mapped[int] = mapped_column(BigInteger)
    t_ms: Mapped[int] = mapped_column(BigInteger)
    recu_le: Mapped[datetime] = mapped_column(DateTime(timezone=True))
