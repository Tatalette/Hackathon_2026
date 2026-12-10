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
