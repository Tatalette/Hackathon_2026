"""Communes de Corse (référentiel public geo.api.gouv.fr), pour la carte et la recherche de lieux."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request

from ...data.communes import Commune, CommunesIndisponibles, CommunesRepository
from ..errors import ErreurApi

router = APIRouter(prefix="/communes", tags=["communes"])

_A_IMPORTER = "Communes absentes de la base. Lancer : uv run python scripts/import_communes.py"


def _repo(request: Request) -> CommunesRepository:
    return request.app.state.communes


Repo = Annotated[CommunesRepository, Depends(_repo)]


def _feature(c: Commune) -> dict[str, Any]:
    props = {"kind": "commune", "id": c.code_insee, **c.en_dict()}
    del props["lat"], props["lon"]
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [c.lon, c.lat]}, "properties": props}


@router.get("", summary="Communes en GeoJSON (point = mairie), les plus peuplées d'abord")
def communes(
    repo: Repo,
    population_min: Annotated[int, Query(ge=0, description="Population minimale")] = 0,
    departement: Annotated[str | None, Query(pattern="^(2A|2B|2a|2b)$")] = None,
) -> dict[str, Any]:
    try:
        liste = repo.lister(population_min, departement)
    except CommunesIndisponibles as e:
        raise ErreurApi("COMMUNES_ABSENTES", _A_IMPORTER, 503) from e
    return {"type": "FeatureCollection", "features": [_feature(c) for c in liste]}


@router.get("/recherche", summary="Recherche par nom (sans accents ni tirets) ou code postal")
def recherche(
    repo: Repo,
    q: Annotated[str, Query(min_length=1, max_length=80)],
    limite: Annotated[int, Query(ge=1, le=50)] = 10,
) -> list[dict[str, Any]]:
    try:
        return [c.en_dict() for c in repo.rechercher(q, limite)]
    except CommunesIndisponibles as e:
        raise ErreurApi("COMMUNES_ABSENTES", _A_IMPORTER, 503) from e


@router.get("/{code_insee}", summary="Une commune par son code INSEE (ex. 2A004)")
def commune(repo: Repo, code_insee: str) -> dict[str, Any]:
    try:
        c = repo.par_code(code_insee)
    except CommunesIndisponibles as e:
        raise ErreurApi("COMMUNES_ABSENTES", _A_IMPORTER, 503) from e
    if c is None:
        raise ErreurApi("COMMUNE_INCONNUE", f"Commune inconnue : {code_insee}", 404)
    return c.en_dict()
