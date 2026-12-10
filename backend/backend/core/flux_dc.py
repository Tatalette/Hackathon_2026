"""Répartition des transits par flux DC (« DC load flow »).

Approximation linéaire standard des études N-1 rapides : tensions à 1 p.u., résistances
négligées, petits angles. Le transit d'une ligne vaut (θa − θb) / x ; on résout B·θ = P, où B est
la matrice des susceptances et P le bilan injection − consommation de chaque poste.

Le réseau est traité îlot par îlot (composantes connexes des lignes en service) :
- un îlot qui contient au moins un poste source est équilibré : ses sources produisent
  exactement sa consommation, au prorata de leurs parts ;
- un îlot sans source n'est pas alimenté : ses postes sont signalés et ses transits sont nuls.

Le transit est positif dans le sens ``poste_a`` → ``poste_b``.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

import numpy as np

from .topology import Reseau

S_BASE_MVA = 100.0


@dataclass(frozen=True)
class LigneElectrique:
    """Un circuit avec ses caractéristiques électriques (fictives tant qu'EDF ne les fournit pas)."""

    id: str
    poste_a: str
    poste_b: str
    reactance_pu: float     # base 100 MVA, 90 kV
    capacite_mw: float      # transit maximal admissible


@dataclass(frozen=True)
class ResultatFlux:
    flux_mw: dict[str, float]               # transit signé de chaque ligne
    postes_non_alimentes: tuple[str, ...]   # postes d'îlots sans source
    charge_coupee_mw: float
    production_mw: dict[str, float]         # injection retenue pour chaque source


class ParametresManquants(ValueError):
    """Une ligne du réseau n'a pas de réactance ou de capacité."""


def lignes_electriques(reseau: Reseau, parametres: Mapping[str, tuple[float, float]]) -> list[LigneElectrique]:
    """Associe à chaque ligne du référentiel sa ``(réactance_pu, capacité_mw)``."""
    manquantes = sorted(set(reseau.lignes) - set(parametres))
    if manquantes:
        raise ParametresManquants(f"paramètres électriques manquants pour {manquantes} "
                                  "(scripts/generate_line_params.py)")
    return [LigneElectrique(lg.id, lg.poste_a, lg.poste_b, *parametres[lg.id]) for lg in reseau.lignes.values()]


def _ilots(postes: Iterable[str], lignes: Iterable[LigneElectrique]) -> list[list[str]]:
    """Composantes connexes (union-find), dans l'ordre stable des postes."""
    parent = {p: p for p in postes}

    def racine(p: str) -> str:
        while parent[p] != p:
            parent[p] = parent[parent[p]]
            p = parent[p]
        return p

    for lg in lignes:
        ra, rb = racine(lg.poste_a), racine(lg.poste_b)
        if ra != rb:
            parent[rb] = ra
    groupes: dict[str, list[str]] = {}
    for p in parent:
        groupes.setdefault(racine(p), []).append(p)
    return list(groupes.values())


def calcul_flux(
    postes: Sequence[str],
    lignes: Sequence[LigneElectrique],
    en_service: Iterable[str],
    charges_mw: Mapping[str, float],
    sources: Mapping[str, float],
) -> ResultatFlux:
    """Transits de chaque ligne pour une configuration.

    Args:
        postes: identifiants de tous les postes.
        lignes: toutes les lignes, en service ou non.
        en_service: identifiants des lignes en service.
        charges_mw: consommation de chaque poste (un poste absent consomme 0).
        sources: postes d'injection et leur part relative de la production.
    """
    actives = set(en_service)
    lignes_actives = [lg for lg in lignes if lg.id in actives]
    flux = {lg.id: 0.0 for lg in lignes}
    production: dict[str, float] = {}
    non_alimentes: list[str] = []

    for ilot in _ilots(postes, lignes_actives):
        membres = set(ilot)
        sources_ilot = {s: w for s, w in sources.items() if s in membres}
        if not sources_ilot:
            non_alimentes.extend(ilot)
            continue
        charge_ilot = sum(charges_mw.get(p, 0.0) for p in ilot)
        total_w = sum(sources_ilot.values())
        for s, w in sources_ilot.items():
            production[s] = charge_ilot * w / total_w
        if len(ilot) == 1:
            continue

        index = {p: i for i, p in enumerate(ilot)}
        n = len(ilot)
        b = np.zeros((n, n))
        internes = [lg for lg in lignes_actives if lg.poste_a in membres]
        for lg in internes:
            i, j, y = index[lg.poste_a], index[lg.poste_b], 1.0 / lg.reactance_pu
            b[i, i] += y
            b[j, j] += y
            b[i, j] -= y
            b[j, i] -= y

        p = np.array([production.get(x, 0.0) - charges_mw.get(x, 0.0) for x in ilot]) / S_BASE_MVA
        bilan = index[next(iter(sources_ilot))]  # nœud de référence (angle nul)
        garde = [k for k in range(n) if k != bilan]
        theta = np.zeros(n)
        theta[garde] = np.linalg.solve(b[np.ix_(garde, garde)], p[garde])
        for lg in internes:
            flux[lg.id] = (theta[index[lg.poste_a]] - theta[index[lg.poste_b]]) / lg.reactance_pu * S_BASE_MVA

    return ResultatFlux(flux, tuple(sorted(non_alimentes)),
                        sum(charges_mw.get(p, 0.0) for p in non_alimentes), production)
