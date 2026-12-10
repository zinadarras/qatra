from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Produit = Literal["zhar", "ward", "atarchia"]
Volume = Literal[250, 500, 1000]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Entrée dans l'atelier -----------------------------------------------------
class EntrerIn(BaseModel):
    jeton_carte: str = Field(min_length=10, max_length=100)


class EntrerCodeIn(BaseModel):
    code: str = Field(min_length=1, max_length=20)


class EntrerOut(BaseModel):
    jeton: str
    nom: str


# --- Distillations -----------------------------------------------------------
class MesureOut(ORM):
    ts: datetime
    temp_c: float | None


class DistillationOut(ORM):
    id: int
    produit: str
    debut: datetime
    fin: datetime | None
    poids_fleurs_kg: float | None
    poids_eau_kg: float | None
    ratio: float | None
    qualite: str = ""
    statut: str
    anomalie: bool
    anomalie_motif: str | None
    temp_max_c: float | None
    alertes_refroidissement: int
    accord: str
    nb_bouteilles: int = 0
    volume_etiquete_ml: int = 0


class DistillationDetail(DistillationOut):
    mesures: list[MesureOut]


class DecisionIn(BaseModel):
    decision: Literal["vendre", "garder"]


class BouteillesIn(BaseModel):
    nombre: int = Field(gt=0, le=200)
    volume_ml: Volume = 500


class BouteilleOut(ORM):
    code: str
    distillation_id: int
    volume_ml: int
    statut: str
    scans: int


# --- Souk --------------------------------------------------------------------
class LigneSortie(BaseModel):
    produit: Produit
    volume_ml: Volume = 500
    nombre: int = Field(ge=0, le=500)


class LigneCloture(BaseModel):
    produit: Produit
    volume_ml: Volume = 500
    retours: int = Field(ge=0, le=500)
    prix_dt: float = Field(gt=0, description="prix de vente d'une bouteille")


class OuvrirSoukIn(BaseModel):
    souk: str = Field(min_length=2, max_length=80)


class SortieIn(BaseModel):
    lignes: list[LigneSortie]


class ClotureIn(BaseModel):
    lignes: list[LigneCloture]


class PrixObserveIn(BaseModel):
    produit: Produit
    souk: str = Field(min_length=2, max_length=80)
    prix_litre_dt: float = Field(gt=0, le=1000)


# --- Précommandes ---------------------------------------------------------------
class PrecommandeIn(BaseModel):
    code_origine: str = Field(min_length=4, max_length=16)
    quantite: int = Field(gt=0, le=50)
    nom_client: str = Field(min_length=2, max_length=120)
    telephone_client: str = Field(min_length=6, max_length=30)
    souk_retrait: str | None = Field(default=None, max_length=80)


class PrecommandeOut(ORM):
    id: int
    produit: str
    quantite: int
    volume_ml: int
    nom_client: str
    telephone_client: str
    souk_retrait: str | None
    statut: str
    cree_le: datetime


class StatutPrecommandeIn(BaseModel):
    statut: Literal["prete", "retiree", "annulee"]


# --- Public -----------------------------------------------------------------
class FichePublique(BaseModel):
    code: str
    produit: str
    produit_ar: str
    produit_fr: str
    volume_ml: int
    date_distillation: datetime
    ratio: float | None
    qualite: str
    village: str | None
    cooperative: str
    ville: str
    contact_telephone: str | None
    contact_whatsapp: str | None


# --- Boutique en ligne ---------------------------------------------------------
class OffreIn(BaseModel):
    produit: Produit
    volume_ml: Volume = 500
    prix_dt: float = Field(gt=0, le=1000)
    retrait: str = Field(min_length=2, max_length=120)
    active: bool = True


class OffreMaj(BaseModel):
    prix_dt: float | None = Field(default=None, gt=0, le=1000)
    retrait: str | None = Field(default=None, min_length=2, max_length=120)
    active: bool | None = None


class StatutCommandeIn(BaseModel):
    statut: Literal["acceptee", "refusee", "prete", "remise", "annulee"]


class CommandeIn(BaseModel):
    offre_id: int
    quantite: int = Field(gt=0, le=50)
    nom_client: str = Field(min_length=2, max_length=120)
    telephone_client: str = Field(min_length=6, max_length=30, pattern=r"^[0-9+ ()-]+$")
    message: str | None = Field(default=None, max_length=500)
