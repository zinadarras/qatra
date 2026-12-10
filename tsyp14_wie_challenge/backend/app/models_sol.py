"""Module verger et qualité du sol (priorité 2, activé si la productrice gère ses arbres).

- La qualité du sol vient d'une analyse de laboratoire, une fois par an : pas de capteurs NPK ou pH
  bon marché, trop imprécis. L'équipe Qatra saisit les résultats (python -m app.admin analyse-sol).
- L'humidité du sol est mesurée en continu par un petit capteur solaire dans le verger
  (MQTT : zhar/vrg/<capteur>/up/mesure), pour le conseil d'arrosage.
"""
from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base
from .models import now


class CapteurVerger(Base):
    """Capteur solaire planté dans le verger : humidité du sol + DHT22 (air)."""
    __tablename__ = "capteurs_verger"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # ex. vrg-001
    productrice_id: Mapped[int] = mapped_column(ForeignKey("productrices.id"), index=True)
    culture: Mapped[str] = mapped_column(String(20))  # zhar (bigaradier) | ward (rosier) | atarchia (géranium)
    batterie_v: Mapped[float | None] = mapped_column(Float)
    vu_le: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    alerte_arrosage_le: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # évite de répéter l'alerte

    mesures: Mapped[list["MesureVerger"]] = relationship(back_populates="capteur", cascade="all, delete-orphan",
                                                          order_by="MesureVerger.ts")


class MesureVerger(Base):
    __tablename__ = "mesures_verger"
    id: Mapped[int] = mapped_column(primary_key=True)
    capteur_id: Mapped[str] = mapped_column(ForeignKey("capteurs_verger.id"), index=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
    humidite_sol_pct: Mapped[float | None] = mapped_column(Float)
    temp_air_c: Mapped[float | None] = mapped_column(Float)
    hum_air_pct: Mapped[float | None] = mapped_column(Float)

    capteur: Mapped[CapteurVerger] = relationship(back_populates="mesures")


class AnalyseSol(Base):
    """Résultats d'une analyse de sol en laboratoire (une par an et par parcelle)."""
    __tablename__ = "analyses_sol"
    id: Mapped[int] = mapped_column(primary_key=True)
    productrice_id: Mapped[int] = mapped_column(ForeignKey("productrices.id"), index=True)
    culture: Mapped[str] = mapped_column(String(20))
    date_prelevement: Mapped[date] = mapped_column(Date)
    labo: Mapped[str | None] = mapped_column(String(120))
    ph: Mapped[float | None] = mapped_column(Float)                  # pH eau
    ce_ds_m: Mapped[float | None] = mapped_column(Float)             # salinité : CE de l'extrait de pâte saturée, dS/m
    mo_pct: Mapped[float | None] = mapped_column(Float)              # matière organique, %
    p_ppm: Mapped[float | None] = mapped_column(Float)               # phosphore assimilable (Olsen), mg/kg
    k_ppm: Mapped[float | None] = mapped_column(Float)               # potassium échangeable, mg/kg
    calcaire_actif_pct: Mapped[float | None] = mapped_column(Float)  # calcaire actif, %
    note: Mapped[str | None] = mapped_column(Text)
    saisie_le: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
