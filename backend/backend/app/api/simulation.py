"""Simulation de consignations, seconde perte, comparaison de deux situations, et réseau HTB du
mode simulation de l'interface (enregistré dans la base de simulation, jamais dans la base réelle)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request

from ...core.cout_lignes import ParametresCout, cout_ligne
from ...data.simulation_repo import SimulationRepository
from ..deps import depot_simulation, service
from ..schemas import CompareIn, CoutLignesIn, SecondePerteIn, SimReseauIn, SituationIn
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
    quand = d.enregistrer_reseau([p.model_dump() for p in corps.postes], [lg.model_dump() for lg in corps.lignes],
                                 [g.model_dump() for g in corps.groupes])
    return {"enregistre_le": quand, "postes": len(corps.postes), "lignes": len(corps.lignes),
            "groupes": len(corps.groupes)}


@router.delete("/simulation/reseau", summary="Effacer le réseau du mode simulation")
def effacer_reseau_simule(d: Depot) -> dict[str, str]:
    d.effacer_reseau()
    return {"status": "ok"}


@router.post("/simulation/cout-lignes", summary="Coût de construction estimé de lignes HTB (aérien, souterrain)")
def cout_lignes(request: Request, corps: CoutLignesIn) -> dict[str, Any]:
    p = ParametresCout.depuis_config(request.app.state.cfg.get("cout_lignes"))
    return {
        "hypotheses": {"sinuosite": p.sinuosite, "aerien_eur_km": p.aerien_eur_km,
                       "souterrain_eur_km": p.souterrain_eur_km, "cellule_eur": p.cellule_eur},
        "lignes": [cout_ligne(lg.id, (lg.poste_a.lat, lg.poste_a.lon), (lg.poste_b.lat, lg.poste_b.lon), p).to_dict()
                   for lg in corps.lignes],
    }
