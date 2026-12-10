"""Modèles métier (dataclasses). Aucune dépendance à FastAPI ni à SQL."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime
from enum import Enum, StrEnum
from typing import Any


class TypeElement(StrEnum):
    """Types d'ouvrages consignables (cf. docs/conception.md et hypothèse H12)."""

    LIGNE = "ligne"
    DISJONCTEUR_LIGNE = "disjoncteur_ligne"      # id = ligne : équivaut à ouvrir la ligne
    JEU_DE_BARRES = "jeu_de_barres"              # id = poste : toutes ses lignes hors service
    DISJONCTEUR_TRANSFO = "disjoncteur_transfo"  # id = poste : perte de sa consommation, topologie inchangée


@dataclass(frozen=True)
class Element:
    type: TypeElement
    id: str

    @staticmethod
    def ligne(id_ligne: str) -> Element:
        return Element(TypeElement.LIGNE, id_ligne)

    def to_dict(self) -> dict[str, str]:
        return {"type": self.type.value, "id": self.id}


@dataclass(frozen=True)
class Poste:
    id: str
    lat: float | None
    lon: float | None
    coord_approx: bool = False
    is_source: bool = False


@dataclass(frozen=True)
class Ligne:
    id: str              # nom complet, suffixe inclus : Poste11-Poste21_A
    poste_a: str
    poste_b: str
    circuit: str | None  # 'A', 'B' ou None
    liaison: str         # paire triée sans suffixe : Poste11-Poste21
    tension_kv: int = 90


class StatutSecours(StrEnum):
    TOTAL = "total"
    PARTIEL = "partiel"
    NUL = "nul"
    INCONNU = "inconnu"


@dataclass
class Secours:
    """Capacité à réalimenter un poste privé d'alimentation HTB (hypothèses H8, H9, H11)."""

    id: str
    conso_mw: float | None
    reprise_mw: float | None
    deficit_mw: float | None
    secours: StatutSecours


@dataclass
class PerteSimulee:
    element: Element
    postes_perdus: list[str]
    mw_perdus: float


@dataclass
class PointUnique:
    """Liaison dont la perte du dernier circuit en service coupe des postes."""

    liaison: str
    circuits_restants: int
    postes_dependants: list[str]


@dataclass
class Chemin:
    poste: str
    chemins_disjoints: int
    niveau: str  # isole | fragile | robuste


@dataclass
class AnalyseN1:
    elements_indisponibles: list[Element]
    postes_non_alimentes: list[str]
    pertes_simulees: list[PerteSimulee] = field(default_factory=list)
    points_uniques_defaillance: list[PointUnique] = field(default_factory=list)
    chemins: list[Chemin] = field(default_factory=list)


@dataclass
class Alerte:
    id: str
    niveau: str  # critique | majeur | info
    cause: dict[str, Any]
    postes_touches: list[Secours]
    contraintes: list[dict[str, Any]]
    message: str
    due_aux_consignations: bool = False  # absente sur le réseau complet à la même date


@dataclass
class EtatLigne:
    id: str
    etat: str                 # disponible | consigne | indisponible | fictif
    origine: str              # serie | evenement | fictif
    transit_mw: float | None = None


@dataclass
class EtatReseau:
    datetime: datetime
    source: str               # histo | prev
    lignes: list[EtatLigne]


def en_dict(objet: Any) -> Any:
    """Convertit récursivement dataclasses, Enum et datetime en types JSON."""
    if hasattr(objet, "__dataclass_fields__"):
        return en_dict(asdict(objet))
    if isinstance(objet, Enum):
        return objet.value
    if isinstance(objet, datetime):
        return objet.isoformat()
    if isinstance(objet, dict):
        return {k: en_dict(v) for k, v in objet.items()}
    if isinstance(objet, (list, tuple)):
        return [en_dict(v) for v in objet]
    return objet
