"""Scénario météo FICTIF pour la démo : une cellule orageuse traverse la Corse.

La cellule se déplace en ligne droite à vitesse constante. Autour de son centre, rafales, énergie
orageuse et pluie décroissent en cloche (gaussienne de rayon ``rayon_km``). Le reste de la grille
garde un vent de fond. Le résultat a le même format qu'une prévision réelle : toute la chaîne
(exposition, trajectoires, conséquences réseau, affichage) est identique.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta

import numpy as np

from .meteo import RAYON_TERRE_KM, GrilleMeteo


@dataclass(frozen=True)
class ScenarioOrage:
    depart: datetime
    duree_h: int = 18
    lat_depart: float = 41.55
    lon_depart: float = 8.30
    cap_deg: float = 40.0            # direction du déplacement (0 = nord, 90 = est)
    vitesse_kmh: float = 25.0
    rayon_km: float = 18.0
    rafale_max_kmh: float = 125.0
    cape_max_jkg: float = 2500.0
    vent_fond_kmh: float = 25.0
    direction_vent_fond_deg: float = 220.0

    def centre(self, heures: float) -> tuple[float, float]:
        """Position du centre après ``heures`` (approximation locale plane, suffisante à l'échelle de l'île)."""
        d = self.vitesse_kmh * heures
        dlat = d * math.cos(math.radians(self.cap_deg)) / (RAYON_TERRE_KM * math.pi / 180)
        dlon = d * math.sin(math.radians(self.cap_deg)) / (
            RAYON_TERRE_KM * math.pi / 180 * math.cos(math.radians(self.lat_depart)))
        return self.lat_depart + dlat, self.lon_depart + dlon

    def generer(self, lats: np.ndarray, lons: np.ndarray) -> GrilleMeteo:
        instants = tuple(self.depart + timedelta(hours=h) for h in range(self.duree_h + 1))
        km_lat = RAYON_TERRE_KM * math.pi / 180
        km_lon = km_lat * math.cos(math.radians(float(np.mean(lats))))
        la, lo = np.meshgrid(lats, lons, indexing="ij")
        forme = (len(instants), len(lats), len(lons))
        champs = {k: np.zeros(forme) for k in ("wind_speed_10m", "wind_gusts_10m", "wind_direction_10m",
                                                 "precipitation", "cape", "weather_code")}
        for t in range(len(instants)):
            c_lat, c_lon = self.centre(t)
            d2 = ((la - c_lat) * km_lat) ** 2 + ((lo - c_lon) * km_lon) ** 2
            cloche = np.exp(-d2 / (2 * self.rayon_km ** 2))
            rafales = self.vent_fond_kmh * 1.4 + (self.rafale_max_kmh - self.vent_fond_kmh * 1.4) * cloche
            champs["wind_gusts_10m"][t] = rafales
            champs["wind_speed_10m"][t] = self.vent_fond_kmh + (rafales - self.vent_fond_kmh) * 0.55
            champs["wind_direction_10m"][t] = self.direction_vent_fond_deg
            champs["precipitation"][t] = 25.0 * cloche
            champs["cape"][t] = self.cape_max_jkg * cloche
            champs["weather_code"][t] = np.select([cloche > 0.8, cloche > 0.4, cloche > 0.15], [99, 95, 63], 3)
        return GrilleMeteo(instants, lats, lons, champs, "scenario", "scenario-fictif")
