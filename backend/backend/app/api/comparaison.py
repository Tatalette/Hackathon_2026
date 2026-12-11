"""Comparaison de deux états (dates) : export ODS ou CSV de la consommation alimentée horaire."""

from typing import Annotated

from fastapi import APIRouter, Depends, Response

from ..deps import comparaison
from ..schemas import ComparaisonExportIn
from ..services.comparaison import ServiceComparaison

router = APIRouter(tags=["comparaison"])
Service = Annotated[ServiceComparaison, Depends(comparaison)]


@router.post("/compare/export", summary="Deux états heure par heure (jour, semaine ou mois), en ODS ou CSV",
             response_class=Response,
             responses={200: {"content": {"application/vnd.oasis.opendocument.spreadsheet": {}, "text/csv": {}}}})
def exporter(s: Service, corps: ComparaisonExportIn) -> Response:
    """Consommation alimentée (MWh) de chaque état, heure par heure à compter de 0 h du jour de sa
    date, et différence (état 2 − état 1). Jour : heure ; semaine : jour et heure ; mois : semaine,
    jour et heure."""
    etats = [(e.nom, e.date, e.simulation, e.reseau.model_dump() if e.reseau else None) for e in corps.etats]
    contenu, type_mime, nom = s.exporter(etats, corps.periode, corps.format)
    return Response(contenu, media_type=type_mime, headers={"Content-Disposition": f'attachment; filename="{nom}"'})
