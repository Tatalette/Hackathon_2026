"""Modèles Pydantic des requêtes (validation automatique et documentation OpenAPI)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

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



class PointIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class LigneCoutIn(BaseModel):
    id: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_\-]+$")
    poste_a: PointIn
    poste_b: PointIn


class CoutLignesIn(BaseModel):
    lignes: list[LigneCoutIn] = Field(max_length=500)
