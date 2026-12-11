"""Courant : lecture d'une question sur la carte par un LLM (préparé, non activé)."""

from typing import Annotated

from fastapi import APIRouter, Depends

from ..deps import service
from ..services.courant import AskIn, AskResponse, SpecIn, SpecVisualisation, generer_ask, generer_spec
from ..services.reseau import ServiceReseau

router = APIRouter(prefix="/courant", tags=["courant"])
Service = Annotated[ServiceReseau, Depends(service)]


@router.post("/spec", summary="Question → ce que la carte doit montrer (moteur LLM, désactivé par défaut)",
             responses={503: {"description": "Moteur LLM non activé ou indisponible"}})
def spec(corps: SpecIn) -> SpecVisualisation:
    """Le LLM choisit l'intention (réseau, vent, état, lieu) et écrit les textes ; la réponse est
    validée par le schéma ``SpecVisualisation``. Les chiffres viennent des ``faits`` envoyés par le
    front, jamais du modèle. Répond 503 tant que ``COURANT_LLM_ACTIF`` n'est pas ``true``."""
    return generer_spec(corps)


@router.post("/ask", summary="Question enrichie par la base de données → réponse complète du LLM",
             responses={503: {"description": "Moteur LLM non activé ou indisponible"}})
def ask(s: Service, corps: AskIn) -> AskResponse:
    """Le backend calcule l'état complet (N-1, alertes, secours, événements) puis envoie tout
    au LLM qui rédige la réponse. Les chiffres viennent de la base, jamais du modèle."""
    return generer_ask(corps, s)
