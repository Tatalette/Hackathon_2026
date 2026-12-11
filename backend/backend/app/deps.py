"""Dépendances partagées par les routes (services, sécurité)."""

from __future__ import annotations

import os

from fastapi import Request, Security
from fastapi.security import APIKeyHeader

from ..data.simulation_repo import SimulationRepository
from .errors import ErreurApi
from .services.charges import ServiceCharges
from .services.comparaison import ServiceComparaison
from .services.impact_meteo import ServiceImpactMeteo
from .services.instantanes import ServiceInstantanes
from .services.meteo import ServiceMeteo
from .services.rapports import ServiceRapports
from .services.reseau import ServiceReseau
from .services.scenarios import ServiceScenarios
from .services.surcharges import ServiceSurcharges

_entete_cle = APIKeyHeader(name="X-API-Key", auto_error=False)


def service(request: Request) -> ServiceReseau:
    return request.app.state.service


def surcharges(request: Request) -> ServiceSurcharges:
    return request.app.state.surcharges


def meteo(request: Request) -> ServiceMeteo:
    return request.app.state.meteo


def impact_meteo(request: Request) -> ServiceImpactMeteo:
    return request.app.state.impact


def scenarios(request: Request) -> ServiceScenarios:
    return request.app.state.scenarios


def depot_simulation(request: Request) -> SimulationRepository:
    return request.app.state.depot_simulation


def comparaison(request: Request) -> ServiceComparaison:
    return request.app.state.comparaison


def rapports(request: Request) -> ServiceRapports:
    return request.app.state.rapports


def instantanes(request: Request) -> ServiceInstantanes:
    return request.app.state.instantanes


def verifier_cle(request: Request, cle: str | None = Security(_entete_cle)) -> None:
    """Si une clé est configurée (HTB_API_KEY ou api.api_key), l'en-tête X-API-Key est exigé."""
    attendue = os.environ.get("HTB_API_KEY") or request.app.state.cfg["api"].get("api_key")
    if attendue and cle != attendue:
        raise ErreurApi("NON_AUTORISE", "Clé d'API absente ou invalide", 401)


def charges(request: Request) -> ServiceCharges:
    return request.app.state.charges
