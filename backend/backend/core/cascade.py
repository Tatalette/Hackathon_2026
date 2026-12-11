"""Charge des lignes et déclenchements en cascade par surcharge (flux DC).

La charge d'une ligne est |transit| / capacité. Une ligne dont la charge atteint le seuil critique
est considérée comme déclenchée (protection) : elle passe hors service et les transits sont
recalculés sans elle. On déclenche d'abord la ligne la plus chargée, puis on recommence jusqu'à ce
qu'aucune ligne en service ne soit critique. Les postes isolés par les déclenchements sont coupés.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from .flux_dc import LigneElectrique, ResultatFlux, calcul_flux


@dataclass(frozen=True)
class ChargeLigne:
    id: str
    transit_mw: float       # transit final (0 pour une ligne déclenchée)
    capacite_mw: float
    taux: float             # charge finale, ou charge au moment du déclenchement
    declenchee: bool


@dataclass(frozen=True)
class ResultatCascade:
    lignes: dict[str, ChargeLigne]          # lignes en service au départ (déclenchées comprises)
    declenchements: tuple[str, ...]         # dans l'ordre
    postes_coupes: tuple[str, ...]          # alimentés au départ, isolés par les déclenchements
    flux: ResultatFlux                      # transits après la cascade


def cascade_surcharges(postes: Sequence[str], lignes: Sequence[LigneElectrique], en_service: Iterable[str],
                       charges_mw: Mapping[str, float], sources: Mapping[str, float],
                       critique: float = 1.0) -> ResultatCascade:
    """Transits, charges et déclenchements successifs des lignes critiques."""
    par_id = {lg.id: lg for lg in lignes}
    actives = [i for i in dict.fromkeys(en_service) if i in par_id]
    depart = calcul_flux(postes, lignes, actives, charges_mw, sources)
    resultat = depart
    declenchees: list[str] = []
    taux_declenchement: dict[str, float] = {}
    while True:
        taux = {i: abs(resultat.flux_mw.get(i, 0.0)) / par_id[i].capacite_mw for i in actives}
        critiques = [(t, i) for i, t in taux.items() if t >= critique]
        if not critiques:
            break
        t, pire = max(critiques)
        declenchees.append(pire)
        taux_declenchement[pire] = t
        actives.remove(pire)
        resultat = calcul_flux(postes, lignes, actives, charges_mw, sources)

    charges = {}
    for i in [*actives, *declenchees]:
        lg = par_id[i]
        if i in taux_declenchement:
            charges[i] = ChargeLigne(i, 0.0, lg.capacite_mw, taux_declenchement[i], True)
        else:
            f = abs(resultat.flux_mw.get(i, 0.0))
            charges[i] = ChargeLigne(i, f, lg.capacite_mw, f / lg.capacite_mw, False)
    avant = set(depart.postes_non_alimentes)
    coupes = tuple(p for p in resultat.postes_non_alimentes if p not in avant)
    return ResultatCascade(charges, tuple(declenchees), coupes, resultat)
