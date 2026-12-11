"""Modèles Pydantic des requêtes (validation automatique et documentation OpenAPI)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from ..core.models import Element, TypeElement


class ElementIn(BaseModel):
    type: TypeElement = Field(description="ligne | disjoncteur_ligne | jeu_de_barres | disjoncteur_transfo")
    id: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_\-]+$")

    def to_core(self) -> Element:
        return Element(self.type, self.id)


class SituationIn(BaseModel):
    datetime: datetime
    consignations: list[ElementIn] = Field(default_factory=list, max_length=48)

    def elements(self) -> list[Element]:
        return [c.to_core() for c in self.consignations]


class SecondePerteIn(SituationIn):
    perte: ElementIn


class CompareIn(BaseModel):
    a: SituationIn
    b: SituationIn


class ReportIn(SituationIn):
    type: Literal["passe", "futur", "simulation"] = "simulation"
    formats: list[Literal["docx", "html", "pdf"]] = Field(default_factory=lambda: ["docx"], min_length=1)
    map_png_base64: str | None = Field(default=None, max_length=15_000_000,
                                       description="Capture PNG de la carte du front (facultatif)")


class AlertesIn(SituationIn):
    """Analyse de surcharge sur une période à partir de ``datetime``."""

    horizon_h: int | None = Field(default=None, ge=0, le=24 * 31,
                                  description="Durée analysée en heures (défaut : surcharges.default_horizon_h)")
    envoyer_mail: bool = Field(default=False, description="Envoyer les nouvelles alertes par mail")
    forcer: bool = Field(default=False, description="Renvoyer aussi les alertes déjà envoyées")


class MeteoAlertesIn(BaseModel):
    """Exposition du réseau à la météo des prochains jours, avec consignations simulées."""

    source: Literal["prevision", "scenario"] = Field(
        default="prevision", description="prevision : Open-Meteo ; scenario : orage fictif de démonstration")
    consignations: list[ElementIn] = Field(default_factory=list, max_length=48)
    niveau_min: Literal["vigilance", "critique"] | None = Field(
        default=None, description="Niveau d'exposition minimal retenu (défaut : meteo.consequences_niveau_min)")

    def elements(self) -> list[Element]:
        return [c.to_core() for c in self.consignations]


class InstantaneIn(SituationIn):
    label: str = Field(default="", max_length=120)
    auteur: str = Field(default="", max_length=60)


class CompareInstantanesIn(BaseModel):
    id_a: int = Field(ge=1)
    id_b: int = Field(ge=1)


class ExportCompareIn(CompareInstantanesIn):
    format: Literal["json", "csv", "xlsx", "html", "docx", "pdf"] = "json"


class ScenarioIn(BaseModel):
    type: Literal["tempete", "incendie", "inondation"]
    lieu: str = Field(min_length=1, max_length=60, description="Ville de la config, PosteNN ou « lat,lon »")
    date_heure: datetime | None = Field(default=None, description="Défaut : simulation.date_defaut")
    rayon_km: float | None = Field(default=None, gt=0, le=100)
    intensite: float | None = Field(default=None, gt=0, le=350, description="Rafales max (km/h), tempête")
    cap_deg: float | None = Field(default=None, ge=0, lt=360)
    vitesse_kmh: float | None = Field(default=None, gt=0, le=150)
    duree_h: int | None = Field(default=None, ge=1, le=72)
    mode_meteo: Literal["simule", "reel"] = "simule"
    nom: str = Field(default="", max_length=120)
    auteur: str = Field(default="", max_length=60)



class SimPosteIn(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(max_length=200)
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    is_source: bool


class SimLigneIn(BaseModel):
    id: str = Field(min_length=1, max_length=130)
    poste_a: str
    poste_b: str
    hors_service: bool | None = None
    origine: dict | None = None


class SimGroupeIn(BaseModel):
    """Groupe électrogène du réseau simulé (réel copié ou fictif), conservé tel quel."""

    model_config = {"extra": "allow"}

    id: str = Field(min_length=1, max_length=80)


class SimReseauIn(BaseModel):
    """Réseau HTB modifié dans le mode simulation de l'interface (copie complète)."""

    postes: list[SimPosteIn] = Field(max_length=5000)
    lignes: list[SimLigneIn] = Field(max_length=20000)
    groupes: list[SimGroupeIn] = Field(default_factory=list, max_length=5000)

    @model_validator(mode="after")
    def _coherent(self) -> SimReseauIn:
        ids = [p.id for p in self.postes]
        if len(set(ids)) != len(ids):
            raise ValueError("identifiants de postes en double")
        if len({lg.id for lg in self.lignes}) != len(self.lignes):
            raise ValueError("identifiants de lignes en double")
        if len({g.id for g in self.groupes}) != len(self.groupes):
            raise ValueError("identifiants de groupes électrogènes en double")
        connus = set(ids)
        inconnus = {x for lg in self.lignes for x in (lg.poste_a, lg.poste_b)} - connus
        if inconnus:
            raise ValueError(f"lignes reliées à des postes absents : {', '.join(sorted(inconnus))}")
        return self


class PointIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class LigneCoutIn(BaseModel):
    id: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_\-]+$")
    poste_a: PointIn
    poste_b: PointIn


class CoutLignesIn(BaseModel):
    lignes: list[LigneCoutIn] = Field(max_length=500)


class PosteChargeIn(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    is_source: bool = False


class LigneChargeIn(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    poste_a: str = Field(min_length=1, max_length=40)
    poste_b: str = Field(min_length=1, max_length=40)
    hors_service: bool | None = None


class ReseauChargeIn(BaseModel):
    """Réseau du mode simulation (les autres champs du réseau simulé sont ignorés)."""

    postes: list[PosteChargeIn] = Field(max_length=500)
    lignes: list[LigneChargeIn] = Field(max_length=2000)


class EtatComparaisonIn(BaseModel):
    nom: str = Field(min_length=1, max_length=40)
    date: datetime
    simulation: bool = Field(False, description="Réseau simulé (mode simulation) au lieu du réseau réel")
    reseau: ReseauChargeIn | None = Field(
        None, description="Réseau simulé de l'interface ; absent : celui enregistré, à défaut le réseau réel")


class ComparaisonExportIn(BaseModel):
    """Deux états à comparer, la période (à compter de 0 h du jour de chaque état) et le format."""

    etats: list[EtatComparaisonIn] = Field(min_length=2, max_length=2)
    periode: Literal["jour", "semaine", "mois"] = "jour"
    format: Literal["ods", "csv"] = "ods"


class ConsignationIn(BaseModel):
    """Consignation d'une ligne HTB saisie dans l'interface (bornes incluses, arrondies à l'heure)."""

    ligne_id: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_\-]+$")
    debut: datetime
    fin: datetime
    motif: str = Field(default="", max_length=200)


class ChargesIn(BaseModel):
    """Date-heure, et réseau simulé (absent : réseau réel)."""

    datetime: datetime
    reseau: ReseauChargeIn | None = None
