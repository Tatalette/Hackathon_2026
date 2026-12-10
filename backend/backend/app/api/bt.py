"""API du réseau moyenne tension (HTA, 20 kV) — données fictives générées."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ...data.bt_repository import BTRepository

router = APIRouter(prefix="/hta", tags=["moyenne tension"])


def _repo(request: Request) -> BTRepository:
    repo = request.app.state.bt_repo
    if repo is None:
        raise HTTPException(503, "Base HTA non disponible. Lancer : python -c \"from backend.data.generate_bt import peupler_base; peupler_base()\"")
    return repo


Repo = Annotated[BTRepository, Depends(_repo)]


@router.get("/stats", summary="Statistiques globales du réseau HTA")
def stats(repo: Repo) -> dict[str, Any]:
    return repo.stats()


@router.get("/postes", summary="Postes sources HTA (transformateurs HTB/HTA)")
def postes_hta(repo: Repo, poste_htb: str | None = None) -> list[dict[str, Any]]:
    return repo.postes_hta(poste_htb)


@router.get("/departs", summary="Départs HTA")
def departs(repo: Repo, poste_hta_id: str | None = None) -> list[dict[str, Any]]:
    return repo.departs(poste_hta_id)


@router.get("/lignes", summary="Lignes (tronçons) HTA")
def lignes(repo: Repo, depart_id: str | None = None) -> list[dict[str, Any]]:
    return repo.lignes(depart_id)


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
