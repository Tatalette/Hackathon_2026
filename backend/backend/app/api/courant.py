"""Courant : lecture d'une question sur la carte par un LLM (préparé, non activé)."""

from fastapi import APIRouter

from ..services.courant import SpecIn, SpecVisualisation, generer_spec

router = APIRouter(prefix="/courant", tags=["courant"])


@router.post("/spec", summary="Question → ce que la carte doit montrer (moteur LLM, désactivé par défaut)",
             responses={503: {"description": "Moteur LLM non activé ou indisponible"}})
def spec(corps: SpecIn) -> SpecVisualisation:
    """Le LLM choisit l'intention (réseau, vent, état, lieu) et écrit les textes ; la réponse est
    validée par le schéma ``SpecVisualisation``. Les chiffres viennent des ``faits`` envoyés par le
    front, jamais du modèle. Répond 503 tant que ``COURANT_LLM_ACTIF`` n'est pas ``true``."""
    return generer_spec(corps)
