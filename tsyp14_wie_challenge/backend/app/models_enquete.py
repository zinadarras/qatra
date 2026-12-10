"""Tables de l'enquête de terrain (importées depuis KoboToolbox).

Elles servent à calibrer les règles et à entraîner les modèles de recommandation :
- enquete_distillations : une ligne par distillation racontée (ratio eau / fleurs) ;
- enquete_ventes        : une ligne par vente racontée (prix au litre) ;
- enquete_productrices / enquete_acheteurs : un entretien entier, réponses complètes en JSON.

Aucune donnée nominative : les questionnaires ne demandent ni nom ni téléphone.
"""
from datetime import datetime

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base
from .models import now


class EnqueteProductrice(Base):
    __tablename__ = "enquete_productrices"
    id: Mapped[int] = mapped_column(primary_key=True)
    kobo_id: Mapped[int] = mapped_column(Integer, unique=True, index=True)  # _id Kobo, stable même si la réponse est modifiée
    soumis_le: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    date_entretien: Mapped[str | None] = mapped_column(String(10))
    enqueteur: Mapped[str | None] = mapped_column(String(80))
    village: Mapped[str | None] = mapped_column(String(80))
    energie: Mapped[str | None] = mapped_column(String(20))
    materiau: Mapped[str | None] = mapped_column(String(20))
    source_fleurs: Mapped[str | None] = mapped_column(String(20))
    reponses: Mapped[dict] = mapped_column(JSON)  # toutes les réponses simples, telles quelles
    importe_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)

    distillations: Mapped[list["EnqueteDistillation"]] = relationship(
        back_populates="enquete", cascade="all, delete-orphan", order_by="EnqueteDistillation.n")
    ventes: Mapped[list["EnqueteVente"]] = relationship(
        back_populates="enquete", cascade="all, delete-orphan", order_by="EnqueteVente.n")
    souks: Mapped[list["EnqueteSouk"]] = relationship(back_populates="enquete", cascade="all, delete-orphan")


class EnqueteDistillation(Base):
    __tablename__ = "enquete_distillations"
    id: Mapped[int] = mapped_column(primary_key=True)
    enquete_id: Mapped[int] = mapped_column(ForeignKey("enquete_productrices.id", ondelete="CASCADE"))
    n: Mapped[int] = mapped_column(Integer)
    produit: Mapped[str | None] = mapped_column(String(20))
    mois: Mapped[int | None] = mapped_column(Integer)
    fleurs_kg: Mapped[float | None] = mapped_column(Float)
    eau_l: Mapped[float | None] = mapped_column(Float)
    ratio_l_par_kg: Mapped[float | None] = mapped_column(Float)
    duree_h: Mapped[float | None] = mapped_column(Float)
    changements: Mapped[int | None] = mapped_column(Integer)
    qualite: Mapped[str | None] = mapped_column(String(20))
    remarque: Mapped[str | None] = mapped_column(String(500))

    enquete: Mapped[EnqueteProductrice] = relationship(back_populates="distillations")


class EnqueteVente(Base):
    __tablename__ = "enquete_ventes"
    id: Mapped[int] = mapped_column(primary_key=True)
    enquete_id: Mapped[int] = mapped_column(ForeignKey("enquete_productrices.id", ondelete="CASCADE"))
    n: Mapped[int] = mapped_column(Integer)
    produit: Mapped[str | None] = mapped_column(String(20))
    volume_ml: Mapped[float | None] = mapped_column(Float)
    prix_dt: Mapped[float | None] = mapped_column(Float)
    prix_litre_dt: Mapped[float | None] = mapped_column(Float)
    quantite: Mapped[int | None] = mapped_column(Integer)
    canal: Mapped[str | None] = mapped_column(String(30))
    souk_nom: Mapped[str | None] = mapped_column(String(80))
    periode: Mapped[str | None] = mapped_column(String(20))
    mois: Mapped[int | None] = mapped_column(Integer)
    tout_vendu: Mapped[str | None] = mapped_column(String(20))

    enquete: Mapped[EnqueteProductrice] = relationship(back_populates="ventes")


class EnqueteSouk(Base):
    """Un souk où la productrice vend, avec son jour (sert à remplir le calendrier « où vendre »)."""
    __tablename__ = "enquete_souks"
    id: Mapped[int] = mapped_column(primary_key=True)
    enquete_id: Mapped[int] = mapped_column(ForeignKey("enquete_productrices.id", ondelete="CASCADE"))
    souk: Mapped[str] = mapped_column(String(80))       # identifiant (nabeul…) ou nom libre saisi
    jour: Mapped[int] = mapped_column(Integer)          # 0 = lundi … 6 = dimanche

    enquete: Mapped[EnqueteProductrice] = relationship(back_populates="souks")


class EnqueteAcheteur(Base):
    __tablename__ = "enquete_acheteurs"
    id: Mapped[int] = mapped_column(primary_key=True)
    kobo_id: Mapped[int] = mapped_column(Integer, unique=True, index=True)
    soumis_le: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    date_entretien: Mapped[str | None] = mapped_column(String(10))
    enqueteur: Mapped[str | None] = mapped_column(String(80))
    souk: Mapped[str | None] = mapped_column(String(80))
    produit: Mapped[str | None] = mapped_column(String(20))
    volume_ml: Mapped[float | None] = mapped_column(Float)
    prix_dt: Mapped[float | None] = mapped_column(Float)
    prix_litre_dt: Mapped[float | None] = mapped_column(Float)
    payer_plus_dt: Mapped[float | None] = mapped_column(Float)  # supplément accepté pour 500 ml garantis
    reponses: Mapped[dict] = mapped_column(JSON)
    importe_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)
