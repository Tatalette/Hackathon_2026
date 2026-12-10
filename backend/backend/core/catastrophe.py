"""Ouvrages touchés par une catastrophe naturelle simulée (logique pure, sans API ni base).

* tempête : on rejoue l'orage paramétré (``meteo_scenario.ScenarioOrage``) et on retient les ouvrages
  dont l'exposition atteint le niveau de perte (``critique`` par défaut) à un moment de son passage ;
* incendie : les lignes aériennes dont le tracé traverse la zone du feu tombent ;
* inondation : les postes situés dans la zone inondée perdent leur jeu de barres.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from .meteo import NIVEAUX, RAYON_TERRE_KM, Exposition
from .models import Element, TypeElement
from .topology import Reseau

TYPES = ("tempete", "incendie", "inondation")


@dataclass(frozen=True)
class OuvragePerdu:
    element: Element
    raison: str
    valeur: float | None = None


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance à vol d'oiseau (formule de haversine)."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * RAYON_TERRE_KM * math.asin(math.sqrt(a))


def distance_point_segment_km(lat: float, lon: float, a: tuple[float, float], b: tuple[float, float]) -> float:
    """Distance d'un point au segment [a, b] (projection plane locale, suffisante à l'échelle de l'île)."""
    k_lat = RAYON_TERRE_KM * math.pi / 180
    k_lon = k_lat * math.cos(math.radians(lat))
    ax, ay = (a[1] - lon) * k_lon, (a[0] - lat) * k_lat
    bx, by = (b[1] - lon) * k_lon, (b[0] - lat) * k_lat
    dx, dy = bx - ax, by - ay
    longueur2 = dx * dx + dy * dy
    t = 0.0 if longueur2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / longueur2))
    return math.hypot(ax + t * dx, ay + t * dy)


def _positions(reseau: Reseau) -> dict[str, tuple[float, float]]:
    return {p.id: (p.lat, p.lon) for p in reseau.postes.values() if p.lat is not None and p.lon is not None}


def lignes_incendie(reseau: Reseau, centre: tuple[float, float], rayon_km: float) -> list[OuvragePerdu]:
    """Lignes dont le tracé (droit entre les deux postes) passe à moins de ``rayon_km`` du foyer."""
    pos = _positions(reseau)
    pertes = []
    for lg in reseau.lignes.values():
        if lg.poste_a in pos and lg.poste_b in pos:
            d = distance_point_segment_km(*centre, pos[lg.poste_a], pos[lg.poste_b])
            if d <= rayon_km:
                pertes.append(OuvragePerdu(Element.ligne(lg.id), f"tracé à {d:.1f} km du feu (rayon {rayon_km} km)",
                                           round(d, 1)))
    return pertes


def postes_inondation(reseau: Reseau, centre: tuple[float, float], rayon_km: float) -> list[OuvragePerdu]:
    """Postes situés dans la zone inondée : leur jeu de barres est mis hors service."""
    pertes = []
    for p, (lat, lon) in sorted(_positions(reseau).items()):
        d = distance_km(*centre, lat, lon)
        if d <= rayon_km:
            pertes.append(OuvragePerdu(Element(TypeElement.JEU_DE_BARRES, p),
                                       f"poste inondé ({d:.1f} km du centre, rayon {rayon_km} km)", round(d, 1)))
    return pertes


def ouvrages_tempete(expositions: list[Exposition], niveau_perte: str = "critique") -> list[OuvragePerdu]:
    """Ouvrages dont l'exposition atteint ``niveau_perte`` pendant le passage de la tempête.

    Une ligne exposée tombe ; un poste exposé perd son jeu de barres. On garde la pire exposition.
    """
    seuil = NIVEAUX.index(niveau_perte)
    pires: dict[tuple[str, str], Exposition] = {}
    for e in expositions:
        if NIVEAUX.index(e.niveau) < seuil:
            continue
        cle = (e.element_type, e.element_id)
        if cle not in pires or e.rafale_max_kmh > pires[cle].rafale_max_kmh:
            pires[cle] = e
    pertes = []
    for (type_, ident), e in sorted(pires.items()):
        element = Element.ligne(ident) if type_ == "ligne" else Element(TypeElement.JEU_DE_BARRES, ident)
        pertes.append(OuvragePerdu(element, f"{e.phenomene.replace('_', ' ')} {e.niveau} : rafales "
                                            f"{e.rafale_max_kmh:.0f} km/h à partir de {e.debut:%d/%m %Hh}",
                                   round(e.rafale_max_kmh, 1)))
    return pertes
