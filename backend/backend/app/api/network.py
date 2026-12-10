"""Référentiel du réseau, configuration d'affichage et état à une date."""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from ..deps import service
from ..services.reseau import ServiceReseau

router = APIRouter(tags=["réseau"])
Service = Annotated[ServiceReseau, Depends(service)]


@router.get("/config/ui", summary="Libellés et couleurs des états, statuts de secours et niveaux d'alerte")
def config_ui(s: Service) -> dict[str, Any]:
    return s.config_ui()


@router.get("/network", summary="Postes et lignes en GeoJSON")
def network(s: Service) -> dict[str, Any]:
    return s.network_geojson()


@router.get("/network/state", summary="État de chaque ligne et de chaque poste à une date-heure")
def network_state(s: Service, datetime_: Annotated[datetime, Query(alias="datetime")]) -> dict[str, Any]:
    return s.etat_dict(datetime_)
