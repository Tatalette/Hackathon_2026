"""Alertes de surcharge (flux DC, N-1) sur une période, avec envoi éventuel par mail."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from ..deps import surcharges
from ..schemas import AlertesIn
from ..services.surcharges import ServiceSurcharges

router = APIRouter(tags=["alertes"])
Service = Annotated[ServiceSurcharges, Depends(surcharges)]


@router.post("/alertes/run", summary="Surcharges et coupures créées par les indisponibilités sur une période")
def lancer_alertes(s: Service, corps: AlertesIn) -> dict[str, Any]:
    """Pour chaque heure de ``[datetime, datetime + horizon_h]`` : transits par flux DC (paramètres de
    lignes fictifs), puis perte simulée de chaque ligne en service. Ne remonte que les risques créés
    par les indisponibilités (données + ``consignations``). Avec ``envoyer_mail``, les alertes
    jamais envoyées partent par mail (SMTP, repli en fichier .eml)."""
    return s.executer(corps.datetime, corps.horizon_h, corps.elements(), corps.envoyer_mail, corps.forcer).en_dict()
