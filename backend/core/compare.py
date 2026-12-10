"""Différences entre deux situations du réseau."""

from __future__ import annotations

from .models import Alerte, EtatReseau


def comparer(etat_a: EtatReseau, etat_b: EtatReseau, postes_a: dict[str, bool], postes_b: dict[str, bool],
             alertes_a: list[Alerte], alertes_b: list[Alerte]) -> dict:
    """Lignes et postes dont l'état change, alertes apparues et levées entre A et B."""
    lignes_a = {lg.id: lg.etat for lg in etat_a.lignes}
    lignes_b = {lg.id: lg.etat for lg in etat_b.lignes}
    ids_a = {a.id: a for a in alertes_a}
    ids_b = {a.id: a for a in alertes_b}
    return {
        "lignes_changees": [{"id": i, "etat_a": lignes_a.get(i), "etat_b": lignes_b.get(i)}
                            for i in sorted(set(lignes_a) | set(lignes_b)) if lignes_a.get(i) != lignes_b.get(i)],
        "postes_changes": [{"id": p, "alimente_a": postes_a.get(p), "alimente_b": postes_b.get(p)}
                           for p in sorted(set(postes_a) | set(postes_b)) if postes_a.get(p) != postes_b.get(p)],
        "alertes_nouvelles": [ids_b[i] for i in ids_b if i not in ids_a],
        "alertes_levees": [ids_a[i] for i in ids_a if i not in ids_b],
    }
