"""Simulation de consignations, seconde perte et comparaison de deux situations."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request

from ...core.cout_lignes import ParametresCout, cout_ligne
from ..deps import service
from ..schemas import CompareIn, CoutLignesIn, SecondePerteIn, SituationIn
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


@router.post("/simulation/cout-lignes", summary="Coût de construction estimé de lignes HTB (aérien, souterrain)")
def cout_lignes(request: Request, corps: CoutLignesIn) -> dict[str, Any]:
    p = ParametresCout.depuis_config(request.app.state.cfg.get("cout_lignes"))
    return {
        "hypotheses": {"sinuosite": p.sinuosite, "aerien_eur_km": p.aerien_eur_km,
                       "souterrain_eur_km": p.souterrain_eur_km, "cellule_eur": p.cellule_eur},
        "lignes": [cout_ligne(lg.id, (lg.poste_a.lat, lg.poste_a.lon), (lg.poste_b.lat, lg.poste_b.lon), p).to_dict()
                   for lg in corps.lignes],
    }
