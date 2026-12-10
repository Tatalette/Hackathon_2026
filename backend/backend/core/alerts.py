"""Construction des alertes explicables à partir de l'analyse N-1 et du secours."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime

from .models import Alerte, AnalyseN1, Secours, StatutSecours
from .secours import DonneesSecours

Contraintes = Callable[[list[str]], list[dict]]


def niveau(secours: list[Secours]) -> str:
    """critique : au moins un poste sans secours suffisant ; majeur : reprise inconnue ; info : secours total."""
    statuts = {s.secours for s in secours}
    if statuts & {StatutSecours.NUL, StatutSecours.PARTIEL}:
        return "critique"
    if StatutSecours.INCONNU in statuts:
        return "majeur"
    return "info"


def _resume_secours(secours: list[Secours]) -> str:
    deficit = round(sum(s.deficit_mw or 0 for s in secours), 2)
    inconnus = [s.id for s in secours if s.secours is StatutSecours.INCONNU]
    morceaux = []
    if deficit:
        morceaux.append(f"déficit de reprise {deficit} MW")
    if inconnus:
        morceaux.append(f"reprise inconnue pour {', '.join(inconnus)}")
    return f" ({' ; '.join(morceaux)})" if morceaux else " (secours total)"


ORDRE = {"critique": 0, "majeur": 1, "info": 2}


def construire_alertes(
    analyse: AnalyseN1,
    date: datetime,
    secours: DonneesSecours,
    contraintes: Contraintes,
    reference: AnalyseN1 | None = None,
) -> list[Alerte]:
    """Alertes de la situation courante (postes déjà coupés) et de chaque perte simulée.

    ``reference`` est l'analyse du réseau complet à la même date : une perte qui coupe
    des postes en plus par rapport à elle est marquée ``due_aux_consignations``.
    """
    consignations = [e.to_dict() for e in analyse.elements_indisponibles]
    ids_consignes = [e.id for e in analyse.elements_indisponibles]
    alertes: list[Alerte] = []

    if analyse.postes_non_alimentes:
        sec = secours.evaluer_postes(analyse.postes_non_alimentes, date)
        alertes.append(Alerte(
            id="N-postes-non-alimentes",
            niveau=niveau(sec),
            cause={"consignations": consignations, "perte_simulee": None},
            postes_touches=sec,
            contraintes=contraintes(ids_consignes),
            message=(f"{', '.join(analyse.postes_non_alimentes)} déjà sans alimentation HTB "
                     f"({DonneesSecours.mw(sec)} MW){_resume_secours(sec)}."),
            due_aux_consignations=bool(consignations),
        ))

    pertes_reference = {p.element.id: set(p.postes_perdus) for p in (reference.pertes_simulees if reference else [])}
    for perte in analyse.pertes_simulees:
        if not perte.postes_perdus:
            continue
        sec = secours.evaluer_postes(perte.postes_perdus, date)
        contexte = f" (indisponibles : {', '.join(ids_consignes)})" if ids_consignes else ""
        alertes.append(Alerte(
            id=f"N1-{perte.element.id}",
            niveau=niveau(sec),
            cause={"consignations": consignations, "perte_simulee": perte.element.to_dict()},
            postes_touches=sec,
            contraintes=contraintes([*ids_consignes, perte.element.id]),
            message=(f"Si {perte.element.id} est perdue{contexte}, perte d'alimentation de "
                     f"{', '.join(perte.postes_perdus)} ({perte.mw_perdus} MW){_resume_secours(sec)}."),
            due_aux_consignations=reference is not None
            and set(perte.postes_perdus) - pertes_reference.get(perte.element.id, set()) != set(),
        ))

    alertes.sort(key=lambda a: (ORDRE[a.niveau], not a.due_aux_consignations, a.id))
    return alertes
