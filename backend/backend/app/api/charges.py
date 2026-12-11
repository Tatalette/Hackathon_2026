"""Charge des lignes HTB (couleur jaune → rouge) et déclenchements en cascade par surcharge."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from ..deps import charges
from ..schemas import ChargesIn
from ..services.charges import ServiceCharges

router = APIRouter(tags=["réseau"])
Service = Annotated[ServiceCharges, Depends(charges)]


@router.post("/network/charges", summary="Charge de chaque ligne (flux DC) et déclenchements en cascade")
def charges_lignes(s: Service, corps: ChargesIn) -> dict[str, Any]:
    """Transit recalculé / capacité de chaque ligne en service à cette date-heure (réseau réel, ou
    réseau du mode simulation si ``reseau`` est fourni). Une ligne critique est déclenchée et les
    transits sont recalculés sans elle, en cascade. Paramètres électriques fictifs."""
    return s.calculer(corps.datetime, corps.reseau.model_dump() if corps.reseau else None)
