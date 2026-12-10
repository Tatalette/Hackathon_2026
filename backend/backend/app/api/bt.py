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


@router.get("/geometrie", summary="GeoJSON des tronçons HTA (tracés sur la carte)")
def geometrie_geojson(repo: Repo) -> dict[str, Any]:
    return repo.geometrie_geojson()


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


# -- CRUD postes HTA -------------------------------------------------------

class PosteHtaIn(BaseModel):
    id: str = Field(description="Identifiant unique, ex. PHTA-Poste01-03")
    poste_htb_id: str
    tension_kv: float = 20
    puissance_mva: float
    lat: float | None = None
    lon: float | None = None


@router.post("/postes", summary="Ajouter un poste source HTA", status_code=201)
def creer_poste_hta(repo: Repo, body: PosteHtaIn) -> dict[str, Any]:
    return repo.creer_poste_hta(body.model_dump())


@router.delete("/postes/{poste_id}", summary="Supprimer un poste source HTA")
def supprimer_poste_hta(repo: Repo, poste_id: str) -> dict[str, str]:
    if not repo.supprimer_poste_hta(poste_id):
        raise HTTPException(404, f"Poste HTA {poste_id} introuvable")
    return {"status": "supprimé", "id": poste_id}


# -- CRUD lignes HTA -------------------------------------------------------

class LigneHtaIn(BaseModel):
    id: str = Field(description="Identifiant unique, ex. LHTA-999001")
    depart_id: str
    origine: str
    extremite: str
    longueur_km: float
    section_mm2: float
    materiau: str = Field(pattern="^(cuivre|aluminium)$")
    aerien: int = 1
    tension_kv: float = 20
    capacite_mva: float
    extremite_lat: float | None = None
    extremite_lon: float | None = None


@router.post("/lignes", summary="Ajouter un tronçon HTA", status_code=201)
def creer_ligne_hta(repo: Repo, body: LigneHtaIn) -> dict[str, Any]:
    return repo.creer_ligne_hta(body.model_dump())


@router.delete("/lignes/{ligne_id}", summary="Supprimer un tronçon HTA")
def supprimer_ligne_hta(repo: Repo, ligne_id: str) -> dict[str, str]:
    if not repo.supprimer_ligne_hta(ligne_id):
        raise HTTPException(404, f"Ligne HTA {ligne_id} introuvable")
    return {"status": "supprimé", "id": ligne_id}


# -- Groupes électrogènes -------------------------------------------------

class GroupeIn(BaseModel):
    id: str = Field(description="Identifiant unique, ex. GE-0100")
    poste_htb_id: str
    nom: str
    puissance_kw: float
    type_carburant: str = Field(pattern="^(diesel|gaz|fioul)$")
    autonomie_h: float
    mobile: int = 0
    etat: str = "disponible"
    lat: float | None = None
    lon: float | None = None


class GroupeUpdate(BaseModel):
    nom: str | None = None
    puissance_kw: float | None = None
    type_carburant: str | None = Field(default=None, pattern="^(diesel|gaz|fioul)$")
    autonomie_h: float | None = None
    mobile: int | None = None
    etat: str | None = None
    lat: float | None = None
    lon: float | None = None


@router.get("/groupes-electrogenes", summary="Groupes électrogènes de secours")
def groupes_electrogenes(repo: Repo, poste_htb: str | None = None) -> list[dict[str, Any]]:
    return repo.groupes_electrogenes(poste_htb)


@router.get("/groupes-electrogenes/{ge_id}", summary="Détail d'un groupe électrogène")
def groupe_electrogene(repo: Repo, ge_id: str) -> dict[str, Any]:
    ge = repo.groupe_electrogene(ge_id)
    if not ge:
        raise HTTPException(404, f"Groupe électrogène {ge_id} introuvable")
    return ge


@router.post("/groupes-electrogenes", summary="Ajouter un groupe électrogène", status_code=201)
def creer_groupe(repo: Repo, body: GroupeIn) -> dict[str, Any]:
    return repo.creer_groupe_electrogene(body.model_dump())


@router.put("/groupes-electrogenes/{ge_id}", summary="Modifier un groupe électrogène")
def modifier_groupe(repo: Repo, ge_id: str, body: GroupeUpdate) -> dict[str, Any]:
    data = {k: v for k, v in body.model_dump().items() if v is not None}
    if not data:
        raise HTTPException(400, "Aucun champ à modifier")
    result = repo.modifier_groupe_electrogene(ge_id, data)
    if not result:
        raise HTTPException(404, f"Groupe électrogène {ge_id} introuvable")
    return result


@router.delete("/groupes-electrogenes/{ge_id}", summary="Supprimer un groupe électrogène")
def supprimer_groupe(repo: Repo, ge_id: str) -> dict[str, str]:
    if not repo.supprimer_groupe_electrogene(ge_id):
        raise HTTPException(404, f"Groupe électrogène {ge_id} introuvable")
    return {"status": "supprimé", "id": ge_id}
