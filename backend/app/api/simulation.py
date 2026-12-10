"""Simulation de consignations, seconde perte et comparaison de deux situations."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from ..deps import service
from ..schemas import CompareIn, SecondePerteIn, SituationIn
from ..services.reseau import ServiceReseau

router = APIRouter(tags=["simulation"])
Service = Annotated[ServiceReseau, Depends(service)]


@router.post("/simulation", summary="État + analyse N-1 + secours + alertes, avec consignations fictives")
def simulation(s: Service, corps: SituationIn) -> dict[str, Any]:
    return s.simulation(corps.datetime, corps.elements())


@router.post("/simulation/second-loss", summary="Même analyse après la perte d'un ouvrage supplémentaire")
def second_loss(s: Service, corps: SecondePerteIn) -> dict[str, Any]:
    return s.simulation(corps.datetime, corps.elements(), corps.perte.to_core())


@router.post("/compare", summary="Différences entre deux situations")
def compare(s: Service, corps: CompareIn) -> dict[str, Any]:
    return s.comparer((corps.a.datetime, corps.a.elements()), (corps.b.datetime, corps.b.elements()))
