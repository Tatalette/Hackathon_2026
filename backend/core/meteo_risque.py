"""Probabilité de déclenchement des ouvrages sous les vents violents et les orages.

Modèle de **courbes de fragilité** (paramètres pédagogiques, à calibrer sur l'historique d'incidents) :

* **vent** : la probabilité de défaut par kilomètre et par heure croît avec la rafale selon une courbe
  logistique : ``p_vent(r) = p_max / (1 + exp(-(r - r50) / largeur))``. ``r50`` est la rafale qui
  donne la moitié du maximum ; une ligne HTB sur pylônes résiste mieux qu'une ligne HTA sur poteaux
  (chutes d'arbres, branches) ;
* **orage** : la foudre ajoute une probabilité constante par kilomètre et par heure passés dans la
  cellule, multipliée en cas de grêle (orage « critique ») ;
* **longueur** : la ligne est échantillonnée tous les ``pas`` km ; chaque point représente un morceau
  de ligne soumis aux conditions locales. Les taux de défaut s'additionnent le long de la ligne :
  ``P(heure) = 1 − exp(−Σ λ(point) × longueur du morceau)`` avec ``λ = −ln(1 − p)`` ;
* **durée** : sur plusieurs heures, ``P = 1 − Π (1 − P(heure))``.

Un câble souterrain n'est sensible ni au vent ni à la foudre : il n'a pas de courbe.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import numpy as np

from .meteo import GrilleMeteo, Point, drapeaux_au_point, valeurs_au_point


@dataclass(frozen=True)
class Fragilite:
    rafale_50_kmh: float
    largeur_kmh: float
    p_max_km_h: float               # probabilité maximale de défaut par km et par heure (vent)
    p_orage_km_h: float             # probabilité de défaut par km et par heure dans un orage (foudre)
    facteur_grele: float = 2.0
    longueur_equivalente_km: float = 1.0   # pour un ouvrage ponctuel (poste)

    @classmethod
    def depuis_config(cls, c: Mapping, facteur_grele: float = 2.0) -> Fragilite:
        return cls(float(c["rafale_50_kmh"]), float(c["largeur_kmh"]), float(c["p_max_km_h"]),
                   float(c["p_orage_km_h"]), float(c.get("facteur_grele", facteur_grele)),
                   float(c.get("longueur_equivalente_km", 1.0)))

    def p_vent(self, rafale_kmh: np.ndarray) -> np.ndarray:
        return self.p_max_km_h / (1 + np.exp(-(np.asarray(rafale_kmh, dtype=float) - self.rafale_50_kmh)
                                             / self.largeur_kmh))

    def taux_km(self, rafale_kmh: np.ndarray, orage: np.ndarray, grele: np.ndarray) -> np.ndarray:
        """Taux de défaut λ (par km et par heure), vent et foudre cumulés."""
        p_orage = np.where(orage, self.p_orage_km_h * np.where(grele, self.facteur_grele, 1.0), 0.0)
        p_orage = np.minimum(p_orage, 0.999)
        return -np.log1p(-np.minimum(self.p_vent(rafale_kmh), 0.999)) - np.log1p(-p_orage)


@dataclass
class ExpositionOuvrage:
    """Ce que subit un ouvrage, heure par heure, et sa probabilité de déclenchement."""
    rafale_max_kmh: np.ndarray      # (instants,) rafale la plus forte le long de l'ouvrage
    orage: np.ndarray               # (instants,) bool : une partie de l'ouvrage est sous un orage
    grele: np.ndarray               # (instants,) bool : orage avec grêle
    probabilite: np.ndarray         # (instants,) probabilité de déclenchement dans l'heure
    point_max: list[Point]          # point le plus exposé, à chaque instant

    def probabilite_cumulee(self, debut: int = 0, fin: int | None = None) -> float:
        p = self.probabilite[debut:fin]
        return float(1 - np.prod(1 - p)) if len(p) else 0.0

    def phenomene(self, t: int, rafale_vigilance_kmh: float) -> str | None:
        if self.orage[t]:
            return "orage"
        if self.rafale_max_kmh[t] >= rafale_vigilance_kmh:
            return "vent_violent"
        return None


def exposer(g: GrilleMeteo, orage: np.ndarray, grele: np.ndarray, points: Sequence[Point], longueur_km: float,
            fragilite: Fragilite) -> ExpositionOuvrage:
    """Exposition d'un ouvrage décrit par ses points d'échantillonnage (un seul point pour un poste)."""
    rafales = np.stack([valeurs_au_point(g, g.champs["wind_gusts_10m"], p) for p in points])  # (points, t)
    o = np.stack([drapeaux_au_point(g, orage, p) for p in points])
    gr = np.stack([drapeaux_au_point(g, grele, p) for p in points])
    troncon = (longueur_km if len(points) > 1 else fragilite.longueur_equivalente_km) / len(points)
    lam = fragilite.taux_km(rafales, o, gr).sum(axis=0) * troncon
    k = np.argmax(rafales, axis=0)
    return ExpositionOuvrage(
        rafale_max_kmh=rafales.max(axis=0), orage=o.any(axis=0), grele=gr.any(axis=0),
        probabilite=1 - np.exp(-lam), point_max=[points[int(i)] for i in k],
    )
