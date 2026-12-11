"""Instantanés (snapshots) du réseau et comparaison multicritère."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from ..deps import instantanes
from ..schemas import CompareInstantanesIn, ExportCompareIn, InstantaneIn
from ..services.instantanes import ServiceInstantanes

router = APIRouter(tags=["instantanés"])
Instantanes = Annotated[ServiceInstantanes, Depends(instantanes)]


@router.post("/snapshots", summary="Capture un instantané de la situation courante")
def capturer(s: Instantanes, corps: InstantaneIn) -> dict[str, Any]:
    return s.capturer(corps.datetime.isoformat(), corps.elements(), corps.label, corps.auteur)


@router.get("/snapshots", summary="Liste les instantanés enregistrés")
def lister(s: Instantanes, limite: int = Query(default=100, ge=1, le=500)) -> list[dict[str, Any]]:
    return s.lister(limite)


@router.get("/snapshots/{iid}", summary="Détail complet d'un instantané")
def lire(s: Instantanes, iid: int) -> dict[str, Any]:
    return s.lire(iid)


@router.delete("/snapshots/{iid}", summary="Supprime un instantané")
def supprimer(s: Instantanes, iid: int) -> dict[str, str]:
    s.supprimer(iid)
    return {"status": "supprime"}


@router.post("/snapshots/compare", summary="Compare deux instantanés (multicritère)")
def comparer(s: Instantanes, corps: CompareInstantanesIn) -> dict[str, Any]:
    return s.comparer(corps.id_a, corps.id_b)


@router.post("/snapshots/compare/export", summary="Exporte la comparaison dans un format donné")
def exporter(s: Instantanes, corps: ExportCompareIn) -> Response:
    return s.exporter(corps.id_a, corps.id_b, corps.format)
