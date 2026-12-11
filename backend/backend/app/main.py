"""Application FastAPI. Lancement : ``uv run uvicorn backend.app.main:app --reload``.

Documentation interactive (contrat partagé avec le frontend) : http://localhost:8000/docs
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from ..config import chemin, get_config
from ..data.bt_repository import BTRepository
from ..data.communes import CommunesRepository
from ..data.db import connecter, ouvrir_lecture_config
from ..data.repository import Repository
from ..data.simulation_repo import SimulationRepository
from .api import (
    alertes,
    bt,
    charges,
    communes,
    comparaison,
    consignations,
    courant,
    instantanes,
    meteo,
    network,
    reports,
    scenarios,
    simulation,
    timeline,
)
from .deps import verifier_cle
from .errors import installer_gestionnaires
from .services.charges import ServiceCharges
from .services.circulation import ServiceCirculation
from .services.comparaison import ServiceComparaison
from .services.hta import ServiceHTA
from .services.impact_meteo import ServiceImpactMeteo
from .services.instantanes import ServiceInstantanes
from .services.meteo import ServiceMeteo
from .services.rapports import ServiceRapports
from .services.reseau import ServiceReseau
from .services.scenarios import ServiceScenarios
from .services.surcharges import ServiceSurcharges


def creer_app(cfg: dict[str, Any] | None = None) -> FastAPI:
    cfg = cfg or get_config()

    @asynccontextmanager
    async def cycle_de_vie(app: FastAPI) -> AsyncIterator[None]:
        # Météo : mise à jour horaire d'hier à j+5 et complément de l'historique (m-3), en tâche de fond.
        if cfg.get("meteo", {}).get("maj_automatique", True):
            app.state.meteo.demarrer()
        yield
        app.state.meteo.arreter()

    app = FastAPI(
        lifespan=cycle_de_vie,
        title="HTB Corse – API",
        version="0.2.0",
        description="Visualisation temporelle du réseau HTB corse et analyse N-1 (prototype pédagogique).",
        dependencies=[Depends(verifier_cle)],
    )
    app.add_middleware(CORSMiddleware, allow_origins=cfg["api"]["cors_origins"],
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type", "X-API-Key"])
    installer_gestionnaires(app)

    repo = Repository(lambda: ouvrir_lecture_config(cfg))  # principale + historique, lecture seule
    app.state.cfg = cfg
    app.state.service = ServiceReseau(repo, cfg)
    app.state.rapports = ServiceRapports(app.state.service, chemin(cfg["paths"]["reports_dir"]))
    app.state.surcharges = ServiceSurcharges(app.state.service, cfg)
    app.state.charges = ServiceCharges(app.state.surcharges, cfg)
    app.state.meteo = ServiceMeteo(app.state.surcharges, cfg)
    base_simulation = chemin(cfg["paths"]["database_simulation"])
    depot_simulation = SimulationRepository(lambda: connecter(base_simulation))  # seule base en écriture
    app.state.depot_simulation = depot_simulation
    repo.brancher_saisies(depot_simulation)  # consignations saisies dans l'interface
    app.state.comparaison = ServiceComparaison(app.state.service, cfg, depot_simulation)
    app.state.scenarios = ServiceScenarios(app.state.service, app.state.meteo, depot_simulation,
                                           ServiceCirculation(cfg["simulation"]["circulation"]), cfg)
    app.state.instantanes = ServiceInstantanes(app.state.service, depot_simulation)

    base_principale = chemin(cfg["paths"]["database"])
    app.state.communes = CommunesRepository(lambda: connecter(base_principale, lecture_seule=True))
    base_bt = chemin(cfg["paths"].get("database_bt", "data/bt.db"))
    if base_bt.exists():
        app.state.bt_repo = BTRepository(lambda: connecter(base_bt, lecture_seule=False))
    else:
        app.state.bt_repo = None
    app.state.hta = ServiceHTA(app.state.bt_repo, cfg) if app.state.bt_repo else None
    app.state.impact = ServiceImpactMeteo(app.state.meteo, app.state.hta, cfg)

    for module in (network, charges, timeline, simulation, comparaison, consignations, reports, alertes, meteo,
                   scenarios, bt, communes, courant, instantanes):
        app.include_router(module.router)

    @app.get("/health", tags=["système"], summary="Vérification que l'API répond")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = creer_app()
