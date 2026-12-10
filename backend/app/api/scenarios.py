"""Scénarios de catastrophe naturelle (appelés par le formulaire ou le chat du frontend)."""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends

from ..deps import scenarios
from ..schemas import ScenarioIn
from ..services.scenarios import ParametresScenario, ServiceScenarios

router = APIRouter(tags=["scénarios"])
Scenarios = Annotated[ServiceScenarios, Depends(scenarios)]


@router.post("/scenarios", summary="Simule une catastrophe (tempête, incendie, inondation) et l'enregistre")
def creer(s: Scenarios, corps: ScenarioIn) -> dict[str, Any]:
    defauts = s.cfg["defauts"][corps.type]
    date = corps.date_heure or (datetime.fromisoformat(s.cfg["date_defaut"]) if s.cfg.get("date_defaut")
                                else datetime.now())
    return s.simuler(ParametresScenario(
        type=corps.type, centre=s.resoudre_lieu(corps.lieu), lieu=corps.lieu, date_heure=date,
        rayon_km=corps.rayon_km or defauts["rayon_km"],
        intensite=(corps.intensite or defauts.get("intensite")) if corps.type == "tempete" else None,
        cap_deg=corps.cap_deg if corps.cap_deg is not None else defauts.get("cap_deg", 40),
        vitesse_kmh=corps.vitesse_kmh or defauts.get("vitesse_kmh", 25), duree_h=corps.duree_h or defauts.get(
            "duree_h", 12), mode_meteo=corps.mode_meteo, nom=corps.nom, auteur=corps.auteur))


@router.get("/scenarios", summary="Liste des scénarios enregistrés (synthèse)")
def lister(s: Scenarios) -> list[dict[str, Any]]:
    return s.lister()


@router.get("/scenarios/zones", summary="Lieux reconnus (villes) et valeurs par défaut")
def zones(s: Scenarios) -> dict[str, Any]:
    return {"zones": s.cfg["zones"], "defauts": s.cfg["defauts"],
            "centres_intervention": s.cfg["circulation"]["centres_intervention"]}


@router.get("/scenarios/{scenario_id}", summary="Détail d'un scénario : ouvrages perdus, résultat, trajets")
def lire(s: Scenarios, scenario_id: int) -> dict[str, Any]:
    return s.lire(scenario_id)

