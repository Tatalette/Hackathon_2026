"""Météo des prochains jours (Open-Meteo ou scénario fictif) et exposition du réseau."""

from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query

from ..deps import impact_meteo, meteo
from ..schemas import MeteoAlertesIn
from ..services.impact_meteo import ServiceImpactMeteo
from ..services.meteo import ServiceMeteo

router = APIRouter(prefix="/meteo", tags=["météo"])
Service = Annotated[ServiceMeteo, Depends(meteo)]
Impact = Annotated[ServiceImpactMeteo, Depends(impact_meteo)]
Reseau = Annotated[Literal["tous", "htb", "hta"], Query(description="réseaux analysés")]
Source = Annotated[Literal["prevision", "scenario"], Query(description="prevision (Open-Meteo) ou scenario (fictif)")]


@router.get("/grille", summary="Grille météo horaire pour l'affichage 2D/3D")
def grille(s: Service, source: Source = "prevision",
           variables: Annotated[str | None, Query(description="liste séparée par des virgules, "
                                                  "ex. wind_gusts_10m,weather_code")] = None,
           pas_h: Annotated[int, Query(ge=1, le=24, description="un instant sur pas_h")] = 1) -> dict[str, Any]:
    """``valeurs[variable][instant][lat][lon]`` sur une grille régulière couvrant la Corse.
    Variables : vent moyen, rafales (km/h), direction du vent (°), pluie (mm), CAPE (J/kg), code temps WMO."""
    return s.grille_dict(source, variables.split(",") if variables else None, pas_h)


@router.get("/trajectoires", summary="Déplacement des cellules d'orage et de vent violent (GeoJSON)")
def trajectoires(s: Service, source: Source = "prevision") -> dict[str, Any]:
    return s.trajectoires_geojson(source)


@router.post("/alertes", summary="Postes et lignes exposés, et conséquences de leur perte")
def alertes(s: Service, corps: MeteoAlertesIn) -> dict[str, Any]:
    """Pour chaque poste ou ligne touché par un orage ou un vent violent : heure d'arrivée, durée,
    rafales, puis ce que provoquerait sa perte (postes coupés, surcharges), sur le réseau complet
    moins les consignations simulées. Signale aussi les pertes simultanées de plusieurs ouvrages."""
    return s.alertes(corps.source, corps.elements(), corps.niveau_min)


@router.get("/impact", summary="Ouvrages HTB et HTA menacés à une heure donnée, et clients exposés")
def impact(s: Impact, source: Source = "prevision",
           instant: Annotated[datetime | None, Query(alias="datetime", description="heure analysée (ISO)")] = None,
           dans_h: Annotated[int | None, Query(ge=0, le=240, description="ou : dans N heures")] = None,
           reseau: Reseau = "tous") -> dict[str, Any]:
    """Croise la position des lignes et postes HTB et des tronçons HTA aériens avec les rafales et les
    orages prévus à cette heure : probabilité de déclenchement de chaque ouvrage (dans l'heure et sur tout
    l'épisode), conséquences de sa perte (postes coupés, clients sans courant, reprise par bouclage) et
    risque = probabilité × clients sans courant. Sans ``datetime`` ni ``dans_h`` : l'heure en cours."""
    return s.instantane(source, instant, dans_h, reseau)


@router.get("/impact/chronologie", summary="Heure par heure : déclenchements et clients sans courant attendus")
def impact_chronologie(s: Impact, source: Source = "prevision", reseau: Reseau = "tous") -> dict[str, Any]:
    return s.chronologie(source, reseau)
