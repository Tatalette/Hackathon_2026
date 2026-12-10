"""Exposition du réseau aux phénomènes météo : vent violent et orage.

Entrée : une grille météo régulière (instants × latitudes × longitudes) de rafales, vent, pluie,
énergie orageuse (CAPE) et code temps WMO. Le module :
1. repère, maille par maille, les phénomènes dangereux (rafales au-delà d'un seuil, orage) ;
2. calcule l'exposition de chaque poste (à sa position) et de chaque ligne (en points
   échantillonnés le long du tracé, au pire point) ;
3. regroupe les heures consécutives en expositions (début = heure d'arrivée du phénomène) ;
4. suit les cellules dangereuses d'une heure à l'autre pour donner leur trajectoire, leur vitesse
   et leur direction de déplacement.

Aucune dépendance à FastAPI, à la base ou au service météo externe.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import numpy as np

VARIABLES = ("wind_speed_10m", "wind_gusts_10m", "wind_direction_10m", "precipitation", "cape", "weather_code")
UNITES = {"wind_speed_10m": "km/h", "wind_gusts_10m": "km/h", "wind_direction_10m": "°", "precipitation": "mm",
          "cape": "J/kg", "weather_code": "code WMO"}
NIVEAUX = ("vigilance", "critique")
RAYON_TERRE_KM = 6371.0

Point = tuple[float, float]  # (lat, lon)


@dataclass(frozen=True)
class GrilleMeteo:
    instants: tuple[datetime, ...]
    lats: np.ndarray                     # croissantes
    lons: np.ndarray                     # croissantes
    champs: dict[str, np.ndarray]        # variable -> tableau (instants, lats, lons)
    source: str                          # "prevision" | "scenario"
    modele: str


@dataclass(frozen=True)
class SeuilsMeteo:
    rafale_vigilance_kmh: float = 70.0
    rafale_critique_kmh: float = 100.0
    codes_orage: frozenset[int] = frozenset({95, 96, 99})
    codes_orage_critique: frozenset[int] = frozenset({96, 99})
    cape_orage_jkg: float = 1000.0
    pluie_orage_mm: float = 2.0

    @classmethod
    def depuis_config(cls, s: Mapping) -> SeuilsMeteo:
        return cls(float(s["rafales_kmh"]["vigilance"]), float(s["rafales_kmh"]["critique"]),
                   frozenset(s["codes_orage"]), frozenset(s["codes_orage_critique"]),
                   float(s["cape_orage_jkg"]), float(s["pluie_orage_mm"]))


@dataclass
class Exposition:
    """Un poste ou une ligne touché par un phénomène, sur des heures consécutives."""

    element_type: str        # "poste" | "ligne"
    element_id: str
    phenomene: str           # "vent_violent" | "orage"
    niveau: str              # "vigilance" | "critique"
    debut: datetime          # arrivée du phénomène
    fin: datetime
    rafale_max_kmh: float
    point_max: Point         # point le plus exposé (pour la carte)

    @property
    def cle(self) -> tuple[str, str, str]:
        return (self.element_type, self.element_id, self.phenomene)


@dataclass
class Trajectoire:
    """Déplacement d'une cellule dangereuse (orage ou vent violent) heure par heure."""

    id: str
    phenomene: str
    points: list[dict] = field(default_factory=list)  # {instant, lat, lon, rafale_max_kmh, nb_mailles}

    @property
    def debut(self) -> datetime:
        return self.points[0]["instant"]

    @property
    def fin(self) -> datetime:
        return self.points[-1]["instant"]

    def vitesse_et_cap(self) -> tuple[float | None, float | None]:
        """Vitesse moyenne (km/h) et cap (degrés, 0 = vers le nord, 90 = vers l'est)."""
        if len(self.points) < 2:
            return None, None
        a, b = self.points[0], self.points[-1]
        heures = (b["instant"] - a["instant"]) / timedelta(hours=1)
        return distance_km((a["lat"], a["lon"]), (b["lat"], b["lon"])) / heures, cap_deg(
            (a["lat"], a["lon"]), (b["lat"], b["lon"]))


# --- Géométrie ------------------------------------------------------------------------------

def distance_km(p: Point, q: Point) -> float:
    """Distance orthodromique (haversine)."""
    la1, la2 = math.radians(p[0]), math.radians(q[0])
    dla, dlo = la2 - la1, math.radians(q[1] - p[1])
    h = math.sin(dla / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dlo / 2) ** 2
    return 2 * RAYON_TERRE_KM * math.asin(math.sqrt(h))


def cap_deg(p: Point, q: Point) -> float:
    """Cap initial de p vers q, en degrés (0 = nord, 90 = est)."""
    la1, la2 = math.radians(p[0]), math.radians(q[0])
    dlo = math.radians(q[1] - p[1])
    x = math.sin(dlo) * math.cos(la2)
    y = math.cos(la1) * math.sin(la2) - math.sin(la1) * math.cos(la2) * math.cos(dlo)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def points_ligne(a: Point, b: Point, pas_km: float) -> list[Point]:
    """Points régulièrement espacés de a à b (extrémités incluses), au plus ``pas_km`` d'écart."""
    n = max(1, math.ceil(distance_km(a, b) / pas_km))
    return [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n + 1)]


def grille_reguliere(lat_min: float, lat_max: float, lon_min: float, lon_max: float,
                     pas: float) -> tuple[np.ndarray, np.ndarray]:
    """Latitudes et longitudes d'une grille régulière (bornes incluses)."""
    lats = np.round(np.arange(lat_min, lat_max + pas / 2, pas), 4)
    lons = np.round(np.arange(lon_min, lon_max + pas / 2, pas), 4)
    return lats, lons


# --- Champs dérivés -------------------------------------------------------------------------

def masque_orage(g: GrilleMeteo, s: SeuilsMeteo) -> tuple[np.ndarray, np.ndarray]:
    """(orage, orage critique) maille par maille : code WMO orage, ou CAPE forte avec pluie."""
    code = np.nan_to_num(g.champs["weather_code"], nan=0).astype(int)
    orage = np.isin(code, list(s.codes_orage))
    if "cape" in g.champs and "precipitation" in g.champs:
        orage |= (np.nan_to_num(g.champs["cape"]) >= s.cape_orage_jkg) & (
            np.nan_to_num(g.champs["precipitation"]) >= s.pluie_orage_mm)
    return orage, np.isin(code, list(s.codes_orage_critique))


def _encadrement(axe: np.ndarray, v: float) -> tuple[int, int, float]:
    """Indices voisins et poids pour l'interpolation linéaire (valeur ramenée dans la grille)."""
    v = min(max(v, axe[0]), axe[-1])
    j = int(np.clip(np.searchsorted(axe, v) - 1, 0, len(axe) - 2)) if len(axe) > 1 else 0
    if len(axe) == 1:
        return 0, 0, 0.0
    return j, j + 1, float((v - axe[j]) / (axe[j + 1] - axe[j]))


def valeurs_au_point(g: GrilleMeteo, champ: np.ndarray, p: Point) -> np.ndarray:
    """Série temporelle interpolée (bilinéaire) en un point."""
    i0, i1, wy = _encadrement(g.lats, p[0])
    j0, j1, wx = _encadrement(g.lons, p[1])
    c = np.nan_to_num(champ)
    return ((1 - wy) * ((1 - wx) * c[:, i0, j0] + wx * c[:, i0, j1])
            + wy * ((1 - wx) * c[:, i1, j0] + wx * c[:, i1, j1]))


def drapeaux_au_point(g: GrilleMeteo, masque: np.ndarray, p: Point) -> np.ndarray:
    """Vrai si au moins une des 4 mailles qui entourent le point est concernée (prudent)."""
    i0, i1, _ = _encadrement(g.lats, p[0])
    j0, j1, _ = _encadrement(g.lons, p[1])
    return masque[:, i0, j0] | masque[:, i0, j1] | masque[:, i1, j0] | masque[:, i1, j1]


# --- Expositions ----------------------------------------------------------------------------

def _constats_element(g: GrilleMeteo, s: SeuilsMeteo, orage: np.ndarray, orage_crit: np.ndarray,
                      element_type: str, element_id: str, points: Sequence[Point]) -> list[Exposition]:
    rafales = np.stack([valeurs_au_point(g, g.champs["wind_gusts_10m"], p) for p in points])  # (points, t)
    o = np.stack([drapeaux_au_point(g, orage, p) for p in points])
    oc = np.stack([drapeaux_au_point(g, orage_crit, p) for p in points])
    out = []
    for t, instant in enumerate(g.instants):
        k = int(np.argmax(rafales[:, t]))
        rafale, pire = float(rafales[k, t]), points[k]
        # Un orage inclut ses rafales : on ne signale le vent violent seul qu'en l'absence d'orage.
        if rafale >= s.rafale_vigilance_kmh and not o[:, t].any():
            niveau = "critique" if rafale >= s.rafale_critique_kmh else "vigilance"
            out.append(Exposition(element_type, element_id, "vent_violent", niveau, instant, instant, rafale, pire))
        if o[:, t].any():
            k_o = int(np.argmax(np.where(o[:, t], rafales[:, t], -1)))
            critique = oc[:, t].any() or rafale >= s.rafale_critique_kmh
            out.append(Exposition(element_type, element_id, "orage", "critique" if critique else "vigilance",
                                  instant, instant, float(rafales[k_o, t]), points[k_o]))
    return out


def expositions(g: GrilleMeteo, s: SeuilsMeteo, postes: Mapping[str, Point],
                lignes: Mapping[str, tuple[Point, Point]], pas_ligne_km: float = 2.0) -> list[Exposition]:
    """Expositions des postes et des lignes, regroupées sur les heures consécutives.

    Tri : critique d'abord, puis par heure d'arrivée.
    """
    orage, orage_crit = masque_orage(g, s)
    constats: list[Exposition] = []
    for pid, p in postes.items():
        constats += _constats_element(g, s, orage, orage_crit, "poste", pid, [p])
    for lid, (a, b) in lignes.items():
        constats += _constats_element(g, s, orage, orage_crit, "ligne", lid, points_ligne(a, b, pas_ligne_km))

    pas = (g.instants[1] - g.instants[0]) if len(g.instants) > 1 else timedelta(hours=1)
    ouvertes: dict[tuple, Exposition] = {}
    fermees: list[Exposition] = []
    for c in sorted(constats, key=lambda x: x.debut):
        cur = ouvertes.get(c.cle)
        if cur and c.debut - cur.fin <= pas:
            cur.fin = c.fin
            if NIVEAUX.index(c.niveau) > NIVEAUX.index(cur.niveau):
                cur.niveau = c.niveau
            if c.rafale_max_kmh > cur.rafale_max_kmh:
                cur.rafale_max_kmh, cur.point_max = c.rafale_max_kmh, c.point_max
        else:
            if cur:
                fermees.append(cur)
            ouvertes[c.cle] = c
    fermees += ouvertes.values()
    return sorted(fermees, key=lambda x: (-NIVEAUX.index(x.niveau), x.debut, x.element_type, x.element_id))


# --- Suivi des cellules ---------------------------------------------------------------------

def _composantes(masque: np.ndarray) -> list[list[tuple[int, int]]]:
    """Composantes connexes (voisinage à 4) d'un masque 2D."""
    vus = np.zeros_like(masque, dtype=bool)
    out = []
    for i, j in zip(*np.nonzero(masque), strict=True):
        if vus[i, j]:
            continue
        pile, comp = [(i, j)], []
        vus[i, j] = True
        while pile:
            a, b = pile.pop()
            comp.append((a, b))
            for x, y in ((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)):
                if 0 <= x < masque.shape[0] and 0 <= y < masque.shape[1] and masque[x, y] and not vus[x, y]:
                    vus[x, y] = True
                    pile.append((x, y))
        out.append(comp)
    return out


def suivre_cellules(g: GrilleMeteo, s: SeuilsMeteo, distance_max_km: float = 80.0) -> list[Trajectoire]:
    """Trajectoires des cellules d'orage et de vent violent (rafales >= seuil critique).

    Chaque heure, les mailles concernées forment des cellules (composantes connexes) dont on prend
    le centre pondéré par les rafales. Une cellule est rattachée à la trajectoire dont la dernière
    position, à l'heure précédente, est la plus proche (à moins de ``distance_max_km``).
    """
    orage, _ = masque_orage(g, s)
    rafales = np.nan_to_num(g.champs["wind_gusts_10m"])
    masques = {"orage": orage, "vent_violent": (rafales >= s.rafale_critique_kmh) & ~orage}
    trajectoires: list[Trajectoire] = []
    for phenomene, masque in masques.items():
        actives: list[Trajectoire] = []
        for t, instant in enumerate(g.instants):
            cellules = []
            for comp in _composantes(masque[t]):
                idx = tuple(np.array(comp).T)
                poids = np.maximum(rafales[t][idx], 1.0)
                cellules.append({"instant": instant,
                                 "lat": round(float(np.average(g.lats[idx[0]], weights=poids)), 4),
                                 "lon": round(float(np.average(g.lons[idx[1]], weights=poids)), 4),
                                 "rafale_max_kmh": round(float(rafales[t][idx].max()), 1),
                                 "nb_mailles": len(comp)})
            suivantes = []
            for c in sorted(cellules, key=lambda x: -x["nb_mailles"]):
                candidates = [tr for tr in actives if tr not in suivantes]
                proche = min(candidates, default=None, key=lambda tr: distance_km(
                    (tr.points[-1]["lat"], tr.points[-1]["lon"]), (c["lat"], c["lon"])))
                if proche and distance_km((proche.points[-1]["lat"], proche.points[-1]["lon"]),
                                          (c["lat"], c["lon"])) <= distance_max_km:
                    proche.points.append(c)
                    suivantes.append(proche)
                else:
                    nouvelle = Trajectoire(f"{phenomene}-{len(trajectoires) + 1}", phenomene, [c])
                    trajectoires.append(nouvelle)
                    suivantes.append(nouvelle)
            actives = suivantes
    return trajectoires
