"""Coût de construction estimé d'une ligne HTB (mode simulation du frontend).

Modèle volontairement simple, paramétré dans ``config.yaml`` (section ``cout_lignes``) :

    longueur = distance à vol d'oiseau entre les deux postes × sinuosité du tracé
    coût     = longueur × coût au km (aérien ou souterrain) + 2 cellules de départ (une par poste)

Les montants par défaut sont des ORDRES DE GRANDEUR publics pour du 90 kV, pas des chiffres EDF.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .catastrophe import distance_km


@dataclass(frozen=True)
class ParametresCout:
    sinuosite: float = 1.2
    aerien_eur_km: float = 700_000.0
    souterrain_eur_km: float = 1_800_000.0
    cellule_eur: float = 900_000.0

    @classmethod
    def depuis_config(cls, cfg: dict[str, Any] | None) -> ParametresCout:
        c = cfg or {}
        defaut = cls()
        return cls(
            sinuosite=float(c.get("sinuosite", defaut.sinuosite)),
            aerien_eur_km=float(c.get("aerien_eur_km", defaut.aerien_eur_km)),
            souterrain_eur_km=float(c.get("souterrain_eur_km", defaut.souterrain_eur_km)),
            cellule_eur=float(c.get("cellule_eur", defaut.cellule_eur)),
        )


@dataclass(frozen=True)
class CoutLigne:
    id: str
    longueur_km: float
    cout_aerien_eur: float
    cout_souterrain_eur: float
    cellules_eur: float

    def to_dict(self) -> dict[str, Any]:
        return {"id": self.id, "longueur_km": round(self.longueur_km, 2),
                "cout_aerien_eur": round(self.cout_aerien_eur), "cout_souterrain_eur": round(self.cout_souterrain_eur),
                "cellules_eur": round(self.cellules_eur)}


def cout_ligne(id_ligne: str, a: tuple[float, float], b: tuple[float, float], p: ParametresCout) -> CoutLigne:
    """Coût d'une ligne entre deux postes donnés en (lat, lon)."""
    longueur = distance_km(a[0], a[1], b[0], b[1]) * p.sinuosite
    cellules = 2 * p.cellule_eur
    return CoutLigne(id_ligne, longueur, longueur * p.aerien_eur_km + cellules,
                     longueur * p.souterrain_eur_km + cellules, cellules)
