"""Consignations de lignes HTB saisies dans l'interface : liste, ajout (dates de début et de fin),
suppression. Elles sont enregistrées dans la base de simulation, seule base écrite par l'API, et
comptent dans l'état du réseau comme les consignations manuelles (ligne « consignée »)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Response

from ...core.models import Element
from ...data.simulation_repo import SimulationRepository
from ..deps import depot_simulation, service
from ..errors import ErreurApi
from ..schemas import ConsignationIn
from ..services.reseau import ServiceReseau

router = APIRouter(tags=["consignations"])
Depot = Annotated[SimulationRepository, Depends(depot_simulation)]
Service = Annotated[ServiceReseau, Depends(service)]


@router.get("/consignations", summary="Consignations de lignes saisies dans l'interface")
def lister(depot: Depot) -> list[dict[str, Any]]:
    return depot.lister_consignations()


@router.post("/consignations", status_code=201, summary="Consigner une ligne HTB du début à la fin (inclus)")
def ajouter(depot: Depot, s: Service, corps: ConsignationIn) -> dict[str, Any]:
    s.verifier_elements([Element.ligne(corps.ligne_id)])  # 404 si la ligne n'existe pas
    debut, fin = s.arrondir(corps.debut), s.arrondir(corps.fin)
    if debut > fin:
        raise ErreurApi("PERIODE_INVALIDE", "La date de début est postérieure à la date de fin.")
    return depot.ajouter_consignation(corps.ligne_id, debut.isoformat(), fin.isoformat(), corps.motif.strip())


@router.delete("/consignations/{ident}", status_code=204, summary="Supprimer une consignation saisie")
def supprimer(depot: Depot, ident: int) -> Response:
    if not depot.supprimer_consignation(ident):
        raise ErreurApi("CONSIGNATION_INCONNUE", f"Aucune consignation n°{ident}.", 404)
    return Response(status_code=204)
