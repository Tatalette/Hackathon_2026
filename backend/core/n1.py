"""Analyse N-1 : postes non alimentés, pertes simulées, points uniques de défaillance, chemins."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Callable, Iterable

from .models import AnalyseN1, Chemin, Element, PerteSimulee, PointUnique, TypeElement
from .topology import Reseau


def niveau_chemin(n: int, seuils: dict[str, int]) -> str:
    if n <= seuils.get("isole", 0):
        return "isole"
    if n <= seuils.get("fragile", 1):
        return "fragile"
    return "robuste"


def analyse_n1(
    reseau: Reseau,
    indisponibles: Iterable[Element],
    mw_postes: Callable[[list[str]], float] = lambda postes: 0.0,
    seuils_chemins: dict[str, int] | None = None,
    avec_chemins: bool = True,
) -> AnalyseN1:
    """Analyse exhaustive de la perte d'une ligne supplémentaire.

    ``mw_postes`` renvoie la consommation (MW) d'une liste de postes à la date étudiée.
    Complexité : ~50 parcours de graphe sur 37 nœuds, soit quelques millisecondes.
    """
    indisponibles = list(indisponibles)
    lignes_hs = reseau.lignes_hors_service(indisponibles)
    postes_hs = {e.id for e in indisponibles if e.type is TypeElement.JEU_DE_BARRES}
    sans_conso = {e.id for e in indisponibles if e.type is TypeElement.DISJONCTEUR_TRANSFO}

    tous = set(reseau.postes)
    alimentes = reseau.postes_alimentes(lignes_hs, postes_hs)
    non_alimentes = (tous - alimentes) | sans_conso

    # Perte de chaque circuit encore en service
    pertes: list[PerteSimulee] = []
    for ligne in reseau.lignes.values():
        if ligne.id in lignes_hs:
            continue
        perdus = sorted((tous - reseau.postes_alimentes(lignes_hs | {ligne.id}, postes_hs)) - non_alimentes)
        pertes.append(PerteSimulee(Element.ligne(ligne.id), perdus, mw_postes(perdus)))
    pertes.sort(key=lambda p: (-p.mw_perdus, -len(p.postes_perdus), p.element.id))

    # Points uniques de défaillance : liaisons à un seul circuit restant dont la perte coupe des postes
    circuits_en_service: dict[str, list[str]] = defaultdict(list)
    for ligne in reseau.lignes.values():
        if ligne.id not in lignes_hs:
            circuits_en_service[ligne.liaison].append(ligne.id)
    perdus_par_ligne = {p.element.id: p.postes_perdus for p in pertes}
    spof = [
        PointUnique(liaison, len(circuits), perdus_par_ligne[circuits[0]])
        for liaison, circuits in sorted(circuits_en_service.items())
        if len(circuits) == 1 and perdus_par_ligne.get(circuits[0])
    ]

    chemins: list[Chemin] = []
    if avec_chemins:  # calcul de flot plus coûteux : désactivable pour la frise annuelle
        seuils = seuils_chemins or {"isole": 0, "fragile": 1}
        disjoints = reseau.chemins_disjoints(lignes_hs)
        chemins = [
            Chemin(p, 0 if p in non_alimentes else n, niveau_chemin(0 if p in non_alimentes else n, seuils))
            for p, n in sorted(disjoints.items()) if p not in reseau.sources
        ]

    return AnalyseN1(
        elements_indisponibles=indisponibles,
        postes_non_alimentes=sorted(non_alimentes),
        pertes_simulees=pertes,
        points_uniques_defaillance=spof,
        chemins=chemins,
    )
