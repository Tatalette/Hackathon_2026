"""Application FastAPI. Lancement : ``uv run uvicorn backend.app.main:app --reload``.

Documentation interactive (contrat partagé avec le frontend) : http://localhost:8000/docs
"""

from __future__ import annotations

from typing import Any

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from ..config import chemin, get_config
from ..data.db import connecter
from ..data.repository import Repository
from .api import alertes, meteo, network, reports, simulation, timeline
from .deps import verifier_cle
from .errors import installer_gestionnaires
from .services.meteo import ServiceMeteo
from .services.rapports import ServiceRapports
from .services.reseau import ServiceReseau
from .services.surcharges import ServiceSurcharges


def creer_app(cfg: dict[str, Any] | None = None) -> FastAPI:
    cfg = cfg or get_config()
    app = FastAPI(
        title="HTB Corse – API",
        version="0.2.0",
        description="Visualisation temporelle du réseau HTB corse et analyse N-1 (prototype pédagogique).",
        dependencies=[Depends(verifier_cle)],
    )
    app.add_middleware(CORSMiddleware, allow_origins=cfg["api"]["cors_origins"],
                       allow_methods=["GET", "POST"], allow_headers=["Content-Type", "X-API-Key"])
    installer_gestionnaires(app)

    base = chemin(cfg["paths"]["database"])
    repo = Repository(lambda: connecter(base, lecture_seule=True))
    app.state.cfg = cfg
    app.state.service = ServiceReseau(repo, cfg)
    app.state.rapports = ServiceRapports(app.state.service, chemin(cfg["paths"]["reports_dir"]))
    app.state.surcharges = ServiceSurcharges(app.state.service, cfg)
    app.state.meteo = ServiceMeteo(app.state.surcharges, cfg)

    for module in (network, timeline, simulation, reports, alertes, meteo):
        app.include_router(module.router)

    @app.get("/health", tags=["système"], summary="Vérification que l'API répond")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = creer_app()
