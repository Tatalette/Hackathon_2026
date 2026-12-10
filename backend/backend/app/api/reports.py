"""Génération et téléchargement des rapports."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse

from ..deps import rapports
from ..schemas import ReportIn
from ..services.rapports import ServiceRapports

router = APIRouter(tags=["rapports"])
Rapports = Annotated[ServiceRapports, Depends(rapports)]


@router.post("/reports", summary="Génère un rapport (docx, html, pdf) pour une date et des consignations")
def creer_rapport(r: Rapports, corps: ReportIn) -> dict[str, Any]:
    return r.generer(corps.type, corps.datetime, corps.elements(), corps.formats, corps.map_png_base64)


@router.get("/reports/{nom}", summary="Télécharge un rapport généré")
def telecharger(r: Rapports, nom: str) -> FileResponse:
    chemin = r.chemin_rapport(nom)
    return FileResponse(chemin, filename=nom)
