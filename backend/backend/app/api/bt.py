"""API du réseau moyenne tension (HTA, 20 kV) — données fictives générées."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from ...data.bt_repository import BTRepository
from ..services.hta import ServiceHTA

router = APIRouter(prefix="/hta", tags=["moyenne tension"])


def _repo(request: Request) -> BTRepository:
    repo = request.app.state.bt_repo
    if repo is None:
        raise HTTPException(503, "Base HTA non disponible. Lancer : uv run python scripts/generate_hta.py")
    return repo


Repo = Annotated[BTRepository, Depends(_repo)]


def _service(request: Request, repo: Repo) -> ServiceHTA:
    if getattr(request.app.state, "hta", None) is None:
        request.app.state.hta = ServiceHTA(repo, request.app.state.cfg)
    return request.app.state.hta


Service = Annotated[ServiceHTA, Depends(_service)]
Instant = Annotated[datetime, Query(alias="datetime", description="Date-heure (charges : profil horaire et semaine)")]


class ContingenceIn(BaseModel):
    ligne_id: str = Field(description="Tronçon HTA perdu, ex. LHTA-000012")
    datetime: datetime
    deja_hors_service: list[str] = Field(default_factory=list, description="Tronçons déjà hors service")


@router.get("/stats", summary="Statistiques globales du réseau HTA")
def stats(repo: Repo) -> dict[str, Any]:
    return repo.stats()


@router.get("/postes", summary="Postes sources HTA (transformateurs HTB/HTA)")
def postes_hta(repo: Repo, poste_htb: str | None = None) -> list[dict[str, Any]]:
    return repo.postes_hta(poste_htb)


@router.get("/departs", summary="Départs HTA")
def departs(repo: Repo, poste_hta_id: str | None = None) -> list[dict[str, Any]]:
    return repo.departs(poste_hta_id)


@router.get("/lignes", summary="Lignes (tronçons) HTA, par départ ou par commune desservie")
def lignes(repo: Repo, depart_id: str | None = None, commune_insee: str | None = None) -> list[dict[str, Any]]:
    return repo.lignes(depart_id, commune_insee)


@router.get("/postes-distribution", summary="Postes de distribution HTA/BT")
def postes_distribution(repo: Repo, ligne_id: str | None = None) -> list[dict[str, Any]]:
    return repo.postes_distribution(ligne_id)


@router.get("/etat", summary="État des lignes HTA à une date-heure")
def etat(repo: Repo, datetime_: Annotated[datetime, Query(alias="datetime")]) -> list[dict[str, Any]]:
    return repo.etat_a(datetime_)


@router.get("/incidents", summary="Incidents / coupures HTA")
def incidents(repo: Repo, debut: datetime | None = None, fin: datetime | None = None) -> list[dict[str, Any]]:
    return repo.incidents(debut, fin)


@router.get("/incidents/par-cause", summary="Incidents agrégés par cause")
def incidents_par_cause(repo: Repo) -> list[dict[str, Any]]:
    return repo.incidents_par_cause()


@router.get("/lignes-critiques", summary="Lignes HTA en surcharge (charge > seuil)")
def lignes_critiques(repo: Repo, seuil: float = 80) -> list[dict[str, Any]]:
    return repo.lignes_critiques(seuil)


@router.get("/bouclages", summary="Bouclages entre départs (normalement ouverts)")
def bouclages(repo: Repo, depart_id: str | None = None) -> list[dict[str, Any]]:
    return repo.bouclages(depart_id)


@router.get("/departs/{depart_id}/tensions", summary="Profil de tension et de charge d'un départ (calculé)")
def tensions_depart(service: Service, depart_id: str, instant: Instant,
                    hors_service: Annotated[list[str] | None, Query(description="Tronçons hors service")] = None
                    ) -> dict[str, Any]:
    return service.profil_depart(depart_id, instant, hors_service)


@router.post("/contingence", summary="Perte d'un tronçon : coupure, reprise par bouclage, tensions avant/après")
def contingence(service: Service, corps: ContingenceIn) -> dict[str, Any]:
    return service.contingence(corps.ligne_id, corps.datetime, corps.deja_hors_service)


@router.get("/n1", summary="Perte de chaque tronçon d'un départ ou d'un poste source, du plus grave au moins grave")
def n1(service: Service, instant: Instant, depart_id: str | None = None,
       poste_hta_id: str | None = None) -> dict[str, Any]:
    return service.n1(instant, depart_id, poste_hta_id)
