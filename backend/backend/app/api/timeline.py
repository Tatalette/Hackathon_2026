"""Plages de données, événements prévus et frise des risques."""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from ..deps import service
from ..services.reseau import ServiceReseau

router = APIRouter(tags=["temps"])
Service = Annotated[ServiceReseau, Depends(service)]


@router.get("/timeline/range", summary="Périodes couvertes par l'historique et la prévision")
def timeline_range(s: Service) -> dict[str, Any]:
    return s.repo.plages()


@router.get("/timeline/risks", summary="Frise des risques N-1 créés par les indisponibilités (histo ou prev)")
def timeline_risks(s: Service, source: Annotated[str, Query(pattern="^(histo|prev)$")]) -> list[dict[str, Any]]:
    return s.risques(source)


@router.get("/timeline/consignations", summary="Jours avec au moins une consignation (planifiée ou saisie)")
def timeline_consignations(s: Service) -> dict[str, list[str]]:
    return {"jours": s.jours_consignes()}


@router.get("/events", summary="Événements prévus et chevauchements de travaux")
def events(s: Service, from_: Annotated[datetime | None, Query(alias="from")] = None,
           to: datetime | None = None) -> dict[str, Any]:
    return s.evenements(from_, to)
