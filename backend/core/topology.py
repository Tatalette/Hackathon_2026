"""Topologie : parsing des noms de lignes et graphe du réseau (nx.MultiGraph)."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass

import networkx as nx

from .models import Element, Ligne, Poste, TypeElement

#: EXTREMITE_A-EXTREMITE_B avec suffixe de circuit facultatif (_A, _B, ...)
LINE_RE = re.compile(r"^(?P<a>[^-_]+)-(?P<b>[^-_]+)(?:_(?P<circuit>[A-Z]))?$")


def parser_ligne(nom: str, alias: dict[str, str] | None = None, tension_kv: int = 90) -> Ligne:
    """Construit une Ligne à partir de son nom, en appliquant les alias d'extrémités (H2).

    >>> parser_ligne("Poste11-Poste21_A").liaison
    'Poste11-Poste21'
    """
    m = LINE_RE.match(nom)
    if not m:
        raise ValueError(f"Nom de ligne invalide : {nom!r}")
    alias = alias or {}
    a, b, circuit = alias.get(m["a"], m["a"]), alias.get(m["b"], m["b"]), m["circuit"]
    nom_corrige = f"{a}-{b}" + (f"_{circuit}" if circuit else "")
    return Ligne(id=nom_corrige, poste_a=a, poste_b=b, circuit=circuit,
                 liaison="-".join(sorted((a, b))), tension_kv=tension_kv)


def renommer_ligne(nom: str, alias: dict[str, str]) -> str:
    """Nom de ligne après application des alias (identique si aucun alias ne s'applique)."""
    return parser_ligne(nom, alias).id if alias else nom


@dataclass(frozen=True)
class Reseau:
    """Référentiel statique : postes et lignes."""

    postes: dict[str, Poste]
    lignes: dict[str, Ligne]

    @property
    def sources(self) -> frozenset[str]:
        return frozenset(p.id for p in self.postes.values() if p.is_source)

    def lignes_du_poste(self, poste: str) -> list[str]:
        return [lg.id for lg in self.lignes.values() if poste in (lg.poste_a, lg.poste_b)]

    def lignes_hors_service(self, elements: Iterable[Element]) -> set[str]:
        """Lignes ouvertes par une liste d'éléments indisponibles (H12)."""
        hs: set[str] = set()
        for e in elements:
            if e.type in (TypeElement.LIGNE, TypeElement.DISJONCTEUR_LIGNE):
                hs.add(e.id)
            elif e.type is TypeElement.JEU_DE_BARRES:
                hs.update(self.lignes_du_poste(e.id))
        return hs

    def graphe(self, lignes_hs: Iterable[str] = ()) -> nx.MultiGraph:
        """Graphe des lignes en service. Les circuits _A/_B restent deux arêtes distinctes."""
        exclues = set(lignes_hs)
        g = nx.MultiGraph()
        g.add_nodes_from(self.postes)
        for lg in self.lignes.values():
            if lg.id not in exclues:
                g.add_edge(lg.poste_a, lg.poste_b, key=lg.id)
        return g

    def postes_alimentes(self, lignes_hs: Iterable[str] = (), postes_hs: Iterable[str] = ()) -> set[str]:
        """Postes reliés à au moins une source. Sans source déclarée : plus grande composante."""
        g = self.graphe(lignes_hs)
        g.remove_nodes_from(set(postes_hs))
        composantes = list(nx.connected_components(g))
        if not composantes:
            return set()
        if not self.sources:
            return set(max(composantes, key=len))
        return set().union(*(c for c in composantes if c & self.sources))

    def chemins_disjoints(self, lignes_hs: Iterable[str] = ()) -> dict[str, int]:
        """Nombre de chemins arête-disjoints entre chaque poste et l'ensemble des sources.

        Calcul par flot maximal : capacité d'une liaison = nombre de circuits en service.
        """
        g = self.graphe(lignes_hs)
        sources = self.sources or {max(dict(g.degree()).items(), key=lambda t: t[1])[0]}
        flux = nx.DiGraph()
        for a, b in {tuple(sorted(e)) for e in g.edges()}:
            capacite = g.number_of_edges(a, b)
            flux.add_edge(a, b, capacity=capacite)
            flux.add_edge(b, a, capacity=capacite)
        super_source = "__SOURCES__"
        for s in sources:
            flux.add_edge(super_source, s, capacity=float("inf"))
        resultat = {}
        for poste in self.postes:
            if poste in sources:
                resultat[poste] = len(self.lignes)  # une source est toujours alimentée
            elif poste not in flux:
                resultat[poste] = 0
            else:
                resultat[poste] = int(nx.maximum_flow_value(flux, super_source, poste))
        return resultat
