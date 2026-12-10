"""Météo des prochains jours (Open-Meteo ou scénario fictif) et exposition du réseau."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query

from ..deps import meteo
from ..schemas import MeteoAlertesIn
from ..services.meteo import ServiceMeteo

router = APIRouter(prefix="/meteo", tags=["météo"])
Service = Annotated[ServiceMeteo, Depends(meteo)]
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
