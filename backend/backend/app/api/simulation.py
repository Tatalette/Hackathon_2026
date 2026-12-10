"""Simulation de consignations, seconde perte, comparaison de deux situations, et réseau HTB du
mode simulation de l'interface (enregistré dans la base de simulation, jamais dans la base réelle)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from ...data.simulation_repo import SimulationRepository
from ..deps import depot_simulation, service
from ..schemas import CompareIn, SecondePerteIn, SimReseauIn, SituationIn
from ..services.reseau import ServiceReseau

router = APIRouter(tags=["simulation"])
Service = Annotated[ServiceReseau, Depends(service)]
Depot = Annotated[SimulationRepository, Depends(depot_simulation)]


@router.post("/simulation", summary="État + analyse N-1 + secours + alertes, avec consignations fictives")
def simulation(s: Service, corps: SituationIn) -> dict[str, Any]:
    return s.simulation(corps.datetime, corps.elements())


@router.post("/simulation/second-loss", summary="Même analyse après la perte d'un ouvrage supplémentaire")
def second_loss(s: Service, corps: SecondePerteIn) -> dict[str, Any]:
    return s.simulation(corps.datetime, corps.elements(), corps.perte.to_core())


@router.post("/compare", summary="Différences entre deux situations")
def compare(s: Service, corps: CompareIn) -> dict[str, Any]:
    return s.comparer((corps.a.datetime, corps.a.elements()), (corps.b.datetime, corps.b.elements()))


@router.get("/simulation/reseau", summary="Réseau du mode simulation enregistré (null s'il n'y en a pas)")
def lire_reseau_simule(d: Depot) -> dict[str, Any] | None:
    return d.lire_reseau()


@router.put("/simulation/reseau", summary="Enregistrer le réseau du mode simulation (remplace le précédent)")
def enregistrer_reseau_simule(d: Depot, corps: SimReseauIn) -> dict[str, Any]:
    quand = d.enregistrer_reseau([p.model_dump() for p in corps.postes], [lg.model_dump() for lg in corps.lignes])
    return {"enregistre_le": quand, "postes": len(corps.postes), "lignes": len(corps.lignes)}


@router.delete("/simulation/reseau", summary="Effacer le réseau du mode simulation")
def effacer_reseau_simule(d: Depot) -> dict[str, str]:
    d.effacer_reseau()
    return {"status": "ok"}
